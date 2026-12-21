use globset::{Glob, GlobSet, GlobSetBuilder};
use grep_matcher::Matcher;
use grep_regex::{RegexMatcher, RegexMatcherBuilder};
use grep_searcher::sinks::UTF8;
use grep_searcher::Searcher;
use ignore::{WalkBuilder, WalkState};
use mrcode_core::CoreError;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchResult {
    pub path: String,
    pub line: usize,
    pub column: usize,
    pub text: String,
    pub r#match: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchOptions {
    pub query: String,
    pub case_sensitive: bool,
    pub use_regex: bool,
    pub whole_word: bool,
    pub include_pattern: Option<String>,
    pub exclude_pattern: Option<String>,
    pub max_results: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReplaceResult {
    pub files_modified: usize,
    pub matches_replaced: usize,
}

#[tauri::command]
pub async fn search_in_files(
    root_path: String, options: SearchOptions,
) -> Result<Vec<SearchResult>, String> {
    tokio::task::spawn_blocking(move || {
        perform_search(root_path, options).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("Search task failed: {}", e))?
}

fn build_glob_set(pattern: Option<&str>) -> Result<Option<GlobSet>, CoreError> {
    let Some(pattern) = pattern else {
        return Ok(None);
    };
    let patterns: Vec<&str> = pattern
        .split(',')
        .map(str::trim)
        .filter(|segment| !segment.is_empty())
        .collect();
    if patterns.is_empty() {
        return Ok(None);
    }

    let mut builder = GlobSetBuilder::new();
    for segment in patterns {
        let glob = Glob::new(segment)
            .map_err(|e| CoreError::Config(format!("Invalid glob pattern '{}': {}", segment, e)))?;
        builder.add(glob);
        if !segment.contains('/') {
            builder.add(
                Glob::new(&format!("**/{}", segment))
                    .map_err(|e| CoreError::Config(format!("Invalid glob pattern '{}': {}", segment, e)))?,
            );
        }
    }
    let set = builder.build().map_err(|e| CoreError::Config(format!("Invalid glob set: {}", e)))?;
    Ok(Some(set))
}

fn build_matcher(query: &str, options: &SearchOptions) -> Result<RegexMatcher, CoreError> {
    let base = if options.use_regex { query.to_string() } else { regex::escape(query) };
    let pattern = if options.whole_word { format!(r"\b(?:{})\b", base) } else { base };

    RegexMatcherBuilder::new()
        .case_insensitive(!options.case_sensitive)
        .build(&pattern)
        .map_err(|e| CoreError::Config(format!("Invalid regex: {}", e)))
}

fn build_walker(root: &Path) -> ignore::WalkParallel {
    WalkBuilder::new(root)
        .hidden(false)
        .git_ignore(true)
        .git_global(true)
        .git_exclude(true)
        .threads(std::thread::available_parallelism().map(|n| n.get().min(8)).unwrap_or(4))
        .max_depth(Some(20))
        .build_parallel()
}

fn matches_filters(
    path: &Path, root: &Path, include: &Option<GlobSet>, exclude: &Option<GlobSet>,
) -> bool {
    let relative = path.strip_prefix(root).unwrap_or(path);
    if let Some(include) = include {
        if !include.is_match(relative) {
            return false;
        }
    }
    if let Some(exclude) = exclude {
        if exclude.is_match(relative) {
            return false;
        }
    }
    true
}

fn collect_files(
    root: &Path, options: &SearchOptions, limit: Option<usize>,
) -> Result<Vec<PathBuf>, CoreError> {
    let include = build_glob_set(options.include_pattern.as_deref())?;
    let exclude = build_glob_set(options.exclude_pattern.as_deref())?;

    let files = Arc::new(Mutex::new(Vec::<PathBuf>::new()));
    let found = Arc::new(AtomicUsize::new(0));
    let walker = build_walker(root);
    let root = root.to_path_buf();

    walker.run(|| {
        let files = Arc::clone(&files);
        let found = Arc::clone(&found);
        let include = include.clone();
        let exclude = exclude.clone();
        let root = root.clone();
        Box::new(move |result| {
            let entry = match result {
                Ok(entry) => entry,
                Err(_) => return WalkState::Continue,
            };
            let is_file = entry.file_type().map(|ft| ft.is_file()).unwrap_or(false);
            if !is_file {
                return WalkState::Continue;
            }
            if let Some(limit) = limit {
                if found.load(Ordering::Relaxed) >= limit {
                    return WalkState::Quit;
                }
            }
            if !matches_filters(entry.path(), &root, &include, &exclude) {
                return WalkState::Continue;
            }
            if let Some(limit) = limit {
                if found.fetch_add(1, Ordering::Relaxed) >= limit {
                    return WalkState::Quit;
                }
            }
            if let Ok(mut guard) = files.lock() {
                guard.push(entry.path().to_path_buf());
            }
            WalkState::Continue
        })
    });

    let mut collected = Arc::try_unwrap(files)
        .map_err(|_| CoreError::Io(std::io::Error::other("File collection incomplete")))?
        .into_inner()
        .map_err(|_| CoreError::Io(std::io::Error::other("File collection poisoned")))?;
    if let Some(limit) = limit {
        collected.truncate(limit);
    }
    collected.sort();
    Ok(collected)
}

fn perform_search(
    root_path: String, options: SearchOptions,
) -> Result<Vec<SearchResult>, CoreError> {
    let root = PathBuf::from(&root_path);

    if !root.exists() {
        return Err(CoreError::PathResolution(format!("Path does not exist: {}", root_path)));
    }
    if options.query.is_empty() {
        return Ok(Vec::new());
    }

    let matcher = build_matcher(&options.query, &options)?;
    let max_results = options.max_results.unwrap_or(1000);
    let files = collect_files(&root, &options, None)?;

    let results = Arc::new(Mutex::new(Vec::<SearchResult>::new()));
    let count = Arc::new(AtomicUsize::new(0));
    let matcher = Arc::new(matcher);
    let root = Arc::new(root);
    let files = Arc::new(files);

    let threads = std::thread::available_parallelism().map(|n| n.get().min(8)).unwrap_or(4);
    let chunk_size = files.len().div_ceil(threads).max(1);

    std::thread::scope(|scope| {
        for chunk in files.chunks(chunk_size) {
            let results = Arc::clone(&results);
            let count = Arc::clone(&count);
            let matcher = Arc::clone(&matcher);
            let root = Arc::clone(&root);
            scope.spawn(move || {
                for path in chunk {
                    if count.load(Ordering::Relaxed) >= max_results {
                        break;
                    }
                    let remaining = max_results.saturating_sub(count.load(Ordering::Relaxed));
                    if remaining == 0 {
                        break;
                    }
                    if let Ok(file_results) = search_file(&matcher, path, &root, remaining) {
                        let added = file_results.len();
                        if added == 0 {
                            continue;
                        }
                        if let Ok(mut guard) = results.lock() {
                            guard.extend(file_results);
                            count.fetch_add(added, Ordering::Relaxed);
                        }
                    }
                }
            });
        }
    });

    let mut collected = Arc::try_unwrap(results)
        .map_err(|_| CoreError::Io(std::io::Error::other("Search incomplete")))?
        .into_inner()
        .map_err(|_| CoreError::Io(std::io::Error::other("Search state poisoned")))?;
    collected.truncate(max_results);
    collected.sort_by(|a, b| {
        a.path
            .cmp(&b.path)
            .then_with(|| a.line.cmp(&b.line))
            .then_with(|| a.column.cmp(&b.column))
    });
    Ok(collected)
}

fn search_file(
    matcher: &RegexMatcher, path: &Path, root: &Path, max_matches: usize,
) -> Result<Vec<SearchResult>, CoreError> {
    let mut results = Vec::new();
    let mut searcher = Searcher::new();

    let relative_path = path.strip_prefix(root).unwrap_or(path).to_string_lossy().to_string();

    searcher
        .search_path(
            matcher,
            path,
            UTF8(|lnum, line| {
                if results.len() >= max_matches {
                    return Ok(false);
                }

                let line_str = line.trim_end_matches(['\r', '\n']);

                let _ = matcher.find_iter(line_str.as_bytes(), |m| {
                    if results.len() >= max_matches {
                        return false;
                    }
                    let match_start = m.start();
                    let match_end = m.end();
                    let match_text = &line_str[match_start..match_end];
                    let character = line_str[..match_start].chars().count() + 1;

                    results.push(SearchResult {
                        path: relative_path.clone(),
                        line: lnum as usize,
                        column: character,
                        text: line_str.to_string(),
                        r#match: match_text.to_string(),
                    });
                    results.len() < max_matches
                });

                Ok(results.len() < max_matches)
            }),
        )
        .map_err(|e| CoreError::Io(std::io::Error::other(format!("Search error: {}", e))))?;

    Ok(results)
}

#[tauri::command]
pub async fn replace_in_files(
    root_path: String, search_query: String, replace_text: String, options: SearchOptions,
) -> Result<ReplaceResult, String> {
    tokio::task::spawn_blocking(move || {
        perform_replace(root_path, search_query, replace_text, options).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| format!("Replace task failed: {}", e))?
}

fn perform_replace(
    root_path: String, search_query: String, replace_text: String, mut options: SearchOptions,
) -> Result<ReplaceResult, CoreError> {
    let root = PathBuf::from(&root_path);
    if !root.exists() {
        return Err(CoreError::PathResolution(format!("Path does not exist: {}", root_path)));
    }

    let query = if search_query.is_empty() { options.query.clone() } else { search_query };
    if query.is_empty() {
        return Ok(ReplaceResult { files_modified: 0, matches_replaced: 0 });
    }
    options.query = query.clone();

    let matcher = build_matcher(&query, &options)?;
    let files = collect_files(&root, &options, None)?;

    let mut files_modified = 0;
    let mut matches_replaced = 0;

    for path in files {
        let content = match std::fs::read_to_string(&path) {
            Ok(content) => content,
            Err(_) => continue,
        };

        let mut ranges: Vec<(usize, usize)> = Vec::new();
        let _ = matcher.find_iter(content.as_bytes(), |m| {
            ranges.push((m.start(), m.end()));
            true
        });
        if ranges.is_empty() {
            continue;
        }

        let mut new_content = String::with_capacity(content.len());
        let mut last_end = 0;
        for (start, end) in &ranges {
            if *start < last_end || *end > content.len() {
                continue;
            }
            new_content.push_str(&content[last_end..*start]);
            new_content.push_str(&replace_text);
            last_end = *end;
        }
        new_content.push_str(&content[last_end..]);

        if new_content != content {
            std::fs::write(&path, new_content).map_err(CoreError::from)?;
            files_modified += 1;
            matches_replaced += ranges.len();
        }
    }

    Ok(ReplaceResult { files_modified, matches_replaced })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_options(query: &str) -> SearchOptions {
        SearchOptions {
            query: query.to_string(),
            case_sensitive: true,
            use_regex: false,
            whole_word: false,
            include_pattern: None,
            exclude_pattern: None,
            max_results: None,
        }
    }

    #[test]
    fn replace_multiple_matches_per_line_without_corrupting_other_text() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("sample.txt");
        std::fs::write(&file, "foo bar foo\nFOO foo\n").unwrap();

        let result = perform_replace(
            dir.path().to_string_lossy().to_string(),
            "foo".to_string(),
            "baz".to_string(),
            sample_options("foo"),
        )
        .unwrap();

        assert_eq!(result.files_modified, 1);
        assert_eq!(result.matches_replaced, 3);
        let content = std::fs::read_to_string(&file).unwrap();
        assert_eq!(content, "baz bar baz\nFOO baz\n");
    }

    #[test]
    fn replace_respects_word_boundaries_and_unicode() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("unicode.txt");
        std::fs::write(&file, "héllo héllos héllo\n").unwrap();

        let mut options = sample_options("héllo");
        options.whole_word = true;
        let result = perform_replace(
            dir.path().to_string_lossy().to_string(),
            "héllo".to_string(),
            "world".to_string(),
            options,
        )
        .unwrap();

        assert_eq!(result.matches_replaced, 2);
        let content = std::fs::read_to_string(&file).unwrap();
        assert_eq!(content, "world héllos world\n");
    }

    #[test]
    fn search_reports_character_columns_for_unicode() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("unicode.txt");
        std::fs::write(&file, "héllo wörld\n").unwrap();

        let results = perform_search(
            dir.path().to_string_lossy().to_string(),
            sample_options("wörld"),
        )
        .unwrap();

        assert_eq!(results.len(), 1);
        assert_eq!(results[0].column, 7);
    }

    #[test]
    fn search_applies_include_and_exclude_globs() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join("src")).unwrap();
        std::fs::write(dir.path().join("src/a.ts"), "needle\n").unwrap();
        std::fs::write(dir.path().join("src/b.js"), "needle\n").unwrap();
        std::fs::write(dir.path().join("src/skip.ts"), "needle\n").unwrap();

        let mut options = sample_options("needle");
        options.include_pattern = Some("*.ts".to_string());
        options.exclude_pattern = Some("skip.ts".to_string());

        let results =
            perform_search(dir.path().to_string_lossy().to_string(), options).unwrap();
        assert_eq!(results.len(), 1);
        assert!(results[0].path.ends_with("a.ts"));
    }

    #[test]
    fn replace_handles_regex_with_whole_word() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("regex.txt");
        std::fs::write(&file, "cat catalog cat\n").unwrap();

        let mut options = sample_options("c.t");
        options.use_regex = true;
        options.whole_word = true;

        let result = perform_replace(
            dir.path().to_string_lossy().to_string(),
            "c.t".to_string(),
            "dog".to_string(),
            options,
        )
        .unwrap();

        assert_eq!(result.matches_replaced, 2);
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "dog catalog dog\n");
    }
}

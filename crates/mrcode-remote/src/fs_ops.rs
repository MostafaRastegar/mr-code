use base64::{engine::general_purpose::STANDARD as BASE64, Engine};
use ignore::WalkBuilder;
use regex::RegexBuilder;
use serde_json::{json, Value};
use std::fs;
use std::path::{Path, PathBuf};

fn arg_str(args: &Value, key: &str) -> Result<String, String> {
    args.get(key)
        .and_then(Value::as_str)
        .map(ToString::to_string)
        .ok_or_else(|| format!("Missing argument: {key}"))
}

fn opt_str(args: &Value, key: &str) -> Option<String> {
    args.get(key).and_then(Value::as_str).filter(|v| !v.is_empty()).map(ToString::to_string)
}

fn opt_usize(args: &Value, key: &str) -> Option<usize> {
    args.get(key).and_then(Value::as_u64).map(|v| v as usize)
}

fn opt_bool(args: &Value, key: &str) -> Option<bool> {
    args.get(key).and_then(Value::as_bool)
}

fn walk_root(root: &Path, include_hidden: bool) -> Vec<PathBuf> {
    let mut files = Vec::new();
    let walker = WalkBuilder::new(root)
        .hidden(!include_hidden)
        .git_ignore(true)
        .git_global(true)
        .git_exclude(true)
        .filter_entry(|entry| {
            let name = entry.file_name().to_string_lossy();
            name != "node_modules" && name != "target" && name != "dist" && name != "out"
        })
        .build();
    for entry in walker.flatten() {
        if entry.file_type().map(|ft| ft.is_file()).unwrap_or(false) {
            files.push(entry.path().to_path_buf());
            if files.len() >= 20000 {
                break;
            }
        }
    }
    files
}

pub fn read_file(args: &Value) -> Result<Value, String> {
    let path = arg_str(args, "path")?;
    fs::read_to_string(&path).map(Value::String).map_err(|e| e.to_string())
}

fn image_mime_for_path(path: &str) -> &'static str {
    let extension = Path::new(path)
        .extension()
        .and_then(|ext| ext.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    match extension.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" | "jfif" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "bmp" => "image/bmp",
        "ico" => "image/x-icon",
        "avif" => "image/avif",
        "apng" => "image/apng",
        "tif" | "tiff" => "image/tiff",
        "svg" => "image/svg+xml",
        _ => "application/octet-stream",
    }
}

pub fn read_file_data_url(args: &Value) -> Result<Value, String> {
    let path = arg_str(args, "path")?;
    let bytes = fs::read(&path).map_err(|e| e.to_string())?;
    let mime = image_mime_for_path(&path);
    Ok(Value::String(format!(
        "data:{};base64,{}",
        mime,
        BASE64.encode(bytes)
    )))
}

pub fn write_file(args: &Value) -> Result<Value, String> {
    let path = arg_str(args, "path")?;
    let content = arg_str(args, "content")?;
    if let Some(parent) = Path::new(&path).parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::write(&path, content).map_err(|e| e.to_string())?;
    Ok(Value::Null)
}

pub fn read_directory(args: &Value) -> Result<Value, String> {
    let path = arg_str(args, "path")?;
    let mut nodes = Vec::new();
    for entry in fs::read_dir(&path).map_err(|e| e.to_string())?.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if name == "node_modules" || name == "target" {
            continue;
        }
        let is_dir = entry.path().is_dir();
        nodes.push(json!({
            "name": name,
            "path": entry.path().to_string_lossy().to_string(),
            "node_type": if is_dir { "directory" } else { "file" },
            "children": Value::Null,
        }));
    }
    nodes.sort_by(|a, b| {
        let a_dir = a["node_type"] == "directory";
        let b_dir = b["node_type"] == "directory";
        match (a_dir, b_dir) {
            (true, false) => std::cmp::Ordering::Less,
            (false, true) => std::cmp::Ordering::Greater,
            _ => a["name"].as_str().unwrap_or("").to_lowercase().cmp(&b["name"].as_str().unwrap_or("").to_lowercase()),
        }
    });
    Ok(Value::Array(nodes))
}

fn read_tree(path: &Path, depth: u32, max_depth: u32) -> Result<Vec<Value>, String> {
    if depth >= max_depth {
        return Ok(Vec::new());
    }
    let mut nodes = Vec::new();
    for entry in fs::read_dir(path).map_err(|e| e.to_string())?.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if name == "node_modules" || name == "target" {
            continue;
        }
        let is_dir = entry.path().is_dir();
        let children = if is_dir {
            Value::Array(read_tree(&entry.path(), depth + 1, max_depth).unwrap_or_default())
        } else {
            Value::Null
        };
        nodes.push(json!({
            "name": name,
            "path": entry.path().to_string_lossy().to_string(),
            "node_type": if is_dir { "directory" } else { "file" },
            "children": children,
        }));
    }
    Ok(nodes)
}

pub fn read_directory_tree(args: &Value) -> Result<Value, String> {
    let path = arg_str(args, "path")?;
    let max_depth = args.get("maxDepth").and_then(Value::as_u64).unwrap_or(3) as u32;
    Ok(Value::Array(read_tree(Path::new(&path), 0, max_depth)?))
}

pub fn list_directory(args: &Value) -> Result<Value, String> {
    let path = arg_str(args, "path")?;
    let mut files = Vec::new();
    for entry in fs::read_dir(&path).map_err(|e| e.to_string())?.flatten() {
        if let Some(name) = entry.file_name().to_str() {
            files.push(Value::String(name.to_string()));
        }
    }
    Ok(Value::Array(files))
}

pub fn get_file_language(args: &Value) -> Result<Value, String> {
    let path = arg_str(args, "path")?;
    let file_name = Path::new(&path)
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("")
        .to_lowercase();

    if file_name == "dockerfile"
        || file_name == "containerfile"
        || file_name.starts_with("dockerfile.")
        || file_name.starts_with("containerfile.")
        || file_name.ends_with(".dockerfile")
    {
        return Ok(Value::String("dockerfile".to_string()));
    }

    let ext = Path::new(&path)
        .extension()
        .and_then(|v| v.to_str())
        .unwrap_or("")
        .to_lowercase();
    let language = match ext.as_str() {
        "rs" => "rust",
        "js" | "jsx" | "mjs" | "cjs" => "javascript",
        "ts" | "tsx" | "mts" | "cts" => "typescript",
        "py" | "pyw" => "python",
        "go" => "go",
        "java" => "java",
        "c" | "h" => "c",
        "cpp" | "cc" | "cxx" | "hpp" | "hh" | "hxx" => "cpp",
        "cs" => "csharp",
        "rb" => "ruby",
        "php" => "php",
        "swift" => "swift",
        "kt" => "kotlin",
        "scala" => "scala",
        "sh" | "bash" | "zsh" => "shell",
        "json" | "jsonc" => "json",
        "xml" => "xml",
        "svg" => "xml",
        "csv" | "tsv" => "csv",
        "html" | "htm" => "html",
        "css" => "css",
        "scss" | "sass" => "scss",
        "less" => "less",
        "md" | "markdown" => "markdown",
        "yaml" | "yml" => "yaml",
        "toml" => "ini",
        "sql" => "sql",
        _ => "plaintext",
    };
    Ok(Value::String(language.to_string()))
}

pub fn create_file(args: &Value) -> Result<Value, String> {
    let path = arg_str(args, "path")?;
    let p = Path::new(&path);
    if p.exists() {
        return Err("File already exists".to_string());
    }
    if let Some(parent) = p.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::write(p, "").map_err(|e| e.to_string())?;
    Ok(Value::Null)
}

pub fn create_folder(args: &Value) -> Result<Value, String> {
    let path = arg_str(args, "path")?;
    let p = Path::new(&path);
    if p.exists() {
        return Err("Folder already exists".to_string());
    }
    fs::create_dir_all(p).map_err(|e| e.to_string())?;
    Ok(Value::Null)
}

pub fn delete_file(args: &Value) -> Result<Value, String> {
    let path = arg_str(args, "path")?;
    let p = Path::new(&path);
    if !p.exists() {
        return Err("File does not exist".to_string());
    }
    if p.is_dir() {
        return Err("Path is a directory, not a file".to_string());
    }
    fs::remove_file(p).map_err(|e| e.to_string())?;
    Ok(Value::Null)
}

pub fn delete_folder(args: &Value) -> Result<Value, String> {
    let path = arg_str(args, "path")?;
    let p = Path::new(&path);
    if !p.exists() {
        return Err("Folder does not exist".to_string());
    }
    if !p.is_dir() {
        return Err("Path is not a directory".to_string());
    }
    fs::remove_dir_all(p).map_err(|e| e.to_string())?;
    Ok(Value::Null)
}

pub fn rename_path(args: &Value) -> Result<Value, String> {
    let old_path = arg_str(args, "oldPath")?;
    let new_path = arg_str(args, "newPath")?;
    if !Path::new(&old_path).exists() {
        return Err("Path does not exist".to_string());
    }
    if Path::new(&new_path).exists() {
        return Err("Destination path already exists".to_string());
    }
    if let Some(parent) = Path::new(&new_path).parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::rename(&old_path, &new_path).map_err(|e| e.to_string())?;
    Ok(Value::Null)
}

fn copy_dir_recursive(source: &Path, destination: &Path) -> std::io::Result<()> {
    fs::create_dir_all(destination)?;
    for entry in fs::read_dir(source)? {
        let entry = entry?;
        let target = destination.join(entry.file_name());
        if entry.file_type()?.is_dir() {
            copy_dir_recursive(&entry.path(), &target)?;
        } else {
            fs::copy(entry.path(), target)?;
        }
    }
    Ok(())
}

fn unique_copy_destination(directory: &Path, source: &Path) -> PathBuf {
    let name = source
        .file_name()
        .map(|name| name.to_string_lossy().to_string())
        .unwrap_or_else(|| "copy".to_string());
    let initial = directory.join(&name);
    if !initial.exists() {
        return initial;
    }
    let path = Path::new(&name);
    let stem = path.file_stem().map(|v| v.to_string_lossy().to_string()).unwrap_or_else(|| name.clone());
    let extension = path.extension().map(|v| format!(".{}", v.to_string_lossy())).unwrap_or_default();
    for index in 1..10_000 {
        let suffix = if index == 1 { " copy".to_string() } else { format!(" copy {index}") };
        let candidate = directory.join(format!("{stem}{suffix}{extension}"));
        if !candidate.exists() {
            return candidate;
        }
    }
    directory.join(format!("{stem} copy{extension}"))
}

pub fn copy_path(args: &Value) -> Result<Value, String> {
    let source = arg_str(args, "source")?;
    let dest_dir = arg_str(args, "destinationDirectory")?;
    let source_path = Path::new(&source);
    if !source_path.exists() {
        return Err("Source path does not exist".to_string());
    }
    let destination_dir = Path::new(&dest_dir);
    if !destination_dir.is_dir() {
        return Err("Destination is not a directory".to_string());
    }
    if source_path.is_dir() && destination_dir.starts_with(source_path) {
        return Err("Cannot copy a folder into itself".to_string());
    }
    let destination = unique_copy_destination(destination_dir, source_path);
    if source_path.is_dir() {
        copy_dir_recursive(source_path, &destination).map_err(|e| e.to_string())?;
    } else {
        fs::copy(source_path, &destination).map_err(|e| e.to_string())?;
    }
    Ok(Value::String(destination.to_string_lossy().to_string()))
}

pub fn move_path(args: &Value) -> Result<Value, String> {
    let source = arg_str(args, "source")?;
    let dest_dir = arg_str(args, "destinationDirectory")?;
    let overwrite = opt_bool(args, "overwrite").unwrap_or(false);
    let source_path = Path::new(&source);
    if !source_path.exists() {
        return Err("Source path does not exist".to_string());
    }
    let destination_dir = Path::new(&dest_dir);
    if !destination_dir.is_dir() {
        return Err("Destination is not a directory".to_string());
    }
    let file_name = source_path
        .file_name()
        .ok_or_else(|| "Invalid source path".to_string())?;
    if source_path.is_dir() && destination_dir.starts_with(source_path) {
        return Err("Cannot move a folder into itself".to_string());
    }
    let destination = destination_dir.join(file_name);
    if source_path == destination {
        return Ok(Value::String(destination.to_string_lossy().to_string()));
    }
    if destination.exists() {
        if overwrite {
            if destination.is_dir() {
                fs::remove_dir_all(&destination).map_err(|e| e.to_string())?;
            } else {
                fs::remove_file(&destination).map_err(|e| e.to_string())?;
            }
        } else {
            return Err("Destination path already exists".to_string());
        }
    }
    match fs::rename(source_path, &destination) {
        Ok(()) => {}
        Err(error) if error.raw_os_error() == Some(libc::EXDEV) => {
            if source_path.is_dir() {
                copy_dir_recursive(source_path, &destination).map_err(|e| e.to_string())?;
                fs::remove_dir_all(source_path).map_err(|e| e.to_string())?;
            } else {
                fs::copy(source_path, &destination).map_err(|e| e.to_string())?;
                fs::remove_file(source_path).map_err(|e| e.to_string())?;
            }
        }
        Err(error) => return Err(error.to_string()),
    }
    Ok(Value::String(destination.to_string_lossy().to_string()))
}

pub fn search_files(args: &Value) -> Result<Value, String> {
    let query = arg_str(args, "query")?;
    let root_path = arg_str(args, "rootPath")?;
    let max = opt_usize(args, "maxResults").unwrap_or(100);
    let query_lower = query.to_lowercase();
    let root = Path::new(&root_path);
    let mut results = Vec::new();
    let walker = WalkBuilder::new(root)
        .hidden(false)
        .git_ignore(true)
        .git_global(true)
        .git_exclude(true)
        .filter_entry(|entry| {
            let name = entry.file_name().to_string_lossy();
            name != "node_modules" && name != "target"
        })
        .build();
    for entry in walker.flatten() {
        if results.len() >= max {
            break;
        }
        if entry.path() == root {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        if !name.to_lowercase().contains(&query_lower) {
            continue;
        }
        let Some(ft) = entry.file_type() else { continue };
        results.push(json!({
            "name": name,
            "path": entry.path().to_string_lossy().to_string(),
            "node_type": if ft.is_dir() { "directory" } else { "file" },
        }));
    }
    Ok(Value::Array(results))
}

fn build_matcher(options: &Value) -> Result<regex::Regex, String> {
    let query = arg_str(options, "query")?;
    let use_regex = opt_bool(options, "useRegex").unwrap_or(false);
    let whole_word = opt_bool(options, "wholeWord").unwrap_or(false);
    let case_sensitive = opt_bool(options, "caseSensitive").unwrap_or(false);
    let base = if use_regex { query } else { regex::escape(&query) };
    let pattern = if whole_word { format!(r"\b(?:{})\b", base) } else { base };
    RegexBuilder::new(&pattern)
        .case_insensitive(!case_sensitive)
        .build()
        .map_err(|e| format!("Invalid regex: {e}"))
}

fn glob_set(pattern: Option<&str>) -> Result<Option<globset::GlobSet>, String> {
    let Some(pattern) = pattern else { return Ok(None) };
    let mut builder = globset::GlobSetBuilder::new();
    let mut any = false;
    for segment in pattern.split(',').map(str::trim).filter(|s| !s.is_empty()) {
        any = true;
        builder.add(globset::Glob::new(segment).map_err(|e| e.to_string())?);
        if !segment.contains('/') {
            builder.add(globset::Glob::new(&format!("**/{}", segment)).map_err(|e| e.to_string())?);
        }
    }
    if !any {
        return Ok(None);
    }
    builder.build().map(Some).map_err(|e| e.to_string())
}

fn matches_filters(path: &Path, root: &Path, include: &Option<globset::GlobSet>, exclude: &Option<globset::GlobSet>) -> bool {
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

pub fn search_in_files(args: &Value) -> Result<Value, String> {
    let root_path = arg_str(args, "rootPath")?;
    let options = args.get("options").cloned().unwrap_or(Value::Null);
    let query = opt_str(&options, "query").unwrap_or_default();
    if query.is_empty() {
        return Ok(Value::Array(Vec::new()));
    }
    let root = Path::new(&root_path);
    if !root.exists() {
        return Err(format!("Path does not exist: {root_path}"));
    }
    let regex = build_matcher(&options)?;
    let include = glob_set(opt_str(&options, "includePattern").as_deref())?;
    let exclude = glob_set(opt_str(&options, "excludePattern").as_deref())?;
    let max_results = opt_usize(&options, "maxResults").unwrap_or(1000);
    let mut results = Vec::new();
    for file in walk_root(root, false) {
        if results.len() >= max_results {
            break;
        }
        if !matches_filters(&file, root, &include, &exclude) {
            continue;
        }
        let Ok(content) = fs::read_to_string(&file) else { continue };
        if content.contains('\0') {
            continue;
        }
        let relative = file.strip_prefix(root).unwrap_or(&file).to_string_lossy().to_string();
        for (index, line) in content.lines().enumerate() {
            if results.len() >= max_results {
                break;
            }
            for mat in regex.find_iter(line) {
                if results.len() >= max_results {
                    break;
                }
                let character = line[..mat.start()].chars().count() + 1;
                results.push(json!({
                    "path": relative,
                    "line": index + 1,
                    "column": character,
                    "text": line,
                    "match": mat.as_str(),
                }));
            }
        }
    }
    Ok(Value::Array(results))
}

pub fn replace_in_files(args: &Value) -> Result<Value, String> {
    let root_path = arg_str(args, "rootPath")?;
    let options = args.get("options").cloned().unwrap_or(Value::Null);
    let search_query = opt_str(args, "searchQuery").unwrap_or_default();
    let replace_text = opt_str(args, "replaceText").unwrap_or_default();
    let query = if search_query.is_empty() {
        opt_str(&options, "query").unwrap_or_default()
    } else {
        search_query
    };
    if query.is_empty() {
        return Ok(json!({ "filesModified": 0, "matchesReplaced": 0 }));
    }
    let root = Path::new(&root_path);
    if !root.exists() {
        return Err(format!("Path does not exist: {root_path}"));
    }
    let mut matcher_options = options.clone();
    matcher_options["query"] = Value::String(query);
    let regex = build_matcher(&matcher_options)?;
    let include = glob_set(opt_str(&options, "includePattern").as_deref())?;
    let exclude = glob_set(opt_str(&options, "excludePattern").as_deref())?;
    let mut files_modified = 0;
    let mut matches_replaced = 0;
    for file in walk_root(root, false) {
        if !matches_filters(&file, root, &include, &exclude) {
            continue;
        }
        let Ok(content) = fs::read_to_string(&file) else { continue };
        if content.contains('\0') {
            continue;
        }
        let count = regex.find_iter(&content).count();
        if count == 0 {
            continue;
        }
        let updated = regex.replace_all(&content, replace_text.as_str()).to_string();
        fs::write(&file, updated).map_err(|e| e.to_string())?;
        files_modified += 1;
        matches_replaced += count;
    }
    Ok(json!({ "filesModified": files_modified, "matchesReplaced": matches_replaced }))
}

pub fn workspace_find_files(args: &Value) -> Result<Value, String> {
    let options = args.get("options").cloned().unwrap_or(Value::Null);
    let folders = args.get("folders").and_then(Value::as_array).cloned().unwrap_or_default();
    let include = glob_set(opt_str(&options, "include").as_deref())?;
    let exclude = glob_set(opt_str(&options, "exclude").as_deref())?;
    let max_results = opt_usize(&options, "max_results").unwrap_or(2000);
    let mut results = Vec::new();
    for folder in folders {
        let Some(uri) = folder.get("uri").and_then(Value::as_str) else { continue };
        let root = Path::new(uri);
        if !root.exists() {
            continue;
        }
        for file in walk_root(root, false) {
            if results.len() >= max_results {
                break;
            }
            if !matches_filters(&file, root, &include, &exclude) {
                continue;
            }
            results.push(Value::String(file.to_string_lossy().to_string()));
        }
    }
    Ok(Value::Array(results))
}

pub fn workspace_find_text(args: &Value) -> Result<Value, String> {
    let options = args.get("options").cloned().unwrap_or(Value::Null);
    let folders = args.get("folders").and_then(Value::as_array).cloned().unwrap_or_default();
    let pattern = opt_str(&options, "pattern").unwrap_or_default();
    if pattern.is_empty() {
        return Ok(Value::Array(Vec::new()));
    }
    let matcher_options = json!({
        "query": pattern,
        "useRegex": opt_bool(&options, "is_regex").unwrap_or(false),
        "caseSensitive": opt_bool(&options, "is_case_sensitive").unwrap_or(false),
        "wholeWord": opt_bool(&options, "is_word_match").unwrap_or(false),
    });
    let regex = build_matcher(&matcher_options)?;
    let include = glob_set(opt_str(&options, "include").as_deref())?;
    let exclude = glob_set(opt_str(&options, "exclude").as_deref())?;
    let max_results = opt_usize(&options, "max_results").unwrap_or(2000);
    let mut results = Vec::new();
    for folder in folders {
        let Some(uri) = folder.get("uri").and_then(Value::as_str) else { continue };
        let root = Path::new(uri);
        if !root.exists() {
            continue;
        }
        for file in walk_root(root, false) {
            if results.len() >= max_results {
                break;
            }
            if !matches_filters(&file, root, &include, &exclude) {
                continue;
            }
            let Ok(content) = fs::read_to_string(&file) else { continue };
            if content.contains('\0') {
                continue;
            }
            let mut matches = Vec::new();
            for (index, line) in content.lines().enumerate() {
                for mat in regex.find_iter(line) {
                    matches.push(json!({
                        "line": index + 1,
                        "character": line[..mat.start()].chars().count() + 1,
                        "length": mat.as_str().chars().count(),
                        "line_text": line,
                    }));
                }
            }
            if !matches.is_empty() {
                results.push(json!({
                    "uri": file.to_string_lossy().to_string(),
                    "matches": matches,
                }));
            }
        }
    }
    Ok(Value::Array(results))
}

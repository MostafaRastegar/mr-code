use super::{download_vsix_from_url, HTTP_CLIENT};
use regex::Regex;
use semver::Version;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::{SystemTime, UNIX_EPOCH};
use tracing::{info, warn};

const DEFAULT_REPO: &str = "MostafaRastegar/mr-code";
const DEFAULT_REF: &str = "main";
const CACHE_FILE: &str = "marketplace-repo-cache.json";
const GITHUB_API_BASE: &str = "https://api.github.com";
const RAW_BASE: &str = "https://raw.githubusercontent.com";
const GITHUB_WEB_BASE: &str = "https://github.com";

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct RepoMarketplaceExtension {
    pub publisher: String,
    pub name: String,
    pub display_name: String,
    pub version: String,
    pub description: Option<String>,
    pub categories: Vec<String>,
    pub keywords: Vec<String>,
    pub icon_url: Option<String>,
    pub vsix_url: String,
    pub folder_url: String,
    pub repository_url: Option<String>,
    #[serde(default)]
    pub installed_version: Option<String>,
    #[serde(default)]
    pub update_available: bool,

}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct RepoMarketplaceCatalog {
    pub repo: String,
    pub branch: String,
    pub source_url: String,
    pub extensions: Vec<RepoMarketplaceExtension>,
    #[serde(default)]
    pub from_cache: bool,
    #[serde(default)]
    pub fetched_at: u64,
    #[serde(default)]
    pub warning: Option<String>,
}

#[derive(Debug, Deserialize)]
struct GitHubTreeResponse {
    tree: Vec<GitHubTreeEntry>,
}

#[derive(Debug, Deserialize)]
struct GitHubTreeEntry {
    path: String,
    #[serde(rename = "type")]
    kind: String,
}

#[derive(Debug, Clone)]
struct ExtensionCandidate {
    dir: String,
    package_path: String,
    vsix_path: String,
    version: Version,
    icon_paths: Vec<String>,
}

fn compile_vsix_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| {
        Regex::new(r"-(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?)\.vsix$")
            .expect("valid vsix regex")
    })
}

fn parse_vsix_version(file_name: &str) -> Option<Version> {
    let captures = compile_vsix_regex().captures(file_name)?;
    Version::parse(captures.get(1)?.as_str()).ok()
}

fn is_image_file(path: &str) -> bool {
    let lower = path.to_ascii_lowercase();
    lower.ends_with(".svg")
        || lower.ends_with(".png")
        || lower.ends_with(".jpg")
        || lower.ends_with(".jpeg")
        || lower.ends_with(".webp")
}

fn encode_segment(segment: &str) -> String {
    let mut encoded = String::with_capacity(segment.len());
    for byte in segment.bytes() {
        let is_unreserved = byte.is_ascii_alphanumeric()
            || matches!(byte, b'-' | b'_' | b'.' | b'~');
        if is_unreserved {
            encoded.push(byte as char);
        } else {
            encoded.push_str(&format!("%{:02X}", byte));
        }
    }
    encoded
}

fn encode_path(path: &str) -> String {
    path.split('/').map(encode_segment).collect::<Vec<_>>().join("/")
}

fn valid_slug(repo: &str) -> bool {
    let mut parts = repo.split('/');
    let owner = parts.next().unwrap_or_default();
    let name = parts.next().unwrap_or_default();
    if parts.next().is_some() || owner.is_empty() || name.is_empty() {
        return false;
    }
    [owner, name].iter().all(|part| {
        !part.is_empty()
            && part
                .chars()
                .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '-' | '_' | '.'))
    })
}

fn valid_ref(ref_name: &str) -> bool {
    !ref_name.is_empty()
        && !ref_name.starts_with('/')
        && !ref_name.ends_with('/')
        && !ref_name.contains("..")
        && ref_name
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '-' | '_' | '.' | '/'))
}

fn repo_config() -> Result<(String, String), String> {
    let repo = std::env::var("MRCODE_MARKETPLACE_REPO")
        .ok()
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| DEFAULT_REPO.to_string());
    let branch = std::env::var("MRCODE_MARKETPLACE_REF")
        .ok()
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| DEFAULT_REF.to_string());
    if !valid_slug(&repo) {
        return Err(format!(
            "Invalid MRCODE_MARKETPLACE_REPO value '{}': expected 'owner/repo'",
            repo
        ));
    }
    if !valid_ref(&branch) {
        return Err(format!("Invalid MRCODE_MARKETPLACE_REF value '{}'", branch));
    }
    Ok((repo, branch))
}

fn cache_path(storage_dir: &Path) -> PathBuf {
    storage_dir.join(CACHE_FILE)
}

fn read_cache(storage_dir: &Path) -> Option<RepoMarketplaceCatalog> {
    let content = std::fs::read_to_string(cache_path(storage_dir)).ok()?;
    let mut catalog: RepoMarketplaceCatalog = serde_json::from_str(&content).ok()?;
    catalog.from_cache = true;
    catalog.warning = None;
    Some(catalog)
}

fn write_cache(storage_dir: &Path, catalog: &RepoMarketplaceCatalog) -> Result<(), String> {
    std::fs::create_dir_all(storage_dir)
        .map_err(|e| format!("Failed to create marketplace cache directory: {}", e))?;
    let serialized = serde_json::to_string_pretty(catalog)
        .map_err(|e| format!("Failed to serialize marketplace cache: {}", e))?;
    std::fs::write(cache_path(storage_dir), serialized)
        .map_err(|e| format!("Failed to write marketplace cache: {}", e))
}

fn unix_timestamp() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

fn github_headers(request: reqwest::RequestBuilder) -> reqwest::RequestBuilder {
    let mut request = request
        .header("User-Agent", "mrcode-marketplace")
        .header("Accept", "application/vnd.github+json");
    if let Ok(token) = std::env::var("GITHUB_TOKEN") {
        let trimmed = token.trim();
        if !trimmed.is_empty() {
            request = request.header("Authorization", format!("Bearer {}", trimmed));
        }
    }
    request
}

fn collect_tree_entries(
    response: &GitHubTreeResponse,
) -> (Vec<ExtensionCandidate>, BTreeMap<String, Vec<String>>) {
    let mut packages: BTreeMap<String, String> = BTreeMap::new();
    let mut vsix_files: BTreeMap<String, Vec<(Version, String)>> = BTreeMap::new();
    let mut icons: BTreeMap<String, Vec<String>> = BTreeMap::new();

    for entry in &response.tree {
        if entry.kind != "blob" {
            continue;
        }
        let parts: Vec<&str> = entry.path.split('/').collect();
        if parts.len() < 3 || parts[0] != "extensions" {
            continue;
        }
        let dir = parts[1].to_string();
        if parts.len() == 3 && parts[2] == "package.json" {
            packages.insert(dir, entry.path.clone());
        } else if parts.len() == 3 && parts[2].ends_with(".vsix") {
            if let Some(version) = parse_vsix_version(parts[2]) {
                vsix_files
                    .entry(dir)
                    .or_default()
                    .push((version, entry.path.clone()));
            }
        } else if parts.len() == 4 && parts[2] == "media" && is_image_file(parts[3]) {
            icons.entry(dir).or_default().push(entry.path.clone());
        }
    }

    let mut candidates = Vec::new();
    for (dir, mut files) in vsix_files {
        let Some(package_path) = packages.get(&dir).cloned() else {
            warn!("[MarketplaceRepo] Skipping '{}' because package.json is missing", dir);
            continue;
        };
        files.sort_by(|left, right| right.0.cmp(&left.0));
        let (version, vsix_path) = files.into_iter().next().expect("non-empty vsix files");
        let mut icon_paths = icons.remove(&dir).unwrap_or_default();
        icon_paths.sort();
        candidates.push(ExtensionCandidate {
            dir,
            package_path,
            vsix_path,
            version,
            icon_paths,
        });
    }

    (candidates, icons)
}

fn pick_icon_path(icon_paths: &[String], dir: &str) -> Option<String> {
    if icon_paths.is_empty() {
        return None;
    }
    let mut sorted = icon_paths.to_vec();
    sorted.sort_by(|left, right| {
        let left_name = left.rsplit('/').next().unwrap_or(left);
        let right_name = right.rsplit('/').next().unwrap_or(right);
        let left_score = (left_name.contains(' ') as u8, left_name.len());
        let right_score = (right_name.contains(' ') as u8, right_name.len());
        left_score.cmp(&right_score).then_with(|| left.cmp(right))
    });
    let preferred = [
        format!("media/{}.svg", dir),
        "media/icon.svg".to_string(),
        "media/logo.svg".to_string(),
    ];
    for name in preferred {
        if let Some(found) = sorted.iter().find(|path| path.ends_with(&name)) {
            return Some(found.clone());
        }
    }
    sorted.into_iter().next()
}

fn string_field(value: &serde_json::Value, key: &str) -> Option<String> {
    value.get(key).and_then(|v| v.as_str()).map(|s| s.to_string())
}

fn string_array_field(value: &serde_json::Value, key: &str) -> Vec<String> {
    value
        .get(key)
        .and_then(|v| v.as_array())
        .map(|items| {
            items
                .iter()
                .filter_map(|item| item.as_str().map(String::from))
                .collect()
        })
        .unwrap_or_default()
}

fn repository_field(manifest: &serde_json::Value) -> Option<String> {
    let repository = manifest.get("repository")?;
    if let Some(url) = repository.as_str() {
        return Some(url.to_string());
    }
    repository.get("url").and_then(|v| v.as_str()).map(String::from)
}

fn build_extension(
    repo: &str,
    branch: &str,
    candidate: &ExtensionCandidate,
    manifest: &serde_json::Value,
) -> RepoMarketplaceExtension {
    let fallback_name = candidate.dir.clone();
    let name = string_field(manifest, "name").unwrap_or_else(|| fallback_name.clone());
    let publisher = string_field(manifest, "publisher").unwrap_or_else(|| "mrcode".to_string());
    let display_name = string_field(manifest, "displayName").unwrap_or_else(|| name.clone());
    let icon_from_manifest = string_field(manifest, "icon").map(|icon| {
        let trimmed = icon.trim_start_matches("./").trim_start_matches('/');
        format!("extensions/{}/{}", candidate.dir, trimmed)
    });
    let selected_icon = icon_from_manifest
        .or_else(|| pick_icon_path(&candidate.icon_paths, &candidate.dir));
    let icon_url = selected_icon.map(|path| {
        format!(
            "{}/{}/{}/{}",
            RAW_BASE,
            repo,
            encode_path(branch),
            encode_path(&path)
        )
    });
    RepoMarketplaceExtension {
        publisher,
        name,
        display_name,
        version: candidate.version.to_string(),
        description: string_field(manifest, "description"),
        categories: string_array_field(manifest, "categories"),
        keywords: string_array_field(manifest, "keywords"),
        icon_url,
        vsix_url: format!(
            "{}/{}/{}/{}",
            RAW_BASE,
            repo,
            encode_path(branch),
            encode_path(&candidate.vsix_path)
        ),
        folder_url: format!(
            "{}/{}/tree/{}/extensions/{}",
            GITHUB_WEB_BASE,
            repo,
            branch,
            encode_path(&candidate.dir)
        ),
        repository_url: repository_field(manifest),
        installed_version: None,
        update_available: false,
    }
}

async fn fetch_package_json(repo: &str, branch: &str, path: &str) -> Result<serde_json::Value, String> {
    let url = format!(
        "{}/{}/{}/{}",
        RAW_BASE,
        repo,
        encode_path(branch),
        encode_path(path)
    );
    let response = github_headers(HTTP_CLIENT.get(&url))
        .send()
        .await
        .map_err(|e| format!("Failed to fetch {}: {}", url, e))?;
    if !response.status().is_success() {
        return Err(format!("Failed to fetch {}: HTTP {}", url, response.status()));
    }
    response
        .json::<serde_json::Value>()
        .await
        .map_err(|e| format!("Failed to parse {}: {}", url, e))
}

async fn fetch_tree_via_api(
    repo: &str, branch: &str,
) -> Result<GitHubTreeResponse, String> {
    let tree_url = format!(
        "{}/repos/{}/git/trees/{}?recursive=1",
        GITHUB_API_BASE,
        repo,
        encode_segment(branch)
    );
    let response = github_headers(HTTP_CLIENT.get(&tree_url))
        .send()
        .await
        .map_err(|e| format!("Failed to query GitHub API for {}: {}", repo, e))?;
    if !response.status().is_success() {
        let status = response.status();
        if status.as_u16() == 403 || status.as_u16() == 429 {
            return Err(format!(
                "GitHub API rate limit reached while listing {} extensions (HTTP {})",
                repo, status
            ));
        }
        return Err(format!("GitHub API error while listing {} extensions: HTTP {}", repo, status));
    }
    response
        .json::<GitHubTreeResponse>()
        .await
        .map_err(|e| format!("Failed to parse GitHub tree response: {}", e))
}

async fn fetch_text(url: &str) -> Result<String, String> {
    let response = HTTP_CLIENT
        .get(url)
        .header("User-Agent", "mrcode-marketplace")
        .header("Accept", "text/html,application/xhtml+xml")
        .send()
        .await
        .map_err(|e| format!("Failed to fetch {}: {}", url, e))?;
    if !response.status().is_success() {
        return Err(format!("Failed to fetch {}: HTTP {}", url, response.status()));
    }
    response.text().await.map_err(|e| format!("Failed to read {}: {}", url, e))
}

fn parse_embedded_tree_items(html: &str) -> Result<Vec<GitHubTreeEntry>, String> {
    let marker = r#"data-target="react-app.embeddedData">"#;
    let marker_index = html
        .find(marker)
        .ok_or_else(|| "GitHub page did not contain the embedded directory payload".to_string())?;
    let json_start = marker_index + marker.len();
    let json_end = html[json_start..]
        .find("</script>")
        .map(|offset| json_start + offset)
        .ok_or_else(|| "GitHub page embedded payload was not closed".to_string())?;
    let payload: serde_json::Value = serde_json::from_str(&html[json_start..json_end])
        .map_err(|e| format!("Failed to parse GitHub page payload: {}", e))?;
    let items = payload
        .get("payload")
        .and_then(|value| value.get("codeViewTreeRoute"))
        .and_then(|route| route.get("tree"))
        .and_then(|tree| tree.get("items"))
        .and_then(|items| items.as_array())
        .ok_or_else(|| "GitHub page payload did not include tree items".to_string())?;
    let mut entries = Vec::new();
    for item in items {
        let Some(path) = item.get("path").and_then(|value| value.as_str()) else {
            continue;
        };
        let kind = match item.get("contentType").and_then(|value| value.as_str()) {
            Some("directory") => "tree",
            Some("file") => "blob",
            _ => continue,
        };
        entries.push(GitHubTreeEntry { path: path.to_string(), kind: kind.to_string() });
    }
    Ok(entries)
}

async fn fetch_tree_via_html(repo: &str, branch: &str) -> Result<GitHubTreeResponse, String> {
    let base = format!("{}/{}/tree/{}", GITHUB_WEB_BASE, repo, branch);
    let root_html = fetch_text(&format!("{}/extensions", base)).await?;
    let root_items = parse_embedded_tree_items(&root_html)?;
    let directories: Vec<String> = root_items
        .into_iter()
        .filter(|entry| entry.kind == "tree" && entry.path.split('/').count() == 2)
        .map(|entry| entry.path)
        .collect();

    let mut dir_handles = Vec::new();
    for directory in directories {
        let url = format!("{}/{}", base, encode_path(&directory));
        dir_handles.push(tokio::spawn(async move {
            let result = fetch_text(&url).await.and_then(|html| parse_embedded_tree_items(&html));
            (directory, result)
        }));
    }

    let mut tree_entries = Vec::new();
    let mut media_handles = Vec::new();
    for handle in dir_handles {
        let (directory, result) = handle
            .await
            .map_err(|e| format!("Failed to join GitHub directory request: {}", e))?;
        let items = result?;
        for item in items {
            if item.kind == "tree" && item.path == format!("{}/media", directory) {
                let media_url = format!("{}/{}", base, encode_path(&item.path));
                let media_dir = item.path.clone();
                media_handles.push(tokio::spawn(async move {
                    let result =
                        fetch_text(&media_url).await.and_then(|html| parse_embedded_tree_items(&html));
                    (media_dir, result)
                }));
            } else {
                tree_entries.push(item);
            }
        }
    }
    for handle in media_handles {
        let (_, result) = handle
            .await
            .map_err(|e| format!("Failed to join GitHub media request: {}", e))?;
        tree_entries.extend(result?);
    }

    Ok(GitHubTreeResponse { tree: tree_entries })
}

async fn fetch_repo_catalog() -> Result<RepoMarketplaceCatalog, String> {
    let (repo, branch) = repo_config()?;
    let tree = match fetch_tree_via_api(&repo, &branch).await {
        Ok(tree) => tree,
        Err(api_error) => {
            warn!(
                "[MarketplaceRepo] GitHub API listing failed ({}); falling back to the GitHub directory pages",
                api_error
            );
            fetch_tree_via_html(&repo, &branch)
                .await
                .map_err(|html_error| format!("{}; directory page fallback failed: {}", api_error, html_error))?
        }
    };

    let (candidates, _) = collect_tree_entries(&tree);
    let mut extensions = Vec::new();
    let mut handles = Vec::new();
    for candidate in candidates {
        let repo = repo.clone();
        let branch = branch.clone();
        handles.push(tokio::spawn(async move {
            let result = fetch_package_json(&repo, &branch, &candidate.package_path).await;
            (candidate, result)
        }));
    }
    for handle in handles {
        let (candidate, result) = handle
            .await
            .map_err(|e| format!("Failed to join marketplace fetch task: {}", e))?;
        match result {
            Ok(manifest) => {
                extensions.push(build_extension(&repo, &branch, &candidate, &manifest));
            }
            Err(err) => {
                warn!("[MarketplaceRepo] {}", err);
            }
        }
    }
    extensions.sort_by(|left, right| {
        left.display_name
            .to_lowercase()
            .cmp(&right.display_name.to_lowercase())
            .then_with(|| left.name.cmp(&right.name))
    });
    Ok(RepoMarketplaceCatalog {
        repo: repo.clone(),
        branch: branch.clone(),
        source_url: format!("{}/{}/tree/{}/extensions", GITHUB_WEB_BASE, repo, branch),
        extensions,
        from_cache: false,
        fetched_at: unix_timestamp(),
        warning: None,
    })
}

pub async fn list_repo_extensions(
    storage_dir: &Path, force_refresh: bool,
) -> Result<RepoMarketplaceCatalog, String> {
    let (repo, branch) = repo_config()?;
    let cached = read_cache(storage_dir)
        .filter(|catalog| catalog.repo == repo && catalog.branch == branch);
    if !force_refresh {
        if let Some(catalog) = cached {
            return Ok(catalog);
        }
    }
    match fetch_repo_catalog().await {
        Ok(catalog) => {
            if let Err(err) = write_cache(storage_dir, &catalog) {
                warn!("[MarketplaceRepo] {}", err);
            }
            Ok(catalog)
        }
        Err(err) => {
            if let Some(mut catalog) = cached {
                warn!("[MarketplaceRepo] Refresh failed, serving cached catalog: {}", err);
                catalog.warning = Some(format!(
                    "Could not refresh the extension list: {}. Showing the cached list.",
                    err
                ));
                Ok(catalog)
            } else {
                Err(err)
            }
        }
    }
}

pub fn compare_versions(installed: &str, latest: &str) -> bool {
    let Ok(installed_version) = Version::parse(installed) else {
        return false;
    };
    let Ok(latest_version) = Version::parse(latest) else {
        return false;
    };
    installed_version < latest_version
}

pub fn apply_installed_versions(
    catalog: &mut RepoMarketplaceCatalog, installed: &[(String, String)],
) {
    for extension in &mut catalog.extensions {
        let id = format!("{}.{}", extension.publisher, extension.name);
        if let Some((_, version)) = installed.iter().find(|(installed_id, _)| installed_id == &id) {
            extension.installed_version = Some(version.clone());
            extension.update_available = compare_versions(version, &extension.version);
        } else {
            extension.installed_version = None;
            extension.update_available = false;
        }
    }
}

pub async fn download_repo_extension(
    storage_dir: &Path, publisher: &str, name: &str, version: &str,
) -> Result<PathBuf, String> {
    let id = format!("{}.{}", publisher, name);
    let mut catalog = list_repo_extensions(storage_dir, false).await?;
    let mut found = catalog
        .extensions
        .iter()
        .find(|ext| ext.publisher == publisher && ext.name == name)
        .cloned();
    if found.is_none() {
        catalog = list_repo_extensions(storage_dir, true).await?;
        found = catalog
            .extensions
            .iter()
            .find(|ext| ext.publisher == publisher && ext.name == name)
            .cloned();
    }
    let extension = found.ok_or_else(|| format!("{} was not found in the MRCode marketplace", id))?;
    if extension.version != version {
        return Err(format!(
            "{} v{} is no longer the latest version (latest is v{}). Refresh the marketplace and try again.",
            id, version, extension.version
        ));
    }
    info!(
        "[MarketplaceRepo] Downloading {} v{} from {}",
        id, extension.version, extension.vsix_url
    );
    download_vsix_from_url(&extension.vsix_url, publisher, name, &extension.version).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn fixture_tree() -> GitHubTreeResponse {
        serde_json::from_value(json!({
            "tree": [
                {"path": "extensions/git-history/package.json", "type": "blob"},
                {"path": "extensions/git-history/git-history-1.0.0.vsix", "type": "blob"},
                {"path": "extensions/git-history/git-history-1.1.0.vsix", "type": "blob"},
                {"path": "extensions/git-history/media/icon.svg", "type": "blob"},
                {"path": "extensions/mrc-agent/package.json", "type": "blob"},
                {"path": "extensions/mrc-agent/media/agent.svg", "type": "blob"},
                {"path": "extensions/mrc-agent/media/agent copy.svg", "type": "blob"},
                {"path": "extensions/no-vsix/package.json", "type": "blob"},
                {"path": "extensions/no-vsix/src/index.ts", "type": "blob"}
            ]
        }))
        .unwrap()
    }

    #[test]
    fn parses_vsix_versions() {
        assert_eq!(
            parse_vsix_version("git-history-1.0.0.vsix").unwrap().to_string(),
            "1.0.0"
        );
        assert_eq!(
            parse_vsix_version("db-explorer-2.3.4-beta.1.vsix").unwrap().to_string(),
            "2.3.4-beta.1"
        );
        assert!(parse_vsix_version("notes.vsix").is_none());
    }

    #[test]
    fn only_folders_with_vsix_become_products() {
        let (candidates, _) = collect_tree_entries(&fixture_tree());
        assert_eq!(candidates.len(), 1);
        let git = candidates.iter().find(|c| c.dir == "git-history").unwrap();
        assert_eq!(git.version.to_string(), "1.1.0");
        assert!(git.vsix_path.ends_with("git-history-1.1.0.vsix"));
        assert!(!candidates.iter().any(|c| c.dir == "no-vsix"));
        assert!(!candidates.iter().any(|c| c.dir == "mrc-agent"));
    }

    #[test]
    fn adding_vsix_to_tree_adds_product() {
        let mut tree = fixture_tree();
        tree.tree.push(GitHubTreeEntry {
            path: "extensions/mrc-agent/mrc-agent-1.1.0.vsix".to_string(),
            kind: "blob".to_string(),
        });
        let (candidates, _) = collect_tree_entries(&tree);
        let agent = candidates.iter().find(|c| c.dir == "mrc-agent").unwrap();
        assert_eq!(agent.version.to_string(), "1.1.0");
    }

    #[test]
    fn picks_preferred_icon_without_spaces() {
        let (_, icons) = collect_tree_entries(&fixture_tree());
        let picked = pick_icon_path(&icons["mrc-agent"], "mrc-agent").unwrap();
        assert_eq!(picked, "extensions/mrc-agent/media/agent.svg");
    }

    #[test]
    fn builds_extension_from_manifest() {
        let (candidates, _) = collect_tree_entries(&fixture_tree());
        let candidate = candidates.iter().find(|c| c.dir == "git-history").unwrap();
        let manifest = json!({
            "publisher": "mrcode",
            "name": "git-history",
            "displayName": "Git History",
            "description": "History viewer",
            "categories": ["SCM Providers"],
            "keywords": ["git"],
            "repository": {"url": "https://github.com/MostafaRastegar/mr-code"}
        });
        let extension =
            build_extension("MostafaRastegar/mr-code", "main", candidate, &manifest);
        assert_eq!(extension.publisher, "mrcode");
        assert_eq!(extension.name, "git-history");
        assert_eq!(extension.display_name, "Git History");
        assert_eq!(extension.version, "1.1.0");
        assert_eq!(extension.keywords, vec!["git".to_string()]);
        assert!(extension
            .vsix_url
            .ends_with("/main/extensions/git-history/git-history-1.1.0.vsix"));
        assert!(extension.folder_url.ends_with("/tree/main/extensions/git-history"));
        assert!(extension.icon_url.unwrap().ends_with("/media/icon.svg"));
    }

    #[test]
    fn parses_embedded_github_html_tree_payload() {
        let html = r#"<html><script type="application/json" data-target="react-app.embeddedData">{"payload":{"codeViewTreeRoute":{"tree":{"items":[{"name":"git-history","path":"extensions/git-history","contentType":"directory"},{"name":"README.md","path":"extensions/git-history/README.md","contentType":"file"},{"name":"ignored","path":"x","contentType":"symlink"}]}}}}</script></html>"#;
        let items = parse_embedded_tree_items(html).unwrap();
        assert_eq!(items.len(), 2);
        assert_eq!(items[0].path, "extensions/git-history");
        assert_eq!(items[0].kind, "tree");
        assert_eq!(items[1].path, "extensions/git-history/README.md");
        assert_eq!(items[1].kind, "blob");
    }

    #[test]
    fn compares_installed_versions_for_updates() {
        let (candidates, _) = collect_tree_entries(&fixture_tree());
        let candidate = candidates.iter().find(|c| c.dir == "git-history").unwrap();
        let mut extension = build_extension(
            "MostafaRastegar/mr-code",
            "main",
            candidate,
            &json!({"publisher": "mrcode", "name": "git-history", "displayName": "Git History"}),
        );
        extension.version = "1.1.0".to_string();
        let mut catalog = RepoMarketplaceCatalog {
            repo: "MostafaRastegar/mr-code".to_string(),
            branch: "main".to_string(),
            source_url: "https://github.com/MostafaRastegar/mr-code/tree/main/extensions".to_string(),
            extensions: vec![extension],
            from_cache: false,
            fetched_at: 0,
            warning: None,
        };
        apply_installed_versions(&mut catalog, &[("mrcode.git-history".to_string(), "1.0.0".to_string())]);
        assert_eq!(catalog.extensions[0].installed_version.as_deref(), Some("1.0.0"));
        assert!(catalog.extensions[0].update_available);
        apply_installed_versions(&mut catalog, &[("mrcode.git-history".to_string(), "1.1.0".to_string())]);
        assert!(!catalog.extensions[0].update_available);
        apply_installed_versions(&mut catalog, &[]);
        assert!(!catalog.extensions[0].update_available);
        assert_eq!(catalog.extensions[0].installed_version, None);
    }

}

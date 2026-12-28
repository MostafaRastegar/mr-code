/**
 * VS Code Marketplace Integration
 *
 * Provides access to the official VS Code Extension Marketplace
 * API endpoint: https://marketplace.visualstudio.com/_apis/public/gallery
 */
pub mod repo;

use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::time::Duration;
use tokio::io::AsyncWriteExt;
use tracing::{debug, error, info, warn};

static HTTP_CLIENT: once_cell::sync::Lazy<reqwest::Client> = once_cell::sync::Lazy::new(|| {
    reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(120))
        .build()
        .unwrap_or_else(|_| reqwest::Client::new())
});

const MAX_VSIX_DOWNLOAD_SIZE: usize = 200 * 1024 * 1024;

// Any endpoint added here must be documented in documentation/docs/reference/network-and-data.md
const MARKETPLACE_API_URL: &str =
    "https://marketplace.visualstudio.com/_apis/public/gallery/extensionquery";
const MARKETPLACE_API_VERSION: &str = "3.0-preview.1";
const OPEN_VSX_API_URL: &str = "https://open-vsx.org/api";

fn use_open_vsx() -> bool {
    matches!(
        std::env::var("MRCODE_MARKETPLACE_SOURCE").unwrap_or_default().to_lowercase().as_str(),
        "openvsx" | "open-vsx"
    )
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct MarketplaceExtension {
    pub publisher: String,
    pub name: String,
    pub display_name: String,
    pub version: String,
    pub description: Option<String>,
    pub install_count: i64,
    pub rating: f64,
    pub rating_count: i64,
    pub icon_url: Option<String>,
    pub repository_url: Option<String>,
}

#[derive(Debug, Serialize)]
struct MarketplaceQuery {
    filters: Vec<Filter>,
    flags: i32,
}

#[derive(Debug, Serialize)]
struct Filter {
    criteria: Vec<Criterion>,
    #[serde(rename = "pageNumber")]
    page_number: i32,
    #[serde(rename = "pageSize")]
    page_size: i32,
    #[serde(rename = "sortBy")]
    sort_by: i32,
    #[serde(rename = "sortOrder")]
    sort_order: i32,
}

#[derive(Debug, Serialize)]
struct Criterion {
    #[serde(rename = "filterType")]
    filter_type: i32,
    value: String,
}

#[derive(Debug, Deserialize)]
struct MarketplaceResponse {
    results: Vec<MarketplaceResult>,
}

#[derive(Debug, Deserialize)]
struct MarketplaceResult {
    extensions: Vec<MarketplaceExtensionRaw>,
}

#[derive(Debug, Deserialize)]
struct MarketplaceExtensionRaw {
    publisher: MarketplacePublisher,
    #[serde(rename = "extensionName")]
    extension_name: String,
    #[serde(rename = "displayName")]
    display_name: String,
    #[serde(rename = "shortDescription")]
    short_description: Option<String>,
    versions: Vec<MarketplaceVersion>,
    statistics: Vec<MarketplaceStatistic>,
}

#[derive(Debug, Deserialize)]
struct MarketplacePublisher {
    #[serde(rename = "publisherName")]
    publisher_name: String,
}

#[derive(Debug, Deserialize)]
struct MarketplaceVersion {
    version: String,
    #[serde(rename = "targetPlatform", default)]
    target_platform: Option<String>,
    files: Vec<MarketplaceFile>,
}

fn current_target_platform() -> Option<&'static str> {
    let os = if cfg!(target_os = "windows") {
        "win32"
    } else if cfg!(target_os = "macos") {
        "darwin"
    } else {
        "linux"
    };
    let arch = if cfg!(target_arch = "aarch64") {
        "arm64"
    } else if cfg!(target_arch = "x86_64") {
        "x64"
    } else if cfg!(target_arch = "arm") {
        "armhf"
    } else {
        return None;
    };
    match (os, arch) {
        ("win32", "x64") => Some("win32-x64"),
        ("win32", "arm64") => Some("win32-arm64"),
        ("darwin", "x64") => Some("darwin-x64"),
        ("darwin", "arm64") => Some("darwin-arm64"),
        ("linux", "x64") => Some("linux-x64"),
        ("linux", "arm64") => Some("linux-arm64"),
        ("linux", "armhf") => Some("linux-armhf"),
        _ => None,
    }
}

fn select_download_version<'a>(
    versions: &'a [MarketplaceVersion], requested_version: &str,
) -> Option<&'a MarketplaceVersion> {
    if versions.is_empty() {
        return None;
    }
    let matching: Vec<&MarketplaceVersion> = if requested_version.is_empty() {
        versions.iter().collect()
    } else {
        versions.iter().filter(|version| version.version == requested_version).collect()
    };
    let candidates = if matching.is_empty() { versions.iter().collect() } else { matching };
    if let Some(platform) = current_target_platform() {
        if let Some(version) = candidates
            .iter()
            .find(|version| version.target_platform.as_deref() == Some(platform))
        {
            return Some(*version);
        }
    }
    if let Some(version) = candidates.iter().find(|version| {
        version.target_platform.is_none()
            || version.target_platform.as_deref() == Some("universal")
    }) {
        return Some(*version);
    }
    candidates.first().copied()
}

#[derive(Debug, Deserialize)]
struct MarketplaceFile {
    #[serde(rename = "assetType")]
    asset_type: String,
    source: String,
}

#[derive(Debug, Deserialize)]
struct MarketplaceStatistic {
    #[serde(rename = "statisticName")]
    statistic_name: String,
    value: f64,
}

/// Search the VS Code Marketplace
pub async fn search_marketplace(
    query: String, page: i32, page_size: i32,
) -> Result<Vec<MarketplaceExtension>, String> {
    if use_open_vsx() {
        return search_open_vsx(query, page, page_size).await;
    }

    let marketplace_query = MarketplaceQuery {
        filters: vec![Filter {
            criteria: vec![Criterion {
                filter_type: 10, // SearchText
                value: query,
            }],
            page_number: page,
            page_size,
            sort_by: 4,    // InstallCount
            sort_order: 2, // Descending
        }],
        flags: 0x192, // IncludeVersions | IncludeFiles | IncludeStatistics
    };

    let response = HTTP_CLIENT
        .post(MARKETPLACE_API_URL)
        .header("Accept", format!("application/json;api-version={}", MARKETPLACE_API_VERSION))
        .header("Content-Type", "application/json")
        .json(&marketplace_query)
        .send()
        .await
        .map_err(|e| format!("Failed to query marketplace: {}", e))?;

    if !response.status().is_success() {
        return Err(format!("Marketplace API error: {}", response.status()));
    }

    let marketplace_response: MarketplaceResponse = response
        .json()
        .await
        .map_err(|e| format!("Failed to parse marketplace response: {}", e))?;

    // Parse and convert extensions
    let mut extensions = Vec::new();

    if let Some(result) = marketplace_response.results.first() {
        for ext_raw in &result.extensions {
            if let Some(version) = ext_raw.versions.first() {
                // Get icon URL
                let icon_url = version
                    .files
                    .iter()
                    .find(|f| f.asset_type == "Microsoft.VisualStudio.Services.Icons.Default")
                    .map(|f| f.source.clone());

                // Get repository URL
                let repository_url = version
                    .files
                    .iter()
                    .find(|f| f.asset_type == "Microsoft.VisualStudio.Code.Manifest")
                    .map(|f| f.source.clone());

                // Get statistics
                let install_count = ext_raw
                    .statistics
                    .iter()
                    .find(|s| s.statistic_name == "install")
                    .map(|s| s.value as i64)
                    .unwrap_or(0);

                let rating = ext_raw
                    .statistics
                    .iter()
                    .find(|s| s.statistic_name == "averagerating")
                    .map(|s| s.value)
                    .unwrap_or(0.0);

                let rating_count = ext_raw
                    .statistics
                    .iter()
                    .find(|s| s.statistic_name == "ratingcount")
                    .map(|s| s.value as i64)
                    .unwrap_or(0);

                extensions.push(MarketplaceExtension {
                    publisher: ext_raw.publisher.publisher_name.clone(),
                    name: ext_raw.extension_name.clone(),
                    display_name: ext_raw.display_name.clone(),
                    version: version.version.clone(),
                    description: ext_raw.short_description.clone(),
                    install_count,
                    rating,
                    rating_count,
                    icon_url,
                    repository_url,
                });
            }
        }
    }

    Ok(extensions)
}

/// Get detailed information about a specific extension
pub async fn get_extension_details(
    publisher: String, extension_name: String,
) -> Result<MarketplaceExtension, String> {
    if use_open_vsx() {
        return get_open_vsx_details(publisher, extension_name).await;
    }

    let marketplace_query = MarketplaceQuery {
        filters: vec![Filter {
            criteria: vec![Criterion {
                filter_type: 7, // ExtensionName
                value: format!("{}.{}", publisher, extension_name),
            }],
            page_number: 1,
            page_size: 1,
            sort_by: 0,
            sort_order: 0,
        }],
        flags: 0x192, // IncludeVersions | IncludeFiles | IncludeStatistics
    };

    let response = HTTP_CLIENT
        .post(MARKETPLACE_API_URL)
        .header("Accept", format!("application/json;api-version={}", MARKETPLACE_API_VERSION))
        .header("Content-Type", "application/json")
        .json(&marketplace_query)
        .send()
        .await
        .map_err(|e| format!("Failed to query marketplace: {}", e))?;

    if !response.status().is_success() {
        return Err(format!("Marketplace API error: {}", response.status()));
    }

    let marketplace_response: MarketplaceResponse = response
        .json()
        .await
        .map_err(|e| format!("Failed to parse marketplace response: {}", e))?;

    // Parse extension
    let result = marketplace_response.results.first().ok_or("No results found")?;

    let ext_raw = result.extensions.first().ok_or("Extension not found")?;

    let version = ext_raw.versions.first().ok_or("No versions found")?;

    // Get icon URL
    let icon_url = version
        .files
        .iter()
        .find(|f| f.asset_type == "Microsoft.VisualStudio.Services.Icons.Default")
        .map(|f| f.source.clone());

    // Get repository URL
    let repository_url = version
        .files
        .iter()
        .find(|f| f.asset_type == "Microsoft.VisualStudio.Code.Manifest")
        .map(|f| f.source.clone());

    // Get statistics
    let install_count = ext_raw
        .statistics
        .iter()
        .find(|s| s.statistic_name == "install")
        .map(|s| s.value as i64)
        .unwrap_or(0);

    let rating = ext_raw
        .statistics
        .iter()
        .find(|s| s.statistic_name == "averagerating")
        .map(|s| s.value)
        .unwrap_or(0.0);

    let rating_count = ext_raw
        .statistics
        .iter()
        .find(|s| s.statistic_name == "ratingcount")
        .map(|s| s.value as i64)
        .unwrap_or(0);

    Ok(MarketplaceExtension {
        publisher: ext_raw.publisher.publisher_name.clone(),
        name: ext_raw.extension_name.clone(),
        display_name: ext_raw.display_name.clone(),
        version: version.version.clone(),
        description: ext_raw.short_description.clone(),
        install_count,
        rating,
        rating_count,
        icon_url,
        repository_url,
    })
}

/// Download extension from marketplace
pub async fn download_extension(
    publisher: String, extension_name: String, version: String,
) -> Result<PathBuf, String> {
    if use_open_vsx() {
        return download_open_vsx_extension(publisher, extension_name, version).await;
    }

    let marketplace_query = MarketplaceQuery {
        filters: vec![Filter {
            criteria: vec![Criterion {
                filter_type: 7, // ExtensionName
                value: format!("{}.{}", publisher, extension_name),
            }],
            page_number: 1,
            page_size: 1,
            sort_by: 0,
            sort_order: 0,
        }],
        flags: 0x192, // IncludeVersions | IncludeFiles | IncludeStatistics
    };

    let details_response = HTTP_CLIENT
        .post(MARKETPLACE_API_URL)
        .header("Accept", format!("application/json;api-version={}", MARKETPLACE_API_VERSION))
        .header("Content-Type", "application/json")
        .json(&marketplace_query)
        .send()
        .await
        .map_err(|e| format!("Failed to query marketplace for download URL: {}", e))?;

    let marketplace_response: MarketplaceResponse = details_response
        .json()
        .await
        .map_err(|e| format!("Failed to parse marketplace response: {}", e))?;

    // Prefer the target-platform build matching this host, then a universal build.
    let selected_version = marketplace_response
        .results
        .first()
        .and_then(|result| result.extensions.first())
        .and_then(|ext| select_download_version(&ext.versions, &version))
        .ok_or("Could not find matching extension version in marketplace response")?;
    let selected_version_string = selected_version.version.clone();
    let download_url = selected_version
        .files
        .iter()
        .find(|f| f.asset_type == "Microsoft.VisualStudio.Services.VSIXPackage")
        .map(|f| f.source.clone())
        .ok_or("Could not find VSIX download URL in marketplace response")?;

    info!(
        "[Marketplace] Downloading {} v{} (targetPlatform={:?}) from: {}",
        format!("{}.{}", publisher, extension_name),
        selected_version_string,
        selected_version.target_platform,
        download_url
    );
    download_vsix_from_url(&download_url, &publisher, &extension_name, &selected_version_string)
        .await
}

async fn download_vsix_from_url(
    download_url: &str, publisher: &str, extension_name: &str, version: &str,
) -> Result<PathBuf, String> {
    let response = HTTP_CLIENT
        .get(download_url)
        .header("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) VSCode/1.80.0")
        .header("Accept", "*/*")
        .send()
        .await
        .map_err(|e| format!("Failed to download extension: {}", e))?;

    debug!("[Marketplace] Response status: {}", response.status());

    if !response.status().is_success() {
        return Err(format!("Download failed with status: {}", response.status()));
    }

    if let Some(content_type) = response.headers().get("content-type") {
        let ct = content_type.to_str().unwrap_or("");
        if !ct.contains("application/octet-stream")
            && !ct.contains("application/zip")
            && !ct.contains("binary/octet-stream")
        {
            warn!("[Marketplace] Warning: Unexpected content-type: {}", ct);
        }
    }

    let file_name = format!(
        "mrcode-{}-{}-{}-{}.vsix",
        publisher,
        extension_name,
        version,
        uuid::Uuid::new_v4()
    );
    let vsix_path = std::env::temp_dir().join(file_name);

    let download_result = async {
        let mut file = tokio::fs::File::create(&vsix_path)
            .await
            .map_err(|e| format!("Failed to create temporary VSIX file: {}", e))?;
        let mut response = response;
        let mut total = 0usize;
        let mut header: Vec<u8> = Vec::with_capacity(16);

        while let Some(chunk) =
            response.chunk().await.map_err(|e| format!("Failed to read response chunk: {}", e))?
        {
            if header.len() < 16 {
                let remaining = 16 - header.len();
                header.extend_from_slice(&chunk[..chunk.len().min(remaining)]);
            }
            total += chunk.len();
            if total > MAX_VSIX_DOWNLOAD_SIZE {
                return Err(format!(
                    "Extension package exceeds maximum allowed size ({} bytes)",
                    MAX_VSIX_DOWNLOAD_SIZE
                ));
            }
            file.write_all(&chunk)
                .await
                .map_err(|e| format!("Failed to write .vsix file: {}", e))?;
        }

        file.flush().await.map_err(|e| format!("Failed to flush .vsix file: {}", e))?;

        info!("[Marketplace] Downloaded {} bytes", total);

        if total < 1024 {
            return Err(format!(
                "Downloaded file is too small ({} bytes), likely invalid",
                total
            ));
        }

        if header.len() >= 4 && (&header[0..2] != b"PK") {
            let preview = String::from_utf8_lossy(&header[..header.len().min(200)]).to_string();
            error!("[Marketplace] ERROR: File is not a ZIP. First bytes: {:?}", &header);
            error!("[Marketplace] Preview: {}", preview);
            return Err("Downloaded file is not a valid ZIP archive (invalid magic number). This usually means the marketplace API returned an error page instead of the extension file.".to_string());
        }

        let vsix_path_clone = vsix_path.clone();
        tokio::task::spawn_blocking(move || {
            let f = std::fs::File::open(&vsix_path_clone)
                .map_err(|e| format!("Failed to open downloaded file for validation: {}", e))?;
            zip::ZipArchive::new(f)
                .map_err(|e| format!("Downloaded file is not a valid VSIX archive: {}", e))?;
            Ok::<_, String>(())
        })
        .await
        .map_err(|e| format!("Task join error: {}", e))??;

        Ok::<_, String>(())
    }
    .await;

    if let Err(err) = download_result {
        let _ = tokio::fs::remove_file(&vsix_path).await;
        return Err(err);
    }

    Ok(vsix_path)
}

fn open_vsx_extension_from_json(ext: &serde_json::Value) -> Option<MarketplaceExtension> {
    let publisher = ext.get("namespace").and_then(|v| v.as_str())?.to_string();
    let name = ext.get("name").and_then(|v| v.as_str())?.to_string();
    let version = ext.get("version").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let display_name = ext
        .get("displayName")
        .and_then(|v| v.as_str())
        .unwrap_or(&name)
        .to_string();
    let description = ext.get("description").and_then(|v| v.as_str()).map(String::from);
    let install_count = ext
        .get("downloadCount")
        .and_then(|v| v.as_i64())
        .or_else(|| ext.get("downloadCount").and_then(|v| v.as_u64()).map(|v| v as i64))
        .unwrap_or(0);
    let rating = ext.get("averageRating").and_then(|v| v.as_f64()).unwrap_or(0.0);
    let rating_count = ext
        .get("reviewCount")
        .and_then(|v| v.as_i64())
        .or_else(|| ext.get("reviewCount").and_then(|v| v.as_u64()).map(|v| v as i64))
        .unwrap_or(0);
    let icon_url = ext
        .get("files")
        .and_then(|files| files.get("icon"))
        .and_then(|v| v.as_str())
        .map(String::from);
    let repository_url = ext.get("repository").and_then(|repository| {
        repository
            .as_str()
            .map(String::from)
            .or_else(|| repository.get("url").and_then(|v| v.as_str()).map(String::from))
    });

    Some(MarketplaceExtension {
        publisher,
        name,
        display_name,
        version,
        description,
        install_count,
        rating,
        rating_count,
        icon_url,
        repository_url,
    })
}

async fn search_open_vsx(
    query: String, page: i32, page_size: i32,
) -> Result<Vec<MarketplaceExtension>, String> {
    let size = page_size.max(1);
    let offset = ((page.max(1) - 1) * size) as usize;
    let response = HTTP_CLIENT
        .get(format!("{}/-/search", OPEN_VSX_API_URL))
        .query(&[
            ("query", query.as_str()),
            ("size", &size.to_string()),
            ("offset", &offset.to_string()),
            ("sortBy", "downloadCount"),
            ("sortOrder", "desc"),
        ])
        .send()
        .await
        .map_err(|e| format!("Failed to query Open VSX: {}", e))?;

    if !response.status().is_success() {
        return Err(format!("Open VSX API error: {}", response.status()));
    }

    let json: serde_json::Value =
        response.json().await.map_err(|e| format!("Failed to parse Open VSX response: {}", e))?;
    let extensions = json
        .get("extensions")
        .and_then(|value| value.as_array())
        .cloned()
        .unwrap_or_default();

    Ok(extensions.iter().filter_map(open_vsx_extension_from_json).collect())
}

async fn get_open_vsx_details(
    publisher: String, extension_name: String,
) -> Result<MarketplaceExtension, String> {
    let response = HTTP_CLIENT
        .get(format!("{}/{}/{}", OPEN_VSX_API_URL, publisher, extension_name))
        .send()
        .await
        .map_err(|e| format!("Failed to query Open VSX: {}", e))?;

    if !response.status().is_success() {
        return Err(format!("Open VSX API error: {}", response.status()));
    }

    let json: serde_json::Value =
        response.json().await.map_err(|e| format!("Failed to parse Open VSX response: {}", e))?;
    open_vsx_extension_from_json(&json).ok_or_else(|| "Extension not found on Open VSX".to_string())
}

async fn download_open_vsx_extension(
    publisher: String, extension_name: String, version: String,
) -> Result<PathBuf, String> {
    let download_url = format!(
        "{}/{}/{}/{}/file/{}.{}-{}.vsix",
        OPEN_VSX_API_URL, publisher, extension_name, version, publisher, extension_name, version
    );
    info!("[Marketplace] Downloading from Open VSX: {}", download_url);
    download_vsix_from_url(&download_url, &publisher, &extension_name, &version).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_open_vsx_extension() {
        let json = serde_json::json!({
            "namespace": "pub",
            "name": "ext",
            "displayName": "Ext",
            "version": "1.2.3",
            "description": "desc",
            "downloadCount": 42,
            "averageRating": 4.5,
            "reviewCount": 7,
            "files": {"icon": "https://example.com/icon.png"},
            "repository": {"url": "https://example.com/repo"}
        });
        let ext = open_vsx_extension_from_json(&json).unwrap();
        assert_eq!(ext.publisher, "pub");
        assert_eq!(ext.name, "ext");
        assert_eq!(ext.version, "1.2.3");
        assert_eq!(ext.install_count, 42);
        assert_eq!(ext.rating, 4.5);
        assert_eq!(ext.icon_url.as_deref(), Some("https://example.com/icon.png"));
        assert_eq!(ext.repository_url.as_deref(), Some("https://example.com/repo"));
    }

    #[test]
    fn selects_platform_specific_version_then_universal() {
        let version = |name: &str, platform: Option<&str>| MarketplaceVersion {
            version: name.to_string(),
            target_platform: platform.map(|value| value.to_string()),
            files: Vec::new(),
        };
        let versions = vec![
            version("1.0.0", None),
            version("1.0.0", Some("win32-x64")),
            version("1.0.0", Some(current_target_platform().unwrap_or("linux-x64"))),
        ];
        let selected = select_download_version(&versions, "1.0.0").unwrap();
        assert_eq!(selected.target_platform.as_deref(), current_target_platform());
        let universal_only = vec![version("1.0.0", None)];
        assert_eq!(
            select_download_version(&universal_only, "1.0.0")
                .unwrap()
                .target_platform,
            None
        );
    }
}

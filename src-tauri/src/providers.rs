use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct DetectedProvider {
    pub name: String,
    pub path: PathBuf,
    pub note: Option<String>,
}

#[derive(Debug, Deserialize)]
struct DropboxAccount {
    path: PathBuf,
}

#[derive(Debug, Deserialize, Default)]
struct DropboxInfo {
    personal: Option<DropboxAccount>,
    business: Option<DropboxAccount>,
}

fn detect_icloud(home: &Path) -> Option<DetectedProvider> {
    let path = home.join("Library/Mobile Documents/com~apple~CloudDocs");
    path.is_dir().then(|| DetectedProvider {
        name: "iCloud Drive".to_string(),
        path,
        note: None,
    })
}

fn dropbox_info_path(home: &Path) -> Option<DetectedProvider> {
    let info_path = home.join(".dropbox/info.json");
    let data = fs::read_to_string(info_path).ok()?;
    let info: DropboxInfo = serde_json::from_str(&data).ok()?;
    let account = info.personal.or(info.business)?;
    account.path.is_dir().then(|| DetectedProvider {
        name: "Dropbox".to_string(),
        path: account.path,
        note: None,
    })
}

fn detect_dropbox(home: &Path) -> Option<DetectedProvider> {
    let plain = home.join("Dropbox");
    if plain.is_dir() {
        return Some(DetectedProvider {
            name: "Dropbox".to_string(),
            path: plain,
            note: None,
        });
    }

    if let Some(provider) = dropbox_info_path(home) {
        return Some(provider);
    }

    let cloud_storage = home.join("Library/CloudStorage/Dropbox");
    cloud_storage.is_dir().then(|| DetectedProvider {
        name: "Dropbox".to_string(),
        path: cloud_storage,
        note: None,
    })
}

/// Scans `Library/CloudStorage/` for the first entry whose name starts with `prefix`
/// (e.g. `GoogleDrive-` or `OneDrive-`), returning it as a provider with everything
/// after the prefix as the note (the account email/name macOS embeds in the folder name).
fn detect_cloud_storage_prefixed(
    home: &Path,
    prefix: &str,
    name: &str,
) -> Option<DetectedProvider> {
    let cloud_storage = home.join("Library/CloudStorage");
    let mut entries: Vec<_> = fs::read_dir(&cloud_storage)
        .ok()?
        .filter_map(|e| e.ok())
        .filter(|e| e.path().is_dir())
        .filter_map(|e| {
            let filename = e.file_name().to_string_lossy().to_string();
            filename
                .strip_prefix(prefix)
                .map(|suffix| (filename.clone(), suffix.to_string(), e.path()))
        })
        .collect();
    entries.sort_by(|a, b| a.0.cmp(&b.0));

    entries
        .into_iter()
        .next()
        .map(|(_, suffix, path)| DetectedProvider {
            name: name.to_string(),
            path,
            note: Some(suffix),
        })
}

fn detect_google_drive(home: &Path) -> Option<DetectedProvider> {
    detect_cloud_storage_prefixed(home, "GoogleDrive-", "Google Drive")
}

fn detect_onedrive(home: &Path) -> Option<DetectedProvider> {
    if let Some(provider) = detect_cloud_storage_prefixed(home, "OneDrive-", "OneDrive") {
        return Some(provider);
    }

    let legacy = home.join("OneDrive");
    legacy.is_dir().then(|| DetectedProvider {
        name: "OneDrive".to_string(),
        path: legacy,
        note: None,
    })
}

/// Testable core — takes an explicit home directory so tests can point it at a
/// tempdir instead of touching the real filesystem. Returns providers in preference
/// order (iCloud Drive, Dropbox, Google Drive, OneDrive); undetected providers are
/// simply omitted rather than included with some "unavailable" flag.
pub fn detect_providers_at(home: &Path) -> Vec<DetectedProvider> {
    [
        detect_icloud(home),
        detect_dropbox(home),
        detect_google_drive(home),
        detect_onedrive(home),
    ]
    .into_iter()
    .flatten()
    .collect()
}

#[tauri::command]
pub fn detect_providers() -> Result<Vec<DetectedProvider>, String> {
    let home = dirs::home_dir().ok_or("cannot resolve home directory")?;
    Ok(detect_providers_at(&home))
}

/// Creates (or reuses) a `ForwardScribe` subdirectory inside a detected provider's
/// folder, so the vault lives in its own namespaced directory rather than dropping
/// vault.enc loose at the provider's root. `set_vault_dir` requires its target to
/// already exist, so this must run before it whenever the user picks a provider
/// instead of using the raw folder picker.
pub fn create_provider_subdir_at(provider_path: &Path) -> Result<PathBuf, String> {
    let target = provider_path.join("ForwardScribe");
    fs::create_dir_all(&target).map_err(|e| e.to_string())?;
    Ok(target)
}

#[tauri::command]
pub fn create_provider_subdir(provider_path: PathBuf) -> Result<PathBuf, String> {
    create_provider_subdir_at(&provider_path)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    fn mkdirp(base: &Path, rel: &str) -> PathBuf {
        let full = base.join(rel);
        fs::create_dir_all(&full).unwrap();
        full
    }

    #[test]
    fn no_providers_detected_on_empty_home() {
        let home = tempdir().unwrap();
        assert_eq!(detect_providers_at(home.path()), Vec::new());
    }

    #[test]
    fn detects_icloud_drive() {
        let home = tempdir().unwrap();
        let path = mkdirp(home.path(), "Library/Mobile Documents/com~apple~CloudDocs");

        let providers = detect_providers_at(home.path());

        assert_eq!(providers.len(), 1);
        assert_eq!(providers[0].name, "iCloud Drive");
        assert_eq!(providers[0].path, path);
        assert_eq!(providers[0].note, None);
    }

    #[test]
    fn detects_dropbox_via_plain_folder() {
        let home = tempdir().unwrap();
        let path = mkdirp(home.path(), "Dropbox");

        let providers = detect_providers_at(home.path());

        assert_eq!(providers.len(), 1);
        assert_eq!(providers[0].name, "Dropbox");
        assert_eq!(providers[0].path, path);
    }

    #[test]
    fn detects_dropbox_via_info_json_prefers_personal() {
        let home = tempdir().unwrap();
        let personal_path = mkdirp(home.path(), "SomewhereElse/Dropbox");
        let business_path = mkdirp(home.path(), "SomewhereElse/Dropbox (Business)");
        let dropbox_conf = mkdirp(home.path(), ".dropbox");
        fs::write(
            dropbox_conf.join("info.json"),
            format!(
                r#"{{"personal": {{"path": {:?}}}, "business": {{"path": {:?}}}}}"#,
                personal_path.to_string_lossy(),
                business_path.to_string_lossy()
            ),
        )
        .unwrap();

        let providers = detect_providers_at(home.path());

        assert_eq!(providers.len(), 1);
        assert_eq!(providers[0].path, personal_path);
    }

    #[test]
    fn detects_dropbox_via_info_json_business_when_no_personal() {
        let home = tempdir().unwrap();
        let business_path = mkdirp(home.path(), "SomewhereElse/Dropbox (Business)");
        let dropbox_conf = mkdirp(home.path(), ".dropbox");
        fs::write(
            dropbox_conf.join("info.json"),
            format!(
                r#"{{"business": {{"path": {:?}}}}}"#,
                business_path.to_string_lossy()
            ),
        )
        .unwrap();

        let providers = detect_providers_at(home.path());

        assert_eq!(providers.len(), 1);
        assert_eq!(providers[0].path, business_path);
    }

    #[test]
    fn detects_dropbox_via_cloud_storage_when_others_absent() {
        let home = tempdir().unwrap();
        let path = mkdirp(home.path(), "Library/CloudStorage/Dropbox");

        let providers = detect_providers_at(home.path());

        assert_eq!(providers.len(), 1);
        assert_eq!(providers[0].path, path);
    }

    #[test]
    fn detects_google_drive_with_email_note() {
        let home = tempdir().unwrap();
        let path = mkdirp(
            home.path(),
            "Library/CloudStorage/GoogleDrive-alice@example.com",
        );

        let providers = detect_providers_at(home.path());

        assert_eq!(providers.len(), 1);
        assert_eq!(providers[0].name, "Google Drive");
        assert_eq!(providers[0].path, path);
        assert_eq!(providers[0].note, Some("alice@example.com".to_string()));
    }

    #[test]
    fn detects_onedrive_modern_with_account_note() {
        let home = tempdir().unwrap();
        let path = mkdirp(home.path(), "Library/CloudStorage/OneDrive-Acme Corp");

        let providers = detect_providers_at(home.path());

        assert_eq!(providers.len(), 1);
        assert_eq!(providers[0].name, "OneDrive");
        assert_eq!(providers[0].path, path);
        assert_eq!(providers[0].note, Some("Acme Corp".to_string()));
    }

    #[test]
    fn detects_onedrive_legacy_folder_when_no_cloud_storage_entry() {
        let home = tempdir().unwrap();
        let path = mkdirp(home.path(), "OneDrive");

        let providers = detect_providers_at(home.path());

        assert_eq!(providers.len(), 1);
        assert_eq!(providers[0].name, "OneDrive");
        assert_eq!(providers[0].path, path);
        assert_eq!(providers[0].note, None);
    }

    #[test]
    fn preference_order_with_all_providers_present() {
        let home = tempdir().unwrap();
        mkdirp(home.path(), "Library/Mobile Documents/com~apple~CloudDocs");
        mkdirp(home.path(), "Dropbox");
        mkdirp(
            home.path(),
            "Library/CloudStorage/GoogleDrive-alice@example.com",
        );
        mkdirp(home.path(), "Library/CloudStorage/OneDrive-Acme Corp");

        let names: Vec<_> = detect_providers_at(home.path())
            .into_iter()
            .map(|p| p.name)
            .collect();

        assert_eq!(
            names,
            vec!["iCloud Drive", "Dropbox", "Google Drive", "OneDrive"]
        );
    }

    #[test]
    fn undetected_providers_are_omitted_not_flagged_unavailable() {
        let home = tempdir().unwrap();
        mkdirp(home.path(), "Dropbox");

        let providers = detect_providers_at(home.path());

        assert_eq!(providers.len(), 1);
        assert_eq!(providers[0].name, "Dropbox");
    }

    #[test]
    fn create_provider_subdir_creates_forwardscribe_folder() {
        let provider = tempdir().unwrap();

        let result = create_provider_subdir_at(provider.path()).unwrap();

        assert_eq!(result, provider.path().join("ForwardScribe"));
        assert!(result.is_dir());
    }

    #[test]
    fn create_provider_subdir_is_idempotent() {
        let provider = tempdir().unwrap();

        create_provider_subdir_at(provider.path()).unwrap();
        let result = create_provider_subdir_at(provider.path()).unwrap();

        assert!(result.is_dir());
    }
}

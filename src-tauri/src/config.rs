use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

#[derive(Debug, Default, Serialize, Deserialize)]
struct Settings {
    vault_dir: Option<PathBuf>,
    #[serde(default)]
    provider_name: Option<String>,
    #[serde(default)]
    provider_tip_shown: bool,
    /// Whether the vault in each folder was encrypted when this machine last had it open, to
    /// notice a vault that was swapped for one that isn't.
    #[serde(default)]
    vault_encrypted: BTreeMap<PathBuf, bool>,
}

fn settings_file_path(config_dir: &Path) -> PathBuf {
    config_dir.join("settings.json")
}

fn read_settings_at(config_dir: &Path) -> Result<Settings, String> {
    let path = settings_file_path(config_dir);
    if !path.exists() {
        return Ok(Settings::default());
    }
    let data = std::fs::read_to_string(&path).map_err(|e| e.to_string())?;
    serde_json::from_str(&data).map_err(|e| e.to_string())
}

fn write_settings_at(config_dir: &Path, settings: &Settings) -> Result<(), String> {
    std::fs::create_dir_all(config_dir).map_err(|e| e.to_string())?;
    let path = settings_file_path(config_dir);
    let data = serde_json::to_string_pretty(settings).map_err(|e| e.to_string())?;
    std::fs::write(&path, data).map_err(|e| e.to_string())
}

pub fn get_vault_dir_at(config_dir: &Path) -> Result<Option<PathBuf>, String> {
    Ok(read_settings_at(config_dir)?.vault_dir)
}

pub fn set_vault_dir_at(config_dir: &Path, vault_dir: PathBuf) -> Result<(), String> {
    if !vault_dir.is_dir() {
        return Err(format!(
            "{} does not exist or is not a directory",
            vault_dir.display()
        ));
    }

    // Validate writability up front so a bad choice fails at picker time, not at first save.
    let probe = vault_dir.join(".forwardscribe-write-test");
    std::fs::write(&probe, b"").map_err(|e| format!("Directory is not writable: {e}"))?;
    std::fs::remove_file(&probe).map_err(|e| e.to_string())?;

    let mut settings = read_settings_at(config_dir)?;
    settings.vault_dir = Some(vault_dir);
    write_settings_at(config_dir, &settings)
}

pub fn get_provider_name_at(config_dir: &Path) -> Result<Option<String>, String> {
    Ok(read_settings_at(config_dir)?.provider_name)
}

pub fn set_provider_name_at(
    config_dir: &Path,
    provider_name: Option<String>,
) -> Result<(), String> {
    let mut settings = read_settings_at(config_dir)?;
    settings.provider_name = provider_name;
    write_settings_at(config_dir, &settings)
}

pub fn get_provider_tip_shown_at(config_dir: &Path) -> Result<bool, String> {
    Ok(read_settings_at(config_dir)?.provider_tip_shown)
}

pub fn set_provider_tip_shown_at(config_dir: &Path, shown: bool) -> Result<(), String> {
    let mut settings = read_settings_at(config_dir)?;
    settings.provider_tip_shown = shown;
    write_settings_at(config_dir, &settings)
}

/// `None` if the configured vault hasn't been opened on this machine yet.
pub fn get_vault_encrypted_at(config_dir: &Path) -> Result<Option<bool>, String> {
    let settings = read_settings_at(config_dir)?;
    Ok(settings
        .vault_dir
        .and_then(|dir| settings.vault_encrypted.get(&dir).copied()))
}

/// Only writes when the answer changed, because it's called after every save.
pub fn set_vault_encrypted_at(config_dir: &Path, encrypted: bool) -> Result<(), String> {
    let mut settings = read_settings_at(config_dir)?;
    let Some(dir) = settings.vault_dir.clone() else {
        return Ok(());
    };
    if settings.vault_encrypted.insert(dir, encrypted) == Some(encrypted) {
        return Ok(());
    }
    write_settings_at(config_dir, &settings)
}

fn app_config_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_config_dir().map_err(|e| e.to_string())
}

/// Resolves the configured vault directory for commands that require one to already
/// be set, erroring with a message safe to surface to the frontend.
pub fn resolved_vault_dir(app: &AppHandle) -> Result<PathBuf, String> {
    get_vault_dir_at(&app_config_dir(app)?)?
        .ok_or_else(|| "No vault directory configured".to_string())
}

#[tauri::command]
pub fn get_vault_dir(app: AppHandle) -> Result<Option<PathBuf>, String> {
    get_vault_dir_at(&app_config_dir(&app)?)
}

#[tauri::command]
pub fn set_vault_dir(app: AppHandle, path: PathBuf) -> Result<(), String> {
    set_vault_dir_at(&app_config_dir(&app)?, path)
}

#[tauri::command]
pub fn get_provider_name(app: AppHandle) -> Result<Option<String>, String> {
    get_provider_name_at(&app_config_dir(&app)?)
}

#[tauri::command]
pub fn set_provider_name(app: AppHandle, provider_name: Option<String>) -> Result<(), String> {
    set_provider_name_at(&app_config_dir(&app)?, provider_name)
}

#[tauri::command]
pub fn get_provider_tip_shown(app: AppHandle) -> Result<bool, String> {
    get_provider_tip_shown_at(&app_config_dir(&app)?)
}

#[tauri::command]
pub fn set_provider_tip_shown(app: AppHandle, shown: bool) -> Result<(), String> {
    set_provider_tip_shown_at(&app_config_dir(&app)?, shown)
}

#[tauri::command]
pub fn get_vault_encrypted(app: AppHandle) -> Result<Option<bool>, String> {
    get_vault_encrypted_at(&app_config_dir(&app)?)
}

#[tauri::command]
pub fn set_vault_encrypted(app: AppHandle, encrypted: bool) -> Result<(), String> {
    set_vault_encrypted_at(&app_config_dir(&app)?, encrypted)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn get_on_empty_config_returns_none() {
        let config_dir = tempdir().unwrap();
        assert_eq!(get_vault_dir_at(config_dir.path()).unwrap(), None);
    }

    #[test]
    fn set_then_get_round_trips() {
        let config_dir = tempdir().unwrap();
        let vault_dir = tempdir().unwrap();

        set_vault_dir_at(config_dir.path(), vault_dir.path().to_path_buf()).unwrap();

        assert_eq!(
            get_vault_dir_at(config_dir.path()).unwrap(),
            Some(vault_dir.path().to_path_buf())
        );
    }

    #[test]
    fn set_vault_dir_creates_config_dir_if_missing() {
        let base = tempdir().unwrap();
        let config_dir = base.path().join("nested/config/dir");
        let vault_dir = tempdir().unwrap();

        set_vault_dir_at(&config_dir, vault_dir.path().to_path_buf()).unwrap();

        assert!(settings_file_path(&config_dir).exists());
    }

    #[test]
    fn set_vault_dir_rejects_nonexistent_directory() {
        let config_dir = tempdir().unwrap();
        let bogus = config_dir.path().join("does-not-exist");

        let result = set_vault_dir_at(config_dir.path(), bogus);

        assert!(result.is_err());
    }

    #[test]
    fn provider_name_set_then_get_round_trips() {
        let config_dir = tempdir().unwrap();

        set_provider_name_at(config_dir.path(), Some("iCloud Drive".to_string())).unwrap();

        assert_eq!(
            get_provider_name_at(config_dir.path()).unwrap(),
            Some("iCloud Drive".to_string())
        );
    }

    #[test]
    fn provider_name_defaults_to_none_on_empty_config() {
        let config_dir = tempdir().unwrap();
        assert_eq!(get_provider_name_at(config_dir.path()).unwrap(), None);
    }

    #[test]
    fn old_settings_file_without_provider_name_still_loads() {
        let config_dir = tempdir().unwrap();
        let vault_dir = tempdir().unwrap();
        std::fs::create_dir_all(config_dir.path()).unwrap();
        std::fs::write(
            settings_file_path(config_dir.path()),
            format!(
                r#"{{"vault_dir": {:?}}}"#,
                vault_dir.path().to_string_lossy()
            ),
        )
        .unwrap();

        assert_eq!(
            get_vault_dir_at(config_dir.path()).unwrap(),
            Some(vault_dir.path().to_path_buf())
        );
        assert_eq!(get_provider_name_at(config_dir.path()).unwrap(), None);
        assert!(!get_provider_tip_shown_at(config_dir.path()).unwrap());
        assert_eq!(get_vault_encrypted_at(config_dir.path()).unwrap(), None);
    }

    #[test]
    fn remembers_whether_each_folders_vault_was_encrypted() {
        let config_dir = tempdir().unwrap();
        let (mine, theirs) = (tempdir().unwrap(), tempdir().unwrap());
        let config = config_dir.path();
        set_vault_encrypted_at(config, true).unwrap();
        assert_eq!(get_vault_encrypted_at(config).unwrap(), None);

        set_vault_dir_at(config, mine.path().to_path_buf()).unwrap();
        set_vault_encrypted_at(config, true).unwrap();
        set_vault_dir_at(config, theirs.path().to_path_buf()).unwrap();
        assert_eq!(get_vault_encrypted_at(config).unwrap(), None);
        set_vault_encrypted_at(config, false).unwrap();
        assert_eq!(get_vault_encrypted_at(config).unwrap(), Some(false));

        set_vault_dir_at(config, mine.path().to_path_buf()).unwrap();
        assert_eq!(get_vault_encrypted_at(config).unwrap(), Some(true));
    }

    #[test]
    fn provider_tip_shown_defaults_to_false_then_round_trips() {
        let config_dir = tempdir().unwrap();
        assert!(!get_provider_tip_shown_at(config_dir.path()).unwrap());

        set_provider_tip_shown_at(config_dir.path(), true).unwrap();

        assert!(get_provider_tip_shown_at(config_dir.path()).unwrap());
    }
}

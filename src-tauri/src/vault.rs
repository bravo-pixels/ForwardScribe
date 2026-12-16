use crate::config;
use serde::Serialize;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::AppHandle;

const VAULT_FILENAME: &str = "vault.enc";

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct ConflictFile {
    pub filename: String,
    pub mtime: u64,
    pub size: u64,
}

fn vault_path(vault_dir: &Path) -> PathBuf {
    vault_dir.join(VAULT_FILENAME)
}

fn mtime_unix_secs(metadata: &fs::Metadata) -> Result<u64, String> {
    metadata
        .modified()
        .map_err(|e| e.to_string())?
        .duration_since(UNIX_EPOCH)
        .map_err(|e| e.to_string())
        .map(|d| d.as_secs())
}

/// Different sync providers name their conflict files differently — Syncthing's
/// `vault.sync-conflict-*.enc`, iCloud's `vault 2.enc` / `vault (X's conflicted
/// copy).enc`, Dropbox's `vault (dropbox conflicted copy ...).enc`, OneDrive's
/// `vault-Machine A.enc`. Rather than enumerate each provider's format, treat any
/// file starting with `vault` that isn't exactly the canonical `vault.enc` as a
/// potential conflict.
fn is_conflict_filename(name: &str) -> bool {
    name.starts_with("vault") && name != VAULT_FILENAME
}

/// Moves `src` into `rejected_dir` with a `.rejected-<unix-secs>` suffix. Never deletes —
/// Syncthing may resurrect a deletion from another peer, so losing versions must always be
/// recoverable on disk.
fn move_to_rejected(src: &Path, rejected_dir: &Path, original_name: &str) -> Result<(), String> {
    fs::rename(src, rejected_path(rejected_dir, original_name)?).map_err(|e| e.to_string())
}

fn rejected_path(rejected_dir: &Path, original_name: &str) -> Result<PathBuf, String> {
    let timestamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|e| e.to_string())?
        .as_secs();
    Ok(rejected_dir.join(format!("{original_name}.rejected-{timestamp}")))
}

pub fn read_vault_at(vault_dir: &Path) -> Result<Option<Vec<u8>>, String> {
    match fs::read(vault_path(vault_dir)) {
        Ok(bytes) => Ok(Some(bytes)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

pub fn write_vault_at(vault_dir: &Path, bytes: &[u8]) -> Result<(), String> {
    fs::create_dir_all(vault_dir).map_err(|e| e.to_string())?;
    let final_path = vault_path(vault_dir);
    let tmp_path = vault_dir.join(format!(".{VAULT_FILENAME}.tmp"));

    {
        let mut tmp_file = fs::File::create(&tmp_path).map_err(|e| e.to_string())?;
        tmp_file.write_all(bytes).map_err(|e| e.to_string())?;
        tmp_file.sync_all().map_err(|e| e.to_string())?;
    }

    fs::rename(&tmp_path, &final_path).map_err(|e| e.to_string())
}

pub fn ensure_rejected_dir_at(vault_dir: &Path) -> Result<PathBuf, String> {
    let rejected_dir = vault_dir.join("rejected");
    fs::create_dir_all(&rejected_dir).map_err(|e| e.to_string())?;
    Ok(rejected_dir)
}

/// Opens `rejected/` in Finder so the user can manage it themselves. Uses macOS's own `open`
/// rather than a plugin, and the path only ever comes from the configured vault directory.
pub fn open_rejected_folder_at(vault_dir: &Path) -> Result<(), String> {
    let status = Command::new("/usr/bin/open")
        .arg(ensure_rejected_dir_at(vault_dir)?)
        .status()
        .map_err(|e| e.to_string())?;
    if status.success() {
        Ok(())
    } else {
        Err(format!("Couldn't open the rejected folder ({status})"))
    }
}

/// Keeps a copy of the current `vault.enc` in `rejected/` before something replaces its whole
/// contents, such as restoring a backup. Copies rather than moves, so that if the replacement
/// never lands the vault is still in place.
pub fn archive_vault_at(vault_dir: &Path) -> Result<(), String> {
    let final_path = vault_path(vault_dir);
    if !final_path.is_file() {
        return Ok(());
    }
    let rejected_dir = ensure_rejected_dir_at(vault_dir)?;
    fs::copy(&final_path, rejected_path(&rejected_dir, VAULT_FILENAME)?)
        .map(|_| ())
        .map_err(|e| e.to_string())
}

pub fn vault_mtime_at(vault_dir: &Path) -> Result<Option<u64>, String> {
    match fs::metadata(vault_path(vault_dir)) {
        Ok(meta) => Ok(Some(mtime_unix_secs(&meta)?)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

pub fn list_conflicts_at(vault_dir: &Path) -> Result<Vec<ConflictFile>, String> {
    let entries = match fs::read_dir(vault_dir) {
        Ok(entries) => entries,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(e.to_string()),
    };

    let mut conflicts = Vec::new();
    for entry in entries {
        let entry = entry.map_err(|e| e.to_string())?;
        let name = entry.file_name().to_string_lossy().to_string();
        if !is_conflict_filename(&name) {
            continue;
        }
        let metadata = entry.metadata().map_err(|e| e.to_string())?;
        if !metadata.is_file() {
            continue;
        }
        conflicts.push(ConflictFile {
            filename: name,
            mtime: mtime_unix_secs(&metadata)?,
            size: metadata.len(),
        });
    }

    Ok(conflicts)
}

/// Promotes `keep` (a filename inside `vault_dir`, typically a conflict file left by the
/// sync provider, but the current `vault.enc` is also a valid choice) to be the canonical
/// `vault.enc`.
/// The previous canonical file, if any, and every name in `reject` are moved into `rejected/`
/// rather than deleted or overwritten, for the same "never delete" reason as `move_to_rejected`.
pub fn resolve_conflict_at(vault_dir: &Path, keep: &str, reject: &[String]) -> Result<(), String> {
    let rejected_dir = vault_dir.join("rejected");
    fs::create_dir_all(&rejected_dir).map_err(|e| e.to_string())?;

    let keep_path = vault_dir.join(keep);
    if !keep_path.is_file() {
        return Err(format!("Conflict file '{keep}' not found"));
    }

    let final_path = vault_path(vault_dir);
    if keep_path != final_path {
        if final_path.is_file() {
            move_to_rejected(&final_path, &rejected_dir, VAULT_FILENAME)?;
        }
        fs::rename(&keep_path, &final_path).map_err(|e| e.to_string())?;
    }

    for reject_name in reject {
        let reject_path = vault_dir.join(reject_name);
        if reject_path.is_file() {
            move_to_rejected(&reject_path, &rejected_dir, reject_name)?;
        }
    }

    Ok(())
}

// Returns raw bytes via `tauri::ipc::Response` rather than a JSON array of numbers, so
// the frontend receives an ArrayBuffer directly instead of paying to parse a
// potentially-large JSON array (see PLAN.md Phase 10 Part A). A missing vault and a
// zero-length vault both come back as an empty response; the frontend already treats
// them identically.
#[tauri::command]
pub fn read_vault(app: AppHandle) -> Result<tauri::ipc::Response, String> {
    let bytes = read_vault_at(&config::resolved_vault_dir(&app)?)?.unwrap_or_default();
    Ok(tauri::ipc::Response::new(bytes))
}

// Accepts a raw byte body (Content-Type: application/octet-stream) instead of a JSON
// array of numbers — the frontend passes the Uint8Array directly as the invoke args
// rather than wrapping it in `{ bytes: [...] }`. See PLAN.md Phase 10 Part A.
#[tauri::command]
pub fn write_vault(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<(), String> {
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) => bytes.as_slice(),
        tauri::ipc::InvokeBody::Json(_) => {
            return Err("write_vault expects a raw byte body, not JSON".to_string())
        }
    };
    write_vault_at(&config::resolved_vault_dir(&app)?, bytes)
}

#[tauri::command]
pub fn archive_vault(app: AppHandle) -> Result<(), String> {
    archive_vault_at(&config::resolved_vault_dir(&app)?)
}

#[tauri::command]
pub fn open_rejected_folder(app: AppHandle) -> Result<(), String> {
    open_rejected_folder_at(&config::resolved_vault_dir(&app)?)
}

#[tauri::command]
pub fn vault_mtime(app: AppHandle) -> Result<Option<u64>, String> {
    vault_mtime_at(&config::resolved_vault_dir(&app)?)
}

#[tauri::command]
pub fn list_conflicts(app: AppHandle) -> Result<Vec<ConflictFile>, String> {
    list_conflicts_at(&config::resolved_vault_dir(&app)?)
}

#[tauri::command]
pub fn resolve_conflict(app: AppHandle, keep: String, reject: Vec<String>) -> Result<(), String> {
    resolve_conflict_at(&config::resolved_vault_dir(&app)?, &keep, &reject)
}

/// Checks an arbitrary candidate folder (not the currently-configured vault dir) for an
/// existing vault.enc, so the frontend can warn before switching into it. Only ever called
/// with a path returned from the native folder picker or provider detection, per the
/// project's fs-permission convention of trusting the calling code rather than the path scope.
pub fn vault_exists_at(vault_dir: &Path) -> bool {
    vault_path(vault_dir).is_file()
}

#[tauri::command]
pub fn vault_exists_at_path(path: PathBuf) -> bool {
    vault_exists_at(&path)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn read_nonexistent_vault_returns_none() {
        let dir = tempdir().unwrap();
        assert_eq!(read_vault_at(dir.path()).unwrap(), None);
    }

    #[test]
    fn write_then_read_round_trips_bytes() {
        let dir = tempdir().unwrap();
        let bytes = vec![1u8, 2, 3, 4, 5];

        write_vault_at(dir.path(), &bytes).unwrap();

        assert_eq!(read_vault_at(dir.path()).unwrap(), Some(bytes));
    }

    #[test]
    fn atomic_write_leaves_no_temp_file_behind() {
        let dir = tempdir().unwrap();

        write_vault_at(dir.path(), &[1, 2, 3]).unwrap();

        let names: Vec<_> = fs::read_dir(dir.path())
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().to_string())
            .collect();
        assert_eq!(names, vec![VAULT_FILENAME.to_string()]);
    }

    #[test]
    fn archive_vault_copies_into_rejected_and_keeps_the_original() {
        let dir = tempdir().unwrap();
        write_vault_at(dir.path(), b"current").unwrap();

        archive_vault_at(dir.path()).unwrap();

        assert_eq!(read_vault_at(dir.path()).unwrap().unwrap(), b"current");
        let archived: Vec<_> = fs::read_dir(dir.path().join("rejected"))
            .unwrap()
            .map(|e| e.unwrap().path())
            .collect();
        assert_eq!(archived.len(), 1);
        let name = archived[0].file_name().unwrap().to_string_lossy();
        assert!(name.starts_with("vault.enc.rejected-"), "{name}");
        assert_eq!(fs::read(&archived[0]).unwrap(), b"current");
    }

    #[test]
    fn archive_vault_is_a_no_op_when_there_is_no_vault() {
        let dir = tempdir().unwrap();
        archive_vault_at(dir.path()).unwrap();
        assert!(!dir.path().join("rejected").exists());
    }

    #[test]
    fn archived_vault_is_not_listed_as_a_conflict() {
        let dir = tempdir().unwrap();
        write_vault_at(dir.path(), b"current").unwrap();
        archive_vault_at(dir.path()).unwrap();
        assert!(list_conflicts_at(dir.path()).unwrap().is_empty());
    }

    #[test]
    fn ensure_rejected_dir_creates_it_and_tolerates_it_existing() {
        let dir = tempdir().unwrap();
        let rejected = ensure_rejected_dir_at(dir.path()).unwrap();
        assert_eq!(rejected, dir.path().join("rejected"));
        assert!(rejected.is_dir());
        assert_eq!(ensure_rejected_dir_at(dir.path()).unwrap(), rejected);
    }

    // The steps the Help page gives for going back to an older copy.
    #[test]
    fn an_archived_copy_placed_next_to_the_vault_can_be_chosen_on_the_conflict_screen() {
        let dir = tempdir().unwrap();
        write_vault_at(dir.path(), b"older").unwrap();
        archive_vault_at(dir.path()).unwrap();
        write_vault_at(dir.path(), b"current").unwrap();

        let archived = fs::read_dir(dir.path().join("rejected"))
            .unwrap()
            .next()
            .unwrap()
            .unwrap();
        let name = archived.file_name().to_string_lossy().to_string();
        fs::copy(archived.path(), dir.path().join(&name)).unwrap();

        let conflicts = list_conflicts_at(dir.path()).unwrap();
        assert_eq!(conflicts.len(), 1);
        assert_eq!(conflicts[0].filename, name);

        resolve_conflict_at(dir.path(), &name, &[]).unwrap();

        assert_eq!(read_vault_at(dir.path()).unwrap().unwrap(), b"older");
        assert!(list_conflicts_at(dir.path()).unwrap().is_empty());
        let kept: Vec<Vec<u8>> = fs::read_dir(dir.path().join("rejected"))
            .unwrap()
            .map(|e| fs::read(e.unwrap().path()).unwrap())
            .collect();
        assert!(
            kept.contains(&b"current".to_vec()),
            "the replaced vault must be kept"
        );
    }

    #[test]
    fn vault_mtime_none_when_missing() {
        let dir = tempdir().unwrap();
        assert_eq!(vault_mtime_at(dir.path()).unwrap(), None);
    }

    #[test]
    fn vault_mtime_some_after_write() {
        let dir = tempdir().unwrap();
        write_vault_at(dir.path(), &[1]).unwrap();
        assert!(vault_mtime_at(dir.path()).unwrap().is_some());
    }

    #[test]
    fn list_conflicts_matches_syncthing_pattern_and_ignores_others() {
        let dir = tempdir().unwrap();
        write_vault_at(dir.path(), &[1]).unwrap();
        fs::write(
            dir.path()
                .join("vault.sync-conflict-20260101-120000-DEADBEE.enc"),
            b"a",
        )
        .unwrap();
        fs::write(
            dir.path()
                .join("vault.sync-conflict-20260102-130000-BADF00D.enc"),
            b"bb",
        )
        .unwrap();
        fs::write(dir.path().join("not-a-conflict.txt"), b"ccc").unwrap();

        let mut names: Vec<_> = list_conflicts_at(dir.path())
            .unwrap()
            .into_iter()
            .map(|c| c.filename)
            .collect();
        names.sort();

        assert_eq!(
            names,
            vec![
                "vault.sync-conflict-20260101-120000-DEADBEE.enc".to_string(),
                "vault.sync-conflict-20260102-130000-BADF00D.enc".to_string(),
            ]
        );
    }

    // Phase 9: the broadened rule ("starts with `vault`, isn't exactly `vault.enc`")
    // is deliberately simple rather than an exact match per provider, so it also
    // catches incidental non-canonical files like `vault.enc.bak` alongside every
    // provider's actual conflict-naming convention. That's an accepted tradeoff of
    // not having to enumerate each provider's format by hand.
    #[test]
    fn list_conflicts_matches_every_providers_naming_convention() {
        let dir = tempdir().unwrap();
        write_vault_at(dir.path(), &[1]).unwrap();

        let conflict_names = [
            "vault.sync-conflict-20260315-142833-A1B2C3D.enc", // Syncthing
            "vault 2.enc",                                     // iCloud
            "vault (Alice's Mac's conflicted copy).enc",       // iCloud
            "vault (dropbox conflicted copy 2026-03-15).enc",  // Dropbox
            "vault-Machine A.enc",                             // OneDrive
            "vault.enc.bak",                                   // incidental, also caught
        ];
        for name in conflict_names {
            fs::write(dir.path().join(name), b"x").unwrap();
        }
        fs::write(dir.path().join("not-a-conflict.txt"), b"ccc").unwrap();
        fs::create_dir(dir.path().join("rejected")).unwrap();

        let mut names: Vec<_> = list_conflicts_at(dir.path())
            .unwrap()
            .into_iter()
            .map(|c| c.filename)
            .collect();
        names.sort();

        let mut expected: Vec<_> = conflict_names.iter().map(|s| s.to_string()).collect();
        expected.sort();

        assert_eq!(names, expected);
    }

    #[test]
    fn list_conflicts_on_missing_dir_returns_empty() {
        let dir = tempdir().unwrap();
        let missing = dir.path().join("does-not-exist");
        assert_eq!(list_conflicts_at(&missing).unwrap(), Vec::new());
    }

    #[test]
    fn resolve_conflict_promotes_keep_and_rejects_never_delete() {
        let dir = tempdir().unwrap();
        write_vault_at(dir.path(), b"original").unwrap();
        let keep_name = "vault.sync-conflict-20260101-120000-DEADBEE.enc";
        let reject_name = "vault.sync-conflict-20260102-130000-BADF00D.enc";
        fs::write(dir.path().join(keep_name), b"keep-me").unwrap();
        fs::write(dir.path().join(reject_name), b"reject-me").unwrap();

        resolve_conflict_at(dir.path(), keep_name, &[reject_name.to_string()]).unwrap();

        assert_eq!(
            read_vault_at(dir.path()).unwrap(),
            Some(b"keep-me".to_vec())
        );
        assert!(!dir.path().join(keep_name).exists());

        let rejected_dir = dir.path().join("rejected");
        let rejected_names: Vec<_> = fs::read_dir(&rejected_dir)
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().to_string())
            .collect();
        assert_eq!(rejected_names.len(), 2);
        assert!(rejected_names
            .iter()
            .any(|n| n.starts_with(&format!("{VAULT_FILENAME}.rejected-"))));
        assert!(rejected_names
            .iter()
            .any(|n| n.starts_with(&format!("{reject_name}.rejected-"))));
    }

    #[test]
    fn resolve_conflict_errors_when_keep_file_missing() {
        let dir = tempdir().unwrap();
        write_vault_at(dir.path(), b"original").unwrap();

        let result = resolve_conflict_at(dir.path(), "vault.sync-conflict-nope.enc", &[]);

        assert!(result.is_err());
    }

    #[test]
    fn vault_exists_at_false_for_empty_dir() {
        let dir = tempdir().unwrap();
        assert!(!vault_exists_at(dir.path()));
    }

    #[test]
    fn vault_exists_at_true_after_write() {
        let dir = tempdir().unwrap();
        write_vault_at(dir.path(), b"data").unwrap();
        assert!(vault_exists_at(dir.path()));
    }
}

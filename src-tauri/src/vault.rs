use crate::config;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::fs;
use std::io::Write;
use std::path::{Component, Path, PathBuf};
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::AppHandle;

const VAULT_FILENAME: &str = "vault.enc";
/// Older macOS versions leave this in place of an iCloud file that isn't downloaded.
const ICLOUD_PLACEHOLDER_FILENAME: &str = ".vault.enc.icloud";
/// Sent with every save: the SHA-256 of the vault the binder was opened from or last saved
/// as, or `NO_VAULT` if there wasn't one.
const EXPECTED_VAULT_HEADER: &str = "expected-vault";
const NO_VAULT: &str = "none";

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct ConflictFile {
    pub filename: String,
    pub mtime: u64,
    pub size: u64,
}

/// Why the vault couldn't be read, so the unlock screen can suggest what to do about it.
#[derive(Debug, Clone, Copy, Serialize, PartialEq)]
#[serde(rename_all = "kebab-case")]
pub enum ReadProblem {
    FolderMissing,
    NotDownloaded,
    NoPermission,
    Other,
}

/// A structured error, unlike the other commands' plain strings, because the frontend must
/// tell these apart from each other and from a vault that doesn't exist.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct VaultReadError {
    pub reason: ReadProblem,
    pub message: String,
}

impl VaultReadError {
    fn from_io(error: &std::io::Error) -> Self {
        // EDEADLK is what macOS returns when it can't download a cloud-only file.
        let download_failed = cfg!(target_os = "macos") && error.raw_os_error() == Some(11);
        let reason = match error.kind() {
            std::io::ErrorKind::PermissionDenied => ReadProblem::NoPermission,
            std::io::ErrorKind::TimedOut => ReadProblem::NotDownloaded,
            _ if download_failed => ReadProblem::NotDownloaded,
            _ => ReadProblem::Other,
        };
        Self {
            reason,
            message: error.to_string(),
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq)]
#[serde(rename_all = "kebab-case")]
pub enum WriteProblem {
    /// Another device saved since the binder was opened. Nothing was written.
    Changed,
    Other,
}

/// Structured for the same reason as `VaultReadError`: a vault that changed needs a reload,
/// while any other failure can be retried.
#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct VaultWriteError {
    pub reason: WriteProblem,
    pub message: String,
}

impl From<String> for VaultWriteError {
    fn from(message: String) -> Self {
        Self {
            reason: WriteProblem::Other,
            message,
        }
    }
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

/// Whether `name` is just a filename, so joining it to the vault folder can't lead elsewhere.
fn is_plain_filename(name: &str) -> bool {
    let mut components = Path::new(name).components();
    matches!(components.next(), Some(Component::Normal(first)) if first == name)
        && components.next().is_none()
}

/// Moves `src` into `rejected_dir` with a `.rejected-<unix-secs>` suffix. Never deletes —
/// Syncthing may resurrect a deletion from another peer, so losing versions must always be
/// recoverable on disk.
fn move_to_rejected(src: &Path, rejected_dir: &Path, original_name: &str) -> Result<(), String> {
    fs::rename(src, rejected_path(rejected_dir, original_name)?).map_err(|e| e.to_string())
}

/// A name nothing has yet: a copy made in the same second as another gets a number, because
/// renaming or copying onto an existing file would replace it.
fn rejected_path(rejected_dir: &Path, original_name: &str) -> Result<PathBuf, String> {
    let timestamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|e| e.to_string())?
        .as_secs();
    let name = format!("{original_name}.rejected-{timestamp}");
    let mut path = rejected_dir.join(&name);
    let mut number = 2;
    while path.try_exists().map_err(|e| e.to_string())? {
        path = rejected_dir.join(format!("{name}-{number}"));
        number += 1;
    }
    Ok(path)
}

fn has_icloud_placeholder(vault_dir: &Path) -> bool {
    vault_dir.join(ICLOUD_PLACEHOLDER_FILENAME).exists()
}

/// `Ok(None)` means the folder is there and has no vault in it. A missing folder (an unplugged
/// drive, a sync app that isn't running) and a vault that isn't downloaded are errors, so
/// neither can be mistaken for a first run.
pub fn read_vault_at(vault_dir: &Path) -> Result<Option<Vec<u8>>, VaultReadError> {
    match fs::metadata(vault_dir) {
        Ok(metadata) if metadata.is_dir() => {}
        Ok(_) => {
            return Err(VaultReadError {
                reason: ReadProblem::FolderMissing,
                message: "The vault location is not a folder".to_string(),
            })
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            return Err(VaultReadError {
                reason: ReadProblem::FolderMissing,
                message: e.to_string(),
            })
        }
        Err(e) => return Err(VaultReadError::from_io(&e)),
    }

    match fs::read(vault_path(vault_dir)) {
        Ok(bytes) => Ok(Some(bytes)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            if has_icloud_placeholder(vault_dir) {
                return Err(VaultReadError {
                    reason: ReadProblem::NotDownloaded,
                    message: "vault.enc is in iCloud but hasn't been downloaded".to_string(),
                });
            }
            Ok(None)
        }
        Err(e) => Err(VaultReadError::from_io(&e)),
    }
}

/// Errors unless the folder has no vault, or only the empty file that Delete Plan leaves.
/// Anything that can't be checked counts as a vault.
fn ensure_no_vault_at(vault_dir: &Path) -> Result<(), String> {
    const EXISTS: &str =
        "There is already a binder in this folder, so a new one wasn't created. Nothing was changed.";

    match fs::metadata(vault_path(vault_dir)) {
        Ok(metadata) if metadata.is_file() && metadata.len() == 0 => Ok(()),
        Ok(_) => Err(EXISTS.to_string()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            if has_icloud_placeholder(vault_dir) {
                Err(EXISTS.to_string())
            } else {
                Ok(())
            }
        }
        Err(e) => Err(format!(
            "Couldn't check this folder for an existing binder, so a new one wasn't created: {e}"
        )),
    }
}

/// Writes to a temp file and renames it over `vault.enc`. `before_replace` runs in between,
/// as late as possible, and stops the replacement by returning an error. Never creates the
/// folder: if it's missing, it was moved or its drive is offline, and writing to a new one
/// in its place would split the vault in two.
fn replace_vault_at<E: From<String>>(
    vault_dir: &Path,
    bytes: &[u8],
    before_replace: impl FnOnce() -> Result<(), E>,
) -> Result<(), E> {
    if !vault_dir.is_dir() {
        return Err(format!("The vault folder isn't available: {}", vault_dir.display()).into());
    }
    let tmp_path = vault_dir.join(format!(".{VAULT_FILENAME}.tmp"));

    {
        let mut tmp_file = fs::File::create(&tmp_path).map_err(|e| e.to_string())?;
        tmp_file.write_all(bytes).map_err(|e| e.to_string())?;
        tmp_file.sync_all().map_err(|e| e.to_string())?;
    }

    if let Err(e) = before_replace() {
        // Only this function's own temp file, never user data.
        let _ = fs::remove_file(&tmp_path);
        return Err(e);
    }

    fs::rename(&tmp_path, vault_path(vault_dir)).map_err(|e| e.to_string().into())
}

fn content_hash(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

/// Errors unless `vault.enc` still has the contents `expected` is the hash of. `None` expects
/// no vault, or the empty file that Delete Plan leaves.
fn ensure_unchanged_at(vault_dir: &Path, expected: Option<&str>) -> Result<(), VaultWriteError> {
    let current = read_vault_at(vault_dir)
        .map_err(|e| {
            format!(
                "Couldn't check the vault for newer changes, so nothing was saved: {}",
                e.message
            )
        })?
        .filter(|bytes| !bytes.is_empty())
        .map(|bytes| content_hash(&bytes));
    if current.as_deref() == expected {
        return Ok(());
    }
    Err(VaultWriteError {
        reason: WriteProblem::Changed,
        message: "The vault was changed on another device since it was opened".to_string(),
    })
}

/// Saves over the vault only if it's still the version the binder was opened from, checked
/// by content as the last step before the file is replaced.
pub fn save_vault_at(
    vault_dir: &Path,
    bytes: &[u8],
    expected: Option<&str>,
) -> Result<(), VaultWriteError> {
    replace_vault_at(vault_dir, bytes, || {
        ensure_unchanged_at(vault_dir, expected)
    })
}

/// Leaves the empty file that means "no plan", after putting the vault in `rejected/`. Refuses
/// if it isn't the version the binder was opened from, so nobody deletes changes they haven't
/// seen. Copies, then replaces, so a failure at any point leaves the vault in place.
pub fn clear_vault_at(vault_dir: &Path, expected: Option<&str>) -> Result<(), VaultWriteError> {
    replace_vault_at(vault_dir, b"", || {
        ensure_unchanged_at(vault_dir, expected)?;
        archive_vault_at(vault_dir).map_err(VaultWriteError::from)
    })
}

/// Writes the first version of a new vault. Refuses to replace an existing one.
pub fn create_vault_at(vault_dir: &Path, bytes: &[u8]) -> Result<(), String> {
    replace_vault_at(vault_dir, bytes, || ensure_no_vault_at(vault_dir))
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
/// Every name is checked before anything is moved.
pub fn resolve_conflict_at(vault_dir: &Path, keep: &str, reject: &[String]) -> Result<(), String> {
    let is_conflict = |name: &str| is_plain_filename(name) && is_conflict_filename(name);
    if keep != VAULT_FILENAME && !is_conflict(keep) {
        return Err(format!("'{keep}' is not a vault file"));
    }
    if let Some(name) = reject
        .iter()
        .find(|name| *name == keep || !is_conflict(name))
    {
        return Err(format!("'{name}' can't be rejected"));
    }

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
// Runs off the main thread: reading a cloud file can block until it has downloaded, and
// on the main thread that would freeze the window.
#[tauri::command(async)]
pub fn read_vault(app: AppHandle) -> Result<tauri::ipc::Response, VaultReadError> {
    let vault_dir = config::resolved_vault_dir(&app).map_err(|message| VaultReadError {
        reason: ReadProblem::Other,
        message,
    })?;
    let bytes = read_vault_at(&vault_dir)?.unwrap_or_default();
    Ok(tauri::ipc::Response::new(bytes))
}

// Accepts a raw byte body (Content-Type: application/octet-stream) instead of a JSON
// array of numbers — the frontend passes the Uint8Array directly as the invoke args
// rather than wrapping it in `{ bytes: [...] }`. See PLAN.md Phase 10 Part A.
fn raw_body<'a>(request: &'a tauri::ipc::Request<'_>) -> Result<&'a [u8], String> {
    match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) => Ok(bytes.as_slice()),
        tauri::ipc::InvokeBody::Json(_) => {
            Err("The vault must be sent as a raw byte body, not JSON".to_string())
        }
    }
}

/// A save that doesn't say which version it's based on is refused rather than trusted.
fn expected_vault(headers: &tauri::http::HeaderMap) -> Result<Option<&str>, String> {
    match headers
        .get(EXPECTED_VAULT_HEADER)
        .and_then(|value| value.to_str().ok())
    {
        Some(NO_VAULT) => Ok(None),
        Some(hash) => Ok(Some(hash)),
        None => Err("The save didn't say which version of the vault it's based on".to_string()),
    }
}

// Off the main thread for the same reason as read_vault: checking the current contents can
// block while a cloud file downloads.
#[tauri::command(async)]
pub fn write_vault(
    app: AppHandle,
    request: tauri::ipc::Request<'_>,
) -> Result<(), VaultWriteError> {
    save_vault_at(
        &config::resolved_vault_dir(&app)?,
        raw_body(&request)?,
        expected_vault(request.headers())?,
    )
}

#[tauri::command(async)]
pub fn clear_vault(app: AppHandle, expected: String) -> Result<(), VaultWriteError> {
    clear_vault_at(&config::resolved_vault_dir(&app)?, Some(&expected))
}

#[tauri::command]
pub fn create_vault(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<(), String> {
    create_vault_at(&config::resolved_vault_dir(&app)?, raw_body(&request)?)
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
    vault_path(vault_dir).is_file() || has_icloud_placeholder(vault_dir)
}

#[tauri::command]
pub fn vault_exists_at_path(path: PathBuf) -> bool {
    vault_exists_at(&path)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    /// Puts a vault on disk without checking what's there.
    fn write_vault_at(vault_dir: &Path, bytes: &[u8]) -> Result<(), String> {
        replace_vault_at(vault_dir, bytes, || Ok(()))
    }

    #[test]
    fn read_nonexistent_vault_returns_none() {
        let dir = tempdir().unwrap();
        assert_eq!(read_vault_at(dir.path()).unwrap(), None);
    }

    #[test]
    fn read_vault_reports_a_missing_folder_instead_of_no_vault() {
        let dir = tempdir().unwrap();
        let error = read_vault_at(&dir.path().join("unplugged")).unwrap_err();
        assert_eq!(error.reason, ReadProblem::FolderMissing);
    }

    #[test]
    fn read_vault_reports_an_icloud_placeholder_instead_of_no_vault() {
        let dir = tempdir().unwrap();
        fs::write(dir.path().join(ICLOUD_PLACEHOLDER_FILENAME), b"x").unwrap();
        let error = read_vault_at(dir.path()).unwrap_err();
        assert_eq!(error.reason, ReadProblem::NotDownloaded);
        assert!(vault_exists_at(dir.path()));
    }

    #[cfg(unix)]
    #[test]
    fn read_vault_reports_denied_permission() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempdir().unwrap();
        write_vault_at(dir.path(), b"real").unwrap();
        let path = vault_path(dir.path());
        fs::set_permissions(&path, fs::Permissions::from_mode(0o000)).unwrap();

        let error = read_vault_at(dir.path()).unwrap_err();

        assert_eq!(error.reason, ReadProblem::NoPermission);
        assert!(create_vault_at(dir.path(), b"new").is_err());
    }

    #[test]
    fn read_errors_are_sorted_by_cause() {
        let reason = |kind: std::io::ErrorKind| VaultReadError::from_io(&kind.into()).reason;
        assert_eq!(
            reason(std::io::ErrorKind::TimedOut),
            ReadProblem::NotDownloaded
        );
        assert_eq!(reason(std::io::ErrorKind::InvalidData), ReadProblem::Other);
    }

    // The frontend matches on these exact strings.
    #[test]
    fn read_error_serializes_the_way_the_frontend_expects() {
        let error = VaultReadError {
            reason: ReadProblem::FolderMissing,
            message: "gone".to_string(),
        };
        assert_eq!(
            serde_json::to_value(error).unwrap(),
            serde_json::json!({ "reason": "folder-missing", "message": "gone" })
        );
    }

    #[test]
    fn create_vault_writes_into_an_empty_folder_and_over_a_deleted_plan() {
        let dir = tempdir().unwrap();
        create_vault_at(dir.path(), b"first").unwrap();
        assert_eq!(read_vault_at(dir.path()).unwrap().unwrap(), b"first");

        // Delete Plan leaves a zero-length vault.enc, which means "no plan".
        write_vault_at(dir.path(), b"").unwrap();
        create_vault_at(dir.path(), b"second").unwrap();
        assert_eq!(read_vault_at(dir.path()).unwrap().unwrap(), b"second");
    }

    #[test]
    fn create_vault_never_replaces_an_existing_one() {
        let dir = tempdir().unwrap();
        write_vault_at(dir.path(), b"real").unwrap();

        assert!(create_vault_at(dir.path(), b"new").is_err());

        assert_eq!(read_vault_at(dir.path()).unwrap().unwrap(), b"real");
        assert!(!dir.path().join(".vault.enc.tmp").exists());
    }

    #[test]
    fn create_vault_refuses_when_the_existing_one_is_only_a_placeholder() {
        let dir = tempdir().unwrap();
        fs::write(dir.path().join(ICLOUD_PLACEHOLDER_FILENAME), b"x").unwrap();
        assert!(create_vault_at(dir.path(), b"new").is_err());
        assert!(!vault_path(dir.path()).exists());
    }

    #[test]
    fn writing_never_recreates_a_missing_folder() {
        let dir = tempdir().unwrap();
        let missing = dir.path().join("unplugged");
        assert!(write_vault_at(&missing, b"x").is_err());
        assert!(create_vault_at(&missing, b"x").is_err());
        assert!(!missing.exists());
    }

    #[test]
    fn write_then_read_round_trips_bytes() {
        let dir = tempdir().unwrap();
        let bytes = vec![1u8, 2, 3, 4, 5];

        write_vault_at(dir.path(), &bytes).unwrap();

        assert_eq!(read_vault_at(dir.path()).unwrap(), Some(bytes));
    }

    #[test]
    fn save_replaces_the_version_it_is_based_on() {
        let dir = tempdir().unwrap();
        save_vault_at(dir.path(), b"one", None).unwrap();
        save_vault_at(dir.path(), b"two", Some(&content_hash(b"one"))).unwrap();
        assert_eq!(read_vault_at(dir.path()).unwrap().unwrap(), b"two");
    }

    // Same length and written in the same second, which the modification time can't tell apart.
    #[test]
    fn save_refuses_when_another_device_changed_the_vault() {
        let dir = tempdir().unwrap();
        write_vault_at(dir.path(), b"mine").unwrap();
        let opened = content_hash(b"mine");
        write_vault_at(dir.path(), b"them").unwrap();

        let error = save_vault_at(dir.path(), b"edit", Some(&opened)).unwrap_err();

        assert_eq!(error.reason, WriteProblem::Changed);
        assert_eq!(read_vault_at(dir.path()).unwrap().unwrap(), b"them");
        assert!(!dir.path().join(".vault.enc.tmp").exists());
    }

    #[test]
    fn save_refuses_when_a_vault_appeared_or_disappeared() {
        let dir = tempdir().unwrap();
        let reason = |expected: Option<&str>| {
            save_vault_at(dir.path(), b"edit", expected)
                .unwrap_err()
                .reason
        };
        assert_eq!(reason(Some(&content_hash(b"gone"))), WriteProblem::Changed);
        assert!(!vault_path(dir.path()).exists());

        write_vault_at(dir.path(), b"new").unwrap();
        assert_eq!(reason(None), WriteProblem::Changed);
        assert_eq!(read_vault_at(dir.path()).unwrap().unwrap(), b"new");
    }

    #[test]
    fn save_treats_a_cleared_vault_as_no_vault() {
        let dir = tempdir().unwrap();
        write_vault_at(dir.path(), b"old").unwrap();
        clear_vault_at(dir.path(), Some(&content_hash(b"old"))).unwrap();
        save_vault_at(dir.path(), b"new", None).unwrap();
        assert_eq!(read_vault_at(dir.path()).unwrap().unwrap(), b"new");
    }

    #[test]
    fn clearing_keeps_the_vault_in_rejected() {
        let dir = tempdir().unwrap();
        write_vault_at(dir.path(), b"mine").unwrap();
        clear_vault_at(dir.path(), Some(&content_hash(b"mine"))).unwrap();

        assert_eq!(fs::read(vault_path(dir.path())).unwrap(), b"");
        let kept: Vec<_> = fs::read_dir(dir.path().join("rejected"))
            .unwrap()
            .map(|e| fs::read(e.unwrap().path()).unwrap())
            .collect();
        assert_eq!(kept, vec![b"mine".to_vec()]);
    }

    #[test]
    fn clearing_refuses_when_another_device_changed_the_vault() {
        let dir = tempdir().unwrap();
        write_vault_at(dir.path(), b"theirs").unwrap();
        let error = clear_vault_at(dir.path(), Some(&content_hash(b"mine"))).unwrap_err();
        assert_eq!(error.reason, WriteProblem::Changed);
        assert_eq!(read_vault_at(dir.path()).unwrap().unwrap(), b"theirs");
        assert!(!dir.path().join("rejected").exists());
    }

    #[test]
    fn clearing_leaves_the_vault_alone_when_the_copy_cannot_be_made() {
        let dir = tempdir().unwrap();
        write_vault_at(dir.path(), b"mine").unwrap();
        // A file where the folder should be.
        fs::write(dir.path().join("rejected"), b"").unwrap();
        clear_vault_at(dir.path(), Some(&content_hash(b"mine"))).unwrap_err();
        assert_eq!(read_vault_at(dir.path()).unwrap().unwrap(), b"mine");
    }

    #[test]
    fn save_refuses_when_the_current_vault_cannot_be_checked() {
        let dir = tempdir().unwrap();
        fs::write(dir.path().join(ICLOUD_PLACEHOLDER_FILENAME), b"x").unwrap();
        let error = save_vault_at(dir.path(), b"edit", None).unwrap_err();
        assert_eq!(error.reason, WriteProblem::Other);
        assert!(!vault_path(dir.path()).exists());
    }

    // The frontend computes the same hash with Web Crypto and matches on "changed".
    #[test]
    fn hash_and_write_error_match_what_the_frontend_expects() {
        assert_eq!(
            content_hash(b"abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        assert_eq!(
            serde_json::to_value(WriteProblem::Changed).unwrap(),
            serde_json::json!("changed")
        );
    }

    #[test]
    fn a_save_must_say_which_version_it_is_based_on() {
        let mut headers = tauri::http::HeaderMap::new();
        assert!(expected_vault(&headers).is_err());
        headers.insert(EXPECTED_VAULT_HEADER, NO_VAULT.parse().unwrap());
        assert_eq!(expected_vault(&headers), Ok(None));
        headers.insert(EXPECTED_VAULT_HEADER, "ab12".parse().unwrap());
        assert_eq!(expected_vault(&headers), Ok(Some("ab12")));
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
    fn resolve_conflict_refuses_names_that_are_not_plain_vault_files() {
        let base = tempdir().unwrap();
        let dir = base.path().join("vaults");
        fs::create_dir_all(dir.join("vault-folder")).unwrap();
        write_vault_at(&dir, b"original").unwrap();
        let conflict = "vault 2.enc";
        fs::write(dir.join(conflict), b"conflict").unwrap();
        fs::write(dir.join("notes.txt"), b"mine").unwrap();
        fs::write(base.path().join("vault.txt"), b"outside").unwrap();
        let outside = base.path().join("vault.txt").display().to_string();

        for bad in [
            "notes.txt",
            "../vault.txt",
            "vault-folder/../../vault.txt",
            outside.as_str(),
            "",
        ] {
            assert!(resolve_conflict_at(&dir, bad, &[]).is_err(), "{bad}");
            assert!(
                resolve_conflict_at(&dir, conflict, &[bad.to_string()]).is_err(),
                "{bad}"
            );
        }
        // Only the version not chosen is rejected, never the one just kept.
        assert!(resolve_conflict_at(&dir, conflict, &[VAULT_FILENAME.to_string()]).is_err());
        assert!(resolve_conflict_at(&dir, conflict, &[conflict.to_string()]).is_err());

        assert_eq!(read_vault_at(&dir).unwrap().unwrap(), b"original");
        assert_eq!(fs::read(dir.join(conflict)).unwrap(), b"conflict");
        assert_eq!(fs::read(dir.join("notes.txt")).unwrap(), b"mine");
        assert_eq!(fs::read(base.path().join("vault.txt")).unwrap(), b"outside");
    }

    #[test]
    fn copies_made_in_the_same_second_are_all_kept() {
        let dir = tempdir().unwrap();
        let versions: Vec<Vec<u8>> = (0..5).map(|i| vec![i]).collect();
        for version in &versions {
            write_vault_at(dir.path(), version).unwrap();
            archive_vault_at(dir.path()).unwrap();
        }

        let mut kept: Vec<Vec<u8>> = fs::read_dir(dir.path().join("rejected"))
            .unwrap()
            .map(|e| fs::read(e.unwrap().path()).unwrap())
            .collect();
        kept.sort();
        assert_eq!(kept, versions);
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

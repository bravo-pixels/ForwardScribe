use std::process::Command;

/// Where new versions are published. Check for Updates opens this page and nothing else:
/// the app never contacts it itself, and the address is fixed here rather than passed in
/// from the frontend.
pub const RELEASES_URL: &str = "https://github.com/bravo-pixels/ForwardScribe/releases";

/// Builds the command that shows the Releases page in the default browser, using macOS's
/// own `open` rather than a plugin, the same way `open_rejected_folder` opens a folder.
pub fn open_releases_command() -> Command {
    let mut command = Command::new("/usr/bin/open");
    command.arg(RELEASES_URL);
    command
}

pub fn open_releases_page_with(mut command: Command) -> Result<(), String> {
    let status = command.status().map_err(|e| e.to_string())?;
    if status.success() {
        Ok(())
    } else {
        Err(format!("Couldn't open the releases page ({status})"))
    }
}

#[tauri::command]
pub fn open_releases_page() -> Result<(), String> {
    open_releases_page_with(open_releases_command())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn opens_only_the_fixed_releases_address_with_macos_open() {
        let command = open_releases_command();
        assert_eq!(command.get_program(), "/usr/bin/open");
        let args: Vec<_> = command.get_args().collect();
        assert_eq!(
            args,
            ["https://github.com/bravo-pixels/ForwardScribe/releases"]
        );
    }

    #[test]
    fn reports_a_failure_to_open() {
        let err = open_releases_page_with(Command::new("/usr/bin/false")).unwrap_err();
        assert!(err.starts_with("Couldn't open the releases page"));
    }

    #[test]
    fn reports_a_missing_opener() {
        assert!(open_releases_page_with(Command::new("/nonexistent/open")).is_err());
    }
}

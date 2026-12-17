//! The standard menu, with Quit going through the same steps as closing the window.
//!
//! macOS's own Quit item ends the app at once, without asking the window, so an edit still
//! being saved would be lost. This one asks the window to close instead. The frontend then
//! finishes saving (see `CloseGuard.tsx`), and the app exits once its only window is gone.

use tauri::menu::{Menu, MenuEvent, MenuItem, MenuItemKind};
use tauri::{AppHandle, Manager, Runtime};

const QUIT_ID: &str = "quit";

pub fn build<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let menu = Menu::default(app)?;
    if cfg!(target_os = "macos") {
        replace_quit_item(app, &menu)?;
    }
    Ok(menu)
}

/// Fails rather than leave the standard item in place, so that a Tauri upgrade that changes
/// the default menu is noticed the first time the app is started.
fn replace_quit_item<R: Runtime>(app: &AppHandle<R>, menu: &Menu<R>) -> tauri::Result<()> {
    for item in menu.items()? {
        let MenuItemKind::Submenu(submenu) = item else {
            continue;
        };
        for (position, entry) in submenu.items()?.iter().enumerate() {
            let MenuItemKind::Predefined(predefined) = entry else {
                continue;
            };
            if predefined.text()?.contains("Quit") {
                let label = format!("Quit {}", app.package_info().name);
                let quit = MenuItem::with_id(app, QUIT_ID, label, true, Some("CmdOrCtrl+Q"))?;
                submenu.remove(predefined)?;
                return submenu.insert(&quit, position);
            }
        }
    }
    Err(std::io::Error::other("the default menu has no Quit item to replace").into())
}

pub fn handle_event<R: Runtime>(app: &AppHandle<R>, event: MenuEvent) {
    if event.id() != QUIT_ID {
        return;
    }
    match app.get_webview_window("main") {
        Some(window) => {
            if let Err(error) = window.close() {
                log::error!("Failed to ask the window to close: {error}");
            }
        }
        None => app.exit(0),
    }
}

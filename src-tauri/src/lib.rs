mod about;
mod config;
mod menu;
mod providers;
mod vault;
mod window;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .menu(menu::build)
        .on_menu_event(menu::handle_event)
        .on_window_event(window::handle_event)
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            window::restore(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            config::get_vault_dir,
            config::set_vault_dir,
            config::get_provider_name,
            config::set_provider_name,
            config::get_provider_tip_shown,
            config::set_provider_tip_shown,
            config::get_vault_encrypted,
            config::set_vault_encrypted,
            vault::read_vault,
            vault::write_vault,
            vault::clear_vault,
            vault::create_vault,
            vault::archive_vault,
            vault::open_rejected_folder,
            vault::list_conflicts,
            vault::resolve_conflict,
            vault::vault_exists_at_path,
            providers::detect_providers,
            providers::create_provider_subdir,
            about::open_releases_page,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                window::handle_exit(app);
            }
        });
}

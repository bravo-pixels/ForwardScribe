mod about;
mod config;
mod providers;
mod vault;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            config::get_vault_dir,
            config::set_vault_dir,
            config::get_provider_name,
            config::set_provider_name,
            config::get_provider_tip_shown,
            config::set_provider_tip_shown,
            vault::read_vault,
            vault::write_vault,
            vault::archive_vault,
            vault::open_rejected_folder,
            vault::vault_mtime,
            vault::list_conflicts,
            vault::resolve_conflict,
            vault::vault_exists_at_path,
            providers::detect_providers,
            providers::create_provider_subdir,
            about::open_releases_page,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

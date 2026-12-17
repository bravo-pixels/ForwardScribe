//! Reopens the window where it was left.
//!
//! The size and position go in `window.json`, next to `settings.json` and like it on this
//! machine only. It's a separate file so that writing it, which can happen as the app is being
//! ended, never touches the file that says where the vault is.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, LogicalPosition, LogicalSize, Manager, Runtime, Window, WindowEvent};

// Match minWidth and minHeight in tauri.conf.json.
const MIN_WIDTH: f64 = 600.0;
const MIN_HEIGHT: f64 = 400.0;
const TITLE_BAR_HEIGHT: f64 = 28.0;
/// How much of the title bar has to be on a screen for the window to be easy to grab.
const MIN_VISIBLE_WIDTH: f64 = 100.0;

/// In logical pixels, which mean the same on every screen. The size leaves out the title bar.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
struct Bounds {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

fn window_file_path(config_dir: &Path) -> PathBuf {
    config_dir.join("window.json")
}

/// `None` if there's nothing saved, or nothing usable. The window then opens at its usual size.
fn read_bounds_at(config_dir: &Path) -> Option<Bounds> {
    let data = std::fs::read_to_string(window_file_path(config_dir)).ok()?;
    serde_json::from_str(&data).ok()
}

/// Only writes when something changed, because it's called whenever the window loses focus.
fn write_bounds_at(config_dir: &Path, bounds: Bounds) -> Result<(), String> {
    if read_bounds_at(config_dir) == Some(bounds) {
        return Ok(());
    }
    std::fs::create_dir_all(config_dir).map_err(|e| e.to_string())?;
    let data = serde_json::to_string_pretty(&bounds).map_err(|e| e.to_string())?;
    std::fs::write(window_file_path(config_dir), data).map_err(|e| e.to_string())
}

/// Leaves `saved` alone if its title bar can be reached on one of the screens. Otherwise, for
/// example because a monitor was unplugged, centers it on the first screen, made to fit.
fn fit_to_screens(saved: Bounds, screens: &[Bounds]) -> Option<Bounds> {
    let width = saved.width.max(MIN_WIDTH);
    let height = saved.height.max(MIN_HEIGHT);

    let reachable = screens.iter().any(|screen| {
        let visible_width = (saved.x + width).min(screen.x + screen.width) - saved.x.max(screen.x);
        // Allows for rounding.
        visible_width >= MIN_VISIBLE_WIDTH
            && saved.y >= screen.y - 1.0
            && saved.y + TITLE_BAR_HEIGHT <= screen.y + screen.height + 1.0
    });
    if reachable {
        return Some(Bounds {
            width,
            height,
            ..saved
        });
    }

    let screen = screens.first()?;
    let width = width.min(screen.width);
    let height = height.min(screen.height - TITLE_BAR_HEIGHT);
    Some(Bounds {
        x: screen.x + (screen.width - width) / 2.0,
        y: screen.y + (screen.height - TITLE_BAR_HEIGHT - height) / 2.0,
        width,
        height,
    })
}

/// `None` while full screen or minimized, which keeps the last ordinary size and position.
fn current_bounds<R: Runtime>(window: &Window<R>) -> tauri::Result<Option<Bounds>> {
    if window.is_fullscreen()? || window.is_minimized()? {
        return Ok(None);
    }
    let scale = window.scale_factor()?;
    let position: LogicalPosition<f64> = window.outer_position()?.to_logical(scale);
    let size: LogicalSize<f64> = window.inner_size()?.to_logical(scale);
    Ok(Some(Bounds {
        x: position.x,
        y: position.y,
        width: size.width,
        height: size.height,
    }))
}

/// The usable part of each screen, without the menu bar and Dock, the main one first.
fn screens<R: Runtime>(window: &Window<R>) -> tauri::Result<Vec<Bounds>> {
    let primary = window.primary_monitor()?;
    let monitors = primary.into_iter().chain(window.available_monitors()?);
    Ok(monitors
        .map(|monitor| {
            let area = monitor.work_area();
            let position: LogicalPosition<f64> = area.position.to_logical(monitor.scale_factor());
            let size: LogicalSize<f64> = area.size.to_logical(monitor.scale_factor());
            Bounds {
                x: position.x,
                y: position.y,
                width: size.width,
                height: size.height,
            }
        })
        .collect())
}

fn main_window<R: Runtime>(app: &AppHandle<R>) -> Option<Window<R>> {
    Some(app.get_webview_window("main")?.as_ref().window())
}

/// Never stops the app from starting: at worst the window opens at its usual size.
pub fn restore<R: Runtime>(app: &AppHandle<R>) {
    let Some(window) = main_window(app) else {
        return;
    };
    let result = (|| {
        let config_dir = app.path().app_config_dir()?;
        let Some(bounds) = read_bounds_at(&config_dir)
            .and_then(|saved| fit_to_screens(saved, &screens(&window).ok()?))
        else {
            return Ok(());
        };
        window.set_size(LogicalSize::new(bounds.width, bounds.height))?;
        window.set_position(LogicalPosition::new(bounds.x, bounds.y))
    })();
    if let Err(error) = result {
        log::error!("Failed to restore the window: {error}");
    }
}

fn remember<R: Runtime>(window: &Window<R>) {
    let result = (|| {
        let Some(bounds) = current_bounds(window).map_err(|e| e.to_string())? else {
            return Ok(());
        };
        let config_dir = window.path().app_config_dir().map_err(|e| e.to_string())?;
        write_bounds_at(&config_dir, bounds)
    })();
    if let Err(error) = result {
        log::error!("Failed to remember the window: {error}");
    }
}

/// Quitting from the Dock or shutting down doesn't close the window first, so losing focus
/// counts too.
pub fn handle_event<R: Runtime>(window: &Window<R>, event: &WindowEvent) {
    if matches!(
        event,
        WindowEvent::CloseRequested { .. } | WindowEvent::Focused(false)
    ) {
        remember(window);
    }
}

/// Covers quitting from the Dock while the window still has focus.
pub fn handle_exit<R: Runtime>(app: &AppHandle<R>) {
    if let Some(window) = main_window(app) {
        remember(&window);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    const fn bounds(x: f64, y: f64, width: f64, height: f64) -> Bounds {
        Bounds {
            x,
            y,
            width,
            height,
        }
    }

    const LAPTOP: Bounds = bounds(0.0, 25.0, 1440.0, 800.0);
    const MONITOR_ON_THE_LEFT: Bounds = bounds(-1920.0, 25.0, 1920.0, 1055.0);

    #[test]
    fn remembers_bounds_next_to_the_settings_without_touching_them() {
        let dir = tempdir().unwrap();
        std::fs::write(dir.path().join("settings.json"), "settings").unwrap();
        assert_eq!(read_bounds_at(dir.path()), None);

        let saved = bounds(-1500.0, 100.0, 900.0, 700.0);
        write_bounds_at(dir.path(), saved).unwrap();

        assert_eq!(read_bounds_at(dir.path()), Some(saved));
        let settings = std::fs::read_to_string(dir.path().join("settings.json")).unwrap();
        assert_eq!(settings, "settings");
    }

    #[test]
    fn ignores_a_damaged_file() {
        let dir = tempdir().unwrap();
        std::fs::write(window_file_path(dir.path()), r#"{"x": 1"#).unwrap();
        assert_eq!(read_bounds_at(dir.path()), None);
    }

    #[test]
    fn keeps_a_window_that_can_be_reached() {
        for saved in [
            bounds(120.0, 80.0, 1200.0, 700.0),
            // Filling the screen.
            bounds(0.0, 25.0, 1440.0, 772.0),
            // Mostly off the right edge, as left there on purpose.
            bounds(1300.0, 80.0, 1200.0, 700.0),
            // On the second monitor, and across both.
            bounds(-1800.0, 60.0, 1000.0, 900.0),
            bounds(-600.0, 60.0, 1200.0, 700.0),
        ] {
            let screens = [LAPTOP, MONITOR_ON_THE_LEFT];
            assert_eq!(fit_to_screens(saved, &screens), Some(saved));
        }
    }

    #[test]
    fn brings_back_a_window_whose_monitor_is_gone() {
        let saved = bounds(-1900.0, 60.0, 1800.0, 1000.0);
        assert_eq!(
            fit_to_screens(saved, &[LAPTOP]),
            Some(bounds(0.0, 25.0, 1440.0, 772.0))
        );
    }

    #[test]
    fn brings_back_a_window_whose_title_bar_is_out_of_reach() {
        for saved in [
            bounds(100.0, -400.0, 1000.0, 700.0),
            bounds(100.0, 820.0, 1000.0, 700.0),
            bounds(1400.0, 80.0, 1000.0, 700.0),
        ] {
            assert_eq!(
                fit_to_screens(saved, &[LAPTOP]),
                Some(bounds(220.0, 61.0, 1000.0, 700.0))
            );
        }
    }

    #[test]
    fn never_goes_below_the_smallest_size() {
        let fitted = fit_to_screens(bounds(50.0, 50.0, 0.0, -5.0), &[LAPTOP]);
        assert_eq!(fitted, Some(bounds(50.0, 50.0, MIN_WIDTH, MIN_HEIGHT)));
    }

    #[test]
    fn leaves_the_window_alone_without_any_screens() {
        assert_eq!(fit_to_screens(LAPTOP, &[]), None);
    }
}

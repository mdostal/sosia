use std::process::Command;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Manager};

// A separate invocation so the Node child gets only a path chosen by the
// owner. This mode runs before the single-instance plugin or server.
#[cfg(target_os = "linux")]
pub fn choose_folder() {
    use gtk::prelude::*;
    gtk::init().expect("cannot open folder picker");
    let chooser = gtk::FileChooserNative::new(
        Some("Choose your Sosia twin folder"),
        None::<&gtk::Window>,
        gtk::FileChooserAction::SelectFolder,
        Some("Open"),
        Some("Cancel"),
    );
    if chooser.run() == gtk::ResponseType::Accept {
        if let Some(folder) = chooser.filename() {
            println!("{}", folder.to_str().expect("folder needs a UTF-8 name"));
        }
    }
}

#[cfg(target_os = "linux")]
fn has_tray() -> bool {
    // Without a StatusNotifier host a hidden window could be unreachable.
    let host = Command::new("/usr/bin/gdbus")
        .args([
            "call",
            "--session",
            "--timeout",
            "1",
            "--dest",
            "org.kde.StatusNotifierWatcher",
            "--object-path",
            "/StatusNotifierWatcher",
            "--method",
            "org.freedesktop.DBus.Properties.Get",
            "org.kde.StatusNotifierWatcher",
            "IsStatusNotifierHostRegistered",
        ])
        .output();
    if !host.is_ok_and(|out| {
        out.status.success() && String::from_utf8_lossy(&out.stdout).contains("<true>")
    }) {
        return false;
    }
    // libappindicator-sys loads one of these at runtime and panics if absent.
    [c"libayatana-appindicator3.so.1", c"libappindicator3.so.1"]
        .iter()
        .any(|name| {
            // SAFETY: fixed, terminated library names. Release only our own reference.
            unsafe {
                let lib = libc::dlopen(name.as_ptr(), libc::RTLD_LAZY);
                if lib.is_null() {
                    return false;
                }
                libc::dlclose(lib);
                true
            }
        })
}

#[cfg(not(target_os = "linux"))]
fn has_tray() -> bool {
    cfg!(target_os = "macos")
}

pub fn configure(command: &mut Command, handle: &AppHandle) -> Result<(), String> {
    command
        .env(
            "SOSIA_CONFIG",
            handle.path().app_config_dir().map_err(|e| e.to_string())?,
        )
        .env(
            "SOSIA_EXEC",
            std::env::current_exe().map_err(|e| e.to_string())?,
        )
        .env("SOSIA_TRAY", if has_tray() { "1" } else { "0" });
    Ok(())
}

pub fn open(handle: &AppHandle) {
    if let Some(window) = handle.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

pub fn keep_running(handle: &AppHandle) -> bool {
    handle
        .path()
        .app_config_dir()
        .is_ok_and(|dir| dir.join("background").is_file())
        && has_tray()
        && tray(handle).is_ok()
}

fn tray(handle: &AppHandle) -> tauri::Result<()> {
    if handle.tray_by_id("sosia").is_some() {
        return Ok(());
    }
    let open = MenuItem::with_id(handle, "sosia-open", "Open", true, None::<&str>)?;
    let quit = MenuItem::with_id(handle, "sosia-quit", "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(handle, &[&open, &quit])?;
    let mut builder = TrayIconBuilder::with_id("sosia")
        .menu(&menu)
        .tooltip("Sosia");
    if let Some(icon) = handle.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(handle)?;
    Ok(())
}

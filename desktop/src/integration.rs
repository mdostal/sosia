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
    let mut host = Command::new("/usr/bin/gdbus");
    outside(&mut host);
    let host = host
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

/// What is left of a variable without the entries that point into the mounted AppImage.
fn without_package(value: &str, package: &str) -> Option<String> {
    let kept: Vec<&str> = value
        .split(':')
        .filter(|entry| !entry.is_empty() && !std::path::Path::new(entry).starts_with(package))
        .collect();
    (!kept.is_empty()).then(|| kept.join(":"))
}

/// A program from the system must not load the AppImage's own, often older, libraries,
/// Python or GTK modules: it then stops at its first missing symbol. The AppImage's start
/// script sets those for this window only, so everything started from here goes without.
pub fn outside(command: &mut Command) {
    let Some(package) = std::env::var("APPDIR").ok().filter(|dir| dir.starts_with('/') && dir.len() > 1) else {
        return;
    };
    command.env_remove("ARGV0");
    for (name, value) in std::env::vars_os() {
        let (Some(key), Some(value)) = (name.to_str(), value.to_str()) else { continue };
        if key == "APPDIR" || key.starts_with("SOSIA_") || !value.contains(&package) {
            continue;
        }
        match without_package(value, &package) {
            Some(rest) => command.env(key, rest),
            None => command.env_remove(key),
        };
    }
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

#[cfg(test)]
mod tests {
    use super::without_package;

    #[test]
    fn a_system_program_keeps_only_what_is_not_the_appimage() {
        let package = "/tmp/.mount_Sosia.abc";
        let kept = |value: &str| without_package(value, package);
        assert_eq!(kept("/tmp/.mount_Sosia.abc/usr/lib/:/tmp/.mount_Sosia.abc/lib/:"), None);
        assert_eq!(kept("/tmp/.mount_Sosia.abc/usr/bin/:/usr/local/bin:/usr/bin").as_deref(), Some("/usr/local/bin:/usr/bin"));
        assert_eq!(kept("/tmp/.mount_Sosia.abc//usr/lib/gtk-3.0"), None);
        assert_eq!(kept("/tmp/.mount_Sosia.abcdef/usr/lib").as_deref(), Some("/tmp/.mount_Sosia.abcdef/usr/lib"));
    }
}

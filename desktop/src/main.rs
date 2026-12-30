// No console window on Windows when it comes (ap-19).
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    #[cfg(target_os = "linux")]
    if std::env::args().nth(1).as_deref() == Some("--choose-twin") {
        return sosia_desktop_lib::integration::choose_folder();
    }
    if std::env::args().any(|a| a == "--no-window") {
        if let Err(reason) = sosia_desktop_lib::run_no_window() {
            eprintln!("sosia-desktop: {reason}");
            std::process::exit(1);
        }
        return;
    }
    sosia_desktop_lib::run();
}

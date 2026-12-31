// No console window on Windows (ap-19).
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    #[cfg(target_os = "linux")]
    if std::env::args().nth(1).as_deref() == Some("--choose-twin") {
        return sosia_desktop_lib::integration::choose_folder();
    }
    if std::env::args_os().nth(1).is_some_and(|a| a == "mcp") {
        // Another program asks the twin: no window, and nothing of the shell's own on stdout.
        match sosia_desktop_lib::run_mcp(std::env::args_os().skip(1)) {
            Ok(code) => std::process::exit(code),
            Err(reason) => {
                eprintln!("sosia-desktop: {reason}");
                std::process::exit(1);
            }
        }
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

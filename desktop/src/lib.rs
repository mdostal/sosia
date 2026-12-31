//! Sosia's desktop shell (ap-08), after Suada's `apps/desktop`: it starts `sosia app` with the
//! Node inside the package, waits for the one line the server writes once it listens, and shows
//! that address in a window. The server picks its own port and reports it back (see
//! `src/app/desktop.ts`), so nothing can take the port in between.
//!
//!   SOSIA_DESKTOP_READY http://127.0.0.1:<port>/#<code>
//!
//! The code works once and only travels through the pipe between the two; the window trades it
//! for the session's key. The shell never reads the twin: it passes no SOSIA_HOME, so the twin is
//! where the command line keeps it, and nothing of it is in the package. Installing, updating or
//! uninstalling the app leaves it as it was.
//!
//! When the window is closed the server gets SIGTERM and a short grace, then a kill. When the
//! shell dies without exiting (a crash, SIGKILL) the server leaves on its own: on Linux the kernel
//! sends it SIGTERM (PR_SET_PDEATHSIG), and everywhere it watches SOSIA_PARENT_PID
//! (`src/app/parent.ts`) and ends within a second.
//!
//! For scripts/package's smoke test, `--no-window` starts the server without any display and
//! prints `SOSIA_DESKTOP_CHILD <pid>`, then `SOSIA_DESKTOP_URL <address>#<code>`, and
//! `SOSIA_DESKTOP_STOPPED` after the server stopped.
//!
//! Another program asks the twin with `sosia-desktop mcp --as NAME` (or the AppImage itself): the
//! same `sosia mcp` a checkout has, on the caller's own stdin and stdout, whether the window is
//! open or not. A download has no `sosia` command, so this is its door.

pub mod integration;

use std::fs::{self, OpenOptions};
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdout, Command, Stdio};
use std::sync::mpsc;
use std::sync::{Arc, Condvar, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use tauri::{AppHandle, Manager, RunEvent, WebviewUrl, WebviewWindowBuilder};

/// The first start may upgrade an older twin; give it time.
const READY_TIMEOUT: Duration = Duration::from_secs(60);
/// Allows the local speech worker its two-second TERM/KILL grace and cleanup.
const STOP_GRACE: Duration = Duration::from_secs(5);
const READY_PREFIX: &str = "SOSIA_DESKTOP_READY ";
/// The server's own log, in the app's log folder (never the twin's folder).
const SERVER_LOG: &str = "server.log";

struct Server(Mutex<Option<Child>>);
struct Restart(Mutex<Option<(u16, bool)>>);

fn restart_package() -> Option<PathBuf> {
    if !cfg!(target_os = "linux") || std::env::var_os("SOSIA_ENTRY").is_some() || std::env::var_os("SOSIA_NODE").is_some() {
        return None;
    }
    std::env::var_os("APPIMAGE").map(PathBuf::from).filter(|p| p.is_absolute() && p.is_file())
}

/// The AppImage may have been moved or deleted since the start: then there is nothing to restart into.
fn may_restart(package: bool, automatic: bool, hidden: bool) -> bool {
    package && (!automatic || hidden)
}

fn parse_restart(line: &str) -> Option<(u16, bool)> {
    let (value, mode) = line.strip_prefix("SOSIA_DESKTOP_RESTART ")?.split_once(' ')?;
    if mode != "auto" && mode != "manual" { return None; }
    if !value.bytes().all(|b| b.is_ascii_digit()) { return None; }
    value.parse::<u16>().ok().filter(|p| *p > 0).map(|port| (port, mode == "auto"))
}

fn restart_app(package: &Path, port: u16, hidden: bool) -> Result<(), String> {
    let mut command = Command::new(package);
    integration::outside(&mut command);
    command.env("SOSIA_RESTART_PORT", port.to_string())
        .env("SOSIA_RESTART_HIDDEN", if hidden { "1" } else { "0" })
        // Never reuse the old image's mount or dynamic libraries after replacement.
        .env_remove("APPDIR").env_remove("APPIMAGE");
    #[cfg(target_os = "linux")]
    {
        use std::os::unix::process::CommandExt;
        return Err(format!("cannot restart the installed AppImage: {}", command.exec()));
    }
    #[cfg(not(target_os = "linux"))]
    Err("restart is unavailable for this package".into())
}

/// The address and code from the server's line; only a loopback address is taken.
fn parse_ready(line: &str) -> Option<String> {
    let rest = line.trim().strip_prefix(READY_PREFIX)?;
    let (url, code) = rest.split_once('#')?;
    let port = url.strip_prefix("http://127.0.0.1:")?.strip_suffix('/')?;
    if port.is_empty() || port.len() > 5 || !port.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    if code.is_empty() || !code.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_') {
        return None;
    }
    Some(format!("{url}#{code}"))
}

/// Where the packaged server is: SOSIA_ENTRY (for development), else `server/src/cli.ts` in the
/// bundle's resources. No path of the machine it was built on is compiled in.
fn server_entry(resource_dir: Option<PathBuf>) -> Result<PathBuf, String> {
    if let Some(entry) = std::env::var_os("SOSIA_ENTRY").filter(|v| !v.is_empty()) {
        return Ok(PathBuf::from(entry));
    }
    let mut candidates: Vec<PathBuf> = resource_dir.into_iter().collect();
    if let Some(appdir) = std::env::var_os("APPDIR").filter(|v| !v.is_empty()) {
        let base = PathBuf::from(appdir).join("usr");
        candidates.push(base.join("lib").join("Sosia"));
        candidates.push(base.join("lib").join("sosia-desktop"));
    }
    if let Some(dir) = std::env::current_exe().ok().and_then(|exe| exe.parent().map(Path::to_path_buf)) {
        #[cfg(windows)]
        candidates.push(dir.clone()); // portable ZIP, including --no-window
        candidates.push(dir.join("..").join("Resources"));
        candidates.push(dir.join("..").join("lib").join("Sosia"));
        candidates.push(dir.join("..").join("lib").join("sosia-desktop"));
    }
    candidates
        .into_iter()
        .map(|dir| dir.join("server").join("src").join("cli.ts"))
        .find(|entry| entry.is_file())
        .ok_or_else(|| "the package has no server (server/src/cli.ts); set SOSIA_ENTRY to run from a checkout".to_string())
}

/// Node 24: SOSIA_NODE, else the Node bundled (named sosia-node, so a .deb never takes /usr/bin/node) next to this program, else `node` on PATH.
fn node_program() -> PathBuf {
    if let Some(node) = std::env::var_os("SOSIA_NODE").filter(|v| !v.is_empty()) {
        return PathBuf::from(node);
    }
    if let Some(dir) = std::env::current_exe().ok().and_then(|exe| exe.parent().map(Path::to_path_buf)) {
        let bundled = dir.join(if cfg!(windows) { "sosia-node.exe" } else { "sosia-node" });
        if bundled.is_file() {
            return bundled;
        }
    }
    PathBuf::from("node")
}

fn open_log(dir: Option<PathBuf>) -> Result<fs::File, String> {
    let dir = dir.unwrap_or_else(std::env::temp_dir);
    fs::create_dir_all(&dir).map_err(|e| format!("cannot make the log folder: {e}"))?;
    let mut options = OpenOptions::new();
    options.create(true).append(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    options.open(dir.join(SERVER_LOG)).map_err(|e| format!("cannot open the server log: {e}"))
}

/// The file this copy is, so an update can replace it beside itself. A .deb cannot.
fn package_env() -> Vec<(String, String)> {
    if let Some(appimage) = std::env::var("APPIMAGE").ok().filter(|v| !v.is_empty()) {
        return vec![("SOSIA_PACKAGE".into(), appimage)];
    }
    if let Ok(exe) = std::env::current_exe() {
        let text = exe.to_string_lossy();
        if let Some(app) = text.split(".app/").next() {
            if text.contains(".app/") {
                return vec![("SOSIA_PACKAGE".into(), format!("{app}.app"))];
            }
        }
        if text.contains("/usr/") {
            return vec![("SOSIA_PACKAGE_KIND".into(), "deb".into())];
        }
    }
    Vec::new()
}

fn spawn_server(node: &Path, entry: &Path, log: fs::File, handle: Option<&AppHandle>) -> Result<Child, String> {
    let mut command = Command::new(node);
    integration::outside(&mut command);
    if let Some(handle) = handle { integration::configure(&mut command, handle)?; }
    command.env("SOSIA_RESTART_SUPPORTED", if handle.is_some() && restart_package().is_some() { "1" } else { "0" });
    command
        .arg(entry)
        .arg("app")
        .env("SOSIA_DESKTOP", "1")
        .env("SOSIA_PARENT_PID", std::process::id().to_string())
        .env("SOSIA_BROWSER", "none")
        .envs(package_env())
        .env("SOSIA_CLOSE_ON_EOF", if cfg!(windows) { "1" } else { "0" })
        .stdin(if cfg!(windows) || (handle.is_some() && restart_package().is_some()) { Stdio::piped() } else { Stdio::null() })
        .stdout(Stdio::piped())
        .stderr(log);

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000); // CREATE_NO_WINDOW for bundled Node
    }

    #[cfg(target_os = "linux")]
    {
        use std::os::unix::process::CommandExt;
        let parent = std::process::id() as libc::pid_t;
        // SAFETY: only async-signal-safe calls between fork and exec.
        unsafe {
            command.pre_exec(move || {
                // SIGTERM when the thread that started us dies, however it dies.
                if libc::prctl(libc::PR_SET_PDEATHSIG, libc::SIGTERM as libc::c_ulong) != 0 {
                    return Err(std::io::Error::last_os_error());
                }
                if libc::getppid() != parent {
                    libc::_exit(0);
                }
                Ok(())
            });
        }
    }

    command
        .spawn()
        .map_err(|e| format!("cannot start Sosia with {} (set SOSIA_NODE to a Node 24): {e}", node.display()))
}

/// Presence snapshots may be dropped, but a rejection must eventually unfreeze the server.
fn reply_restart(handle: &AppHandle, accepted: bool) {
    // The Windows pipe carries EOF only, never bytes.
    if cfg!(windows) { return; }
    // One write smaller than PIPE_BUF is atomic, including on the nonblocking pipe.
    let line = format!("SOSIA_DESKTOP_RESTART_{}\n", if accepted { "ACCEPTED" } else { "REJECTED" });
    loop {
        let retry = if let Ok(mut server) = handle.state::<Server>().0.lock() {
            if let Some(child) = server.as_mut() {
                if !matches!(child.try_wait(), Ok(None)) { return; }
                child.stdin.as_mut().is_some_and(|stdin| {
                    matches!(stdin.write_all(line.as_bytes()), Err(error) if error.kind() == std::io::ErrorKind::WouldBlock || error.kind() == std::io::ErrorKind::Interrupted)
                })
            } else { false }
        } else { false };
        if !retry { return; }
        // Release Server between attempts so shutdown is never blocked by backpressure.
        thread::sleep(Duration::from_millis(25));
    }
}

/// Reads the server's stdout until its ready line; the rest is drained so the pipe never fills.
fn wait_ready(stdout: ChildStdout, child_alive: impl Fn() -> bool, handle: Option<AppHandle>) -> Result<String, String> {
    let (tx, rx) = mpsc::channel::<String>();
    thread::spawn(move || {
        let mut sent = false;
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            if sent {
                if let (Some((port, automatic)), Some(handle)) = (parse_restart(&line), handle.as_ref()) {
                    let hidden = handle.get_webview_window("main").is_some_and(|w| w.is_visible().is_ok_and(|visible| !visible));
                    let accepted = may_restart(restart_package().is_some(), automatic, hidden);
                    // The server refuses all work until it hears an answer, so a no is always said.
                    reply_restart(handle, accepted);
                    if !accepted { continue; }
                    if let Ok(mut restart) = handle.state::<Restart>().0.lock() {
                        *restart = Some((port, hidden));
                    }
                    handle.exit(0);
                }
            }
            if !sent {
                if let Some(address) = parse_ready(&line) {
                    let _ = tx.send(address);
                    sent = true;
                }
            }
        }
    });
    let deadline = Instant::now() + READY_TIMEOUT;
    loop {
        match rx.recv_timeout(Duration::from_millis(200)) {
            Ok(address) => return Ok(address),
            Err(mpsc::RecvTimeoutError::Disconnected) => return Err(format!("Sosia stopped before it was ready; see {SERVER_LOG}")),
            Err(mpsc::RecvTimeoutError::Timeout) => {
                if !child_alive() {
                    return Err(format!("Sosia stopped before it was ready; see {SERVER_LOG}"));
                }
                if Instant::now() >= deadline {
                    return Err(format!("Sosia was not ready within {}s; see {SERVER_LOG}", READY_TIMEOUT.as_secs()));
                }
            }
        }
    }
}

/// SIGTERM, a short grace for the server to close its files, then a kill.
fn stop_server(child: &mut Child) {
    if let Ok(Some(_)) = child.try_wait() {
        return;
    }
    // Windows never writes to this pipe: dropping it cannot block on a stuck server.
    #[cfg(windows)]
    drop(child.stdin.take());
    #[cfg(unix)]
    {
        // SAFETY: plain kill(2) on our own child.
        unsafe {
            libc::kill(child.id() as libc::pid_t, libc::SIGTERM);
        }
    }
    let deadline = Instant::now() + STOP_GRACE;
    while Instant::now() < deadline {
        if let Ok(Some(_)) = child.try_wait() {
            return;
        }
        thread::sleep(Duration::from_millis(25));
    }
    let _ = child.kill();
    let _ = child.wait();
}

fn start(server: &Mutex<Option<Child>>, entry: &Path, log_dir: Option<PathBuf>, handle: Option<&AppHandle>) -> Result<String, String> {
    let mut child = spawn_server(&node_program(), entry, open_log(log_dir)?, handle)?;
    #[cfg(unix)]
    if let Some(stdin) = child.stdin.as_ref() {
        use std::os::fd::AsRawFd;
        // Presence is a snapshot: skip a full pipe instead of blocking shutdown on a stuck Node.
        let fd = stdin.as_raw_fd();
        let flags = unsafe { libc::fcntl(fd, libc::F_GETFL) };
        if flags < 0 || unsafe { libc::fcntl(fd, libc::F_SETFL, flags | libc::O_NONBLOCK) } < 0 {
            stop_server(&mut child);
            return Err("cannot configure the shell control pipe".into());
        }
    }
    println!("SOSIA_DESKTOP_CHILD {}", child.id());
    let _ = std::io::stdout().flush();
    let stdout = child.stdout.take().ok_or("no pipe from the server")?;
    *server.lock().map_err(|_| "the server state is poisoned")? = Some(child);
    let alive = || server.lock().ok().and_then(|mut g| g.as_mut().map(|c| matches!(c.try_wait(), Ok(None)))).unwrap_or(false);
    wait_ready(stdout, alive, handle.cloned())
}

fn take_and_stop(server: &Mutex<Option<Child>>) {
    if let Some(mut child) = server.lock().ok().and_then(|mut guard| guard.take()) {
        stop_server(&mut child);
    }
}

/// `sosia mcp` with the Node and the code in this package. On Unix this process becomes it, so the
/// caller's pipes and signals reach it directly; it ends when the caller closes its input.
pub fn run_mcp(args: impl Iterator<Item = std::ffi::OsString>) -> Result<i32, String> {
    let node = node_program();
    let mut command = Command::new(&node);
    integration::outside(&mut command);
    command.arg(server_entry(None)?).args(args);
    // Read by server_entry above; what `sosia mcp` starts itself is not part of this AppImage.
    command.env_remove("APPDIR").env_remove("APPIMAGE").env_remove("OWD").env_remove("SOSIA_PARENT_PID");
    let failed = |e: std::io::Error| format!("cannot start Sosia with {} (set SOSIA_NODE to a Node 24): {e}", node.display());
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        Err(failed(command.exec()))
    }
    #[cfg(not(unix))]
    {
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x08000000); // CREATE_NO_WINDOW for bundled Node
        }
        // There is no exec here: the server watches this process and ends with it.
        command.env("SOSIA_PARENT_PID", std::process::id().to_string());
        command.status().map(|status| status.code().unwrap_or(1)).map_err(failed)
    }
}

/// The server without a window, until SIGINT/SIGTERM/SIGHUP. For scripts/package's smoke test.
pub fn run_no_window() -> Result<(), String> {
    let stop = Arc::new((Mutex::new(false), Condvar::new()));
    let on_signal = Arc::clone(&stop);
    ctrlc::set_handler(move || {
        let (lock, cvar) = &*on_signal;
        if let Ok(mut stopped) = lock.lock() {
            *stopped = true;
            cvar.notify_all();
        }
    })
    .map_err(|e| format!("cannot handle signals: {e}"))?;

    let server = Mutex::new(None);
    let address = match start(&server, &server_entry(None)?, None, None) {
        Ok(address) => address,
        Err(reason) => {
            take_and_stop(&server);
            return Err(reason);
        }
    };
    println!("SOSIA_DESKTOP_URL {address}");
    let _ = std::io::stdout().flush();

    let (lock, cvar) = &*stop;
    let stopped = lock.lock().map_err(|_| "signal state is poisoned")?;
    let _stopped = cvar.wait_while(stopped, |s| !*s).map_err(|_| "signal state is poisoned")?;
    take_and_stop(&server);
    println!("SOSIA_DESKTOP_STOPPED");
    let _ = std::io::stdout().flush();
    Ok(())
}

fn open_window(handle: &AppHandle, address: &str) -> Result<(), String> {
    let url: tauri::Url = address.parse().map_err(|e| format!("bad address from the server: {e}"))?;
    WebviewWindowBuilder::new(handle, "main", WebviewUrl::External(url))
        .title("Sosia")
        .inner_size(1200.0, 820.0)
        .min_inner_size(720.0, 520.0)
        .visible(!(std::env::var("SOSIA_RESTART_HIDDEN").as_deref() == Ok("1") && integration::keep_running(handle)))
        .build()
        .map_err(|e| format!("cannot open the window: {e}"))?;
    Ok(())
}

pub fn run() {
    let app = tauri::Builder::default()
        // First of the plugins, so a second start ends before it starts a server.
        .plugin(tauri_plugin_single_instance::init(|handle, _args, _cwd| {
            integration::open(handle);
        }))
        .on_menu_event(|handle, event| match event.id().as_ref() {
            "sosia-open" => integration::open(handle),
            "sosia-quit" => handle.exit(0),
            _ => {}
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                let handle = window.app_handle();
                if integration::keep_running(handle) && window.hide().is_ok() {
                    api.prevent_close();
                } else {
                    handle.exit(0);
                }
            }
        })
        .manage(Server(Mutex::new(None)))
        .manage(Restart(Mutex::new(None)))
        .setup(|app| {
            let handle = app.handle().clone();
            let on_signal = handle.clone();
            ctrlc::set_handler(move || on_signal.exit(0)).map_err(|e| format!("cannot handle signals: {e}"))?;
            let entry = server_entry(handle.path().resource_dir().ok())?;
            let log_dir = handle.path().app_log_dir().ok();
            // Wait off the main thread so the event loop runs; the window opens once Sosia answers.
            thread::spawn(move || {
                let started = start(&handle.state::<Server>().inner().0, &entry, log_dir, Some(&handle));
                if let Err(reason) = started.and_then(|address| open_window(&handle, &address)) {
                    eprintln!("sosia-desktop: {reason}");
                    handle.exit(1);
                    return;
                }
                // PR_SET_PDEATHSIG counts from this thread, not from the program: when it ends, Linux
                // stops the server under the open window. So it stays for as long as Sosia runs.
                loop {
                    let visible = handle.get_webview_window("main").and_then(|w| w.is_visible().ok()).unwrap_or(true);
                    if restart_package().is_some() {
                        if let Ok(mut server) = handle.state::<Server>().0.lock() {
                            if let Some(stdin) = server.as_mut().and_then(|child| child.stdin.as_mut()) {
                                let line = if visible { b"SOSIA_DESKTOP_VISIBILITY visible\n".as_slice() } else { b"SOSIA_DESKTOP_VISIBILITY hidden\n".as_slice() };
                                let _ = stdin.write_all(line);
                            }
                        }
                    }
                    thread::sleep(Duration::from_millis(250));
                }
            });
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("sosia-desktop: cannot build the app");

    app.run(|handle, event| {
        if let RunEvent::Exit = event {
            take_and_stop(&handle.state::<Server>().inner().0);
            let restart = handle.state::<Restart>().0.lock().ok().and_then(|mut value| value.take());
            if let (Some(package), Some((port, hidden))) = (restart_package(), restart) {
                if let Err(reason) = restart_app(&package, port, hidden) { eprintln!("sosia-desktop: {reason}"); }
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::{may_restart, parse_ready, parse_restart};

    #[test]
    fn restarts_only_into_a_package_that_is_there_and_never_over_an_open_window() {
        assert!(may_restart(true, false, false));
        assert!(may_restart(true, true, true));
        assert!(!may_restart(true, true, false));
        assert!(!may_restart(false, false, false));
        assert!(!may_restart(false, true, true));
    }

    #[test]
    fn restart_accepts_only_a_real_port() {
        assert_eq!(parse_restart("SOSIA_DESKTOP_RESTART 4567 auto"), Some((4567, true)));
        for value in ["0", "65536", "-1", "12 junk", ""] {
            assert_eq!(parse_restart(&format!("SOSIA_DESKTOP_RESTART {value} manual")), None);
        }
    }

    #[test]
    fn takes_only_a_loopback_address_with_a_code() {
        assert_eq!(parse_ready("SOSIA_DESKTOP_READY http://127.0.0.1:4567/#abc_D-1").as_deref(), Some("http://127.0.0.1:4567/#abc_D-1"));
        assert_eq!(parse_ready("SOSIA_DESKTOP_READY http://example.org:4567/#abc"), None);
        assert_eq!(parse_ready("SOSIA_DESKTOP_READY http://127.0.0.1:4567/"), None);
        assert_eq!(parse_ready("SOSIA_DESKTOP_READY http://127.0.0.1:/#abc"), None);
        assert_eq!(parse_ready("Sosia is open at http://127.0.0.1:4567/"), None);
    }
}

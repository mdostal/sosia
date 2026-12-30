# Checking an AppImage update restart

This procedure needs a Linux desktop with a working tray, two signed Sosia test releases built from this change (A and newer B), and an update feed containing B. It has **not been run on Hive**: Hive has no Rust toolchain or Linux desktop, and dragon's SSH access is denied by tailnet policy. Passing the TypeScript tests is not evidence that the native AppImage restart works.

Use only a disposable home; never open a real twin. Keep both releases and the feed private to the test. Build and sign them through the existing release/package scripts; do not disable signature verification. Both builds must include the restart protocol (an older shell cannot gain new restart behavior until it is launched again).

1. Copy A to a writable absolute path, such as a new test directory's `Sosia.AppImage`. Give the copy execute permission. Set `SOSIA_HOME` to an empty test folder, isolate `XDG_CONFIG_HOME` and `XDG_CACHE_HOME`, and set `SOSIA_RELEASES` to the test feed. Start that image normally with stdout/stderr captured. Do not set `SOSIA_ENTRY` or `SOSIA_NODE`; those deliberately disable native restart. Do not use `--no-window`: the package probe deliberately disables restart too.
2. Record the `SOSIA_DESKTOP_CHILD` process ID and the loopback port shown in the desktop's address. Open Settings, check for B, and install it. Confirm the installed file is B while the running window still reports A. The restart button should appear.
3. Choose Restart. Verify the old child process is gone before a replacement listens. The new desktop must authenticate without a code prompt and report B on the **same** loopback port. An old session key must be rejected. The process must execute B from the stable AppImage path; a restart from A's `/tmp/.mount_*` resources is a failure.
4. Reset the disposable install to A and repeat installation. Enable background running, close the window into the tray, and allow the quiet restart timer to run. Verify B starts on the same port with the window still hidden. Choose Open in the tray and verify the new authenticated window appears. If a tray cannot be established on restart, a visible window is the safe fallback.
5. Repeat with a chat response streaming and with a twin write holding its folder lock. Hide the window. Neither operation may be interrupted; restart must wait until the stream/write finishes. Also keep an authenticated browser window visible: its presence must defer the automatic restart. A visible native window must always defer it.
6. Bring the native window back just as the quiet timer fires. The shell rechecks visibility and rejects an automatic restart when visible, even if the preceding presence snapshot said hidden. The server must resume accepting requests after that rejection.
7. Start the probe with `--no-window`, run the repository CLI, and try a system-managed package. Each must explain that in-app restart is unavailable, without offering a working Restart button. Stop each test process and verify its Node child has exited.

The private pipe contract is `SOSIA_DESKTOP_VISIBILITY visible|hidden` from shell to server, and `SOSIA_DESKTOP_RESTART <port> auto|manual` from server to shell. The shell answers `SOSIA_DESKTOP_RESTART_ACCEPTED` or `SOSIA_DESKTOP_RESTART_REJECTED`. Unknown presence blocks automatic restart. While an answer is pending the server refuses new work; there is no timeout that could resume writes before a delayed native restart. Losing the shell triggers the existing parent-death shutdown.

Focused checks that can run without Linux packaging:

```sh
npm test -- src/__tests__/desktop.test.ts src/__tests__/app-launch.test.ts
npm run typecheck
```

The desktop test includes a process restart on the same port, a fresh authentication code, and refusal of the previous session key. On the Linux build worker, additionally run the native unit tests and the repository's full `scripts/verify` gate, then execute the GUI procedure above. Record build versions, host, exact commands, process IDs and port results without publishing session codes, keys, or real twin data.

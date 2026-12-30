# Installing Sosia

Sosia comes as a download for Linux and for Macs with an Apple chip, on the [releases page](https://github.com/mdostal/sosia/releases). It holds everything it needs, Node included: you install nothing else.

The app is **not signed** with a paid developer account. Your computer cannot tell who made it, so it warns you the first time. That warning is expected; this page says what it looks like and how to open Sosia anyway. If you would rather not, you can build it yourself from this repo (`scripts/package`, see [CONTRIBUTING.md](../CONTRIBUTING.md#making-a-release)).

Pictures of each warning are still to come; until then the words below are the ones you will see.

## Your twin stays where it is

By default the app uses the same folder as the command line, `$SOSIA_HOME` if you set it, else `~/.local/share/sosia` (or `$XDG_DATA_HOME/sosia`). Nothing of it is inside the app. Installing, updating or removing the app never touches that folder; to remove the twin too, delete the folder yourself, after a backup.

Already have a twin? Choose **Use a twin on this computer** at first run, or **Settings → On this computer → Change folder** later. Pick the folder containing `twin.db`. Sosia opens it in place and remembers the path outside your twin. It never combines the folders. Use a twin from the same database version. If the saved folder is unavailable at startup, Sosia falls back to the default folder. An explicit `SOSIA_HOME` always wins.

**Start at login** and **Keep running when the window is closed** both start off. With the second on, use the Sosia icon in the tray or menu bar to **Open** the window or **Quit** the app. The switch only appears when the system supports the icon. Opening Sosia again also brings the window back.

## Linux

Two files, pick one:

- **`Sosia_<version>_amd64.AppImage`** runs from anywhere, with no install.
  1. Make it runnable: right-click it, **Properties → Permissions → Allow executing file as program**, or in a terminal `chmod +x Sosia_*.AppImage`.
  2. Double-click it, or run `./Sosia_*.AppImage`.

  3. To add the icon, choose **Settings → On this computer → Add to app menu**. Choose **Remove from app menu** there to undo it. Keep the AppImage where it is while the menu entry or start at login is on.

  If it says **"AppImages require FUSE to run"**, install FUSE 2 (`sudo apt install libfuse2`, called `libfuse2t64` on Ubuntu 24.04 and later), or run it without: `./Sosia_*.AppImage --appimage-extract-and-run`.

- **`Sosia_<version>_amd64.deb`** for Debian, Ubuntu and their relatives: `sudo apt install ./Sosia_*.deb`. The software centre may say the package is from an **unknown or third-party source**: that only means it is not from your distribution. Sosia then appears among your apps. `sudo apt remove sosia` removes it; it runs no scripts when it is installed or removed.

The `.deb` brings the WebKitGTK it needs. The AppImage has it inside and uses your desktop's own graphics libraries. If it closes at once on a very small system, install them: `sudo apt install libegl1 libgles2 libwayland-client0`.

Both are tried on clean Ubuntu 22.04 and 24.04 before a release (`scripts/package-try`).

## macOS

**`Sosia.app.tar`** holds `Sosia.app`, for Macs with an Apple chip (M1 or newer) and macOS 13.5 or newer, which the Node inside needs. There is no download for Intel Macs yet. It carries Apple's free ad-hoc signature, which every Mac needs to start an app at all, but no developer certificate, so Gatekeeper warns once.

1. Unpack the download and drag **Sosia** into **Applications**.
2. Open it. macOS says **"Sosia" cannot be opened because Apple cannot check it for malicious software** (older versions: **because it is from an unidentified developer**), or **"Sosia" Not Opened**. Click **Done** or **Cancel**; nothing was harmed.
3. Open **System Settings → Privacy & Security**. Near the bottom it says **"Sosia" was blocked to protect your Mac**. Click **Open Anyway** and confirm with your password.
   - On macOS 14 and older you can instead right-click (or Control-click) Sosia in Applications, choose **Open**, then **Open** again in the box that follows.
4. From then on it opens like any other app.

If macOS says **"Sosia" is damaged and can't be opened**, it is the download's quarantine mark, not damage. In Terminal:

```sh
xattr -dr com.apple.quarantine /Applications/Sosia.app
```

## Windows 11 (x64)

1. On the [releases page](https://github.com/mdostal/sosia/releases), choose **Sosia_&lt;version&gt;_windows_x64.zip** if offered. Right-click the ZIP, choose **Extract All** and pick a short folder under your own user profile. Keep the files together.
2. Open the extracted **Sosia** folder and double-click **Sosia.exe**. There is no installer. Windows 11 normally includes [Microsoft Edge WebView2](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/distribution), which displays the window.
3. SmartScreen may say **Windows protected your PC** and show **Unknown publisher**. Check the download source. Only if you trust the file, choose **More info → Run anyway**. If [Smart App Control](https://learn.microsoft.com/en-us/windows/apps/develop/smart-app-control/overview) or your organisation blocks unsigned apps, stop here. Leave those protections on.
4. Wait for **First run**. Use a standard Windows account and a local NTFS drive. By default your twin is in `%USERPROFILE%\.local\share\sosia`. Sosia uses Windows PowerShell to limit this folder and the browser start page to your account. It refuses a folder with unsafe permissions. Keep the twin outside the extracted app folder.

To update, back up the twin, close Sosia and extract the new ZIP into a **new** folder. Open the new copy and check your record before removing the old app folder. To uninstall, delete only the extracted app folder.

## What happens on first start

A window opens with **First run**: Sosia asks the name your documents use, or lets you look around a made-up twin first. The window talks only to the Sosia program on your own computer, at an address only it can use. By default, closing the window stops that program too.

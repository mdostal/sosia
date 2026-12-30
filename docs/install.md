# Installing Sosia

Sosia comes as a download for Linux and macOS, on the [releases page](https://github.com/mdostal/sosia/releases). It holds everything it needs, Node included: you install nothing else.

The app is **not signed** with a paid developer account. Your computer cannot tell who made it, so it warns you the first time. That warning is expected; this page says what it looks like and how to open Sosia anyway. If you would rather not, you can build it yourself from this repo (`scripts/package`, see [CONTRIBUTING.md](../CONTRIBUTING.md#making-a-release)).

Pictures of each warning are still to come; until then the words below are the ones you will see.

## Your twin stays where it is

The app keeps your twin in the same folder as the command line: `$SOSIA_HOME` if you set it, else `~/.local/share/sosia` (or `$XDG_DATA_HOME/sosia`). Nothing of it is inside the app. Installing, updating or removing the app never touches that folder; to remove the twin too, delete the folder yourself, after a backup.

## Linux

Two files, pick one:

- **`Sosia_<version>_amd64.AppImage`** runs from anywhere, with no install.
  1. Make it runnable: right-click it, **Properties → Permissions → Allow executing file as program**, or in a terminal `chmod +x Sosia_*.AppImage`.
  2. Double-click it, or run `./Sosia_*.AppImage`.

  If it says **"AppImages require FUSE to run"**, install FUSE 2 (`sudo apt install libfuse2`, called `libfuse2t64` on Ubuntu 24.04 and later), or run it without: `./Sosia_*.AppImage --appimage-extract-and-run`.

- **`Sosia_<version>_amd64.deb`** for Debian, Ubuntu and their relatives: `sudo apt install ./Sosia_*.deb`. The software centre may say the package is from an **unknown or third-party source**: that only means it is not from your distribution. Sosia then appears among your apps. `sudo apt remove sosia` removes it; it runs no scripts when it is installed or removed.

The `.deb` brings the WebKitGTK it needs. The AppImage has it inside and uses your desktop's own graphics libraries. If it closes at once on a very small system, install them: `sudo apt install libegl1 libgles2 libwayland-client0`.

Both are tried on clean Ubuntu 22.04 and 24.04 before a release (`scripts/package-try`).

## macOS

**`Sosia.app`**, for macOS 11 or newer. It carries Apple's free ad-hoc signature, which every Mac needs to start an app at all, but no developer certificate, so Gatekeeper warns once.

1. Unpack the download and drag **Sosia** into **Applications**.
2. Open it. macOS says **"Sosia" cannot be opened because Apple cannot check it for malicious software** (older versions: **because it is from an unidentified developer**), or **"Sosia" Not Opened**. Click **Done** or **Cancel**; nothing was harmed.
3. Open **System Settings → Privacy & Security**. Near the bottom it says **"Sosia" was blocked to protect your Mac**. Click **Open Anyway** and confirm with your password.
   - On macOS 14 and older you can instead right-click (or Control-click) Sosia in Applications, choose **Open**, then **Open** again in the box that follows.
4. From then on it opens like any other app.

If macOS says **"Sosia" is damaged and can't be opened**, it is the download's quarantine mark, not damage. In Terminal:

```sh
xattr -dr com.apple.quarantine /Applications/Sosia.app
```

## What happens on first start

A window opens with **First run**: Sosia asks the name your documents use, or lets you look around a made-up twin first. The window talks only to the Sosia program on your own computer, at an address only it can use. When you close the window, that program stops too.

Windows comes later.

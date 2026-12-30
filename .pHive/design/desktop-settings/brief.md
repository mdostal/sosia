# Installed Sosia (PANT-4432)

Hive design, one headless rendition. Extend First run and Settings in place.
Owner sign-off and native visual review remain open.

    First run, under Make my twin
    [Use a twin on this computer]

    Settings / On this computer
    Twin folder
    …/Library/Example      [Change folder]
    [ ] Start at login
    [ ] Keep running when the window is closed
    Open or quit Sosia from its tray icon.
    [Add to app menu]  →  [Remove from app menu]

## Design review and checks

Keep the existing type, text buttons, press motion and focus order. Wrap long
paths. Use labelled switches and announce errors beside the action. A native
folder choice opens immediately, cancellation keeps the current session.
When SOSIA_HOME wins show the path and reason instead of Change. Hide unavailable
actions and show menu controls only for AppImage. Only a click installs it.

## Boundaries

Check the current database format, mode and status read-only before remembering
the location outside it. Reject the demo, overlapping configuration, missing
or incompatible files. Test unchanged bytes through restart, stale sessions,
refusal without writes, independent off defaults and clean login/menu removal.
Exercise restore and focus, one server and exit within one second in package-try.
Use GTK 0.19 (MIT, already in Tauri) for the Linux folder dialog and Tauri's
tray feature. Gate with scripts/verify and scripts/package.

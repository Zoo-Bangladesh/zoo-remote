**Development Release.** Unsigned test builds, not production or staging.

## What this is

Zoo Remote remote desktop for Windows and macOS: attended support. It is a fork of
[RustDesk](https://github.com/rustdesk/rustdesk) 1.5.3 (GNU AGPL-3.0); the source is this tag.

- The person being helped reads out their Device ID. Every session needs **Accept** on their computer,
  and they can end it at any time.
- From RustDesk: screen sharing with monitor switching, keyboard and mouse control, view-only,
  clipboard, file transfer, quality settings, full screen, reconnect, recent sessions and favorites.
- New in 1.1.0: can be installed (tray / menu bar, start-up, background service), host permission
  settings shown, server moved to `core-01.infra.zooever.com`.
- The 1.0.0 pilot builds no longer connect (their server name was removed from DNS).

## Downloads

| System | Files |
|---|---|
| Windows 10/11 x64 | `…-windows-x86_64.exe` |
| macOS, Apple silicon | `…-macos-aarch64.dmg`, `.zip` |
| macOS, Intel | `…-macos-x86_64.dmg`, `.zip` |

No Windows ARM64 build, MSI or Windows portable ZIP yet.

Check a download against `SHA256SUMS`.

## Install

- **Windows:** the files are not code-signed. SmartScreen warns: *More info* > *Run anyway*.
  Run the `.exe`; it can be used as it is, or installed from inside the app. Uninstall from *Installed apps*.
- **macOS:** not signed with a Developer ID and not notarized (ad-hoc signature only). Drag
  Zoo Remote to Applications, open it once, then *System Settings > Privacy & Security > Open Anyway*.
  To be helped, allow **Screen Recording** and **Accessibility** (and **Input Monitoring** if keys do
  not arrive). To uninstall, quit and move the app to the Bin.

## Not in this release

- No Zoo IAM sign-in in the app, device dashboard, groups, organization policy, central revocation or
  server-side audit history. The code for the account API is not deployed.
- No unattended access.
- No Zoo Workspace, Central, Nexus or Notify integration.
- Anyone who has one of these builds can use the Zoo Remote ID and relay server.

## Not yet verified

The automated checks install and start the apps on Windows and macOS runners. They do **not** open a
remote session, so screen streaming, input, clipboard, file transfer, reconnection and the
macOS-to-Windows combinations have not been tested with this build.

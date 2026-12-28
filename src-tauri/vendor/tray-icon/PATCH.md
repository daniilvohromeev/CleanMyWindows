# Windows tray click compatibility

This directory contains [tray-icon 0.27.0](https://github.com/tauri-apps/tray-icon/tree/58976883e84e18874fdd1a8de5963eaeb42a7428) from the Cargo registry, including its original manifest and licenses. The dependency is selected through the Cargo patch in [CleanMyWindows](../../Cargo.toml).

The only source change is in [the Windows event handler](src/platform_impl/windows/mod.rs). When [Shell_NotifyIconGetRect](https://learn.microsoft.com/en-us/windows/win32/api/shellapi/nf-shellapi-shell_notifyicongetrect) fails, the original handler returns before dispatching any mouse button event or opening the native menu. The patch passes the existing physical cursor position with a zero-size rectangle for button events. Mouse movement still requires actual bounds. The tray icon's own rect query still reports missing geometry.

Reproduced with a temporary icon in CrossOver. See the [interactive Windows regression test](../../tests/windows_tray.rs). When upgrading Tauri, check the tray callback message number used in that test and remove this patch once upstream handles unavailable icon geometry.

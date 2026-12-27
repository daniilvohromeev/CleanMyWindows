# Native Windows verification

The 1.0.0 Windows binaries were cross-compiled. Windows-targeted Rust tests, an installer round trip in CrossOver, Playwright and mocked Tauri calls are recorded in [the audit](AUDIT.md). The checks below need real Windows sessions. They are open until evidence is recorded.

Use a disposable local account in a resettable VM or on a test PC. Keep cloud files, registry entries and sample programs isolated from personal data. Record Windows build, WebView2 version, app version, language, display scaling and pass or fail for each step. Share only redacted screenshots and logs.

| Environment | Status |
| --- | --- |
| Windows 10 x64 with WebView2 | Pending |
| Windows 11 x64 with WebView2 | Pending |

## Installation and updates

1. Compare both EXE downloads with the release's SHA-256 file. Launch the portable build from a folder with spaces and non-ASCII characters. Check that the selected language and theme survive a restart.
2. Install for the current user. Check the Start menu shortcut, the registered version and the uninstaller. Check the WebView2 prompt on a clean test image without the runtime. Declining to open the download page should leave runtime installation under user control.
3. In a separate fresh profile install 0.11.0, select Stable and check for updates. Confirm the upgrade to 1.0.0. Check that the new process starts, the version changes in Settings and saved exclusions remain active.
4. Test offline startup, cancellation, manual updates and opt-in updates on startup. Launching the portable copy should never silently overwrite its own file.
5. Exit via the tray. Uninstall and verify that the application shortcut, executable and registration disappear. An unrelated marker file in the install directory should remain.

## Window, tray and accessibility

1. Try to shrink the main window below 960 × 640. Check the minimum window and a tall window in both languages and both themes. Repeat at 100%, 125%, 150% and 200% when the display supports it.
2. Navigate with Tab, Space, Enter, Shift+F10, arrows and Escape. Check menu dismissal, modal focus, status text, screen reader labels and reduced motion. Check the selected duplicate shield against the other buttons on its row.
3. Enable the tray, click its icon and move the taskbar between displays. Check that the widget stays inside the work area. With close to tray enabled, start the app again. It should restore the same window and retain the selection.
4. Review CPU, busiest GPU engine, memory and disk data with the corresponding Windows tools. Missing sensors should be shown as unavailable. Test notifications with a threshold appropriate to the test device. Restore the original preference after the check.

## Data handling

1. Use known files in a test folder and a removable test volume. Verify the total, exact duplicate groups, photo preview and nested selection. Select a child, then its parent, then uncheck the parent. Check the total at every step.
2. Review the deletion of a test branch, change one selected file externally and confirm. Verify the refusal before any file in the changed batch is removed. Repeat after changing the drive and adding an exclusion.
3. Keep one clean duplicate, alter the retained copy and recheck protection. Confirm deletion only for expendable test data. Verify that direct deletion bypasses the Recycle Bin.
4. Enable disk snapshots. Add a known file to a subfolder. Repeat the analysis and check that its parent does not count the same growth. Clear the snapshots.
5. Test a fixture program with a private install folder and a registry key. Confirm the default empty selection of residual groups. Cancel its uninstaller, then repeat with a completed uninstall. Unrelated paths and changed registry entries should survive.
6. Use only a test OneDrive account with a verified remote copy. Compare online-only, unsynced, pinned and synced local states. Check that releasing a synced copy preserves the remote object.
7. Test a disposable startup shortcut, an ordinary app window and read-only service/task listings. Check that WinGet updates require explicit version review. Use a disposable local model for any Ollama removal test.

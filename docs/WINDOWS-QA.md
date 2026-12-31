# Native Windows verification

The 1.5.0 Preview Windows binaries were cross-compiled. Windows-targeted Rust tests, an installer round trip in CrossOver, Playwright and mocked Tauri calls are recorded in [the audit](AUDIT.md). The checks below need real Windows sessions. They are open until evidence is recorded.

Use a disposable local account in a resettable VM or on a test PC. Keep cloud files, registry entries and sample programs isolated from personal data. Record Windows build, WebView2 version, app version, language, display scaling and pass or fail for each step. Share only redacted screenshots and logs.

| Environment | Status |
| --- | --- |
| Windows 10 x64 with WebView2 | Pending |
| Windows 11 x64 with WebView2 | Pending |

## Installation and updates

1. Compare all three EXE downloads with the release's SHA-256 file. Launch the portable build from a folder with spaces and non-ASCII characters. Check that the selected language and theme survive a restart.
2. Install for the current user. Check the Start menu shortcut, both executable files, the registered version and the uninstaller. Check the WebView2 prompt on a clean test image without the runtime. Declining to open the download page should leave runtime installation under user control.
3. In a separate fresh profile install 1.4.1, select Preview and check for updates. Confirm the upgrade to 1.5.0. Check that the new process starts, the version changes in Settings and saved exclusions remain active.
4. Test offline startup, cancellation, manual updates and opt-in updates on startup. Launching the portable copy should never silently overwrite its own file.
5. Exit via the tray. Uninstall and verify that the application shortcut, executable and registration disappear. An unrelated marker file in the install directory should remain.

## Window, tray and accessibility

1. Try to shrink the main window below 960 × 880. Check the minimum window and a tall window in both languages and both themes. Repeat at 100%, 125%, 150% and 200% when the display supports it.
2. Navigate with Tab, Space, Enter, Shift+F10, arrows and Escape. Check menu dismissal, modal focus, status text, screen reader labels and reduced motion. Check the selected duplicate shield against the other buttons on its row.
3. Enable the tray, click its icon and move the taskbar between displays. Check that the widget stays inside the work area. With close to tray enabled, start the app again. It should restore the same window and retain the selection.
4. Review CPU, busiest GPU engine, memory and disk data with the corresponding Windows tools. Missing sensors should be shown as unavailable. Test notifications with a threshold appropriate to the test device. Restore the original preference after the check.

## Data handling

1. Use known files in a test folder and a removable test volume. Verify the total, exact duplicate groups, photo preview and nested selection. Select a child, then its parent, then uncheck the parent. Check the total at every step.
2. Review the deletion of a test branch, change one selected file externally and confirm. Verify the refusal before any file in the changed batch is removed. Repeat after changing the drive and adding an exclusion.
3. Keep one clean duplicate, alter the retained copy and recheck protection. Confirm deletion only for expendable test data. Verify that direct deletion bypasses the Recycle Bin.
4. Enable disk snapshots. Add a known file to a subfolder. Repeat the analysis and check that its parent does not count the same growth. Clear the snapshots.
5. Test a fixture program with a private install folder and a registry key. Check the default selection of verified program data. Confirm that saves, documents and changed objects are protected. Cancel its uninstaller, then repeat with a completed uninstall. Unrelated paths and changed registry entries should survive.
6. Use only a test OneDrive account with a verified remote copy. Compare online-only, unsynced, pinned and synced local states. Check that releasing a synced copy preserves the remote object.
7. Test a disposable startup shortcut, an ordinary app window and read-only services and an eligible test task. Check that WinGet updates require explicit version review. Use a disposable local model for any Ollama removal test.

## Disk deletion in 1.5.0 Preview

1. Create a disposable directory with empty folders, nested files, Unicode names and at least 8,000 small files. Keep an unrelated marker file outside it. Run Disk Analysis on this test directory's parent.
2. Cancel a pending check using the button and again using Escape. Immediately open a sibling, go back and retry. Confirm that all data remains and the next review belongs to the new selection.
3. Change only the folder timestamp. Confirm that matching contents still pass. Add a file after previewing a multi-folder selection. Confirm and verify that no branch is deleted. Recheck only those folders, verify the new file is listed, then cancel. Rescan the same drive manually and check the breadcrumb. Remove the last folder outside the app and rescan again to test the fallback to the nearest surviving parent.
4. Lock a test file exclusively. Verify that a failure stays visible, reports any confirmed removals and never marks the job as complete. Release the lock, rescan, and check the new selection before confirming.
5. Check the counter and time estimate on a slow volume. Compare the remaining map to the filesystem and verify that the unrelated marker and any protected or changed items survived. Test with reduced motion and Narrator.

## Theme selection in 1.5.0 Preview

1. Open a 1.4.1 profile with different light and dark palettes. Check that the active palette at first launch becomes the theme for both modes, including when WebView2 reports a different initial appearance from Windows.
2. Select either half of a preview. With System default enabled, switch the Windows theme twice. Verify the main window, open popup and tray widget. The palette stays selected while the mode changes.
3. Pin light mode, change the palette and restart. Switch to dark and check the same palette. Clearing history must preserve the palette. Resetting preferences should restore Windows Blue.
4. Verify one radio group with six choices, Tab, arrow keys and visible focus at 125%, 150% and 200% DPI. Test Windows contrast themes, Narrator and the full-screen display-cleaning surface.

## Lists and disk map in 1.5.0 Preview

1. Scroll through more than 140 installed programs. Test the wheel, scrollbar, Page Down, End and Tab. Check selection, focus and scroll position across each batch, list filtering, nested folders and the last action at both bottom corners.
2. Hover a small circle and move onto its tooltip. Check the full name, size and percentage. Press Escape, focus the circle with the keyboard and use Shift+F10. Check a dense folder, a long filename and the personal and cloud maps. The row action menu should remain reachable without hovering.
3. At 125% and 150% scaling, repeat in both languages. Verify that long names wrap without native scrollbars and that hovering never moves the circles.

## Navigation and motion in 1.3.0 Preview

1. Confirm all 12 buttons fit at the minimum size without a scrollbar. Verify a 60 CSS pixel pitch within each group. Resize vertically and switch between displays at different DPI settings. Try a 1366 × 768 desktop and a 1080p screen at 125% with the taskbar visible. The main view should fit the work area. The tray widget keeps its own dimensions.
2. Start a scan. Visit another section until the scan finishes. Check that the selected section stays open and the scanning icon now offers results. Return to the scan and press Enter on a result. Return using the keyboard and verify focus lands on the originating panel.
3. On disposable fixtures, test a successful cleanup, an interrupted scan and an item changed after selection. The progress indicator should become a check only after verified completion. Check the visible receipt and remaining selection.
4. Toggle reduced motion in the system and in the app separately. Check a running scan, transitions in both directions, and completion feedback. Confirm with Narrator that each status belongs to the correct navigation button.

## Release-specific checks for 1.2.0 Preview

Use the [13 release checks](FEATURES.md#release-checks) to record results. CrossOver covers the installer payload and registration. The following still require Windows.

1. Start 1.0.0 with a saved theme, language, permanent exclusion and an unrelated marker in the program directory. Upgrade through the Preview channel, confirm the new app launches once and run the installed console with `--version --json`. Ensure the exclusion is respected in both programs. Test the disabled tray update setting while the window is hidden and the manual mode with a network monitor.
2. Select a temporary file, clear its check mark, visit the summary and reopen the same plan. Ensure it stays deselected. Filter a three-package WinGet selection to one package. Only the match should appear in the confirmation. Cancel and clear the search to recover the other marks.
3. Exercise an MSI, a standalone EXE installer and an eligible Store package. Cancel before modifying any data in one run. In another run leave one shared folder, edit a test registry entry after review and simulate a restart request. Check each outcome against the final review.
4. Use two disposable OneDrive tenants with pinned, unsynced, unknown and verified copies. Verify the remote original independently before and after releasing a local copy. Test interrupted sync and a disconnected volume. Keep cloud deletions limited to expendable single-file samples with a separate backup.
5. For [web access](ONLINE.md) test login cancellation, switching identities on a second consent screen, token expiry, interrupted requests and disconnect. Check Gmail filters, protected labels and hidden selection before any change. Never include a real message, token or account name in the report.
6. In fresh Chrome and Edge profiles, test [Browser Care](BROWSER-CARE.md) with no optional permissions, a rejected permission, a paired desktop and a disconnected desktop. Verify a download with and without messenger attribution, a private window, a moved file and a modified file.
7. Test a valid transition for an owned scheduled task. Repeat after changing its principal. A system service, multi-action task or busy target must stay protected. Check that the Explorer command opens a review without running the selected program.
8. Check the screen cleaning mode with mixed DPI, a mirrored display and a secondary monitor left of the primary display. Test Escape, visible exit, timeout and disconnected monitor recovery. Close the app fully and confirm the tray and screen windows also exit.
9. Run the [same-tree benchmark](DISK-BENCHMARK.md) and a separate cold and warm scan on SSD and HDD. Record first useful UI progress, time to usable map, errors, memory and cancellation latency. Report changes in coverage separately from changes in throughput.

## In-app management checks

Use a fresh snapshot for each destructive exercise. Avoid production devices, managed networks and accounts with real data.

1. From My Tools, open Camera, Microphone, Location, Storage, Windows Update and Microsoft Store. Check the in-app screen, query restoration and keyboard focus. Opening folders and selecting sources must preserve the underlying review.
2. Run an unsupported interactive-only fixture. Check that the product stays installed, the report explains why, and no Settings, Explorer, Store or wizard window opens. Decline an administrator prompt for a machine MSI. Check that cleanup never begins.
3. Review a package with a local test cache, then change its version before confirming. Verify the refusal. Repeat on the same version and inspect the removal report for the current account only.
4. Review two similarly named Recycle Bin entries. Delete one and verify its original location, the other entry and its restore metadata. Confirm an entire disposable volume once. Keep one thumbnail cache open for exclusive access and verify that it is skipped.
5. Exercise two adapters with similar profile names. Connect to one after review. Recheck active, policy-managed and unknown states. Revoke and restore an explicitly allowed test package capability, then verify the effective permission after restarting the package. Test policy-managed and desktop apps separately.
6. Confirm the search service handles a reindex request. Test the disabled, running and queued states of built-in maintenance tasks without changing their schedules.
7. Test a changed revision, license change, blocked source, denied UAC request and pending reboot on a disposable Windows Update image. Run an eligible msstore update in a separate test account and verify the installed version, including an offline rerun.

The isolated Windows Installer and NSIS tests require disposable accounts. The MSI fixture writes a single test value. The NSIS fixture exits unless its own test path and silent flag match.

```powershell
$env:CMW_TEST_MSI = '1'
makensis.exe tests\fixtures\quiet-uninstall.nsi
$env:CMW_TEST_NSIS = (Resolve-Path tests\fixtures\CmwUninstallFixture.exe).Path
cargo test --locked --manifest-path src-tauri/Cargo.toml --release --lib removal:: -- --include-ignored --test-threads=1
```

## Tray and settings regression check

The Windows tray test creates a temporary test icon on an interactive desktop. It sends the four button messages to its own window, checks delivery and dismisses its own context menu without selecting any command.

```powershell
cargo test --locked --manifest-path src-tauri/Cargo.toml --release --test windows_tray -- --ignored --nocapture
```

1. Try left and right clicks with the icon both pinned and in the overflow area. Left-click once, wait for the first readings and verify the popup remains open. Check its position on each screen. Open a detail, press Escape twice and reopen it.
2. With the widget open, right-click the icon. Only one native menu should remain. Choose **Show widget**, dismiss the widget by clicking elsewhere and try **Settings → Monitor and notifications → Show widget**. Opening the main app should dismiss the popup. Disabling the monitor should remove the icon.
3. At 960 × 880, open Settings and search for **About** and **Feedback** separately. The About description should appear only for the first search. Verify the About heading, body, version and no-match result use the same inset as other settings. Repeat in Russian and with a larger window.

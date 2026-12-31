# Changelog

## [1.5.0](https://github.com/daniilvohromeev/CleanMyWindows/releases/tag/v1.5.0)

- Recheck a changed folder without rescanning the drive. A folder timestamp alone no longer blocks deletion. Files added after confirmation require a fresh review.
- Keep your place when rescanning the same drive, or return to the closest surviving parent folder.
- Scroll to load more apps, nested items, disk search results, messages and cloud files. Interrupted network requests can be retried.
- Pick a single theme from six split previews. The separate Theme setting controls light, dark or system mode. Existing profiles keep the active palette.

## [1.4.1](https://github.com/daniilvohromeev/CleanMyWindows/releases/tag/v1.4.1)

- Cancel a disk check and immediately browse or retry. A late response cannot replace a newer review.
- Folder checks use directory metadata. See progress for each stage, including file and folder counts and an estimated time remaining when enough samples are available.
- Deletion rechecks the selection and only counts confirmed removals. When a file is busy or a folder remains, the dialog reports the path, reason and confirmed count.

## [1.4.0](https://github.com/daniilvohromeev/CleanMyWindows/releases/tag/v1.4.0)

- Choose light and dark themes independently in **Settings → Interface**. Preview Aurora, Ocean, Nordic, Forest and Sunset alongside the original Windows Blue.
- Follow the Windows colour scheme or pin a mode. The main window and tray monitor share the selection. Existing profiles keep their original appearance.

## [1.3.1](https://github.com/daniilvohromeev/CleanMyWindows/releases/tag/v1.3.1)

- Centre **Show more** and leave room for the entire button and focus ring in long lists, nested groups and reports.
- Replace the disk map’s bottom panel with a tooltip that wraps long names. Open actions from the row, by right-click or with **Shift + F10**. Use **Esc** to dismiss the tooltip.

## [1.3.0](https://github.com/daniilvohromeev/CleanMyWindows/releases/tag/v1.3.0)

- Follow a scan from any section. The active panel expands, the sidebar shows progress and successful actions receive a checkmark.
- Open a result and return to the same panel with keyboard focus intact. The section icon travels with the panel. Reduced motion keeps all progress and task states visible.
- Keep all 12 navigation buttons visible without scrolling. The default window is 1200 × 900. On smaller desktops the app scales its 960 × 880 minimum layout to the available work area.
- Review confirmed cleanup totals and clear completed selections. Try the downloadable offline HTML demo on sample data or watch the 24-second video in both themes.

## [1.2.0](https://github.com/daniilvohromeev/CleanMyWindows/releases/tag/v1.2.0)

- Uninstall supported desktop apps and Microsoft Store packages inside CleanMyWindows. Review program files, settings, registry entries and shortcuts before confirming. Personal files and game saves require a separate choice for desktop apps.
- Recheck the installation and its leftovers after removal. Keep shared or changed items and report what happened. Stop on cancellation or unsupported silent removal.
- Browse and select folders, clear thumbnail caches, manage eligible permissions, forget disconnected Wi-Fi networks and start maintenance tasks in the app.
- Review Windows and Store updates, install supported versions in the background and report pending restarts. Windows can still request administrator approval.

## [1.1.1](https://github.com/daniilvohromeev/CleanMyWindows/releases/tag/v1.1.1)

- Deliver tray clicks even when the shell cannot locate the icon. Left-click opens the monitor and right-click opens its menu.
- Keep the widget open during short focus changes at startup. Add Show widget to the tray menu and Settings, with a fallback in the main window.
- Align the About heading, description and version with the rest of Settings. Keep the section out of unrelated search results.

## [1.1.0](https://github.com/daniilvohromeev/CleanMyWindows/releases/tag/v1.1.0)

- Keep Smart Scan selections across the summary and plan. Review coverage, exclusions and retryable failures.
- Compare duplicate files and similar images, group leftovers in a tree, and review multiple folders on the disk map.
- Inspect installation data, registry traces and shared resources. Filter WinGet updates before reviewing a batch.
- Manage personal startup items and eligible scheduled tasks. Review sensor history, alerts, monthly totals and local model storage.
- Add optional Browser Care, cloud and Gmail connections, a screen cleaning mode and a standalone CLI.
- Align file artwork, controls, counters and selection states across both themes and languages.

## [1.0.0](https://github.com/daniilvohromeev/CleanMyWindows/releases/tag/v1.0.0)

- Bring together reviewed cleanup plans, local volume analysis, file previews, duplicate protection, game libraries, app traces, WinGet updates and optional health monitoring.
- Default new installs to the Stable channel and preserve an explicit Preview preference. Reopening the app restores the existing window.
- Keep illustrations inside the Smart Scan panels. Align duplicate shields, OneDrive statuses, group sizes and folder menus across both languages and themes.
- Check WebView2 registration at setup and retain the uninstall entry when the running app cannot be removed.

## [0.11.0](https://github.com/daniilvohromeev/CleanMyWindows/releases/tag/v0.11.0)

- Inspect CPU, GPU, memory, network, battery and storage readings. Review third-party services and tasks without modifying them.
- Enable the tray monitor, close-to-tray option, resource warnings, scan reminders and app removal hints independently. The widget only estimates cleanup candidates.
- Compare local folder-size snapshots, visit changed folders on the map and filter activity by date. Disk snapshots and app-name history are opt-in.
- Unify vector folders, dropdowns and command menus. Give disk checkboxes their own column and verify tray and list alignment in both themes.

## [0.10.0](https://github.com/daniilvohromeev/CleanMyWindows/releases/tag/v0.10.0)

- Build and confirm a Smart Scan action plan, switch between quick and full scans and inspect app-specific cleanup rules.
- Review multiple browser profiles and use explicit, verified WinGet updates. Inspect developer storage and manage local Ollama models.
- Center icon buttons and align OneDrive statuses in both themes.

## [0.9.0](https://github.com/daniilvohromeev/CleanMyWindows/releases/tag/v0.9.0)

- Preview raster images and text locally. Filter by size, age and type, choose the copy to keep and review visually similar photos.
- Select across folders in Disk Analysis. Review each path and remove overlapping selections only once.
- Explore OneDrive storage and limit release requests to confirmed synced local copies.

## [0.8.0](https://github.com/daniilvohromeev/CleanMyWindows/releases/tag/v0.8.0)

- Choose a local drive or folder, search the full map and verify drive identity before cleanup.
- Inspect MSIX packages, Steam and Epic manifests, game folders and portable libraries.
- Check for installations across fixed drives and block uncertain cleanup when a tracked library is offline.

## [0.7.3](https://github.com/daniilvohromeev/CleanMyWindows/releases/tag/v0.7.3)

- Restrict deletion to the current filter and review all selected items explicitly.
- Start uninstall reviews with no related data selected. Support persistent and session exclusions.
- Verify duplicate content and independent file identities. Show scan coverage and per-file failures.

## [0.7.2](https://github.com/daniilvohromeev/CleanMyWindows/releases/tag/v0.7.2)

- My Files now groups results into expandable branches. Select whole folders, subfolders or individual files. Search limits branch selection to matching results.
- Leftovers groups files by application and location and removes newly empty app directories after verifying the selected files.
- Duplicate groups protect the last copy. The confirmation dialog groups selected files by full root path and lists relative paths beneath it.

## [0.7.1](https://github.com/daniilvohromeev/CleanMyWindows/releases/tag/v0.7.1)

- Leftovers now checks nested game caches and logs, separates titles under studio folders, and rechecks EXEs at the start of each search.
- The Windows package check considers temporary files in LocalCache and TempState only after confirming the package is absent.
- Search across candidates and excluded folders. The latter show why cleanup was skipped. Choose a minimum age of 1, 7, 30 or 90 days.
- Known game save, profile and settings directories stay protected.

## [0.7.0](https://github.com/daniilvohromeev/CleanMyWindows/releases/tag/v0.7.0)

- Added system locale detection, Russian and English, signed in-app updates and two update channels.
- Added parallel disk analysis and a confirmation step for deletion from the map.

## [0.6.1](https://github.com/daniilvohromeev/CleanMyWindows/releases/tag/v0.6.1)

- Kept bubbles separated during zoom and resize. Moved details below the map.

## [0.6.0](https://github.com/daniilvohromeev/CleanMyWindows/releases/tag/v0.6.0)

- Added interactive folder maps for the system volume and personal files.

## [0.5.0](https://github.com/daniilvohromeev/CleanMyWindows/releases/tag/v0.5.0)

- Added whole-volume analysis, leftover detection, startup controls and task management.

[Earlier previews](https://github.com/daniilvohromeev/CleanMyWindows/releases)

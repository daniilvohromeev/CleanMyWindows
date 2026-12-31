<p align="center"><a href="README.md">Русский</a> &nbsp;&nbsp;&nbsp; <b>English</b></p>

<p align="center">
  <img src="docs/images/banner-en.svg" width="100%" alt="CleanMyWindows. Disk cleanup and file management for Windows">
</p>

<p align="center">
  <b>See what occupies your disk and review each file before removing it.</b>
</p>

<p align="center">
  <a href="https://github.com/daniilvohromeev/CleanMyWindows/releases/tag/v1.5.0"><b>Download 1.5.0 Preview</b></a> &nbsp;&nbsp;&nbsp;
  <a href="https://github.com/daniilvohromeev/CleanMyWindows/releases/tag/v1.0.0">Stable 1.0.0</a> &nbsp;&nbsp;&nbsp;
  <a href="docs/GUIDE.ru.md#gallery">Screenshots</a> &nbsp;&nbsp;&nbsp;
  <a href="CHANGELOG.md">Changelog</a> &nbsp;&nbsp;&nbsp;
  <a href="CONTRIBUTING.md">Build and test</a>
</p>

<p align="center">
  <img src="docs/images/tour.webp" width="100%" alt="Smart Scan, file review, cleanup progress and a receipt using sample data">
  <br><sub>Recorded in demo mode &nbsp;&nbsp; <a href="docs/images/tour.webp">WebP 1800 × 1350</a> &nbsp;&nbsp; <a href="docs/images/tour.gif">GIF</a> &nbsp;&nbsp; <a href="docs/images/english-light.png">Light theme</a></sub>
</p>

**[Try the offline demo](https://github.com/daniilvohromeev/CleanMyWindows/releases/download/v1.5.0/CleanMyWindows-Preview.html)** &nbsp;&nbsp; [Watch the 25-second preview](https://github.com/daniilvohromeev/CleanMyWindows/releases/download/v1.5.0/CleanMyWindows-1.5.0.mp4)

Download the HTML file and open it in your browser. Scan, inspect results and run a cleanup plan on sample data. The demo works offline and leaves your files untouched.

## Installation

CleanMyWindows is a Rust and Tauri 2 desktop utility for Windows 10 and 11 x64. The graphical interface needs [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/). English and Russian are supported. Language and theme follow Windows until you change them.

| Version 1.5.0 Preview | Contents |
| --- | --- |
| [Installer](https://github.com/daniilvohromeev/CleanMyWindows/releases/download/v1.5.0/CleanMyWindows-Setup-x64.exe) | Desktop app and console in the current user's profile |
| [Portable app](https://github.com/daniilvohromeev/CleanMyWindows/releases/download/v1.5.0/CleanMyWindows-x64.exe) | Desktop interface without installation |
| [Standalone CLI](https://github.com/daniilvohromeev/CleanMyWindows/releases/download/v1.5.0/CleanMyWindows-CLI-x64.exe) | [Terminal commands](docs/CLI.md) and JSON reports without WebView2 |

**Confirmed local file removal bypasses the Recycle Bin.** Try the app with disposable data first. These executables have no Authenticode signature. [Verify your download](SECURITY.md) against the [release checksums](https://github.com/daniilvohromeev/CleanMyWindows/releases/download/v1.5.0/SHA256SUMS.txt). In-app updates verify the Tauri signature and the signed version.

This preview was tested using Chromium, PowerShell fixtures and CrossOver. [Native Windows and live account testing](docs/WINDOWS-QA.md) is still pending. The default update channel remains Stable. To try the preview from an installed 1.0.0 copy, open Settings, select the Preview channel under Updates, then choose **Check**.

## Light and dark themes

In **Settings → Interface**, select one of six themes. Each preview shows its light version on the left and dark version on the right. Choose a mode separately under **Theme**. With **System default**, the app and tray monitor switch together when Windows changes modes.

[![Windows Blue, Aurora, Ocean, Nordic, Forest and Sunset. Each pair shows light on the left and dark on the right](docs/images/themes.webp)](docs/ASSETS.md#themes)

[Try the theme picker offline](https://github.com/daniilvohromeev/CleanMyWindows/releases/download/v1.5.0/CleanMyWindows-Themes.html) &nbsp;&nbsp; [Compare previews](docs/images/theme-choices-dark.png)

## Explore the whole drive

Pick a local volume or directory. Larger circles represent larger objects. Hover for names and sizes, open a folder to zoom in, or search the whole map. Right-click and **Shift + F10** open actions. Select several branches in the list to review them together.

![From the system volume to nested folders](docs/images/map.webp)

Press **Esc** to cancel a check and keep browsing. If a folder changes, the app refreshes the selected branch. A change after confirmation requires a fresh review. A full rescan of the same drive returns you to the current folder or the closest parent still on disk. [Try the disk map offline](https://github.com/daniilvohromeev/CleanMyWindows/releases/download/v1.5.0/CleanMyWindows-Disk.html)

File size, allocated disk space and the change in free space can differ. The app checks paths and volume identity before applying a selection. [Disk scan benchmark and source](docs/DISK-BENCHMARK.md).

## Review duplicates and leftovers

| Keep a copy | Review a game folder |
| --- | --- |
| [![Pin a duplicate and select the other copies](docs/images/duplicates-light.png)](docs/images/duplicates-light.png) | [![Pick individual branches of a former installation](docs/images/remnants-en.png)](docs/images/remnants-en.png) |

Pin the copy to keep with the blue shield. In **Leftovers**, select a branch or expand it to inspect individual files. A missing executable alone cannot establish that a file is safe to remove. Check excluded folders to see why an item was skipped. [Report a missed or incorrect suggestion](https://github.com/daniilvohromeev/CleanMyWindows/issues/new?template=01-leftovers.yml).

## Uninstall applications

More rows appear as you scroll. Your selection and scroll position stay in place. [Try a list of 161 apps offline](https://github.com/daniilvohromeev/CleanMyWindows/releases/download/v1.5.0/CleanMyWindows-Lists.html)

Choose **Delete** next to an app and review the linked files, shortcuts and registry entries. Once you confirm, CleanMyWindows runs the supported background uninstaller, verifies that the app is gone and removes the selected leftovers. The report explains which items were kept.

| App data | Registry entries |
| --- | --- |
| [![Review app data](docs/images/uninstall-en.png)](docs/images/uninstall-en.png) | [![Registry entries in light mode](docs/images/registry-en-light.png)](docs/images/registry-en-light.png) |

Windows may ask for administrator approval. If there is no verified quiet method, the operation stops with an explanation. The app leaves the data in place.

## Tools and results

The [active section](docs/images/scan-light.png) expands as the scan progresses. Switch sections and follow progress in the sidebar. A small light shows where results are ready to review. A check confirms a [completed action](docs/images/receipt.png).

| Area | Actions |
| --- | --- |
| [Smart Scan](docs/images/plan.png) | Choose sources, review coverage, deselect items and return to the same plan |
| [Cleanup](docs/images/clean.png) | Inspect app caches, temporary data and logs using a [versioned rule catalog](src/rules.json) |
| [Updates](docs/images/system-updates-en.png) | Check Windows, Microsoft Store and WinGet, review an individual update and verify its result |
| [Storage](docs/images/device-storage-light.png) | Compare volumes, browse folders, clear thumbnail caches and review the Recycle Bin |
| [Privacy](docs/images/permissions.png) | Revoke supported app permissions or forget a disconnected Wi-Fi network |
| [Performance](docs/images/launch-filters.png) | Manage personal startup items, use the built-in task manager and inspect service dependencies |
| [Monitor](docs/images/tray-en.png) | Inspect CPU, memory, GPU, drive and network readings or start a scan |
| [Activity](docs/images/monthly.png) | Compare months, review operation results and see [folder growth](docs/images/growth.png) |

| Tray monitor | PC health |
| --- | --- |
| [![Tray monitor and quick scan](docs/images/tray-en.png)](docs/images/tray-en.png) | [![Resource charts and disk usage](docs/images/health-en.png)](docs/images/health-en.png) |

## Optional connections

Local scans work without an online account. [OneDrive, Google Drive, Dropbox and Gmail](docs/ONLINE.md) web access requires your own registered OAuth client. Releasing a verified local OneDrive copy keeps the cloud original. Removing an online original requires a separate review and affects synced devices. Gmail archive and trash are separate operations.

[Browser Care for Chrome and Edge](docs/BROWSER-CARE.md) is an optional unpacked extension. Review duplicate tabs, pause inactive pages and manage site data with browser permissions. Check browser sync before clearing history or site data.

| Gmail subscriptions | Browser tabs |
| --- | --- |
| [![Reviewing senders in Gmail](docs/images/mail-en.png)](docs/images/mail-en.png) | [![Reviewing tabs in Chrome](docs/images/browser-tabs-en.png)](docs/images/browser-tabs-en.png) |

## Try the browser demo

With Node.js 22.18 or later and npm installed, run the following commands in the repository. The demo uses [sample data](src/preview.ts) and cannot remove local files.

```sh
npm ci
npm run dev
```

Open the [local app](http://127.0.0.1:1420/). [Development](CONTRIBUTING.md) &nbsp;&nbsp; [Feature review in Russian](docs/FEATURES.md) &nbsp;&nbsp; [Design system](DESIGN.md) &nbsp;&nbsp; [Security](SECURITY.md)

<p align="center"><a href="README.md">Русский</a> &nbsp; / &nbsp; <b>English</b></p>

<p align="center">
  <img src="docs/images/banner-en.svg" width="100%" alt="CleanMyWindows">
</p>

<p align="center">
  <a href="https://github.com/daniilvohromeev/CleanMyWindows/releases/tag/v1.0.0"><img alt="1.0.0" src="https://img.shields.io/badge/release-v1.0.0-0969da?style=flat-square"></a>
  <img alt="Windows 10 and 11 x64" src="https://img.shields.io/badge/Windows-10%20%2F%2011%20x64-227ce6?style=flat-square">
  <img alt="Rust" src="https://img.shields.io/badge/Rust-core-d26c43?style=flat-square&amp;logo=rust">
  <img alt="Tauri 2" src="https://img.shields.io/badge/Tauri-2-218e9b?style=flat-square&amp;logo=tauri">
  <img alt="React and TypeScript" src="https://img.shields.io/badge/React-TypeScript-3468a8?style=flat-square&amp;logo=react&amp;logoColor=white">
</p>

<p align="center">
  <strong>See what takes up disk space and choose which files to remove.</strong>
</p>

<p align="center">
  <a href="https://github.com/daniilvohromeev/CleanMyWindows/releases/download/v1.0.0/CleanMyWindows-Setup-x64.exe"><strong>Download installer</strong></a> &nbsp; · &nbsp;
  <a href="https://github.com/daniilvohromeev/CleanMyWindows/releases/download/v1.0.0/CleanMyWindows-x64.exe">Portable EXE</a> &nbsp; · &nbsp;
  <a href="CHANGELOG.md">Changelog</a> &nbsp; · &nbsp;
  <a href="docs/GUIDE.ru.md#gallery">Gallery</a> &nbsp; · &nbsp;
  <a href="CONTRIBUTING.md">Contribute</a>
</p>

<p align="center">
  <img src="docs/images/tour.webp" width="100%" alt="Smart Scan, scan results and disk analysis">
  <br><sub>Demo data · <a href="docs/images/tour.webp">1740 × 1140 WebP</a> · <a href="docs/images/tour.gif">GIF</a> · <a href="docs/images/home.png">Screenshot</a></sub>
</p>

> [!IMPORTANT]
> **1.0.0 for Windows 10 and 11 x64.** Requires [WebView2](https://developer.microsoft.com/microsoft-edge/webview2/). The executables have no Authenticode signature. [Verify your download](SECURITY.md). Tested in Chromium and CrossOver. [Native Windows verification is pending](docs/AUDIT.md). Confirmed file deletion **bypasses the Recycle Bin**.

## Explore your disk

Open **Disk Analysis**, choose a volume or local folder, then click a bubble to explore it. Hover over a small bubble to see its name, size and share of the parent folder. Right-click a bubble or use ⋯ in the list to open File Explorer, copy the path or review a deletion.

![Navigating the system volume and nested folders](docs/images/map.webp)

| Screen | What you can do |
| --- | --- |
| [Smart Scan](docs/images/care-light.png) | Choose a quick or full scan, review the action plan, and confirm the selected tasks |
| [My Files](docs/images/duplicates.png) | Compare duplicates and similar photos, press Space to preview files and choose entire branches |
| [Applications](docs/images/registry-light.png) | Review games, WinGet updates and verified leftovers including registry entries |
| [Performance](docs/images/startup-light.png) | Manage startup items and see process memory and CPU usage |
| [OneDrive](docs/images/cloud.png) | Free up local storage while keeping synced files online |

## PC health and disk history

Open **Performance → PC health** for resource usage and available drive health indicators. Enable the **Tray monitor** to see a compact summary while the app runs. To track folder growth, open **Disk Analysis → Disk changes**, save a first snapshot and analyze the same location later. Sensors depend on hardware support. Monitoring and snapshots are off by default.

| Tray monitor | PC health |
| :-: | :-: |
| [![Compact resource monitor](docs/images/tray-en.png)](docs/images/tray-en.png) | [![Resource details](docs/images/health-en.png)](docs/images/health-en.png) |

## File trees

In **My Files**, click a folder to expand it or check its box to select all eligible files in that branch. A dash means some files are selected. When searching, checking a folder selects only matching files. The Duplicates tab groups identical files and protects the last copy.

### Leftovers

Each app or game has its own branch. Select the app, a subfolder or individual files. After rechecking, the app removes selected leftovers and their newly empty app folders. In other personal folders, only selected files are removed.

In **My Files → Leftovers**, search for a game, publisher or part of a path. The scanner checks nested caches, logs and crash dumps in AppData. **Excluded folders** explains why a folder was skipped. For recently uninstalled apps, try reducing the minimum age from 30 days to 7 and scanning again.

| Cleanup candidates | Excluded folders |
| :-: | :-: |
| [![Reviewing files](docs/images/remnants-en.png)](docs/images/remnants-en.png) | [![Reasons for exclusions](docs/images/excluded-en-light.png)](docs/images/excluded-en-light.png) |

EXE names, processes and Windows registrations help identify active apps. Apps on other drives may be missed. Nothing is selected by default. [Report an incorrect result](https://github.com/daniilvohromeev/CleanMyWindows/issues/new?template=01-leftovers.yml).

## Preferences

The app follows the Windows locale and theme. Choose English or Russian, and switch between light and dark themes. Stable release notifications are on by default. Choose Preview to receive pre-releases. Installed copies can opt in to updates at launch. The updater verifies a Tauri signature bound to the release version.

| Light | Dark |
| :-: | :-: |
| ![Preferences](docs/images/english-light.png) | ![Preferences](docs/images/english.png) |

## Try the browser demo

With Node.js 22.12+ and npm, run the demo on in-memory examples. It has no access to the native cleanup commands.

```sh
git clone https://github.com/daniilvohromeev/CleanMyWindows.git
cd CleanMyWindows
npm ci
npm run dev
```

The Windows app is cross-compiled on macOS. Testing includes Rust fixtures, Windows binaries in CrossOver and Chromium UI tests. Installation, WebView2 and updates still need verification on a Windows machine.

[Build and test](CONTRIBUTING.md) · [Releases](https://github.com/daniilvohromeev/CleanMyWindows/releases) · [Feedback](https://github.com/daniilvohromeev/CleanMyWindows/issues/new/choose) · [Security](SECURITY.md)

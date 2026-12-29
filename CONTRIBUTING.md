# Contributing to CleanMyWindows

English and Russian are both welcome. [Report an issue](https://github.com/daniilvohromeev/CleanMyWindows/issues/new/choose) or open a pull request with a focused change. Use [private reporting](SECURITY.md) for security issues.

## Browser demo

Use Node.js 22.18+ with npm. The browser demo uses in-memory examples in [preview.ts](src/preview.ts), so you can test the interface without changing Windows files.

```sh
npm ci
npm run dev
```

Open the URL printed by Vite. Use `?tray=1` for the compact window. Use `?demoUpdate=1` and select the Preview channel to simulate an update.

## Desktop development

Use Windows x64, the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/), Rust stable with MSVC, the Windows SDK and WebView2. Run `npm run tauri dev` to use the native backend. Native operations affect real files and Windows settings. Use a disposable Windows profile and temporary fixtures.

## Checks

```sh
npm run build
npx playwright install chromium
npm run test:assessment
npm run test:ledger
npm run test:profile
npm run test:usage
npm run test:mail
npm run test:browser
npm run test:jobs
npm run test:motion
npm run test:palettes
npm run test:ui
npm run test:features
npm run test:layout
npm run test:desktop
pwsh -NoProfile -File tests/providers.ps1
pwsh -NoProfile -File tests/ownership.ps1
cargo fmt --manifest-path src-tauri/Cargo.toml -- --check
cargo test --locked --manifest-path src-tauri/Cargo.toml --lib
cargo build --locked --manifest-path src-tauri/Cargo.toml --release --bin cleanmywindows-cli
npm run test:cli
```

The desktop test runs a production build against Tauri mock responses. The PowerShell checks use local fixtures. Native validation still requires Windows with WebView2. See [the Windows checklist](docs/WINDOWS-QA.md).

For UI work, check both themes, Russian and English, keyboard access and the 960 × 880 minimum canvas. Check ordinary motion and reduced motion. The navigation buttons must stay visible without scrolling. Keep user filenames and app names unchanged when translating.

For a new cleanup rule, add examples to [the Rust tests](src-tauri/src/remnants/tests.rs). Include a matching file, an installed or active app, protected user content, and a file that changes before deletion. Keep path validation on the Rust side. Never include a real user profile or signing key in a pull request.

The packaged installer includes both programs. See the [Windows packaging script](packaging/windows.ps1), [release guide](docs/UPDATES.md) and [disk benchmark](docs/DISK-BENCHMARK.md). Test the optional [browser extension](docs/BROWSER-CARE.md) in a temporary profile. Use disposable test accounts for [online connections](docs/ONLINE.md).

# Build and test both executables before packaging. Signing is a separate step.
$ErrorActionPreference = 'Stop'
Push-Location (Split-Path -Parent $PSScriptRoot)
try {
    if (-not [Environment]::Is64BitOperatingSystem -or $env:OS -ne 'Windows_NT') {
        throw 'Use an x64 Windows build host.'
    }
    $target = 'x86_64-pc-windows-msvc'
    $release = Join-Path (Get-Location).Path "src-tauri\target\$target\release"
    $output = Split-Path -Parent (Get-Location).Path
    $nsis = (Get-Command makensis.exe -CommandType Application).Source
    npm.cmd run build
    if ($LASTEXITCODE) {throw 'Frontend build failed'}
    cargo build --locked --manifest-path src-tauri/Cargo.toml --target-dir src-tauri/target --target $target --release --bins --features custom-protocol
    if ($LASTEXITCODE) {throw 'Native build failed'}
    node tests/cli.mjs (Join-Path $release 'cleanmywindows-cli.exe')
    if ($LASTEXITCODE) {throw 'CLI verification failed'}
    Copy-Item -LiteralPath (Join-Path $release 'cleanmywindows.exe') -Destination (Join-Path $output 'CleanMyWindows-x64.exe')
    Copy-Item -LiteralPath (Join-Path $release 'cleanmywindows-cli.exe') -Destination (Join-Path $output 'CleanMyWindows-CLI-x64.exe')
    & $nsis -V2 packaging/portable.nsi
    if ($LASTEXITCODE) {throw 'Installer build failed'}
    $checksums = foreach ($name in 'CleanMyWindows-x64.exe','CleanMyWindows-CLI-x64.exe','CleanMyWindows-Setup-x64.exe') {
        $hash = (Get-FileHash -LiteralPath (Join-Path $output $name) -Algorithm SHA256).Hash.ToLowerInvariant()
        "$hash  $name"
    }
    $checksums | Set-Content -LiteralPath (Join-Path $output 'SHA256SUMS.txt') -Encoding ascii
    $checksums
} finally {
    Pop-Location
}

# Only metadata. Never start, install, extract, mount or associate a file.
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$files = @([Console]::In.ReadToEnd() | ConvertFrom-Json)
$items = [Collections.Generic.List[object]]::new()
$setup = $null
function Read-InstallerProperty($database,[string]$name) {
    $query = $database.OpenView("SELECT Value FROM Property WHERE Property='$name'")
    try {
        $query.Execute()
        $row = $query.Fetch()
        if ($row) {return [string]$row.StringData(1)}
    } finally { $query.Close() }
    return ''
}
foreach ($item in $files) {
    $path = [string]$item.path
    $ext = [IO.Path]::GetExtension($path).ToLowerInvariant()
    $kind = 'unknown'
    $publisher = ''
    $version = ''
    $product = ''
    $mounted = $null
    try {
        $file = Get-Item -LiteralPath $path -Force
        if (!$file -or $file.Attributes -band 0x441400 -or $file.Length -ne [int64]$item.bytes) {continue}
        if ($ext -in @('.iso','.img')) {
            $kind = 'image'
            if ($file.Name -match '(?i)recovery|rescue|backup|restore|восстанов') {$kind='recovery'}
            $image = Get-DiskImage -ImagePath $path -ErrorAction Stop
            if ($null -ne $image.Attached) { $mounted = [bool]$image.Attached }
        } elseif ($ext -eq '.exe') {
            $v = $file.VersionInfo
            $product = [string]$v.ProductName
            $publisher = [string]$v.CompanyName
            $version = [string]$v.ProductVersion
            if ($product -and $v.FileDescription -match '(?i)\b(installer|installation|setup|bootstrapper|установщик|установка)\b' -and $v.FileDescription -notmatch '(?i)uninstall|repair|recovery|portable') {$kind='setup'}
        } elseif ($ext -eq '.msi') {
            if (!$setup) {$setup = New-Object -ComObject WindowsInstaller.Installer}
            $database = $setup.OpenDatabase($path,0)
            try {
                $product = Read-InstallerProperty $database 'ProductName'
                $publisher = Read-InstallerProperty $database 'Manufacturer'
                $version = Read-InstallerProperty $database 'ProductVersion'
                if ($product -and $version) { $kind='msi' }
            } finally { [void][Runtime.InteropServices.Marshal]::ReleaseComObject($database) }
        } elseif ($ext -in @('.appx','.msix','.msixbundle','.appxbundle')) {
            Add-Type -AssemblyName System.IO.Compression.FileSystem
            $archive = [IO.Compression.ZipFile]::OpenRead($path)
            try {
                if ($archive.GetEntry('[Content_Types].xml') -and ($archive.GetEntry('AppxManifest.xml') -or $archive.GetEntry('AppxMetadata/AppxBundleManifest.xml'))) { $kind='package' }
            } finally { $archive.Dispose() }
        }
    } catch { }
    $items.Add(@{id=[string]$item.id;kind=$kind;product=$product;version=$version;publisher=$publisher;mounted=$mounted})
}
ConvertTo-Json -InputObject @{items=$items.ToArray()} -Depth 3 -Compress

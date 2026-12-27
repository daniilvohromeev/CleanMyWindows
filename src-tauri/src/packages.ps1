# Per-user package metadata. Resource packs are not standalone applications.
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$ErrorActionPreference = 'Stop'
$labels = @{}
try {
  foreach ($app in Get-StartApps) {
    $id = ($app.AppID -split '!')[0]
    if ($app.Name -and !$labels.ContainsKey($id)) { $labels[$id] = $app.Name }
  }
} catch {}
$items = @(Get-AppxPackage -PackageTypeFilter Main,Framework | Where-Object { !$_.IsResourcePackage } | ForEach-Object {
  $id = $_.PackageFamilyName
  $name = $labels[$id]
  if (!$name) { $name = $_.Name }
  $source = 'MSIX'
  if ($_.InstallLocation -match '\\XboxGames\\') { $source = 'Xbox' }
  $block = ''
  if ($_.IsFramework) { $block = 'framework' }
  elseif ($_.NonRemovable -ne $false -or $_.SignatureKind -eq 'System') { $block = 'system' }
  elseif (!$_.PackageFullName -or !$id -or !$labels.ContainsKey($id)) { $block = 'dependency' }
  $issue = if ($_.Status -and [string]$_.Status -ne 'Ok') { [string]$_.Status } else { '' }
  @{ name=[string]$name; native_id=[string]$id; version=[string]$_.Version; source=$source; path=[string]$_.InstallLocation; publisher=[string]$_.Publisher; state='package';
     full_name=[string]$_.PackageFullName; block=$block; issue=$issue }
})
ConvertTo-Json -InputObject $items -Depth 3 -Compress

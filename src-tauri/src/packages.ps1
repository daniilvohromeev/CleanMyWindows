[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$ErrorActionPreference = 'Stop'
$labels = @{}
try {
  foreach ($app in Get-StartApps) {
    $id = ($app.AppID -split '!')[0]
    if ($app.Name -and !$labels.ContainsKey($id)) { $labels[$id] = $app.Name }
  }
} catch {}
$items = @(Get-AppxPackage -PackageTypeFilter Main | Where-Object { !$_.IsFramework -and !$_.NonRemovable -and !$_.IsResourcePackage } | ForEach-Object {
  $id = $_.PackageFamilyName
  $name = $labels[$id]
  if (!$name) { $name = $_.Name }
  $source = 'MSIX'
  if ($_.InstallLocation -match '\\XboxGames\\') { $source = 'Xbox' }
  @{ name=[string]$name; native_id=[string]$id; version=[string]$_.Version; source=$source; path=[string]$_.InstallLocation; publisher=[string]$_.Publisher; state='package' }
})
ConvertTo-Json -InputObject $items -Depth 3 -Compress

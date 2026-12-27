# A local profile without a current session is not proof of an abandoned account.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$admin=([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
$current=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$profiles=@(Get-CimInstance -ClassName Win32_UserProfile -OperationTimeoutSec 6 | Where-Object { !$_.Special -and $_.LocalPath })
$known=@{}
$items=[Collections.Generic.List[object]]::new()
foreach ($p in $profiles) {
    $known[$p.LocalPath]=$true
    if (!$admin -and $p.SID -ne $current) { continue }
    $status = if ($p.Loaded -or $p.SID -eq $current) {'loaded'} elseif ($p.RoamingConfigured -or $p.RoamingPreference) {'roaming'} elseif (!(Test-Path -LiteralPath $p.LocalPath -PathType Container)) {'offline'} else {'registered'}
    $items.Add(@{path=$p.LocalPath;status=$status})
}
if ($admin) {
    $list='HKLM:SOFTWAREMicrosoftWindows NTCurrentVersionProfileList'
    foreach ($sub in Get-ChildItem -LiteralPath $list) {
       $p=Get-ItemProperty -LiteralPath $sub.PSPath
       if ($p.ProfileImagePath) {$known[[Environment]::ExpandEnvironmentVariables($p.ProfileImagePath)]=$true}
    }
    $base=[Environment]::ExpandEnvironmentVariables((Get-ItemProperty -LiteralPath $list).ProfilesDirectory)
    if ($base -match '^[A-Za-z]:\') {
      foreach ($dir in Get-ChildItem -LiteralPath $base -Directory) {
        if ($dir.Attributes -band 0x441407 -or $dir.Name -in @('Default','Public','All Users','Default User','desktop.ini') -or $known.ContainsKey($dir.FullName)) {continue}
        if (Test-Path -LiteralPath (Join-Path $dir.FullName 'NTUSER.DAT') -PathType Leaf) { $items.Add(@{path=$dir.FullName;status='unregistered'}) }
      }
    }
}
ConvertTo-Json -InputObject @{admin=$admin;profiles=$items.ToArray()} -Depth 3 -Compress

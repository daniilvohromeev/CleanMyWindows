# Exercise the read-only Windows provider adapters with deterministic responses.
# The functions below are scoped to this test script, never imported by the app.
$ErrorActionPreference = 'Stop'
$Root = Join-Path $PSScriptRoot '../src-tauri/src'
foreach ($file in Get-ChildItem -LiteralPath $Root -Recurse -Filter '*.ps1') {
  $errorsFound = $null
  $tokens = $null
  [void][System.Management.Automation.Language.Parser]::ParseFile($file.FullName, [ref]$tokens, [ref]$errorsFound)
  if ($errorsFound.Count) { throw ($errorsFound | Out-String) }
  Write-Output "Syntax OK $($file.Name)"
}
function Assert-CleanMyWindowsFixture([bool]$ok, [string]$label) {
  if (!$ok) { throw "Fixture failed $label" }
  Write-Output "PASS $label"
}
function Get-CimInstance {
  param($ClassName, $OperationTimeoutSec, $Namespace, $Filter)
  if ($fixtureProvidersUnavailable) { throw 'Fixture unavailable' }
  switch ($ClassName) {
    'Win32_VideoController' { [pscustomobject]@{Name='Test GPU'} }
    'Sensor' { [pscustomobject]@{Name='CPU Package';Value=47.6}; [pscustomobject]@{Name='GPU Core';Value=200} }
    'BatteryFullChargedCapacity' { [pscustomobject]@{InstanceName='BAT0';FullChargedCapacity=75} }
    'BatteryStaticData' { [pscustomobject]@{InstanceName='BAT0';DesignedCapacity=100} }
    'Win32_Service' {
      [pscustomobject]@{DisplayName='Fixture service';PathName='"C:\Fixture Service\Run.exe" --private=sensitive';State='Stopped';StartMode='Manual'}
      [pscustomobject]@{DisplayName='System';PathName=($env:SystemRoot+'\system32\svchost.exe -k test')}
      [pscustomobject]@{DisplayName='Network';PathName='\\server\share\game.exe'}
      [pscustomobject]@{DisplayName='Null';PathName=$null}
    }
    default { throw 'Unexpected class' }
  }
}
function Get-ScheduledTask {
  if ($fixtureProvidersUnavailable) { throw 'Fixture unavailable' }
  [pscustomobject]@{TaskName='Fixture task';TaskPath='\Fixture\';State='Ready';Actions=@(
      @{Execute='D:\Tools\Run.exe';Arguments='sensitive'},@{Execute=$null}
  )}
  [pscustomobject]@{TaskName='Windows';TaskPath='\Microsoft\Windows\';State='Ready';Actions=@(@{Execute='D:\Tools\Another.exe'})}
}
function Get-PhysicalDisk {
  if ($fixtureProvidersUnavailable) { throw 'Fixture unavailable' }
  [pscustomobject]@{FriendlyName='Fixture disk';MediaType='SSD';HealthStatus='Healthy';Size=10000}
}
function Get-StorageReliabilityCounter {
  process { [pscustomobject]@{Temperature=37;Wear=0} }
}
function Get-StartApps {
  [pscustomobject]@{AppID='game_abc!App';Name='Тестовая игра'}
}
function Get-AppxPackage {
  param($PackageTypeFilter)
  [pscustomobject]@{PackageFamilyName='game_abc';PackageFullName='game_1_abc';Name='Test';InstallLocation='D:\XboxGames\Test';Version='1.0.0';Publisher='Local';NonRemovable=$false}
  [pscustomobject]@{PackageFamilyName='protected';PackageFullName='protected_1';Name='Protected';NonRemovable=$true}
  [pscustomobject]@{PackageFamilyName='lib';PackageFullName='lib_1';Name='Library';IsFramework=$true}
}
$fixtureCalls = [Collections.Generic.List[string]]::new()
function Remove-AppxPackage {
  [CmdletBinding()]param([string]$Package)
  $fixtureCalls.Add($Package)
}
$fixtureProvidersUnavailable = $false
$priorRoot = $env:SystemRoot
try {
  if (!$env:SystemRoot) { $env:SystemRoot='C:\Windows' }
  $hardware = & (Join-Path $Root 'hardware.ps1') | ConvertFrom-Json
  Assert-CleanMyWindowsFixture ($hardware.disks.Count -eq 1 -and $hardware.disks[0].wear -eq 0 -and $hardware.gpus[0] -eq 'Test GPU') 'drive wear of zero and graphics adapter'
  Assert-CleanMyWindowsFixture ($hardware.batteryHealth -eq 75 -and $hardware.temperatures.Count -eq 1 -and $hardware.temperatures[0].value -eq 47.6) 'battery and sensor validity'
  $json = & (Join-Path $Root 'background.ps1')
  $list = $json | ConvertFrom-Json
  Assert-CleanMyWindowsFixture ($list.issues.Count -eq 0 -and $list.items.Count -eq 2 -and $json -notmatch 'sensitive') 'local services and tasks omit arguments and Windows entries'
  Assert-CleanMyWindowsFixture ($list.items[0].path -eq 'C:\Fixture Service\Run.exe' -and $list.items[1].path -eq 'D:\Tools\Run.exe') 'quoted and unquoted executable paths'
  $items = @(& (Join-Path $Root 'packages.ps1') | ConvertFrom-Json)
  Assert-CleanMyWindowsFixture ($items.Count -eq 3 -and $items[0].name -eq 'Тестовая игра' -and $items[0].source -eq 'Xbox' -and !$items[0].block -and $items[1].block -eq 'system' -and $items[2].block -eq 'framework') 'MSIX name, game source and protected package labels'
  $env:CMW_PACKAGE_FULL='game_1_abc'
  & (Join-Path $Root 'package-remove.ps1')
  Assert-CleanMyWindowsFixture ($fixtureCalls.Count -eq 1 -and $fixtureCalls[0] -eq 'game_1_abc') 'exact simulated package action'
  foreach ($id in @('lib_1','protected_1','unlisted','*')) {
    $env:CMW_PACKAGE_FULL=$id
    $refused=$false
    try { & (Join-Path $Root 'package-remove.ps1') } catch { $refused=$true }
    Assert-CleanMyWindowsFixture ($refused -and $fixtureCalls.Count -eq 1 -and $fixtureCalls[0] -eq 'game_1_abc') "blocked $id"
  }
  $env:CMW_PACKAGE_FULL=$null
  $fixtureProvidersUnavailable = $true
  $hardware = & (Join-Path $Root 'hardware.ps1') | ConvertFrom-Json
  $list = & (Join-Path $Root 'background.ps1') | ConvertFrom-Json
  Assert-CleanMyWindowsFixture ($list.issues.Count -eq 2 -and $list.items.Count -eq 0) 'provider errors stay visible'
  Assert-CleanMyWindowsFixture ($hardware.gpus.Count -eq 0 -and $hardware.temperatures.Count -eq 0 -and $null -eq $hardware.batteryHealth) 'missing sensors never become zeros'
} finally {
  $env:SystemRoot=$priorRoot
}

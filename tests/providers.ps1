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
    'BatteryFullChargedCapacity' { [pscustomobject]@{InstanceName='BAT0';FullChargedCapacity=75};[pscustomobject]@{InstanceName='BAT1';FullChargedCapacity=50} }
    'BatteryCycleCount' { [pscustomobject]@{InstanceName='BAT0';CycleCount=0} }
    'BatteryTemperature' { [pscustomobject]@{InstanceName='BAT0';Temperature=3052};[pscustomobject]@{InstanceName='Unrelated';Temperature=3280} }
    'Win32_Battery' { [pscustomobject]@{PNPDeviceID='BAT0';TimeToFullCharge=38;BatteryStatus=6};[pscustomobject]@{PNPDeviceID='BAT1';TimeToFullCharge=35;BatteryStatus=2} }
    'BatteryStaticData' { [pscustomobject]@{InstanceName='BAT0';DesignedCapacity=100} }
    'Win32_Service' {
      if ($Filter -eq "Name='WSearch'") {return [pscustomobject]@{Name='WSearch';StartMode='Disabled';State='Stopped'}}
      [pscustomobject]@{Name='FixtureLaunch';DisplayName='Fixture service';PathName='"C:\Fixture Service\Run.exe" --private=sensitive';State='Stopped';StartMode='Manual'}
      [pscustomobject]@{DisplayName='System';PathName=($env:SystemRoot+'\system32\svchost.exe -k test')}
      [pscustomobject]@{DisplayName='Network';PathName='\\server\share\game.exe'}
      [pscustomobject]@{DisplayName='Null';PathName=$null}
    }
    default { throw 'Unexpected class' }
  }
}
function Get-Disk { [pscustomobject]@{UniqueId='StorageIdentity';Size=10000;Number=0};[pscustomobject]@{UniqueId='NotTheSame';Size=10000;Number=1} }
function Get-Partition {param($DiskNumber) if ($DiskNumber -eq 0){[pscustomobject]@{DriveLetter='C'};[pscustomobject]@{DriveLetter='D'}} }
function Get-PnpDevice {
  param([switch]$PresentOnly)
  if(!$PresentOnly){throw 'Only current devices'}
  foreach($n in @('BTHENUM\device1','BTHENUM\device2','BTHENUM\gone','USB\alt','SWD\WPDBUSENUM\phone','NET\skip')){
      [pscustomobject]@{InstanceId=$n;FriendlyName=if($n -match 'phone'){'Phone'}else{'Keyboard'};Class=if($n -match 'phone'){'WPD'}else{'HIDClass'};Status='OK'}
  }
}
function Get-PnpDeviceProperty {
   param($InstanceId,$KeyName,$ErrorAction)
   foreach ($id in $InstanceId){
       $owner=if ($id -like '*device*'){'same-container'}else{$id}
       [pscustomobject]@{InstanceId=$id;KeyName=$KeyName[0];Data=$owner}
       [pscustomobject]@{InstanceId=$id;KeyName=$KeyName[1];Data=($id -notlike '*gone*')}
       if($id -like '*device2'){[pscustomobject]@{InstanceId=$id;KeyName=$KeyName[2];Data=0}}
       if($id -like 'USB*'){[pscustomobject]@{InstanceId=$id;KeyName=$KeyName[2];Data=101}}
   }
}
function Get-Service {
  [pscustomobject]@{Name='FixtureLaunch'; ServicesDependedOn=@([pscustomobject]@{DisplayName='Remote Procedure Call'});DependentServices=@([pscustomobject]@{DisplayName='Print Studio'})}
}
function Get-ScheduledTaskInfo {
  param($InputObject)
  if ($InputObject.TaskName -eq 'ScheduledDefrag'){return [pscustomobject]@{LastRunTime=[DateTime]::new(2025,5,3);LastTaskResult=0}}
  [pscustomobject]@{LastRunTime=[DateTime]::new(1899,12,30)}
}
function Get-ScheduledTask {
  param($TaskName,$TaskPath)
  if($TaskName){
     if($TaskName -eq 'SilentCleanup'){throw 'Not available'}
     return [pscustomobject]@{TaskName=$TaskName;TaskPath=$TaskPath;State='Ready'}
  }
  if ($fixtureTasksUnavailable) {throw 'No scheduler'}
  if ($fixtureProvidersUnavailable) { throw 'Fixture unavailable' }
  [pscustomobject]@{TaskName='Fixture task';TaskPath='\Fixture\';State='Ready';Actions=@(
      @{Execute='D:\Tools\Run.exe';Arguments='sensitive'},@{Execute=$null}
  )}
  [pscustomobject]@{TaskName='Windows';TaskPath='\Microsoft\Windows\';State='Ready';Actions=@(@{Execute='D:\Tools\Another.exe'})}
}
function Get-PhysicalDisk {
  if ($fixtureProvidersUnavailable) { throw 'Fixture unavailable' }
  [pscustomobject]@{FriendlyName='Fixture disk';MediaType='SSD';HealthStatus='Healthy';Size=10000;UniqueId='StorageIdentity'}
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
  & {
     $functionOnly=$true
     . (Join-Path $Root 'removable.ps1')
     $fixtureExternal=@{partitions=1;system=$false;usb=$true}
     function Get-Disk {param($Number) [pscustomobject]@{Number=10;BusType=if($fixtureExternal.usb){'USB'}else{'SATA'};IsBoot=$fixtureExternal.system}}
     function Get-Partition {param($DriveLetter,$DiskNumber) foreach ($n in 1..$fixtureExternal.partitions){[pscustomobject]@{DiskNumber=10;DriveLetter='F'}}}
     function Get-CimInstance {param($ClassName,$OperationTimeoutSec)[pscustomobject]@{Index=10;PNPDeviceID='USBSTOR\DISK&VEN_SAMPLE\FIXTURE'}}
     Assert-CleanMyWindowsFixture ((Find-RemovableDisk 'F').number -eq 10) 'single USB disk mapped to selected letter'
     $fixtureExternal.partitions=2
     Assert-CleanMyWindowsFixture ($null -eq (Find-RemovableDisk 'F')) 'multi-partition device is protected'
     $fixtureExternal.partitions=1;$fixtureExternal.system=$true
     Assert-CleanMyWindowsFixture ($null -eq (Find-RemovableDisk 'F')) 'boot device is protected'
     $fixtureExternal.system=$false;$fixtureExternal.usb=$false
     Assert-CleanMyWindowsFixture ($null -eq (Find-RemovableDisk 'F')) 'internal disk is protected'
  }
  $care = & (Join-Path $Root 'upkeep.ps1') | ConvertFrom-Json
  Assert-CleanMyWindowsFixture ($care.search -eq 'Disabled' -and $care.tasks[0].last -gt 0 -and $null -eq $care.tasks[1].last -and $care.tasks[2].state -eq 'unknown') 'disabled indexer, maintenance schedule and unavailable procedure'
  & {
    $source=Get-Content -Raw (Join-Path $Root 'upkeep-run.ps1')
    . ([scriptblock]::Create($source.Substring(0,$source.IndexOf('$id=([Console]'))))
    $job=[pscustomobject]@{TaskName='ScheduledDefrag'; TaskPath='\Microsoft\Windows\Defrag\'; State='Ready'; Settings=@{Enabled=$true; AllowDemandStart=$true}}
    $started=New-Object 'System.Collections.Generic.List[string]'
    function Get-ScheduledTask {param($TaskPath,$TaskName) return $job}
    function Start-ScheduledTask {param($InputObject) $started.Add($InputObject.TaskName)}
    Assert-CleanMyWindowsFixture ((Start-CareTask 'drives') -eq 'queued' -and $started.Count -eq 1) 'only the known, ready disk task can run'
    $job.State='Running'
    Assert-CleanMyWindowsFixture ((Start-CareTask 'drives') -eq 'unavailable' -and (Start-CareTask 'cleanup') -eq 'unknown' -and $started.Count -eq 1) 'no duplicate starts or legacy disk cleanup'
    $job.State='Ready'
    Assert-CleanMyWindowsFixture ((Start-CareTask 'components') -eq 'unavailable' -and $started.Count -eq 1) 'task path and name rechecked'
  }
  $hardware = & (Join-Path $Root 'hardware.ps1') | ConvertFrom-Json
  Assert-CleanMyWindowsFixture ($hardware.disks.Count -eq 1 -and $hardware.disks[0].wear -eq 0 -and $hardware.gpus[0] -eq 'Test GPU') 'drive wear of zero and graphics adapter'
  Assert-CleanMyWindowsFixture ($hardware.batteryHealth -eq 75 -and $hardware.temperatures.Count -eq 1 -and $hardware.temperatures[0].value -eq 47.6) 'battery and sensor validity'
  Assert-CleanMyWindowsFixture ($hardware.disks[0].volumes.Count -eq 2 -and $hardware.disks[0].volumes[1] -eq 'D:' -and $hardware.disks[0].key.Length -eq 64) 'physical disk matched to partitions by unique ID and size'
  Assert-CleanMyWindowsFixture ($hardware.batteries[0].cycles -eq 0 -and $null -eq $hardware.batteries[1].cycles -and $null -eq $hardware.batteries[1].health -and $hardware.batteries[0].chargeMinutes -eq 38 -and $null -eq $hardware.batteries[1].chargeMinutes) 'separate cycles, capacity and charging estimates'
  Assert-CleanMyWindowsFixture ($hardware.batteries[0].temp -gt 31 -and $hardware.batteries[0].temp -lt 33 -and $null -eq $hardware.batteries[1].temp) 'temperature scoped to the matching battery'
  $accessory = & (Join-Path $Root 'peripherals.ps1') | ConvertFrom-Json
  Assert-CleanMyWindowsFixture ($accessory.items.Count -eq 3 -and @($accessory.items|Where-Object kind -eq 'bluetooth').Count -eq 1 -and ($accessory.items|Where-Object kind -eq 'bluetooth').level -eq 0 -and $null -eq ($accessory.items|Where-Object kind -eq 'usb').level -and !($accessory|ConvertTo-Json).Contains('same-container')) 'current USB, Bluetooth, portable devices, deduplication and missing charge'
  $json = & (Join-Path $Root 'background.ps1')
  $list = $json | ConvertFrom-Json
  Assert-CleanMyWindowsFixture ($list.issues.Count -eq 0 -and $list.items.Count -eq 2 -and $json -notmatch 'sensitive') 'local services and tasks omit arguments and Windows entries'
  Assert-CleanMyWindowsFixture ($list.items[0].path -eq 'C:\Fixture Service\Run.exe' -and $list.items[1].path -eq 'D:\Tools\Run.exe') 'quoted and unquoted executable paths'
  Assert-CleanMyWindowsFixture ($list.items[0].dependencies[0] -eq 'Remote Procedure Call' -and $list.items[0].dependents[0] -eq 'Print Studio' -and $list.excluded.task -eq 1 -and $list.excluded.service -eq 3) 'service dependencies and exact exclusions'
  $fixtureTasksUnavailable=$true
  $partial = & (Join-Path $Root 'background.ps1') | ConvertFrom-Json
  Assert-CleanMyWindowsFixture ($partial.issues[0] -eq 'task' -and $partial.items.Count -eq 1 -and $partial.items[0].kind -eq 'service') 'task provider failure preserves services'
  $fixtureTasksUnavailable=$false
  & {
     # Load the control flow against fake COM objects. No scheduled task or
     # service can be created or changed by this test.
     $priorApps=$env:LOCALAPPDATA
     try {
        $env:LOCALAPPDATA='C:\Users\Fixture\AppData\Local'
        $null=. (Join-Path $Root 'background.ps1')
        Assert-CleanMyWindowsFixture (!(Test-TaskLocation '\Microsoft\Windows\' 'Windows' 'C:\Windows\tool.exe')) 'OS task path blocked'
        $exe=$env:LOCALAPPDATA+'\Studio\Studio.exe'
        Assert-CleanMyWindowsFixture (Test-TaskLocation '\Studio\' 'Studio' $exe) 'local user executable'
        $script:fixtureProof='a'*64
        $script:fixtureTask=[pscustomobject]@{Path='\Studio\Studio';Enabled=$true}
        $folder=[pscustomobject]@{}
        Add-Member -InputObject $folder -MemberType ScriptMethod -Name GetTask -Value {param($n) $script:fixtureTask}
        $fake=[pscustomobject]@{Folder=$folder}
        Add-Member -InputObject $fake -MemberType ScriptMethod -Name GetFolder -Value {param($n) $this.Folder}
        function Get-TaskProof {param($task,$id,$area,$name,$path) if ($id -eq 'owner' -and $task.Path -eq ($area+$name)) {$script:fixtureProof} }
        $r=@{id=$script:fixtureProof;folder='\Studio\';name='Studio';path=$exe;enable=$false}
        Assert-CleanMyWindowsFixture ((Set-ReviewedTaskState $fake 'other' $r) -eq 'changed' -and $script:fixtureTask.Enabled) 'principal changes block update'
        $script:fixtureProof='b'*64
        Assert-CleanMyWindowsFixture ((Set-ReviewedTaskState $fake 'owner' $r) -eq 'changed' -and $script:fixtureTask.Enabled) 'changed task definition held'
        $r.id=$script:fixtureProof
        Assert-CleanMyWindowsFixture ((Set-ReviewedTaskState $fake 'owner' $r) -eq 'ok' -and !$script:fixtureTask.Enabled) 'reviewed state disabled'
        $r.enable=$true
        Assert-CleanMyWindowsFixture ((Set-ReviewedTaskState $fake 'owner' $r) -eq 'ok' -and $script:fixtureTask.Enabled) 'reviewed state restored'
     } finally {$env:LOCALAPPDATA=$priorApps}
  }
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

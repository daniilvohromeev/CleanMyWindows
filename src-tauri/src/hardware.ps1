# Optional telemetry. Only hashes of hardware identities leave the provider.
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$ErrorActionPreference = 'Stop'
function New-HardwareKey([string]$key) {
    if (!$key) {return ''}
    $hash=[Security.Cryptography.SHA256]::Create()
    try {return [BitConverter]::ToString($hash.ComputeHash([Text.Encoding]::UTF8.GetBytes($key))).Replace('-','').ToLowerInvariant()}
    finally {$hash.Dispose()}
}
function Read-BatteryClass([string]$name) {
    try {Get-CimInstance -Namespace root\wmi -ClassName $name -OperationTimeoutSec 4}
    catch {}
}
$report = @{ disks=@(); gpus=@(); temperatures=@(); batteries=@(); batteryHealth=$null; checked=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); issues=@() }
try {
  $report.gpus = @(Get-CimInstance -ClassName Win32_VideoController -OperationTimeoutSec 6 | ForEach-Object { [string]$_.Name })
} catch {$report.issues+='gpu'}
$drives=@()
try {$drives=@(Get-Disk)} catch {$report.issues+='mapping'}
try {
  $physical=@(Get-PhysicalDisk)
  $report.disks = @($physical | ForEach-Object {
    $device=$_
    $counter=$null
    try { $counter = $device | Get-StorageReliabilityCounter } catch {}
    $temperature=$null
    $wear=$null
    if ($null -ne $counter.Temperature -and $counter.Temperature -gt 0 -and $counter.Temperature -lt 130) { $temperature=[int]$counter.Temperature }
    if ($null -ne $counter.Wear -and $counter.Wear -ge 0 -and $counter.Wear -le 100) { $wear=[int]$counter.Wear }
    $volumes=@()
    $key=''
    $identity=([string]$device.UniqueId).Trim()
    if ($identity -and $identity -notmatch '^(0+|unknown|none)$' -and @($physical|Where-Object {([string]$_.UniqueId).Trim() -eq $identity}).Count -eq 1) {
       $key=New-HardwareKey ('disk/'+$identity)
       $drive=@($drives | Where-Object {([string]$_.UniqueId).Trim() -eq $identity -and $_.Size -eq $device.Size})
       if ($drive.Count -eq 1 -and $null -ne $drive[0].Number) {
          try {$volumes=@(Get-Partition -DiskNumber $drive[0].Number | Where-Object { [string]$_.DriveLetter -match '^[a-z]$' } | ForEach-Object {([string]$_.DriveLetter)+':'})}
          catch {}
       }
    }
    @{ key=$key; name=[string]$device.FriendlyName; type=[string]$device.MediaType; health=[string]$device.HealthStatus; temp=$temperature; wear=$wear; bytes=[uint64]$device.Size; volumes=$volumes }
  })
} catch {$report.issues+='disks'}
foreach($provider in @("root\LibreHardwareMonitor","root\OpenHardwareMonitor")){
  try {
    $readings=@(Get-CimInstance -Namespace $provider -ClassName Sensor -Filter "SensorType='Temperature'" -OperationTimeoutSec 4)
    $report.temperatures=@($readings | Where-Object { $_.Value -gt 0 -and $_.Value -lt 140 -and $_.Name -match "CPU Package|GPU Core|CPU Core|GPU Hot Spot|CPU CCD|CPU Die" } | Select-Object -First 24 | ForEach-Object {
       $key=''
       if ($_.Identifier) {$key=New-HardwareKey ($provider+'/'+$_.Identifier)}
       @{key=$key;name=[string]$_.Name;value=[math]::Round($_.Value,1);source=$provider.Substring(5)}
    })
    if ($report.temperatures.Count) { break }
  } catch {}
}
try {
  $full=@(Read-BatteryClass 'BatteryFullChargedCapacity')
  $design=@(Read-BatteryClass 'BatteryStaticData')
  $cycles=@(Read-BatteryClass 'BatteryCycleCount')
  $heat=@(Read-BatteryClass 'BatteryTemperature')
  $system=@()
  try {$system=@(Get-CimInstance -ClassName Win32_Battery -OperationTimeoutSec 4)}catch{}
  $sum=0; $capacity=0
  $instances=@(@($full+$design)|Where-Object {$_.InstanceName}|ForEach-Object {[string]$_.InstanceName}|Sort-Object -Unique)
  foreach ($id in $instances) {
    $charged=$full | Where-Object InstanceName -eq $id | Select-Object -First 1
    $model=$design | Where-Object InstanceName -eq $id | Select-Object -First 1
    $cycle=$cycles | Where-Object InstanceName -eq $id | Select-Object -First 1
    $temp=$heat | Where-Object InstanceName -eq $id | Select-Object -First 1
    $device=@($system | Where-Object { $_.PNPDeviceID -and $_.PNPDeviceID -eq ($id -replace '_[0-9]+$','') })
    $row=@{key=New-HardwareKey ('battery/'+$id); name=[string]$model.DeviceName;cycles=$null;temp=$null;full=$null;design=$null;health=$null;chargeMinutes=$null;relative=([bool]([uint32]$model.Capabilities -band 0x40000000))}
    if ($model.DesignedCapacity -gt 0 -and $model.DesignedCapacity -lt 4294967295) {$row.design=[uint64]$model.DesignedCapacity}
    if ($charged.FullChargedCapacity -gt 0 -and $charged.FullChargedCapacity -lt 4294967295) {$row.full=[uint64]$charged.FullChargedCapacity}
    if ($row.full -and $row.design) {
        $row.health=[math]::Min(100,[math]::Round(100*$row.full/$row.design))
        if (!$row.relative) {$sum+=$row.full; $capacity+=$row.design}
    }
    if ($null -ne $cycle.CycleCount -and $cycle.CycleCount -ge 0 -and $cycle.CycleCount -lt 4294967295) {$row.cycles=[uint32]$cycle.CycleCount}
    if ($null -ne $temp.Temperature -and $temp.Temperature -ge 2332 -and $temp.Temperature -lt 3800) {$row.temp=[math]::Round(($temp.Temperature/10.0)-273.15,1)}
    if ($device.Count -eq 1) {
       if (!$row.name) {$row.name=[string]$device[0].Name}
       if ($device[0].BatteryStatus -in @(6,7,8,9) -and $device[0].TimeToFullCharge -gt 0 -and $device[0].TimeToFullCharge -lt 4294967295) {$row.chargeMinutes=[uint32]$device[0].TimeToFullCharge}
    }
    $report.batteries+=$row
  }
  if($capacity -gt 0){ $report.batteryHealth=[math]::Min(100,[math]::Round(100*$sum/$capacity)) }
} catch {$report.issues+='battery'}
$report.checked=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
$report | ConvertTo-Json -Compress -Depth 5

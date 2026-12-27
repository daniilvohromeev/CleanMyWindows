# Optional, read-only hardware telemetry. Missing providers remain null.
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$ErrorActionPreference = 'Stop'
$report = @{ disks=@(); gpus=@(); temperatures=@(); batteryHealth=$null }
try {
  $report.gpus = @(Get-CimInstance -ClassName Win32_VideoController -OperationTimeoutSec 6 | ForEach-Object { [string]$_.Name })
} catch {}
try {
  $report.disks = @(Get-PhysicalDisk | ForEach-Object {
    $counter=$null
    try { $counter = $_ | Get-StorageReliabilityCounter } catch {}
    $temperature=$null
    $wear=$null
    if ($null -ne $counter.Temperature -and $counter.Temperature -gt 0 -and $counter.Temperature -lt 130) { $temperature=[int]$counter.Temperature }
    if ($null -ne $counter.Wear -and $counter.Wear -ge 0 -and $counter.Wear -le 100) { $wear=[int]$counter.Wear }
    @{ name=[string]$_.FriendlyName; type=[string]$_.MediaType; health=[string]$_.HealthStatus; temp=$temperature; wear=$wear; bytes=[uint64]$_.Size }
  })
} catch {}
foreach($provider in @("root\LibreHardwareMonitor","root\OpenHardwareMonitor")){
  try {
    $report.temperatures=@(Get-CimInstance -Namespace $provider -ClassName Sensor -Filter "SensorType='Temperature'" -OperationTimeoutSec 5 | Where-Object { $_.Value -gt 0 -and $_.Value -lt 140 -and $_.Name -match "CPU Package|GPU Core|CPU Core|GPU Hot Spot|CPU CCD|CPU Die" } | Select-Object -First 24 | ForEach-Object { @{name=[string]$_.Name;value=[math]::Round($_.Value,1)} })
    if ($report.temperatures.Count) { break }
  } catch {}
}
try {
  $full=@(Get-CimInstance -Namespace root\wmi -ClassName BatteryFullChargedCapacity -OperationTimeoutSec 5)
  $design=@(Get-CimInstance -Namespace root\wmi -ClassName BatteryStaticData -OperationTimeoutSec 5)
  $sum=0; $capacity=0
  foreach($cell in $full){
    $one=$design | Where-Object InstanceName -eq $cell.InstanceName | Select-Object -First 1
    if($one.DesignedCapacity -gt 0 -and $cell.FullChargedCapacity -gt 0){ $sum+=$cell.FullChargedCapacity; $capacity+=$one.DesignedCapacity }
  }
  if($capacity -gt 0){ $report.batteryHealth=[math]::Min(100,[math]::Round(100*$sum/$capacity)) }
} catch {}
$report | ConvertTo-Json -Compress -Depth 4

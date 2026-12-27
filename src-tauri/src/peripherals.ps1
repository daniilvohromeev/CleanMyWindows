# Local PnP inventory only. Never starts discovery, pairing or GATT reads.
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$ErrorActionPreference='Stop'
function Get-AccessoryId([string]$key){
    $hash=[Security.Cryptography.SHA256]::Create()
    try {return [BitConverter]::ToString($hash.ComputeHash([Text.Encoding]::UTF8.GetBytes($key.ToLowerInvariant()))).Replace('-','').ToLowerInvariant()}
    finally {$hash.Dispose()}
}
$devices=@{}
$partial=$false
$present=@(Get-PnpDevice -PresentOnly | Where-Object {
   $_.InstanceId -match '^(USB|USBSTOR|BTHENUM|BTHLEDEVICE|BTHLE|SWD\\WPDBUSENUM)\\' -or $_.Class -eq 'WPD'
})
$container='DEVPKEY_Device_ContainerId'
$connected='{78C34FC8-104A-4ACA-9EA4-524D52996E57} 55'
$battery='{49CD1F76-5626-4B17-A4E8-18B4AA1A2213} 10'
$props=@{}
try{
   $ids=@($present | Select-Object -First 256 | ForEach-Object {[string]$_.InstanceId})
   if ($ids.Count){
       Get-PnpDeviceProperty -InstanceId $ids -KeyName @($container,$connected,$battery) -ErrorAction SilentlyContinue | ForEach-Object {
          if (!$props.ContainsKey($_.InstanceId)) {$props[$_.InstanceId]=@{}}
          if ($null -ne $_.Data) {$props[$_.InstanceId][[string]$_.KeyName]=$_.Data}
       }
   }
} catch {$partial=$true}
foreach($entry in $present|Select-Object -First 256) {
   $id=[string]$entry.InstanceId
   if (!$id) {continue}
   $properties=$props[$id]
   $key=$id
   if ($properties -and $properties[$container] -and [string]$properties[$container] -notmatch '^(\{)?(0{8}-0{4}-0{4}-0{4}-0{12}|0{8}-0{4}-0{4}-ffff-ffffffffffff)') {$key=[string]$properties[$container]}
   $hash=Get-AccessoryId $key
   $kind=if ($id -match '^BTH') {'bluetooth'} elseif($entry.Class -eq 'WPD' -or $id -match '^SWD') {'portable'} else {'usb'}
   $live=if ($kind -eq 'bluetooth') {$null} else {$true}
   $power=$null
   if ($properties){
      $value=$properties[$battery]
      if ($null -ne $value -and $value -ge 0 -and $value -le 100) {$power=[int]$value}
      if ($properties[$connected] -is [bool]) {$live=$properties[$connected]}
      elseif ($properties["DEVPKEY_DeviceContainer_IsConnected"] -is [bool]) {$live=$properties["DEVPKEY_DeviceContainer_IsConnected"]}
   }
   if ($live -eq $false) {continue}
   if (!$devices.ContainsKey($hash)) {
     $devices[$hash]=@{key=$hash;name=[string]$entry.FriendlyName;kind=$kind;category=[string]$entry.Class;state=[string]$entry.Status;level=$power;connected=$live}
   }else{
     $row=$devices[$hash]
     if ($null -ne $power) {$row.level=$power}
     if ($live -eq $true) {$row.connected=$true}
     if (!$row.name -or $kind -eq 'portable') {$row.name=[string]$entry.FriendlyName}
     if ($kind -eq 'portable') {$row.kind=$kind}
   }
}
@{items=@($devices.Values);partial=($partial -or $present.Count -gt 256);checked=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()}|ConvertTo-Json -Compress -Depth 4

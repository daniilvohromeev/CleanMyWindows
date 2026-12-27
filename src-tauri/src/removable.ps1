# A read-only mapping from a single drive letter to one USB disk. The native
# caller also checks volume identity and PnP status before asking Windows to eject.
[Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$ErrorActionPreference='Stop'
function Find-RemovableDisk([string]$letter){
 if ($letter -notmatch '^[A-Za-z]$' -or ($letter+':') -eq $env:SystemDrive) {return}
 $partitions=@(Get-Partition -DriveLetter $letter)
 if ($partitions.Count -ne 1 -or $partitions[0].IsBoot -or $partitions[0].IsSystem) {return}
 $number=$partitions[0].DiskNumber
 if ($null -eq $number -or $number -lt 0) {return}
 $disk=@(Get-Disk -Number $number)
 if ($disk.Count -ne 1 -or $disk[0].IsBoot -or $disk[0].IsSystem -or $disk[0].IsOffline -or $disk[0].IsClustered -or [string]$disk[0].BusType -ne 'USB') {return}
 $all=@(Get-Partition -DiskNumber $number)
 if ($all.Count -ne 1 -or $all[0].DriveLetter -ne $letter) {return}
 $devices=@(Get-CimInstance -ClassName Win32_DiskDrive -OperationTimeoutSec 6 | Where-Object { $_.Index -eq $number -and $_.PNPDeviceID -match '^(USBSTOR|SCSI)\\DISK[^\\]*\\[^\\]+$' })
 if ($devices.Count -ne 1) {return}
 return @{id=[string]$devices[0].PNPDeviceID;number=[uint32]$number}
}
if (!$functionOnly) {
 $request=[Console]::In.ReadToEnd() | ConvertFrom-Json
 $answer=Find-RemovableDisk $request.letter
 @{device=$answer}|ConvertTo-Json -Compress -Depth 3
}

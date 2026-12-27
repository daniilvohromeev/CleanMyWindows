[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$ErrorActionPreference = 'SilentlyContinue'
$os = Get-CimInstance Win32_OperatingSystem
$disk = [System.IO.DriveInfo]::new($env:SystemDrive)
$cpu = (Get-CimInstance Win32_Processor | Measure-Object LoadPercentage -Average).Average
$apps = @(Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*','HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*','HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*' |
  Where-Object { $_.DisplayName -and !$_.SystemComponent -and !$_.ParentKeyName } |
  Sort-Object DisplayName -Unique | ForEach-Object {
    @{ name=[string]$_.DisplayName; publisher=[string]$_.Publisher; version=[string]$_.DisplayVersion; size=([long]$_.EstimatedSize * 1024) }
  })
$startup = @(Get-CimInstance Win32_StartupCommand | Sort-Object Name -Unique | ForEach-Object { [string]$_.Name })
$processes = @(Get-Process | Sort-Object WorkingSet64 -Descending | Select-Object -First 16 | ForEach-Object { @{name=$_.ProcessName; size=$_.WorkingSet64} })
@{ disk=$disk.Name; total=$disk.TotalSize; free=$disk.AvailableFreeSpace; ram=($os.TotalVisibleMemorySize * 1024); available=($os.FreePhysicalMemory * 1024)
 cpu=$cpu; apps=$apps; startup=$startup; processes=$processes; os=$os.Caption; hostName=$env:COMPUTERNAME } | ConvertTo-Json -Compress -Depth 4

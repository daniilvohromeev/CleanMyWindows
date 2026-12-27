[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$ErrorActionPreference = 'SilentlyContinue'
$os = Get-CimInstance Win32_OperatingSystem
$disk = [System.IO.DriveInfo]::new($env:SystemDrive)
$cpu = (Get-CimInstance Win32_Processor | Measure-Object LoadPercentage -Average).Average
$startup = @(Get-CimInstance Win32_StartupCommand | Sort-Object Name -Unique | ForEach-Object { [string]$_.Name })
$processes = @(Get-Process | Sort-Object WorkingSet64 -Descending | Select-Object -First 16 | ForEach-Object { @{name=$_.ProcessName; size=$_.WorkingSet64} })
@{ disk=$disk.Name; total=$disk.TotalSize; free=$disk.AvailableFreeSpace; ram=($os.TotalVisibleMemorySize * 1024); available=($os.FreePhysicalMemory * 1024)
 cpu=$cpu; startup=$startup; processes=$processes; os=$os.Caption; hostName=$env:COMPUTERNAME } | ConvertTo-Json -Compress -Depth 4

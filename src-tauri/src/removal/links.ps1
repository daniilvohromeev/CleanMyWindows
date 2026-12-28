# Static script. Arguments arrive as JSON data, never as PowerShell code.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
[Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false)
$request = [Console]::In.ReadToEnd() | ConvertFrom-Json
$roots = @($request.roots)
$remove = $request.remove
if ($null -eq $request -or (!$remove -and !($roots | Where-Object {$_}))) {throw 'No application identity'}
$found = [Collections.Generic.List[object]]::new()
function Show-BlockedLink([string]$kind, [string]$name, [string]$exe, [string]$reason) {
    if (!$remove -and $found.Count -lt 5000) {
        $found.Add(@{kind=$kind;name=$name;exe=$exe;signature='';blocked=$reason})
    }
}
function Test-Target([string]$path) {
    if (!$path -or $path -notmatch '^[A-Za-z]:\\' -or $path -notmatch '\.exe$') {return $false}
    if ($remove) {return ($remove.exe -eq $path)}
    foreach ($root in $roots) {
        if ($path.StartsWith($root + '\',[StringComparison]::OrdinalIgnoreCase)) {return $true}
    }
    return $false
}
function Add-Link([string]$kind,[string]$name,[string]$exe,[string]$stamp) {
    $record = @{kind=$kind;name=$name;exe=$exe;signature=$stamp}
    if (!$remove) { if (!($found | Where-Object { $_.kind -eq $kind -and $_.name -eq $name })) { $found.Add($record) }; return }
    if ($found.Count -gt 0) {return}
    if ($remove.kind -ne $kind -or $remove.name -ne $name -or $remove.exe -ne $exe -or $remove.signature -ne $stamp) { return }
    if ($kind -eq 'shortcut') {
        if (!(Test-Path -LiteralPath $name -PathType Leaf) -or $name -notlike '*.lnk') {return}
        [IO.File]::Delete($name)
    } elseif ($kind -eq 'task') {
        if ($task.State -eq 'Running' -or (Test-Path -LiteralPath $exe)) {return}
        Unregister-ScheduledTask -InputObject $task -Confirm:$false
    } elseif ($kind -eq 'service') {
        if ($svc.State -ne 'Stopped' -or (Test-Path -LiteralPath $exe)) {return}
        $controller = [ServiceProcess.ServiceController]::new($svc.Name)
        if ($controller.DependentServices.Count -or $controller.Status -ne 'Stopped') {return}
        if ((Invoke-CimMethod -InputObject $svc -MethodName Delete).ReturnValue -ne 0) {return}
    } else {return}
    $found.Add($record)
}
if (!$remove -or $remove.kind -eq 'shortcut') {
    try { $shell = New-Object -ComObject WScript.Shell }
    catch { Show-BlockedLink 'coverage' 'Shortcuts' '' 'unavailable'; $shell=$null }
    if ($shell) {
    foreach ($place in @('DesktopDirectory','CommonDesktopDirectory','Programs','CommonPrograms','Startup','CommonStartup')) {
        $base = [Environment]::GetFolderPath($place)
        if (!$base -or $base.StartsWith('\\')) {continue}
        $pending = [Collections.Generic.Queue[string]]::new()
        $pending.Enqueue($base)
        $count = 0
        while ($pending.Count -and $count -lt 4000) {
          $dir = $pending.Dequeue()
          $count++
          if ($place -in @('Programs','CommonPrograms')) {
            foreach ($child in @(Get-ChildItem -LiteralPath $dir -Directory -ErrorAction SilentlyContinue)) {
              if (!$child -or $child.Attributes -band 0x441400) { continue }
              if ($pending.Count -lt 4000) { $pending.Enqueue($child.FullName) }
            }
          }
          $links = Get-ChildItem -LiteralPath $dir -File -Filter '*.lnk' -ErrorAction SilentlyContinue
          foreach ($link in $links) {
            if ($link.Attributes -band 0x441400 -or ($remove -and $link.FullName -ne $remove.name)) {continue}
            try {
                $exe = $shell.CreateShortcut($link.FullName).TargetPath
                if (Test-Target $exe) {
                    Add-Link 'shortcut' $link.FullName $exe (Get-FileHash -LiteralPath $link.FullName -Algorithm SHA256).Hash
                }
            } catch {continue}
          }
        }
        if ($pending.Count) {Show-BlockedLink 'coverage' 'Shortcuts' '' 'unavailable'}
    }
    }
}
if (!$remove -or $remove.kind -eq 'task') {
    try {$tasks=@(Get-ScheduledTask -ErrorAction Stop)}
    catch {Show-BlockedLink 'coverage' 'Task Scheduler' '' 'unavailable'; $tasks=@()}
    foreach ($task in $tasks) {
        $actions = @($task.Actions)
        $owned = @($actions | Where-Object {Test-Target ([string]$_.Execute)})
        if (!$owned.Count) {continue}
        $exe=[string]$owned[0].Execute
        $taskName = [string]($task.TaskPath+$task.TaskName)
        if ($actions.Count -ne 1) {
            Show-BlockedLink 'task' $taskName $exe 'shared'
            continue
        }
        if ($task.TaskPath -like '\Microsoft\*' -or !$task.Principal.UserId -or $task.Principal.UserId -match '^(SYSTEM|S-1-5-(18|19|20))$') {
            Show-BlockedLink 'task' $taskName $exe 'system'
            continue
        }
        if ($task.State -eq 'Running') {
            Show-BlockedLink 'task' $taskName $exe 'running'
            continue
        }
        try {
            $xml=Export-ScheduledTask -InputObject $task
            $sig=[Convert]::ToBase64String([Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes($xml)))
            Add-Link 'task' ($task.TaskPath+$task.TaskName) $exe $sig
        } catch {Show-BlockedLink 'task' $taskName $exe 'unavailable';continue}
    }
}
if (!$remove -or $remove.kind -eq 'service') {
    try {$services=@(Get-CimInstance Win32_Service -OperationTimeoutSec 5 -ErrorAction Stop)}
    catch {Show-BlockedLink 'coverage' 'Windows Services' '' 'unavailable'; $services=@()}
    foreach ($svc in $services) {
        if ($svc.ServiceType -ne 'Own Process' -or $svc.Name -match 'Defender|Security|Antivirus|Firewall|WinDefend|WdNis|EDR') {continue}
        if ($svc.PathName -notmatch '^\s*"?([A-Za-z]:\\[^"]+?\.exe)(?:"|\s|$)') {continue}
        $exe=$Matches[1]
        if (!(Test-Target $exe)) {continue}
        if ($svc.State -ne 'Stopped') {Show-BlockedLink 'service' $svc.Name $exe 'running';continue}
        try {
          $read = [ServiceProcess.ServiceController]::new($svc.Name)
          if ($read.DependentServices.Count) {Show-BlockedLink 'service' $svc.Name $exe 'dependency';continue}
        } catch {Show-BlockedLink 'service' $svc.Name $exe 'unavailable';continue}
        $signature=[Convert]::ToBase64String([Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes($svc.PathName+'|'+$svc.StartName)))
        Add-Link 'service' $svc.Name $exe $signature
    }
}
if ($remove -and $found.Count -ne 1) {exit 1}
@{items=@($found.ToArray())} | ConvertTo-Json -Depth 4 -Compress

# Static script. Arguments arrive as JSON data, never as PowerShell code.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$roots = @($env:CMW_ROOTS | ConvertFrom-Json)
$remove = $env:CMW_REMOVE | ConvertFrom-Json
$found = [Collections.Generic.List[object]]::new()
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
    $shell = New-Object -ComObject WScript.Shell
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
    }
}
if (!$remove -or $remove.kind -eq 'task') {
    foreach ($task in @(Get-ScheduledTask -ErrorAction SilentlyContinue)) {
        if ($task.TaskPath -like '\Microsoft\*' -or $task.Actions.Count -ne 1 -or $task.Principal.UserId -match '^(SYSTEM|S-1-5-(18|19|20))$') {continue}
        $exe=[string]$task.Actions[0].Execute
        if (!(Test-Target $exe)) {continue}
        try {
            $xml=Export-ScheduledTask -InputObject $task
            $sig=[Convert]::ToBase64String([Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes($xml)))
            Add-Link 'task' ($task.TaskPath+$task.TaskName) $exe $sig
        } catch {continue}
    }
}
if (!$remove -or $remove.kind -eq 'service') {
    foreach ($svc in @(Get-CimInstance Win32_Service -ErrorAction SilentlyContinue)) {
        if ($svc.ServiceType -ne 'Own Process' -or $svc.Name -match 'Defender|Security|Antivirus|Firewall|WinDefend|WdNis|EDR') {continue}
        if ($svc.PathName -notmatch '^\s*"?([A-Za-z]:\\[^"]+?\.exe)(?:"|\s|$)') {continue}
        $exe=$Matches[1]
        if (!(Test-Target $exe)) {continue}
        $signature=[Convert]::ToBase64String([Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes($svc.PathName+'|'+$svc.StartName)))
        Add-Link 'service' $svc.Name $exe $signature
    }
}
if ($remove -and $found.Count -ne 1) {exit 1}
ConvertTo-Json -InputObject @($found.ToArray()) -Depth 4 -Compress

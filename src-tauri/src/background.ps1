# Read-only inventory of non-Windows launch locations. No changes to services
# or scheduled tasks and no disclosure of command arguments.
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$ErrorActionPreference = 'Stop'
$items = @()
$issues = @()
function Resolve-LocalExe([string]$line) {
    $text=[Environment]::ExpandEnvironmentVariables($line.Trim())
    if($text -match '^"([a-zA-Z]:\\[^"]+?\.exe)"'){return $Matches[1]}
    if($text -match '^([a-zA-Z]:\\.+?\.exe)(\s|$)'){return $Matches[1]}
    return ''
}
try {
  $items+=@(Get-CimInstance -ClassName Win32_Service -OperationTimeoutSec 10 | ForEach-Object {
    $exe=Resolve-LocalExe ([string]$_.PathName)
    if($exe -and !$exe.StartsWith($env:SystemRoot+'\',[StringComparison]::OrdinalIgnoreCase)){
      @{ kind='service'; name=[string]$_.DisplayName; path=$exe; state=[string]$_.State; start=[string]$_.StartMode }
    }
  })
} catch {$issues+='service'}
try {
  $items+=@(Get-ScheduledTask | Where-Object { $_.TaskPath -notlike '\Microsoft\*' } | ForEach-Object {
    $t=$_
    foreach($a in $t.Actions){
      $exe=Resolve-LocalExe ([string]$a.Execute)
      if($exe -and !$exe.StartsWith($env:SystemRoot+'\',[StringComparison]::OrdinalIgnoreCase)){
        @{kind='task'; name=[string]$t.TaskName; path=$exe; state=[string]$t.State; start=[string]$t.TaskPath}
      }
    }
  })
} catch {$issues+='task'}
@{items=$items; issues=$issues} | ConvertTo-Json -Compress -Depth 4

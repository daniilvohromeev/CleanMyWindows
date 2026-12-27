# Read-only inspection of Windows-managed maintenance. Never starts,
# enables, reschedules or registers a job.
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$ErrorActionPreference='Stop'
function Read-CareTask([string]$id,[string]$area,[string]$name) {
    $row=@{id=$id;name=$name;state='unknown';last=$null;result=$null}
    try {
        $path='\Microsoft\Windows\'+$area+'\'
        $list=@(Get-ScheduledTask -TaskPath $path -TaskName $name)
        if ($list.Count -ne 1 -or $list[0].TaskName -ine $name -or $list[0].TaskPath -ine $path) {return $row}
        $task=$list[0]
        $row.state=[string]$task.State
        $result=Get-ScheduledTaskInfo -InputObject $task
        if ($result.LastRunTime -is [DateTime] -and $result.LastRunTime.Year -ge 2001 -and $result.LastRunTime -le (Get-Date)) {
            $row.last=([DateTimeOffset]$result.LastRunTime).ToUnixTimeMilliseconds()
            if ($null -ne $result.LastTaskResult) {$row.result=[int64]$result.LastTaskResult}
        }
    } catch {}
    return $row
}
$tasks=@(
    Read-CareTask 'drives' 'Defrag' 'ScheduledDefrag'
    Read-CareTask 'components' 'Servicing' 'StartComponentCleanup'
    Read-CareTask 'cleanup' 'DiskCleanup' 'SilentCleanup'
)
$search='unknown'
try {
    $indexer=Get-CimInstance -ClassName Win32_Service -Filter "Name='WSearch'" -OperationTimeoutSec 6
    if ($indexer.Name -eq 'WSearch') {
        $search=if ($indexer.StartMode -eq 'Disabled') {'Disabled'} else {[string]$indexer.State}
    }
} catch {}
@{search=$search; tasks=$tasks} | ConvertTo-Json -Compress -Depth 4

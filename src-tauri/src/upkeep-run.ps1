# The renderer cannot supply a task path, executable, arguments or account.
# Only ask Task Scheduler to run one existing, ready Windows task.
$ErrorActionPreference='Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
function Start-CareTask([string]$id) {
    switch -CaseSensitive ($id) {
        'drives' { $folder='\Microsoft\Windows\Defrag\'; $name='ScheduledDefrag' }
        'components' { $folder='\Microsoft\Windows\Servicing\'; $name='StartComponentCleanup' }
        default { return 'unknown' }
    }
    try {
        $matchesFound=@(Get-ScheduledTask -TaskPath $folder -TaskName $name)
        if ($matchesFound.Count -ne 1) { return 'unavailable' }
        $task=$matchesFound[0]
        if ($task.TaskName -ine $name -or $task.TaskPath -ine $folder -or
            $task.State -ne 'Ready' -or !$task.Settings.Enabled -or !$task.Settings.AllowDemandStart) { return 'unavailable' }
        Start-ScheduledTask -InputObject $task | Out-Null
        return 'queued'
    } catch { return 'denied' }
}
$id=([Console]::In.ReadToEnd() | ConvertFrom-Json).id
@{state=Start-CareTask $id} | ConvertTo-Json -Compress

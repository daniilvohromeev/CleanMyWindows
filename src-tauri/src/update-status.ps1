# Search uses the machine's configured update service. A failed online
# search can fall back to the local catalogue, always marked as cached.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$session = New-Object -ComObject Microsoft.Update.Session
$session.ClientApplicationID = 'CleanMyWindows'
$search = $session.CreateUpdateSearcher()
$search.Online = $true
try {
    $report = $search.Search('IsInstalled=0 and IsHidden=0')
    if ($report.ResultCode -ne 2) {throw 'Partial scan'}
} catch {
    $search.Online = $false
    $report = $search.Search('IsInstalled=0 and IsHidden=0')
}
if ($report.ResultCode -ne 2) {throw 'Incomplete search'}
$limit=600000
$updates = @($report.Updates | Select-Object -First 100 | ForEach-Object {
    $reason=''
    $terms=''
    if ($_.InstallationBehavior.CanRequestUserInput -ne $false) {$reason='interactive'}
    elseif ($_.EulaAccepted -ne $true) {
        try {$terms=[string]$_.EulaText} catch {}
        if ([string]::IsNullOrWhiteSpace($terms) -or $terms.Length -gt $limit) {
            $reason='terms'
            $terms=''
        } else {$limit-=$terms.Length}
    }
    @{
        id=[string]$_.Identity.UpdateID;revision=[int]$_.Identity.RevisionNumber
        title=[string]$_.Title;downloaded=[bool]$_.IsDownloaded;bytes=[int64]$_.MaxDownloadSize
        reason=$reason;terms=$terms
    }
})
@{cached=!$search.Online;available=[int]$report.Updates.Count;updates=$updates} | ConvertTo-Json -Depth 4 -Compress

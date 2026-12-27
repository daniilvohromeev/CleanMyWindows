# Query the local Windows Update catalog without triggering a download or installation.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$session = New-Object -ComObject Microsoft.Update.Session
$search = $session.CreateUpdateSearcher()
$search.Online = $false
$report = $search.Search("IsInstalled=0 and IsHidden=0")
if ($report.ResultCode -ne 2) { throw 'Incomplete Windows Update response' }
$updates = @($report.Updates | Select-Object -First 100 | ForEach-Object {
    @{title=[string]$_.Title; downloaded=[bool]$_.IsDownloaded; bytes=[int64]$_.MaxDownloadSize}
})
@{available=[int]$report.Updates.Count;updates=$updates} | ConvertTo-Json -Depth 4 -Compress

# Embedded at build time. The native caller appends only the reviewed GUID,
# revision and (if explicitly accepted) a digest of the displayed terms.
$ErrorActionPreference='Stop'
function Install-ReviewedUpdate([string]$Id,[int]$Revision,[string]$Terms) {
    if ($Id -notmatch '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' -or $Revision -lt 1) {return 10}
    $session=New-Object -ComObject Microsoft.Update.Session
    $session.ClientApplicationID='CleanMyWindows'
    $search=$session.CreateUpdateSearcher()
    $search.Online=$false
    $criteria='UpdateID=''{0}'' and RevisionNumber={1} and IsInstalled=0 and IsHidden=0' -f $Id,$Revision
    $report=$search.Search($criteria)
    if ($report.ResultCode -ne 2 -or $report.Updates.Count -ne 1) {return 10}
    $update=$report.Updates.Item(0)
    if ($update.Identity.UpdateID -ine $Id -or $update.Identity.RevisionNumber -ne $Revision -or
        $update.IsInstalled -ne $false -or $update.IsHidden -ne $false -or
        $update.InstallationBehavior.CanRequestUserInput -ne $false) {return 10}
    $batch=New-Object -ComObject Microsoft.Update.UpdateColl
    [void]$batch.Add($update)
    $installer=$session.CreateUpdateInstaller()
    if ($installer.IsBusy -ne $false -or $installer.RebootRequiredBeforeInstallation -ne $false) {return 11}
    $installer.AllowSourcePrompts=$false
    $installer.ForceQuiet=$true
    if (!$installer.ForceQuiet -or $installer.AllowSourcePrompts) {return 12}
    if ($update.EulaAccepted -ne $true) {
        if ($Terms -notmatch '^[a-f0-9]{64}$' -or [string]::IsNullOrWhiteSpace($update.EulaText)) {return 13}
        $sha=[Security.Cryptography.SHA256]::Create()
        try {
            $sum=$sha.ComputeHash([Text.Encoding]::UTF8.GetBytes([string]$update.EulaText))
            if ([BitConverter]::ToString($sum).Replace('-','') -ine $Terms) {return 13}
        } finally {$sha.Dispose()}
        [void]$update.AcceptEula()
        if ($update.EulaAccepted -ne $true) {return 13}
    }
    if (!$update.IsDownloaded) {
        $download=$session.CreateUpdateDownloader()
        $download.Updates=$batch
        $receipt=$download.Download()
        if ($receipt.ResultCode -ne 2 -or $receipt.GetUpdateResult(0).ResultCode -ne 2) {return 14}
    }
    $installer.Updates=$batch
    $result=$installer.Install()
    if ($result.ResultCode -ne 2 -or $result.GetUpdateResult(0).ResultCode -ne 2) {return 15}
    if ($result.RebootRequired) {return 3010}
    return 0
}

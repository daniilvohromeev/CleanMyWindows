# Local doubles only. No shell provider, Windows Update request or real package.
$ErrorActionPreference='Stop'
$root=Join-Path $PSScriptRoot '../src-tauri/src'
. (Join-Path $root 'update-install.ps1')
function Assert-State([bool]$ok,[string]$name) {
    if (!$ok) {throw "Fixture failed $name"}
    Write-Output "PASS $name"
}
$id='a47630c7-128d-4c86-a449-f4e685b6dd17'
$update=[pscustomobject]@{
    Title='Sample'; Identity=@{UpdateID=$id;RevisionNumber=5};IsHidden=$false;IsInstalled=$false
    InstallationBehavior=@{CanRequestUserInput=$false};IsDownloaded=$false;MaxDownloadSize=4100
    EulaAccepted=$true;EulaText='Sample terms'
}
$update | Add-Member ScriptMethod AcceptEula { $this.EulaAccepted=$true }
$list=[Collections.Generic.List[object]]::new()
$list.Add($update)
$report=[pscustomobject]@{ResultCode=2; Updates=$list}
$lookup=[pscustomobject]@{Online=$false}
$lookup | Add-Member ScriptMethod Search {param($filter) if($this.Online -and $fixture.Offline){throw 'Offline'}; return $report}
$result=[pscustomobject]@{ResultCode=2;RebootRequired=$false}
$result | Add-Member ScriptMethod GetUpdateResult {param($index) return @{ResultCode=$fixture.Item}}
$installer=[pscustomobject]@{Updates=$null;AllowSourcePrompts=$true;ForceQuiet=$false;IsBusy=$false;RebootRequiredBeforeInstallation=$false}
$installer | Add-Member ScriptMethod Install {
    if (!$this.ForceQuiet -or $this.AllowSourcePrompts -or $this.Updates.Count -ne 1) {throw 'Expected one quiet update'}
    $fixture.Installs++
    return $result
}
$download=[pscustomobject]@{Updates=$null}
$download | Add-Member ScriptMethod Download {$fixture.Downloads++;return $result}
$client=[pscustomobject]@{ClientApplicationID=''}
$client | Add-Member ScriptMethod CreateUpdateSearcher {return $lookup}
$client | Add-Member ScriptMethod CreateUpdateDownloader {return $download}
$client | Add-Member ScriptMethod CreateUpdateInstaller {return $installer}
function New-Object {
    param([string]$ComObject)
    switch($ComObject) {
        'Microsoft.Update.Session' {return $client}
        'Microsoft.Update.UpdateColl' {return ,([Collections.Generic.List[object]]::new())}
        default {throw 'Unexpected service'}
    }
}
$fixture=@{Offline=$true;Item=2;Installs=0;Downloads=0}
$inventory=& (Join-Path $root 'update-status.ps1') | ConvertFrom-Json
Assert-State ($inventory.cached -and $inventory.available -eq 1 -and $inventory.updates[0].revision -eq 5) 'offline search marks cached results'
$fixture.Offline=$false
$inventory=& (Join-Path $root 'update-status.ps1') | ConvertFrom-Json
Assert-State (!$inventory.cached -and $fixture.Installs -eq 0) 'online check never installs'
Assert-State ((Install-ReviewedUpdate $id 4 '') -eq 10) 'revision rechecked'
$update.InstallationBehavior.CanRequestUserInput=$true
Assert-State ((Install-ReviewedUpdate $id 5 '') -eq 10) 'interactive updates refused'
$update.InstallationBehavior.CanRequestUserInput=$false
$installer.IsBusy=$true
Assert-State ((Install-ReviewedUpdate $id 5 '') -eq 11) 'another installation takes precedence'
$installer.IsBusy=$false
$update.EulaAccepted=$false
Assert-State ((Install-ReviewedUpdate $id 5 '') -eq 13 -and !$update.EulaAccepted) 'license is not implicitly accepted'
Assert-State ((Install-ReviewedUpdate $id 5 ('0'*64)) -eq 13 -and $fixture.Installs -eq 0 -and $fixture.Downloads -eq 0) 'changed terms block download'
$proof=[BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes('Sample terms'))).Replace('-','')
Assert-State ((Install-ReviewedUpdate $id 5 $proof) -eq 0 -and $update.EulaAccepted -and $fixture.Installs -eq 1 -and $fixture.Downloads -eq 1) 'approved terms, one quiet update'
$update.IsDownloaded=$true
$result.RebootRequired=$true
Assert-State ((Install-ReviewedUpdate $id 5 '') -eq 3010 -and $fixture.Downloads -eq 1) 'restart reported without restarting'
$fixture.Item=4
Assert-State ((Install-ReviewedUpdate $id 5 '') -eq 15) 'failed individual receipt never counts as success'

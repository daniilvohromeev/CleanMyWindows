# Synthetic discovery only. No real application, service or task is accessed.
param([string]$Probe)
$ErrorActionPreference = 'Stop'
$root = Join-Path $PSScriptRoot '../src-tauri/src'
function New-Object { throw 'No shell provider in this fixture' }
function Get-ScheduledTask {
    $target = [pscustomobject]@{Execute='C:\Fixture\Editor.exe'}
    $other = [pscustomobject]@{Execute='C:\Other\Tool.exe'}
    foreach ($pair in @('shared','system','busy','foreign')) {
        $entry=[pscustomobject]@{TaskPath='\Samples\';TaskName=$pair;State='Ready';Actions=@($target);Principal=[pscustomobject]@{UserId='User'}}
        if ($pair -eq 'shared') {$entry.Actions=@($target,$other)}
        if ($pair -eq 'system') {$entry.Principal.UserId='SYSTEM'}
        if ($pair -eq 'busy') {$entry.State='Running'}
        if ($pair -eq 'foreign') {$entry.Actions=@($other)}
        $entry
    }
}
function Get-CimInstance { throw 'This source is unavailable' }
function Get-AuthenticodeSignature {param($LiteralPath) [pscustomobject]@{Status='NotSigned';SignerCertificate=$null} }
if ($Probe -eq 'links') {& (Join-Path $root 'removal/links.ps1');return}
if ($Probe -eq 'publisher') {& (Join-Path $root 'software/vendor.ps1');return}
$hostPath = (Get-Process -Id $PID).Path
$report = '{"roots":["C:\\Fixture"],"remove":null}' | & $hostPath -NoProfile -NonInteractive -File $PSCommandPath -Probe links | ConvertFrom-Json
if ($report.items.Count -ne 5) {throw 'Expected two unavailable providers and three protected tasks'}
foreach($code in 'running','system','shared') {
    if (@($report.items | Where-Object { $_.blocked -eq $code }).Count -ne 1) {throw "Missing protected reason $code"}
}
if (@($report.items | Where-Object { !$_.blocked -or $_.name -like '*foreign*' }).Count) {throw 'Unrelated entry or unprotected link'}
Write-Output 'PASS mixed task, protected account, running task and inaccessible providers'
$proof = '{"path":"C:\\Fixture\\Fake.exe"}' | & $hostPath -NoProfile -NonInteractive -File $PSCommandPath -Probe publisher | ConvertFrom-Json
if ($null -eq $proof -or $proof.valid -or $proof.publisher -or $proof.binary) {throw 'Unverified publisher must not be trusted'}
Write-Output 'PASS missing application signature'

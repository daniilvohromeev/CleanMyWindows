# The executable is compiled into CleanMyWindows. The optional JSON input is
# supplied from the native review, never interpreted as a command or script.
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$ErrorActionPreference = 'Stop'
function Resolve-LocalExe([string]$line) {
    $text=[Environment]::ExpandEnvironmentVariables($line.Trim())
    if($text -match '^"([a-zA-Z]:\\[^"]+?\.exe)"(\s|$)') {$file=$Matches[1]}
    elseif($text -match '^([a-zA-Z]:\\[^"]+?\.exe)(\s|$)') {$file=$Matches[1]}
    else {return ''}
    if ($file.Substring(2) -match '[:<>|?*]|\\\.\.?(\\|$)|\s[-/]' -or $file.StartsWith($env:SystemRoot+'\',[StringComparison]::OrdinalIgnoreCase)){return ''}
    return $file
}
function Test-TaskLocation([string]$path,[string]$name,[string]$exe) {
    if (!$path.StartsWith('\') -or !$path.EndsWith('\') -or !$name -or !$exe -or $name.Contains('\') -or $path -match '\\\.\.?(\\|$)') {return $false}
    if (($path+$name+' '+$exe) -match '(?i)Microsoft|Windows|defender|security|antivirus|endpoint|protection|malware|firewall|sentinel|crowdstrike|falcon|sophos|avast|eset|mcafee|symantec|bitdefender|kaspersky|backup|\\system32\\|\\syswow64\\|\\(cmd|powershell|pwsh|cscript|wscript|mshta|rundll32|regsvr32|msiexec|schtasks|conhost|python|node|javaw?)\.exe$') {return $false}
    if ((Resolve-LocalExe $exe) -ine $exe) {return $false}
    foreach($base in @($env:LOCALAPPDATA,$env:ProgramFiles,[Environment]::GetEnvironmentVariable('ProgramFiles(x86)'))) {
        if ($base -and $exe.StartsWith($base+'\',[StringComparison]::OrdinalIgnoreCase)) {return $true}
    }
    return $false
}
function Get-TaskProof($registered,[string]$sid,[string]$path,[string]$name,[string]$exe) {
    if (!$sid -or !$registered -or !(Test-TaskLocation $path $name $exe) -or $registered.Path -ine ($path+$name)) {return}
    $definition=$registered.Definition
    $identity=$definition.Principal
    if ([int]$identity.LogonType -ne 3 -or [int]$identity.RunLevel -ne 0 -or $identity.GroupId -or $definition.Settings.Hidden) {return}
    $user=[string]$identity.UserId
    if (!$user) {return}
    if ($user -notmatch '^S-1-') {
        $user=[Security.Principal.NTAccount]::new($user).Translate([Security.Principal.SecurityIdentifier]).Value
    }
    if ($user -ne $sid) {return}
    $owner=[Security.AccessControl.RawSecurityDescriptor]::new([string]$registered.GetSecurityDescriptor(1)).Owner
    if (!$owner -or $owner.Value -ne $sid) {return}
    if ($definition.Actions.Count -ne 1 -or [int]$registered.State -notin @(1,3)) {return}
    $action=$definition.Actions.Item(1)
    if ([int]$action.Type -ne 0 -or (Resolve-LocalExe $action.Path) -ine $exe) {return}
    $file=Get-Item -LiteralPath $exe -Force
    if (!$file -or $file.PSIsContainer -or ($file.Attributes -band [IO.FileAttributes]::ReparsePoint)) {return}
    $xml=[string]$registered.Xml
    if (!$xml -or $xml.Length -gt 1048576) {return}
    $stamp=@($sid,$registered.Path,$xml,$registered.Enabled,$file.FullName,$file.Length,$file.LastWriteTimeUtc.Ticks) | ConvertTo-Json -Compress
    $sha=[Security.Cryptography.SHA256]::Create()
    try {return [BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($stamp))).Replace('-','').ToLowerInvariant()}
    finally {$sha.Dispose()}
}
function Set-ReviewedTaskState($scheduler,$sid,$review) {
    if (!$scheduler -or !$sid -or $review.id -notmatch '^[a-f0-9]{64}$' -or $review.enable -isnot [bool]) {return 'unavailable'}
    if (!(Test-TaskLocation $review.folder $review.name $review.path)) {return 'protected'}
    $folder=$scheduler.GetFolder($review.folder)
    $task=$folder.GetTask($review.name)
    $proof=Get-TaskProof $task $sid $review.folder $review.name $review.path
    if (!$proof -or $proof -cne $review.id -or $review.enable -eq [bool]$task.Enabled) {return 'changed'}
    # Set only this existing task's Enabled flag. No re-registration, launch,
    # trigger edits, service control or elevation. Verify against a fresh object.
    $task.Enabled=$review.enable
    $after=$folder.GetTask($review.name)
    if ($after.Path -ine $task.Path -or [bool]$after.Enabled -ne $review.enable) {return 'unconfirmed'}
    if (!(Get-TaskProof $after $sid $review.folder $review.name $review.path)) {return 'unconfirmed'}
    return 'ok'
}
$scheduler=$null
$sid=$null
try {
    $sid=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    $scheduler=New-Object -ComObject 'Schedule.Service'
    $scheduler.Connect()
} catch { $scheduler=$null }
if ($applyReviewed) {
    [Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false)
    $request=[Console]::In.ReadToEnd() | ConvertFrom-Json
    $results=@{}
    foreach($r in $request.items) {
        try {$results[$r.id]=Set-ReviewedTaskState $scheduler $sid $r}
        catch {$results[$r.id]='unconfirmed'}
    }
    @{results=$results}|ConvertTo-Json -Depth 3 -Compress
    return
}
$items=@()
$issues=@()
$excluded=@{service=0;task=0}
$packages=@{}
$packageCoverage=$true
try {
    Get-AppxPackage | ForEach-Object {
        if ($_.InstallLocation -and $_.PackageFamilyName) {
            $packages[([string]$_.InstallLocation).TrimEnd('\')+'\']=[string]$_.PackageFamilyName
        }
    }
} catch {$packageCoverage=$false}
function Get-LaunchPackage([string]$exe) {
    foreach ($where in $packages.Keys) {
        if ($exe.StartsWith($where,[StringComparison]::OrdinalIgnoreCase)) {return $packages[$where]}
    }
    return ''
}
$services=@{}
try {Get-Service | ForEach-Object { if($_.Name){$services[$_.Name]=$_} }} catch {}
try {
  $items+=@(Get-CimInstance -ClassName Win32_Service -OperationTimeoutSec 10 | ForEach-Object {
    $exe=Resolve-LocalExe ([string]$_.PathName)
    if ($exe) {
      $row=@{kind='service'; name=[string]$_.DisplayName; path=$exe; state=[string]$_.State; start=[string]$_.StartMode; package=Get-LaunchPackage $exe; service=[string]$_.Name}
      $service=$services[[string]$_.Name]
      if ($service) {
          try {
              $needs=@($service.ServicesDependedOn | ForEach-Object {[string]$_.DisplayName})
              $dependents=@($service.DependentServices | ForEach-Object {[string]$_.DisplayName})
              $row.dependencies=$needs
              $row.dependents=$dependents
          } catch {}
      }
      $row
    } else {$excluded.service++}
  })
} catch {$issues+='service'}
try {
  $items+=@(Get-ScheduledTask | ForEach-Object {
    $t=$_
    $shown=$false
    if ($t.TaskPath -notlike '\Microsoft\*') {
        foreach($a in $t.Actions){
          $exe=Resolve-LocalExe ([string]$a.Execute)
          if (!$exe) {continue}
          $shown=$true
          $path=[string]$t.TaskPath
          $name=[string]$t.TaskName
          $row=@{kind='task';name=$name;path=$exe;state=[string]$t.State;start=$path;package=Get-LaunchPackage $exe}
          if ($scheduler -and $t.Actions.Count -eq 1 -and !$row.package -and (Test-TaskLocation $path $name $exe)) {
              try {
                  $task=$scheduler.GetFolder($path).GetTask($name)
                  $proof=Get-TaskProof $task $sid $path $name $exe
                  if ($proof) {$row.id=$proof; $row.enabled=[bool]$task.Enabled}
              } catch {}
          }
          $row
        }
    }
    if (!$shown) {$excluded.task++}
  })
} catch {$issues+='task'}
@{items=$items; issues=$issues; excluded=$excluded; packages=$packageCoverage; controls=[bool]$scheduler} | ConvertTo-Json -Compress -Depth 5

# Enumerate the current user's shell namespace. Match the complete shell
# identity before returning a selected item to the native file operation.
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$request = [Console]::In.ReadToEnd() | ConvertFrom-Json
$shell = New-Object -ComObject Shell.Application
$bin = $shell.Namespace(10)
if ($null -eq $bin) {throw 'No recycle bin'}
function Read-DeletedItem($item) {
    $location = [string]$item.Path
    $deleted = $item.ExtendedProperty('System.Recycle.DateDeleted')
    $source = [string]$item.ExtendedProperty('System.Recycle.DeletedFrom')
    $name = [string]$item.ExtendedProperty('System.FileName')
    if (!$name -or $name -like '$R*') { $name = [string]$item.Name }
    if ($deleted -isnot [DateTime] -or !$source -or !$name -or $location -notmatch '^[A-Za-z]:\\\$Recycle\.Bin\\S-[0-9-]+\\\$R[^\\]+$') {return $null}
    $size = $item.ExtendedProperty('System.Size')
    if ($null -eq $size) { $size=$item.Size }
    return @{location=$location;name=$name;source=$source;removed=([DateTimeOffset]$deleted).ToUnixTimeMilliseconds();bytes=[int64]$size;folder=[bool]$item.IsFolder}
}
$targets=@{}
foreach ($candidate in $request.selected) {
    $targets[$candidate.location] = $candidate
}
$rows = [Collections.Generic.List[object]]::new()
$skipped=0
foreach ($item in @($bin.Items())) {
    try {
        $row = Read-DeletedItem $item
        if (!$row) { $skipped++;continue }
        if (!$targets.Count) {
            if ($rows.Count -ge 5000) { $skipped++;continue }
            $rows.Add($row)
            continue
        }
        $old = $targets[$row.location]
        if (!$old -or $old.name -cne $row.name -or $old.source -cne $row.source -or $old.removed -ne $row.removed -or $old.bytes -ne $row.bytes -or $old.folder -ne $row.folder) {continue}
        $rows.Add($row)
    } catch { $skipped++ }
}
ConvertTo-Json -InputObject @{rows=$rows.ToArray();skipped=$skipped} -Depth 4 -Compress

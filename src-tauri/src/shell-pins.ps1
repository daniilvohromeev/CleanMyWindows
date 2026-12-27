# Treat all Quick Access entries as protected, including frequent folders.
# A failed or unsupported inventory disables removal.
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false)
$qa=(New-Object -ComObject Shell.Application).NameSpace('shell:::{679f85cb-0220-4080-b29b-5540cc05aab6}')
if (!$qa) {throw 'No Quick Access'}
$items=@($qa.Items() | ForEach-Object {[string]$_.Path} | Where-Object {$_})
ConvertTo-Json -InputObject @{paths=$items} -Compress

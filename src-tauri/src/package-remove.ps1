# The full package name comes from a second inventory in Rust, never from user text.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$full = [string]$env:CMW_PACKAGE_FULL
if (!$full -or $full.Contains('*') -or $full.Contains('?')) { throw 'Missing package' }
$found = @(Get-AppxPackage -PackageTypeFilter Main | Where-Object { $_.PackageFullName -ceq $full })
if ($found.Count -ne 1) { throw 'Package changed' }
$package = $found[0]
if ($package.IsFramework -or $package.IsResourcePackage -or $package.NonRemovable -ne $false -or $package.SignatureKind -eq 'System') { throw 'Protected' }
if (!(Get-StartApps | Where-Object { ($_.AppID -split '!')[0] -eq $package.PackageFamilyName })) { throw 'Missing application' }
Remove-AppxPackage -Package $package.PackageFullName -ErrorAction Stop

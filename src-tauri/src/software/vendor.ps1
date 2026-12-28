$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$inputObject = [Console]::In.ReadToEnd() | ConvertFrom-Json
$path = [string]$inputObject.path
$auth = Get-AuthenticodeSignature -LiteralPath $path
$valid = ($auth.Status -eq 'Valid' -and $null -ne $auth.SignerCertificate)
$company = ''
$original = ''
$version = ''
if ($valid) {
    $company = $auth.SignerCertificate.GetNameInfo([System.Security.Cryptography.X509Certificates.X509NameType]::SimpleName, $false)
    $info = [Diagnostics.FileVersionInfo]::GetVersionInfo($path)
    $original = $info.OriginalFilename
    $version = $info.ProductVersion
}
@{valid=$valid;publisher=$company;binary=$original;version=$version} | ConvertTo-Json -Compress

#requires -Version 5.1
<#
.SYNOPSIS
  Creates the free self-signed code-signing identity "Turtleboyagain120".
.DESCRIPTION
  Runs entirely in the CURRENT USER certificate store. No administrator rights,
  no paid certificate and no network service are used.
  Outputs:
    signing\Turtleboyagain120.cer  (public certificate, safe to share)
    signing\Turtleboyagain120.pfx  (private key, protected by a password you type)
  The PFX password is read at the prompt and is never written to disk by this
  script. Never commit signing\ or any *.pfx file.
.NOTES
  -KeyExportPolicy Exportable is added so Export-PfxCertificate can write the
  password-protected PFX; without it Windows may refuse the private-key export.
#>
[CmdletBinding()]
param(
  [switch]$Force
)

$ErrorActionPreference = "Stop"
$projectRoot = Split-Path -Parent $PSScriptRoot
$signingDir = Join-Path $projectRoot "signing"
$cerPath = Join-Path $signingDir "Turtleboyagain120.cer"
$pfxPath = Join-Path $signingDir "Turtleboyagain120.pfx"

if ((Test-Path -LiteralPath $pfxPath) -and -not $Force) {
  Write-Host "signing\Turtleboyagain120.pfx already exists. It was NOT overwritten." -ForegroundColor Yellow
  Write-Host "Keep the existing key, or run this script with -Force only if you really want a new identity."
  exit 1
}

New-Item -ItemType Directory -Force -Path $signingDir | Out-Null

Write-Host "Creating the self-signed code-signing certificate for TURTLEBOYAGAIN120..."
Write-Host "Store: Cert:\CurrentUser\My (current user only - no admin)."
$cert = New-SelfSignedCertificate `
  -Type CodeSigningCert `
  -Subject "CN=Turtleboyagain120" `
  -CertStoreLocation "Cert:\CurrentUser\My" `
  -KeyAlgorithm RSA `
  -KeyLength 2048 `
  -HashAlgorithm SHA256 `
  -NotAfter (Get-Date).AddYears(3) `
  -KeyExportPolicy Exportable

# Public part: safe to share, needed by tools\trust-cert.ps1 and tools\check-signature.ps1.
Export-Certificate -Cert $cert -FilePath $cerPath -Type CERT -Force | Out-Null

Write-Host ""
Write-Host "Choose a password for signing\Turtleboyagain120.pfx."
Write-Host "It is typed privately (not shown), never saved by this script, and cannot be recovered."
$first = Read-Host "Enter the PFX password (at least 8 characters)" -AsSecureString
$second = Read-Host "Type the same password again" -AsSecureString

# Compare the two SecureStrings in memory only, then clear the temporary BSTRs.
$b1 = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($first)
$b2 = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($second)
$p1 = $null
$p2 = $null
try {
  $p1 = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($b1)
  $p2 = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($b2)
  if ($p1 -cne $p2) { throw "The two passwords do not match. Nothing was exported." }
  if ($p1.Length -lt 8) { throw "Use at least 8 characters for the PFX password. Nothing was exported." }
} finally {
  if ($b1 -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b1) }
  if ($b2 -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b2) }
  $p1 = $null
  $p2 = $null
}

try {
  Export-PfxCertificate -Cert $cert -FilePath $pfxPath -Password $first -Force | Out-Null
} catch {
  throw "Could not export the private key to signing\Turtleboyagain120.pfx: $($_.Exception.Message)"
} finally {
  $first = $null
  $second = $null
}

Write-Host ""
Write-Host "Certificate created." -ForegroundColor Green
Write-Host "  Thumbprint : $($cert.Thumbprint)"
Write-Host "  Public CER : $cerPath"
Write-Host "  Private PFX: $pfxPath"
Write-Host ""
Write-Host "Keep the PFX and its password private. signing\ and *.pfx are in .gitignore."
Write-Host "Next steps:"
Write-Host "  1. powershell -ExecutionPolicy Bypass -File tools\trust-cert.ps1"
Write-Host "  2. Only for a real .exe (for example a future Electron wrapper):"
Write-Host "     powershell -ExecutionPolicy Bypass -File tools\sign.ps1 -FilePath <your.exe>"
Write-Host "  3. Check it: powershell -ExecutionPolicy Bypass -File tools\check-signature.ps1 -FilePath <your.exe> -ProofPath proof\signature-proof.json"
Write-Host ""
Write-Host "Honest limits: this is a self-signed certificate. It is trusted only where its CER is imported."
Write-Host "It does not remove SmartScreen warnings and is not an official or Microsoft-verified certificate."

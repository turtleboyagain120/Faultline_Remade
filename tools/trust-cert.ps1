#requires -Version 5.1
<#
.SYNOPSIS
  Trusts the Turtleboyagain120 self-signed certificate for the CURRENT USER only.
.DESCRIPTION
  Imports signing\Turtleboyagain120.cer into:
    Cert:\CurrentUser\Root
    Cert:\CurrentUser\TrustedPublisher
  No LocalMachine store, no administrator shell, no sudo and no system changes.
  If Windows shows a "Security Warning" dialog, click Yes.
#>
[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"
$projectRoot = Split-Path -Parent $PSScriptRoot
$cerPath = Join-Path $projectRoot "signing\Turtleboyagain120.cer"

if (-not (Test-Path -LiteralPath $cerPath)) {
  Write-Host "Missing signing\Turtleboyagain120.cer. Run tools\make-cert.ps1 first." -ForegroundColor Yellow
  exit 1
}

Write-Host "Trusting the public certificate for the CURRENT WINDOWS USER only (no admin)."
Write-Host "If Windows shows a 'Security Warning' box, click Yes."
try {
  Import-Certificate -FilePath $cerPath -CertStoreLocation "Cert:\CurrentUser\Root" | Out-Null
  Import-Certificate -FilePath $cerPath -CertStoreLocation "Cert:\CurrentUser\TrustedPublisher" | Out-Null
} catch {
  Write-Host "Could not add the certificate: $($_.Exception.Message)" -ForegroundColor Red
  Write-Host "If you cancelled the Windows Security Warning, run the script again and click Yes."
  exit 1
}

Write-Host "Trusted for this Windows user:" -ForegroundColor Green
Write-Host "  Cert:\CurrentUser\Root"
Write-Host "  Cert:\CurrentUser\TrustedPublisher"
Write-Host ""
Write-Host "This trusts the certificate only on this Windows account. It does not remove SmartScreen"
Write-Host "warnings, does not give SmartScreen reputation and is not a Microsoft-verified certificate."
Write-Host "Next: sign a real .exe (not the browser game or the ZIP) with tools\sign.ps1."

#requires -Version 5.1
<#
.SYNOPSIS
  Verifies an Authenticode signature and saves proof (publisher, status, SHA-256).
.DESCRIPTION
  Runs both:
    signtool verify /pa /v <file>
    Get-AuthenticodeSignature <file>
  Prints the publisher name and whether the status is Valid. With -ProofPath,
  writes a UTF-8 JSON proof file containing publisher, subject, thumbprint,
  status, signtool output and the file's SHA-256 hash.
  Exit code 0 only when signtool succeeds (when available) AND the status is Valid.
  This does not apply to the unsigned browser files or the release ZIP.
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true, Position = 0)]
  [string]$FilePath,
  [string]$ProofPath = ""
)

$ErrorActionPreference = "Stop"

function Find-SignTool {
  $cmd = Get-Command signtool.exe -ErrorAction SilentlyContinue
  if ($cmd -and $cmd.Source) { return $cmd.Source }

  $arch = $env:PROCESSOR_ARCHITECTURE
  if ($arch -eq "ARM64") { $pref = @("arm64", "x64", "x86") } else { $pref = @("x64", "x86", "arm64") }
  $roots = @()
  if (${env:ProgramFiles(x86)}) { $roots += (Join-Path ${env:ProgramFiles(x86)} "Windows Kits\10\bin") }
  if ($env:ProgramFiles) { $roots += (Join-Path $env:ProgramFiles "Windows Kits\10\bin") }

  $best = $null
  $bestVer = $null
  foreach ($root in $roots) {
    if (-not (Test-Path -LiteralPath $root)) { continue }
    foreach ($verDir in (Get-ChildItem -LiteralPath $root -Directory -ErrorAction SilentlyContinue)) {
      $ver = $null
      try { $ver = [version]$verDir.Name } catch { continue }
      foreach ($a in $pref) {
        $cand = Join-Path $verDir.FullName (Join-Path $a "signtool.exe")
        if (-not (Test-Path -LiteralPath $cand)) { continue }
        if ($null -eq $best -or $ver -gt $bestVer -or ($ver -eq $bestVer -and ($pref.IndexOf($a) -lt $pref.IndexOf($best.Arch)))) {
          $best = [pscustomobject]@{ Path = $cand; Arch = $a; Version = $ver }
          $bestVer = $ver
        }
      }
    }
  }
  if ($best) { return $best.Path }
  return $null
}

if (-not (Test-Path -LiteralPath $FilePath -PathType Leaf)) {
  Write-Host "File not found: $FilePath" -ForegroundColor Red
  exit 1
}
$target = (Resolve-Path -LiteralPath $FilePath).Path

$signtool = Find-SignTool
$verifyCode = $null
$verifyLines = @()
if ($signtool) {
  Write-Host "signtool verify /pa /v `"$target`""
  $rawOut = & $signtool verify /pa /v $target 2>&1
  $verifyCode = $LASTEXITCODE
  foreach ($line in @($rawOut)) {
    $text = [string]$line
    $verifyLines += $text
    Write-Host $text
  }
} else {
  Write-Host "signtool.exe was not found. Install the Windows SDK, or run dotnet tool install --global sign" -ForegroundColor Yellow
}

$sig = Get-AuthenticodeSignature -FilePath $target
$publisher = "(none)"
$subject = $null
$thumbprint = $null
if ($sig.SignerCertificate) {
  $subject = $sig.SignerCertificate.Subject
  $thumbprint = $sig.SignerCertificate.Thumbprint
  $publisher = $sig.SignerCertificate.GetNameInfo([System.Security.Cryptography.X509Certificates.X509NameType]::SimpleName, $false)
  if (-not $publisher) { $publisher = $subject }
}
$status = [string]$sig.Status
$isValid = ($status -eq "Valid")
$sha = (Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash.ToLowerInvariant()
$signtoolOk = ($null -ne $verifyCode -and $verifyCode -eq 0)
$overallOk = ($isValid -and $signtoolOk)

Write-Host ""
Write-Host "Publisher: $publisher"
Write-Host "Status is Valid: $isValid"
Write-Host "Authenticode status: $status"
Write-Host "SHA-256: $sha"
if ($null -eq $verifyCode) { Write-Host "signtool verify exit code: not run (signtool.exe missing)" }
else { Write-Host "signtool verify exit code: $verifyCode" }

if ($ProofPath) {
  $proofFull = if ([IO.Path]::IsPathRooted($ProofPath)) { $ProofPath } else { Join-Path (Get-Location).Path $ProofPath }
  $proofDir = Split-Path -Parent $proofFull
  if ($proofDir -and -not (Test-Path -LiteralPath $proofDir)) { New-Item -ItemType Directory -Force -Path $proofDir | Out-Null }
  $proof = [ordered]@{
    checked_at_utc = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
    file = $target
    file_name = [IO.Path]::GetFileName($target)
    sha256 = $sha
    publisher = $publisher
    subject = $subject
    thumbprint = $thumbprint
    status = $status
    status_is_valid = $isValid
    signtool_verify_exit = $verifyCode
    signtool_verify_output = $verifyLines
    overall_ok = $overallOk
  }
  $json = $proof | ConvertTo-Json -Depth 5
  $utf8 = New-Object System.Text.UTF8Encoding($false)
  [IO.File]::WriteAllText($proofFull, $json + [Environment]::NewLine, $utf8)
  Write-Host "Proof saved: $proofFull"
}

if (-not $overallOk) {
  Write-Host "Signature check FAILED. Status is not Valid or signtool verify did not pass." -ForegroundColor Red
  exit 1
}
Write-Host "Signature check PASSED." -ForegroundColor Green
exit 0

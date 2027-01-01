#requires -Version 5.1
<#
.SYNOPSIS
  Signs a real PE file (.exe/.dll/.msi/...) with the Turtleboyagain120 PFX.
.DESCRIPTION
  Finds signtool.exe from the Windows SDK (PATH or Windows Kits\10\bin) and runs:
    signtool sign /fd SHA256 /f signing\Turtleboyagain120.pfx /p <prompt password> <file>
  The PFX password is read privately at the prompt and is never written to a file
  by this script. Nothing is downloaded automatically.
  The browser game has no .exe: do NOT use this script on the ZIP. Use
  tools\hash.ps1 for the release ZIP checksum. Only a later wrapped .exe
  (for example an Electron build) is a valid target.
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true, Position = 0)]
  [string]$FilePath
)

$ErrorActionPreference = "Stop"
$projectRoot = Split-Path -Parent $PSScriptRoot
$pfxPath = Join-Path $projectRoot "signing\Turtleboyagain120.pfx"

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
  Write-Host "Target file not found: $FilePath" -ForegroundColor Red
  exit 1
}
$target = (Resolve-Path -LiteralPath $FilePath).Path
$ext = [IO.Path]::GetExtension($target).ToLowerInvariant()
$peExtensions = @(".exe", ".dll", ".msi", ".sys", ".ocx", ".scr", ".node")
if ($peExtensions -notcontains $ext) {
  Write-Host "signtool can only sign PE files (.exe, .dll, .msi, .sys, .ocx, .scr, .node); '$target' cannot be signed with signtool." -ForegroundColor Yellow
  Write-Host "The browser game has no .exe, so there is nothing to sign here."
  Write-Host "For the release ZIP use tools\hash.ps1 (a checksum, not a signature)."
  Write-Host "If you wrap the game as an .exe later, sign that .exe with this script."
  exit 1
}

$signtool = Find-SignTool
if (-not $signtool) {
  Write-Host "signtool.exe was not found. Install the Windows SDK, or run dotnet tool install --global sign" -ForegroundColor Yellow
  exit 2
}
if (-not (Test-Path -LiteralPath $pfxPath)) {
  Write-Host "Missing signing\Turtleboyagain120.pfx. Run tools\make-cert.ps1 first." -ForegroundColor Yellow
  exit 1
}

Write-Host "Using signtool: $signtool"
Write-Host "Signing: $target"
$secure = Read-Host "Enter the password for signing\Turtleboyagain120.pfx" -AsSecureString
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
$plain = $null
$code = 1
try {
  $plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
  & $signtool sign /fd SHA256 /f $pfxPath /p $plain $target
  $code = $LASTEXITCODE
} catch {
  Write-Host "signtool could not be started: $($_.Exception.Message)" -ForegroundColor Red
  $code = 1
} finally {
  if ($bstr -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
  $plain = $null
  $secure = $null
}

if ($code -ne 0) {
  Write-Host "Signing FAILED (signtool exit code $code). Check the PFX password and that the file is not in use." -ForegroundColor Red
  exit $code
}

Write-Host ""
Write-Host "Signed: $target" -ForegroundColor Green
Write-Host "Verify and save proof:"
Write-Host "  powershell -ExecutionPolicy Bypass -File tools\check-signature.ps1 -FilePath `"$target`" -ProofPath proof\signature-proof.json"
Write-Host "A self-signed signature does not remove SmartScreen warnings."

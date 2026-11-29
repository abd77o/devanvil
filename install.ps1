$ErrorActionPreference = "Stop"

$Repo = if ($env:DEVANVIL_REPO) { $env:DEVANVIL_REPO } else { "abd77o/devanvil" }
$Version = if ($env:DEVANVIL_VERSION) { $env:DEVANVIL_VERSION } else { "latest" }
$InstallDir = if ($env:DEVANVIL_HOME) { $env:DEVANVIL_HOME } else { Join-Path $env:LOCALAPPDATA "devanvil" }
$BinDir = Join-Path $InstallDir "bin"
$Asset = "devanvil-win-x64.exe"

Write-Host "Installing DevAnvil (Zero-Dependency Sovereign Developer Platform)..." -ForegroundColor Yellow

$BaseUrl = if ($Version -eq "latest") {
  "https://github.com/$Repo/releases/latest/download"
} else {
  $Tag = $Version.TrimStart("v")
  "https://github.com/$Repo/releases/download/v$Tag"
}

$Installed = $false
$TmpDir = Join-Path ([System.IO.Path]::GetTempPath()) ("devanvil-" + [System.Guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Force -Path $TmpDir | Out-Null

try {
  $BinTmp = Join-Path $TmpDir $Asset
  $ShaTmp = Join-Path $TmpDir "$Asset.sha256"

  Write-Host "Downloading standalone Windows binary ($Asset) — no Node.js required..." -ForegroundColor Cyan
  Invoke-WebRequest -UseBasicParsing -Uri "$BaseUrl/$Asset" -OutFile $BinTmp

  if ($env:DEVANVIL_SKIP_SHA256 -ne "1") {
    try {
      Invoke-WebRequest -UseBasicParsing -Uri "$BaseUrl/$Asset.sha256" -OutFile $ShaTmp
    } catch {
      throw "SHA-256 verification failed: unable to download $Asset.sha256 ($($_.Exception.Message))"
    }
    $Expected = ((Get-Content -Raw $ShaTmp).Trim() -split '\s+')[0].ToLowerInvariant()
    if ($Expected -notmatch '^[a-f0-9]{64}$') {
      throw "SHA-256 verification failed: malformed checksum file for $Asset"
    }
    $Actual = (Get-FileHash -Algorithm SHA256 -Path $BinTmp).Hash.ToLowerInvariant()
    if ($Expected -ne $Actual) {
      throw "SHA-256 verification failed! Expected $Expected, got $Actual"
    }
    Write-Host "SHA-256 verified: $Actual" -ForegroundColor Green
  }

  New-Item -ItemType Directory -Force -Path $BinDir | Out-Null
  $TargetExe = Join-Path $BinDir "devanvil.exe"
  Move-Item -Force -Path $BinTmp -Destination $TargetExe
  $Installed = $true

  $UserPath = [Environment]::GetEnvironmentVariable("Path", "User")
  $Parts = if ($UserPath) { $UserPath -split ';' | Where-Object { $_ -ne '' } } else { @() }
  if ($Parts -notcontains $BinDir) {
    $NewPath = (@($Parts + $BinDir)) -join ';'
    [Environment]::SetEnvironmentVariable("Path", $NewPath, "User")
    Write-Host "Added $BinDir to your User PATH (restart terminal to use 'devanvil')." -ForegroundColor Green
  }

  Write-Host "`nDevAnvil installed successfully!" -ForegroundColor Green
  & $TargetExe --version
} catch {
  if ($_.Exception.Message -like "SHA-256 verification failed*") { throw }
  Write-Host "Standalone download unavailable ($($_.Exception.Message)); falling back to npm..." -ForegroundColor Yellow
  if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
    throw "Install Node.js 20+ from https://nodejs.org or download $Asset from https://github.com/$Repo/releases"
  }
  npm install -g devanvil
  $Installed = $true
} finally {
  if (Test-Path $TmpDir) { Remove-Item -Recurse -Force $TmpDir }
}

if ($Installed) {
  Write-Host "`nQuickstart:" -ForegroundColor Cyan
  Write-Host "  devanvil serve   # Launch 18 Offline Studios on http://127.0.0.1:4321"
  Write-Host "  devanvil mcp     # Start 16-Tool AI Agent MCP Server"
  Write-Host "  devanvil scan .  # Offline secret scanner (SARIF 2.1.0)"
}

$ErrorActionPreference = "Stop"

$RepoUrl = if ($env:DEVANVIL_REPO) { $env:DEVANVIL_REPO } else { "https://github.com/abd77o/devanvil.git" }
$InstallDir = if ($env:DEVANVIL_HOME) { $env:DEVANVIL_HOME } else { Join-Path $env:LOCALAPPDATA "devanvil" }
$BinDir = Join-Path $InstallDir "bin"

Write-Host "Installing DevAnvil (Zero-Dependency Local Developer Studio & CLI)..." -ForegroundColor Amber

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  throw "Node.js 20+ is required. Install from https://nodejs.org"
}

$NodeMajor = [int](node -p "process.versions.node.split('.')[0]")
if ($NodeMajor -lt 20) {
  throw "Node.js 20+ is required."
}

if (Test-Path (Join-Path $InstallDir ".git")) {
  git -C $InstallDir pull --ff-only
} else {
  git clone --depth 1 $RepoUrl $InstallDir
}

Push-Location $InstallDir
try {
  npm install --no-fund --no-audit
  npm run build
} finally {
  Pop-Location
}

New-Item -ItemType Directory -Force -Path $BinDir | Out-Null
$ShimPath = Join-Path $BinDir "devanvil.cmd"
"@echo off`r`nnode `"$InstallDir\dist\cli.js`" %*`r`n" | Set-Content -Path $ShimPath -Encoding ASCII

$UserPath = [Environment]::GetEnvironmentVariable("Path", "User")
if ($UserPath -notlike "*$BinDir*") {
  [Environment]::SetEnvironmentVariable("Path", "$UserPath;$BinDir", "User")
  Write-Host "Added $BinDir to your User PATH (restart terminal to use 'devanvil')." -ForegroundColor Green
}

Write-Host "`nDevAnvil installed! Run: devanvil serve" -ForegroundColor Green

# Start the Biftu Pharmacy application on this Windows computer.
#
#   1. Start the local development database (port 3307).
#   2. Start the web server (http://127.0.0.1:4000).
#   3. Wait until the health check answers.
#   4. Open the application in Chrome.
#
# Run it by double-clicking "Start Biftu Pharmacy.cmd" in the project folder.

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$appUrl = 'http://127.0.0.1:4000'
$healthUrl = "$appUrl/api/health"

Set-Location $root

function Test-App {
  try {
    $res = Invoke-WebRequest -Uri $healthUrl -UseBasicParsing -TimeoutSec 4
    return $res.StatusCode -eq 200
  } catch {
    return $false
  }
}

function Open-App {
  $chrome = @(
    "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
    "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
    "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
  ) | Where-Object { Test-Path $_ } | Select-Object -First 1

  if ($chrome) {
    Start-Process -FilePath $chrome -ArgumentList $appUrl
  } else {
    Write-Host "Chrome was not found. Opening the default browser instead."
    Start-Process $appUrl
  }
}

Write-Host ""
Write-Host "Biftu Pharmacy Management System"
Write-Host "--------------------------------"

$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) {
  Write-Host "Node.js was not found. Install Node.js 18 or later, then run this file again."
  exit 1
}

$bash = 'C:\Program Files\Git\bin\bash.exe'
if (-not (Test-Path $bash)) {
  $bashCommand = Get-Command bash.exe -ErrorAction SilentlyContinue
  if ($bashCommand) { $bash = $bashCommand.Source }
}
if (-not $bash) {
  Write-Host "Git Bash was not found. Install Git for Windows, then run this file again."
  exit 1
}

if (Test-App) {
  Write-Host "The application is already running."
  Open-App
  exit 0
}

Write-Host "Starting the database and the server. This takes a few seconds ..."

$bashRoot = $root -replace '\\', '/'

# Start-Process joins the arguments with spaces, so the bash command needs its
# own double quotes. Without them bash would run only "cd".
$command = "cd '$bashRoot' && npm start"
$start = Start-Process -FilePath $bash -ArgumentList ('-lc "{0}"' -f $command) -WindowStyle Minimized -PassThru

$ready = $false
for ($i = 0; $i -lt 60; $i++) {
  Start-Sleep -Seconds 2
  if (Test-App) { $ready = $true; break }
  if ($start.HasExited) { break }
}

if (-not $ready) {
  Write-Host ""
  Write-Host "The application did not answer on $appUrl."
  Write-Host "Open the minimized window (Biftu Pharmacy) to read the error."
  Write-Host "The database log is .localdb\mysqld.log."
  exit 1
}

Write-Host "The application is ready at $appUrl"
Open-App

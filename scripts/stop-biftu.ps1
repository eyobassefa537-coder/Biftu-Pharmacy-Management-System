# Stop the Biftu Pharmacy application on this Windows computer.
#
#   1. Stop the web server on port 4000.
#   2. Stop the local development database.
#
# Run it by double-clicking "Stop Biftu Pharmacy.cmd" in the project folder.

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$appUrl = 'http://127.0.0.1:4000'

Set-Location $root

function Stop-AppServer {
  $stopped = 0
  $connections = @(Get-NetTCPConnection -LocalPort 4000 -State Listen -ErrorAction SilentlyContinue)
  foreach ($connection in $connections) {
    $process = Get-Process -Id $connection.OwningProcess -ErrorAction SilentlyContinue
    if ($process -and $process.ProcessName -eq 'node') {
      Stop-Process -Id $process.Id -Force
      $stopped++
    }
  }

  if ($stopped -eq 0) {
    Write-Host "The web server is not running."
  } else {
    Write-Host "The web server stopped."
  }
}

Write-Host ""
Write-Host "Biftu Pharmacy Management System"
Write-Host "--------------------------------"

Stop-AppServer

$bash = 'C:\Program Files\Git\bin\bash.exe'
if (-not (Test-Path $bash)) {
  $bashCommand = Get-Command bash.exe -ErrorAction SilentlyContinue
  if ($bashCommand) { $bash = $bashCommand.Source }
}

if (-not $bash) {
  Write-Host "Git Bash was not found, so the database was not stopped."
  Write-Host "Start the MySQL development server again from Git Bash: bash scripts/dev-db.sh stop"
  exit 1
}

$bashRoot = $root -replace '\\', '/'
& $bash -lc "cd '$bashRoot' && bash scripts/dev-db.sh stop"

Write-Host "You can start the application again with Start Biftu Pharmacy.cmd."

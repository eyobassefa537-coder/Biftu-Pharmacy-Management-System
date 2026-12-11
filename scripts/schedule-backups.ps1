# Schedule the daily backup of the Biftu Pharmacy development database.
#
#   powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/schedule-backups.ps1
#   powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/schedule-backups.ps1 -Time 20:00
#   powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/schedule-backups.ps1 -Remove
#
# The task runs as the current Windows user, only while that user is signed in.
# It uses the same Git Bash and the same scripts/dev-db.sh as the other commands.
# No password is stored.

param(
  [string]$Time = '20:00',
  [string]$BashPath = '',
  [switch]$Remove
)

$ErrorActionPreference = 'Stop'
$TaskName = 'Biftu Dev DB Backup'
$Root = Split-Path -Parent $PSScriptRoot

if ($Remove) {
  Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
  Write-Host "Removed the scheduled task '$TaskName'."
  return
}

# Use Git for Windows when it is installed. Do not depend on a bash that
# comes with another program, because that program can be removed.
$bash = $BashPath
if (-not $bash) {
  foreach ($candidate in @(
    'C:\Program Files\Git\bin\bash.exe',
    'C:\Program Files (x86)\Git\bin\bash.exe',
    "$env:LOCALAPPDATA\Programs\Git\bin\bash.exe"
  )) {
    if (Test-Path $candidate) { $bash = $candidate; break }
  }
}
if (-not $bash) {
  $bash = (Get-Command bash.exe -ErrorAction SilentlyContinue).Source
}
if (-not $bash) { throw 'bash.exe was not found. Install Git for Windows first.' }
Write-Host "Bash: $bash"

$rootPosix = $Root -replace '\\', '/'
$script = "$rootPosix/scripts/backup-daily.sh"
$action = New-ScheduledTaskAction -Execute $bash `
  -Argument "`"$script`"" `
  -WorkingDirectory $Root
$trigger = New-ScheduledTaskTrigger -Daily -At $Time
$settings = New-ScheduledTaskSettingsSet `
  -StartWhenAvailable `
  -ExecutionTimeLimit (New-TimeSpan -Minutes 20) `
  -MultipleInstances IgnoreNew
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger `
  -Settings $settings -Principal $principal -Force `
  -Description 'Daily backup of the local Biftu Pharmacy development database.' | Out-Null

Write-Host "Scheduled task '$TaskName' runs every day at $Time."
Write-Host 'Remove it with: powershell -NoProfile -ExecutionPolicy Bypass -File scripts/schedule-backups.ps1 -Remove'

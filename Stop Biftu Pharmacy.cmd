@echo off
title Biftu Pharmacy - stop
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\stop-biftu.ps1"
echo.
pause

@echo off
cd /d "%~dp0"
echo ===================================================
echo Stopping Legit Monitor and Cleaning Up...
echo ===================================================

:: 1. Stop any running monitor processes
taskkill /F /IM python.exe /T 2>nul
taskkill /F /IM main.exe /T 2>nul

:: 2. Remove startup shortcuts if any exist
del "%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\LegitMonitorAgent.lnk" 2>nul

:: 3. Remove Windows Scheduled Task if installed
schtasks /Delete /TN "LegitMonitorAgent" /F 2>nul

:: 4. Delete the local database and logs created in ProgramData
if exist "C:\ProgramData\LegitMonitorAgent" (
    rmdir /S /Q "C:\ProgramData\LegitMonitorAgent" 2>nul
    echo Cleared database and logs from C:\ProgramData\LegitMonitorAgent.
)

echo.
echo ===================================================
echo Uninstall / Cleanup Complete!
echo ===================================================
pause

@echo off
cd /d "%~dp0"
echo Starting Legit Monitor...
.\.venv\Scripts\python.exe main.py
if %ERRORLEVEL% neq 0 (
    echo.
    echo An error occurred. Press any key to exit.
    pause
)

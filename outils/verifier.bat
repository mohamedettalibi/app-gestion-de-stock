@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0verifier.ps1" %*
set "CODE=%ERRORLEVEL%"
echo.
pause
exit /b %CODE%

@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0installer.ps1" %*
set "CODE=%ERRORLEVEL%"
echo.
pause
exit /b %CODE%

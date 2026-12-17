@echo off
setlocal
node "%~dp0backup.js"
if errorlevel 1 (
  pause
  exit /b 1
)
pause

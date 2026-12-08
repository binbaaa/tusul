@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul || goto neednode
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22 || (a===22 && b>=13) ? 0 : 1)" || goto neednode
set "PORT=8080"
start "" /b cmd /c "timeout /t 2 /nobreak >nul & start http://127.0.0.1:8080"
node market/local.mjs
if errorlevel 1 pause
exit /b
:neednode
echo Install Node.js LTS 22.13 or newer for Windows, then run this file again.
start "" https://nodejs.org/en/download
pause

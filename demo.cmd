@echo off
setlocal
cd /d "%~dp0"
title Multiview demo
where node >nul 2>nul || (
    echo Demo mode needs Node.js: https://nodejs.org
    pause
    exit /b 1
)
start "" /b cmd /c scripts\open.cmd "http://127.0.0.1:1985/"
node demo\server.mjs
echo.
pause

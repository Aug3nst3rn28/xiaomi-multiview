@echo off
setlocal
cd /d "%~dp0"
title Multiview engine
set "URL=http://127.0.0.1:1984/"

if not exist "engine\multiview-engine.exe" (
    echo The camera engine is missing: engine\multiview-engine.exe
    echo Rebuild it with: powershell -ExecutionPolicy Bypass -File scripts\build-engine.ps1
    pause
    exit /b 1
)
if not exist "engine\config.app.yaml" (
    echo A file of this app is missing: engine\config.app.yaml
    pause
    exit /b 1
)
if not exist "data" mkdir "data"
if not exist "data\config.yaml" copy /y "engine\config.default.yaml" "data\config.yaml" >nul

rem An update that arrived while the engine was running. The old engine must end first,
rem or this window would only show the new page on top of the old engine.
if exist "engine\multiview-engine.new.exe" (
    taskkill /f /im multiview-engine.exe >nul 2>nul
    ping -n 3 127.0.0.1 >nul
    move /y "engine\multiview-engine.new.exe" "engine\multiview-engine.exe" >nul 2>nul
    if exist "engine\multiview-engine.new.exe" (
        echo The update could not be installed: engine\multiview-engine.exe is in use.
        echo Close every Multiview window, then run start.cmd again.
        pause
        exit /b 1
    )
)

rem Already running: only open the page.
curl.exe -s -o nul -m 2 "%URL%api" && (
    call scripts\open.cmd "%URL%"
    exit /b 0
)

echo Multiview is starting. The page opens by itself.
echo Keep this window open while you watch. Close it to stop.
echo.
start "" /b cmd /c scripts\open.cmd "%URL%"
engine\multiview-engine.exe -config data\config.yaml -config engine\config.app.yaml
echo.
echo The engine has stopped.
pause

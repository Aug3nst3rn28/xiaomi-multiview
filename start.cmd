@echo off
setlocal
cd /d "%~dp0"
title Multiview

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
rem or this would only show the new page on top of the old engine.
if exist "engine\multiview-engine.new.exe" (
    taskkill /f /im multiview-engine.exe >nul 2>nul
    ping -n 3 127.0.0.1 >nul
    move /y "engine\multiview-engine.new.exe" "engine\multiview-engine.exe" >nul 2>nul
    if exist "engine\multiview-engine.new.exe" (
        echo The update could not be installed: engine\multiview-engine.exe is in use.
        echo Quit Multiview with its icon beside the clock, then run start.cmd again.
        pause
        exit /b 1
    )
)

rem The engine opens the page and shows an icon beside the clock. This window can go.
rem If it is already running, it only opens the page.
set "MULTIVIEW_DATA=%~dp0data"
start "" "engine\multiview-engine.exe" -config data\config.yaml -config engine\config.app.yaml

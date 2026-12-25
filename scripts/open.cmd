@echo off
rem Waits until the page answers, then opens it in a Chrome window of its own.
rem Chrome plays H.265 with the graphics card. Without Chrome the default browser is used.
setlocal
set "URL=%~1"
for /l %%i in (1,1,30) do (
    curl.exe -s -o nul -m 1 "%URL%api" && goto ready
    ping -n 2 127.0.0.1 >nul
)
echo The page did not start. The messages above say why.
exit /b 1

:ready
for %%p in ("%ProgramFiles%" "%ProgramFiles(x86)%" "%LocalAppData%") do (
    if exist "%%~p\Google\Chrome\Application\chrome.exe" (
        start "" "%%~p\Google\Chrome\Application\chrome.exe" --app="%URL%"
        exit /b 0
    )
)
start "" "%URL%"
exit /b 0

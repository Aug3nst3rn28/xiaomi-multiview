@echo off
rem Cameras answer the engine from a port that Windows does not expect, so Windows
rem drops the answer unless this rule allows it. Asks for administrator approval.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\allow-firewall.ps1"
pause

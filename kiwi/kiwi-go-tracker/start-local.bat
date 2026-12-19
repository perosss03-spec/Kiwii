@echo off
setlocal
cd /d "%~dp0"
start "Kiwi Go Tracker server" cmd /k "py -m http.server 8000"
timeout /t 2 /nobreak >nul
start "" "http://localhost:8000"
endlocal

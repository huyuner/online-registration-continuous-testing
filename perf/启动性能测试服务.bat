@echo off
setlocal
cd /d "%~dp0.."
set PERF_MODE=1
echo ==============================================
echo   Online Registration System V2.2.0 - PERF MODE
echo   /api/perf/* is local-only; data goes to PERF101-01
echo   Open: http://127.0.0.1:3000/perf.html
echo ==============================================
node server.js
pause

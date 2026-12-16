@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
title 在线报名系统 · 并发测试

echo ==================================================
echo    在线报名系统 · 并发测试
echo    自动重置 S202 为 29/30，并打开两个独立账号窗口
echo ==================================================
echo.

set "NODE_EXE="
for /f "delims=" %%I in ('where node 2^>nul') do if not defined NODE_EXE set "NODE_EXE=%%I"
if not defined NODE_EXE if exist "%ProgramFiles%\nodejs\node.exe" set "NODE_EXE=%ProgramFiles%\nodejs\node.exe"
if not defined NODE_EXE if exist "%ProgramFiles(x86)%\nodejs\node.exe" set "NODE_EXE=%ProgramFiles(x86)%\nodejs\node.exe"
if not defined NODE_EXE if exist "%LOCALAPPDATA%\Programs\nodejs\node.exe" set "NODE_EXE=%LOCALAPPDATA%\Programs\nodejs\node.exe"
if not defined NODE_EXE for /d %%D in ("%USERPROFILE%\.workbuddy-ai\binaries\node\versions\*") do if exist "%%~fD\node.exe" set "NODE_EXE=%%~fD\node.exe"
if not defined NODE_EXE (
  echo [错误] 未检测到 Node.js。
  echo        请安装 Node.js 18 或更高版本：https://nodejs.org/
  echo.
  pause
  exit /b 1
)
for %%I in ("%NODE_EXE%") do set "PATH=%%~dpI;%PATH%"

if not exist "node_modules\mysql2\package.json" (
  echo [错误] 缺少数据库驱动 mysql2。
  echo        请在当前目录执行：npm install
  echo.
  pause
  exit /b 1
)

node scripts\check-env.js
if errorlevel 2 (
  echo.
  echo [提示] 数据库表尚未创建。首次运行请执行：
  echo        npm run init-db
  echo        该命令会创建 6 张表并写入初始数据。
  echo.
  pause
  exit /b 1
)
if errorlevel 1 (
  echo.
  echo [错误] 环境自检未通过，请按上面的提示处理。
  echo.
  pause
  exit /b 1
)

powershell -NoProfile -Command "try{$h=Invoke-RestMethod 'http://127.0.0.1:3000/api/health' -TimeoutSec 2; if($h.features.concurrencyDemo -eq $true){exit 0}; exit 3}catch{exit 1}"
if errorlevel 3 goto old_version
if errorlevel 1 goto start_server
goto run_demo

:start_server
echo 服务尚未运行，正在新窗口启动，请稍候...
start "在线报名系统服务" /D "%~dp0" cmd /k node server.js
goto run_demo

:run_demo
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\open-concurrency-demo.ps1"
echo.
pause
exit /b 0

:old_version
echo [提示] 检测到旧版本服务仍在运行，它没有并发测试接口。
echo        需要先停止旧服务，再启动新版本。
echo.
choice /c YN /m "是否自动关闭旧服务并重启"
if errorlevel 2 goto old_version_exit
powershell -NoProfile -Command "$p=(Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty OwningProcess); if(-not $p){exit 2}; $proc=Get-Process -Id $p -ErrorAction SilentlyContinue; if($proc -and $proc.ProcessName -eq 'node'){Stop-Process -Id $p -Force; exit 0}; exit 3"
if errorlevel 1 goto old_version_exit
timeout /t 1 /nobreak >nul
goto start_server

:old_version_exit
echo.
echo 请手动关闭原来的“在线报名系统”命令行窗口，然后重新双击本脚本。
echo.
pause
exit /b 1

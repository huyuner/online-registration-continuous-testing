@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
set PERF_MODE=1
title 在线培训报名系统 V2.2.0

echo ==================================================
echo    在线培训报名系统 V2.2.0
echo    Node.js + MySQL + 学生端 / 管理员端
echo    性能测试页：http://127.0.0.1:3000/perf.html
echo    关闭本窗口即可停止服务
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
  echo        该命令会创建 6 张表并写入演示数据。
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

powershell -NoProfile -Command "try{$r=Invoke-WebRequest -UseBasicParsing 'http://127.0.0.1:3000/api/health' -TimeoutSec 1;if($r.StatusCode -eq 200){exit 0}}catch{};exit 1"
if errorlevel 1 goto start_server

powershell -NoProfile -Command "try{$r=Invoke-WebRequest -UseBasicParsing 'http://127.0.0.1:3000/api/perf/check' -TimeoutSec 1;if($r.StatusCode -eq 200){exit 0}}catch{};exit 1"
if errorlevel 1 (
  echo [提示] 当前 3000 端口上的服务不是性能模式。
  echo        请关闭原来的服务窗口后，重新双击本文件。
  echo.
)
echo 服务已经在运行，正在打开界面...
start "" /b powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0open-ui.ps1"
echo 界面已打开。本窗口可以关闭，服务会继续在后台运行。
echo.
pause
exit /b 0

:start_server
echo 正在启动服务，请稍候，界面会自动弹出...
start "" /b powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0open-ui.ps1"
node server.js

echo.
echo 服务已停止，按任意键关闭窗口。
pause >nul
endlocal

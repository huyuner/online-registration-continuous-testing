@echo off
chcp 65001 >nul
cd /d "%~dp0e2e"

echo ============================================
echo  在线报名系统 V2.1.1 · Playwright 端到端测试
echo  浏览器：Chromium（三浏览器全量请执行 npm test）
echo ============================================
echo.

if not exist node_modules (
  echo 未发现 e2e\node_modules，正在安装依赖...
  call npm install
  if errorlevel 1 goto :fail
)

if not exist node_modules\playwright-core (
  echo 正在下载 Playwright 浏览器...
  call npx playwright install
  if errorlevel 1 goto :fail
)

echo 正在重置种子数据并运行测试，请稍候...
echo.
call npx playwright test --project=chromium
set EXITCODE=%ERRORLEVEL%
echo.

if "%EXITCODE%"=="0" (
  echo [OK] 全部用例通过。
  echo 查看 HTML 报告：npm run report
) else (
  echo [FAIL] 存在失败用例，请查看上方输出。
  echo 失败截图与 trace 位于 e2e\test-results\。
)

echo.
pause
exit /b %EXITCODE%

:fail
echo.
echo 依赖安装失败，请检查 Node.js 与网络后重试。
pause
exit /b 1

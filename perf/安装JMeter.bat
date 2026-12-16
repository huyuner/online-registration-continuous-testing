@echo off
setlocal
cd /d "%~dp0"
set "JMETER_DIR=%~dp0tools\apache-jmeter-5.6.3"
if exist "%JMETER_DIR%\bin\jmeter.bat" (
  echo JMeter already exists: %JMETER_DIR%
  pause
  exit /b 0
)
if not exist "%~dp0tools" mkdir "%~dp0tools"
echo Downloading Apache JMeter 5.6.3 from Tsinghua mirror ...
curl -L --max-time 600 -o "%~dp0tools\jmeter.tgz" "https://mirrors.tuna.tsinghua.edu.cn/apache/jmeter/binaries/apache-jmeter-5.6.3.tgz"
if errorlevel 1 (
  echo Download failed. Download it manually and extract to perf\tools\apache-jmeter-5.6.3
  pause
  exit /b 1
)
tar -xzf "%~dp0tools\jmeter.tgz" -C "%~dp0tools"
del "%~dp0tools\jmeter.tgz"
if exist "%JMETER_DIR%\bin\jmeter.bat" (
  echo Installed: %JMETER_DIR%
) else (
  echo Extract finished but jmeter.bat was not found.
)
pause

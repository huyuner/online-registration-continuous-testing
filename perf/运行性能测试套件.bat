@echo off
setlocal
cd /d "%~dp0.."
set "JMETER_BIN=%~dp0tools\apache-jmeter-5.6.3\bin\jmeter.bat"
if not exist "%JMETER_BIN%" set "JMETER_BIN=%~dp0..\_tools\jmeter\apache-jmeter-5.6.3\bin\jmeter.bat"
if not exist "%JMETER_BIN%" if defined JMETER_HOME set "JMETER_BIN=%JMETER_HOME%\bin\jmeter.bat"
if not exist "%JMETER_BIN%" (
  echo [ERROR] JMeter not found.
  echo Run perf\install-jmeter.bat first, or set JMETER_HOME.
  pause
  exit /b 1
)
echo Using JMeter: %JMETER_BIN%
node scripts\run-perf-suite.js --jmeter "%JMETER_BIN%" --label main --rounds 2
pause

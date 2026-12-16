$ErrorActionPreference = "Stop"

# 并发演示启动脚本：
# 1) 等待服务就绪；2) 管理员登录并把 S202 重置为 29/30；
# 3) 用两个独立的浏览器配置目录分别登录 student001 / student002，
#    这样两个窗口的 Cookie 不会互相覆盖，才能演示“两个学生同时抢名额”。

$base = "http://127.0.0.1:3000"

Write-Host "正在等待报名系统启动..." -ForegroundColor Cyan

$ready = $false
for ($i = 0; $i -lt 60; $i++) {
  try {
    $response = Invoke-WebRequest -UseBasicParsing "$base/api/health" -TimeoutSec 1
    if ($response.StatusCode -eq 200) { $ready = $true; break }
  } catch {
    Start-Sleep -Milliseconds 500
  }
}

if (-not $ready) {
  Write-Host "[错误] 服务未在 $base 启动。" -ForegroundColor Red
  Write-Host "       请先双击“启动报名系统.bat”，或在本目录执行 npm start。"
  exit 1
}

try {
  $login = Invoke-RestMethod -Uri "$base/api/auth/login" -Method Post `
    -ContentType "application/json" `
    -Body (@{ studentNo = "admin"; password = "admin123" } | ConvertTo-Json) `
    -SessionVariable adminSession
} catch {
  Write-Host "[错误] 管理员登录失败：$($_.Exception.Message)" -ForegroundColor Red
  Write-Host "       请确认数据库已执行 npm run init-db。"
  exit 1
}

try {
  $reset = Invoke-RestMethod -Uri "$base/api/admin/reset" -Method Post `
    -WebSession $adminSession -ContentType "application/json" `
    -Body (@{ classCode = "S202"; mode = "normal" } | ConvertTo-Json)
} catch {
  Write-Host "[错误] 重置 S202 失败：$($_.Exception.Message)" -ForegroundColor Red
  exit 1
}

try {
  $classData = Invoke-RestMethod -Uri "$base/api/admin/classes" -WebSession $adminSession
} catch {
  Write-Host "[错误] 读取班次信息失败：$($_.Exception.Message)" -ForegroundColor Red
  exit 1
}

$s202 = $classData.classes | Where-Object { $_.class_code -eq "S202" } | Select-Object -First 1
if (-not $s202) {
  Write-Host "[错误] 未找到班次 S202，请先执行 npm run init-db。" -ForegroundColor Red
  exit 1
}

$next = "/demo-course.html?class=S202&courseId=$($s202.course_id)"
$encodedNext = [uri]::EscapeDataString($next)
$urlA = "$base/demo-login.html?as=student001&next=$encodedNext"
$urlB = "$base/demo-login.html?as=student002&next=$encodedNext"

$seat = $s202.capacity - 1
Write-Host "S202 已重置为 $seat/$($s202.capacity)，两个窗口会自动登录并进入报名页。" -ForegroundColor Green

$browserCandidates = @(
  "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe"
)
$browser = $browserCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1

if (-not $browser) {
  Write-Host "[提示] 未找到 Edge 或 Chrome，无法自动打开两个独立会话。" -ForegroundColor Yellow
  Write-Host "       已用默认浏览器打开学生 A，请复制下面的地址到另一个浏览器/隐私窗口打开学生 B："
  Write-Host "       $urlB"
  Start-Process $urlA
  exit 0
}

$profileRoot = Join-Path $env:TEMP "reg-concurrency-demo"
$profileA = Join-Path $profileRoot "student001"
$profileB = Join-Path $profileRoot "student002"
New-Item -ItemType Directory -Force -Path $profileA, $profileB | Out-Null

$commonArgs = @(
  "--no-first-run",
  "--no-default-browser-check",
  "--disable-features=Translate",
  "--window-size=940,900"
)

Start-Process -FilePath $browser -ArgumentList ($commonArgs + @(
  "--user-data-dir=`"$profileA`"",
  "--window-position=0,0",
  "--app=$urlA"
))
Start-Sleep -Milliseconds 800
Start-Process -FilePath $browser -ArgumentList ($commonArgs + @(
  "--user-data-dir=`"$profileB`"",
  "--window-position=960,0",
  "--app=$urlB"
))

Write-Host ""
Write-Host "两个独立账号窗口已打开：" -ForegroundColor Green
Write-Host "  左侧：student001（张三）"
Write-Host "  右侧：student002（李四）"
Write-Host "请在两个窗口同时点击“提交报名（抢最后一个名额）”。"
Write-Host "预期：一个窗口显示报名成功和报名号，另一个显示 CLASS_FULL（名额已满）。"

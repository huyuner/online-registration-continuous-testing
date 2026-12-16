$ErrorActionPreference = "SilentlyContinue"

$url = "http://localhost:3000/?fresh=1"

# 最多等待 20 秒，避免服务尚未启动完成时打开空白页
for ($i = 0; $i -lt 40; $i++) {
  try {
    $response = Invoke-WebRequest -UseBasicParsing "http://127.0.0.1:3000/api/health" -TimeoutSec 1
    if ($response.StatusCode -eq 200) { break }
  } catch {
    Start-Sleep -Milliseconds 500
  }
}

$edgeCandidates = @(
  "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe"
)
$edge = $edgeCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1

if ($edge) {
  # 以“应用窗口”模式打开：没有地址栏和标签页，看起来像一个独立桌面程序
  Start-Process -FilePath $edge -ArgumentList "--app=$url", "--window-size=1280,900", "--no-first-run"
} else {
  Start-Process $url
}

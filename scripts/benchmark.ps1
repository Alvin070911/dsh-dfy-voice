<#
.SYNOPSIS
  跑短/中/长三档 × 两种模式的合成基准，写 benchmark.json 与 benchmark.md。

.DESCRIPTION
  通过插件自己的 CLI 跑真实合成（会启动 sidecar，跑完自动停）。
  每档记录：冷/热、耗时、音频时长、采样率、是否命中缓存、warnings。
  机器负载会影响结果，报告里会带上当时的 CPU 占用。

.EXAMPLE
  powershell -File scripts/benchmark.ps1
  powershell -File scripts/benchmark.ps1 -Modes rvc
  powershell -File scripts/benchmark.ps1 -AllowCache   # 想看缓存命中的行为时再用
#>
[CmdletBinding()]
param(
  [ValidateSet('rvc', 'gpt')]
  [string[]]$Modes = @('rvc', 'gpt'),
  [switch]$AllowCache
)

$ErrorActionPreference = 'Stop'
$pluginRoot = Split-Path -Parent $PSScriptRoot
$outFileJson = Join-Path $pluginRoot 'benchmark.json'
$outFileMd = Join-Path $pluginRoot 'benchmark.md'

$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) {
  Write-Host '找不到 node（请把 DSH 自带 node 加进 PATH）' -ForegroundColor Red
  exit 1
}

$samples = [ordered]@{
  short  = '你好，我是默认音色。'
  medium = '今天的天气很不错，我们一起去外面走走吧。顺便买点水果回来，晚上做顿好吃的。'
  long   = ('早上的风有点凉，我泡了一杯茶，坐在窗边看楼下的人来来往往。' * 12)
}

function Invoke-Cli([string[]]$Arguments) {
  $output = & $node (Join-Path $pluginRoot 'scripts\cli.mjs') @Arguments 2>&1
  $text = $output -join "`n"
  $code = $LASTEXITCODE
  $json = $null
  try { $json = $text | ConvertFrom-Json } catch { }
  return @{ code = $code; text = $text; json = $json }
}

$cpu = Get-CimInstance Win32_PerfFormattedData_Counters_ProcessorInformation |
  Where-Object { $_.Name -eq '_Total' } | Select-Object -First 1

$results = New-Object System.Collections.Generic.List[object]
$meta = @{
  time = (Get-Date).ToString('o')
  machine = @{
    cpu = (Get-CimInstance Win32_Processor | Select-Object -First 1).Name
    logicalProcessors = (Get-CimInstance Win32_ComputerSystem).NumberOfLogicalProcessors
    ramMB = [math]::Round((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1MB)
    systemCpuPercent = if ($cpu) { $cpu.PercentProcessorTime } else { $null }
  }
}

foreach ($mode in $Modes) {
  Write-Host "[bench] mode=$mode 先停掉 sidecar"
  Invoke-Cli @('stop') | Out-Null

  foreach ($name in @('short', 'medium', 'long')) {
    $text = $samples[$name]
    $label = "$mode/$name"
    Write-Host "[bench] $label ($($text.Length) 字) 采集中…"
    $started = Get-Date
    # 默认强制重算：缓存命中是 0 秒，不能当基准数据
    $run = Invoke-Cli (@('synthesize', '--text', $text, '--mode', $mode) + @($(if (-not $AllowCache) { '--force' })))
    $wall = [math]::Round(((Get-Date) - $started).TotalSeconds, 1)

    if (-not $run.json -or -not $run.json.ok) {
      $results.Add([pscustomobject]@{
        mode = $mode; scenario = $name; chars = $text.Length; ok = $false
        error = ($run.text -split "`n" | Select-Object -Last 3) -join ' '
      })
      continue
    }

    $results.Add([pscustomobject]@{
      mode        = $mode
      scenario    = $name
      chars       = $run.json.chars
      chunks      = $run.json.chunks
      coldStart   = $run.json.coldStart
      cached      = $run.json.cached
      elapsed     = $run.json.elapsed
      wallSeconds = $wall
      duration    = $run.json.duration
      sampleRate  = $run.json.sampleRate
      meanDb      = $run.json.meanDb
      rtf         = if ($run.json.duration -gt 0) { [math]::Round($run.json.elapsed / $run.json.duration, 1) } else { $null }
      file        = $run.json.file
      warnings    = @($run.json.warnings)
      ok          = $true
    })
    $first = $false
  }
  Invoke-Cli @('stop') | Out-Null
}

$report = @{ meta = $meta; results = $results }
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($outFileJson, ($report | ConvertTo-Json -Depth 8), $utf8NoBom)

$lines = New-Object System.Collections.Generic.List[string]
$lines.Add('# dsh-voice-studio 基准结果')
$lines.Add('')
$lines.Add("采集时间：$($meta.time)")
$lines.Add("机器：$($meta.machine.cpu) / $($meta.machine.logicalProcessors) 逻辑核 / $($meta.machine.ramMB) MB RAM")
$lines.Add("采集时系统 CPU 占用：$($meta.machine.systemCpuPercent)%（CPU 推理对此很敏感）")
$lines.Add('')
$lines.Add('| 模式 | 场景 | 字数 | 段数 | 冷/热 | 耗时 | 音频时长 | 采样率 | RTF |')
$lines.Add('| --- | --- | --- | --- | --- | --- | --- | --- | --- |')
foreach ($row in $results) {
  if (-not $row.ok) {
    $lines.Add("| $($row.mode) | $($row.scenario) | $($row.chars) | - | 失败 | - | - | - | - |")
    continue
  }
  $temp = if ($row.coldStart) { '冷' } elseif ($row.cached) { '缓存' } else { '热' }
  $lines.Add("| $($row.mode) | $($row.scenario) | $($row.chars) | $($row.chunks) | $temp | $($row.elapsed) s | $($row.duration) s | $($row.sampleRate) | $($row.rtf) |")
}
$lines.Add('')
$lines.Add('> 由 `scripts/benchmark.ps1` 生成，机器状态会影响结果，换环境请重跑。')
[System.IO.File]::WriteAllText($outFileMd, ($lines -join "`n"), $utf8NoBom)

Write-Host ''
Write-Host "[bench] 写入 $outFileJson"
Write-Host "[bench] 写入 $outFileMd"
$results | Format-Table mode, scenario, chars, chunks, coldStart, cached, elapsed, duration, sampleRate -AutoSize

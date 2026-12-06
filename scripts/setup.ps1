<#
.SYNOPSIS
  dsh-dfy-voice 安装脚本：校验/补齐模型文件、装 Python 依赖、写配置、跑一次 /tts 自检。

.DESCRIPTION
  - 优先复用 downloads/ 里已下好的文件（校验 SHA-256），缺失才下载；下载走 curl 断点续传。
  - 不装 CUDA、不需要管理员权限、不重启 DSH。
  - 幂等：已经装好的部分默认跳过，-Force 才重装。

.PARAMETER SkipStudio
  不处理 YuVoice Studio（RVC 后端）。

.PARAMETER SkipGpt
  不处理 GPT 权重与 SoVITS LoRA。

.PARAMETER SkipBase
  不处理 V5 底座（s2Gv5turbo.pth + vocoder.pth）。

.PARAMETER SkipSelfCheck
  跳过最后的 /tts 自检（默认会真的合成一句"你好"）。

.PARAMETER AcceptDownload
  允许联网下载缺失的大文件。默认不下载，只报告缺什么（3.9 GB 不适合静默拉取）。

.PARAMETER ResolvePython
  只解析并打印一个真实可用的 Python 路径，然后退出（用于验证 venv 基础解释器的选择逻辑）。

.PARAMETER Force
  强制重装 Python 依赖、重写配置。
#>
[CmdletBinding()]
param(
  [switch]$SkipStudio,
  [switch]$SkipGpt,
  [switch]$SkipBase,
  [switch]$SkipSelfCheck,
  [switch]$AcceptDownload,
  [switch]$ResolvePython,
  [switch]$Force,
  [string]$Downloads = ''
)

$ErrorActionPreference = 'Stop'
$script:problems = New-Object System.Collections.Generic.List[string]

function Say([string]$Message) { Write-Host "[setup] $Message" }
function Ok([string]$Message) { Write-Host "[ ok  ] $Message" -ForegroundColor Green }
function Warn([string]$Message) { Write-Host "[warn ] $Message" -ForegroundColor Yellow }
function Fail([string]$Message) {
  Write-Host "[fail ] $Message" -ForegroundColor Red
  $script:problems.Add($Message)
}

function Test-Sha([string]$Path, [string]$Expected) {
  if (-not (Test-Path -LiteralPath $Path)) { return $false }
  $actual = (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLower()
  return $actual -eq $Expected.ToLower()
}

function Ensure-Dir([string]$Path) {
  if ($Path -and -not (Test-Path -LiteralPath $Path)) { New-Item -ItemType Directory -Force -Path $Path | Out-Null }
}

# 判断一个 python 是不是真的能用来建 venv。
# 注意 Microsoft Store 的 python.exe 是 0.0.0.0 的占位 stub，不能拿来用。
function Test-Python([string]$Path) {
  if (-not $Path) { return $false }
  if ($Path -match 'WindowsApps') { return $false }
  if (-not (Test-Path -LiteralPath $Path)) { return $false }
  $out = & $Path -c "import sys, venv; print(sys.version.split()[0])" 2>$null
  if ($LASTEXITCODE -ne 0) { return $false }
  $version = ($out | Out-String).Trim()
  if (-not $version -or $version -match '^0\.0\.0\.0') { return $false }
  return $true
}

# 按优先级找一个真实 Python：DFY_PYTHON → DSH 自带 → py -3 → PATH 里的 python
function Resolve-RealPython {
  $candidates = New-Object System.Collections.Generic.List[string]
  if ($env:DFY_PYTHON) { $candidates.Add($env:DFY_PYTHON) }

  $runtimes = Join-Path $env:USERPROFILE '.dsh\dsh-runtimes'
  if (Test-Path -LiteralPath $runtimes) {
    Get-ChildItem -LiteralPath $runtimes -Directory -ErrorAction SilentlyContinue | ForEach-Object {
      $bundled = Join-Path $_.FullName 'dependencies\python\python.exe'
      if (Test-Path -LiteralPath $bundled) { $candidates.Add($bundled) }
    }
  }

  $pyLauncher = Get-Command py -ErrorAction SilentlyContinue
  if ($pyLauncher -and $pyLauncher.Source) {
    $exe = & $pyLauncher.Source -3 -c "import sys;print(sys.executable)" 2>$null
    if ($LASTEXITCODE -eq 0 -and $exe) { $candidates.Add((($exe | Out-String).Trim())) }
  }

  foreach ($name in @('python', 'python3')) {
    $found = Get-Command $name -ErrorAction SilentlyContinue
    if ($found -and $found.Source) { $candidates.Add($found.Source) }
  }

  foreach ($candidate in $candidates) {
    if (Test-Python $candidate) { return $candidate }
  }
  return $null
}

function Invoke-Download([string]$Url, [string]$Out) {
  if (-not $AcceptDownload) { return $false }
  Say "下载 $Url"
  & curl.exe -L --fail --retry 3 -C - -o $Out $Url
  return ($LASTEXITCODE -eq 0)
}

$pluginRoot = Split-Path -Parent $PSScriptRoot
$workspaceRoot = Split-Path -Parent (Split-Path -Parent $pluginRoot)
if (-not $Downloads) { $Downloads = Join-Path $workspaceRoot 'downloads' }

# ---------------------------------------------------------------------------
# 0. 取生效配置（用插件自己的 CLI，避免 PowerShell 解析 YAML）
# ---------------------------------------------------------------------------
$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) {
  $candidate = Join-Path $env:USERPROFILE '.dsh\dsh-runtimes\dsh-next-primary-runtime\dependencies\node\bin\node.exe'
  if (Test-Path -LiteralPath $candidate) { $node = $candidate }
}
if (-not $node) {
  Write-Host '找不到 node。请用 DSH 自带 node 运行本脚本，或把 node 加进 PATH。' -ForegroundColor Red
  exit 1
}

Say "node: $node"

if ($ResolvePython) {
  $resolved = Resolve-RealPython
  if ($resolved) {
    Write-Output $resolved
    exit 0
  }
  Write-Host '找不到可用的真实 Python（WindowsApps 的 python.exe 是占位 stub，不能用）' -ForegroundColor Red
  exit 1
}

$configJson = & $node (Join-Path $pluginRoot 'scripts\cli.mjs') config 2>$null
if ($LASTEXITCODE -ne 0) { throw '读取配置失败：node scripts/cli.mjs config' }
$cfg = ($configJson | Out-String | ConvertFrom-Json).effective

$studioRoot = $cfg.rvc.studioRoot
$gptRoot = $cfg.gpt.root
$gptPython = $cfg.gpt.python
$edgePython = $cfg.edge.python
$dfyHome = Join-Path $env:USERPROFILE '.dsh\dfy-voice'
$voicesDir = $cfg.voicesDir

Say "Studio : $studioRoot"
Say "GPT    : $gptRoot"
Say "DFY    : $dfyHome"

foreach ($dir in @($cfg.outDir, $cfg.cacheDir, $cfg.logDir, $cfg.voicesDir, (Split-Path -Parent $cfg.rvc.voicesFile))) { Ensure-Dir $dir }

# ---------------------------------------------------------------------------
# 1. YuVoice Studio（RVC 后端）
# ---------------------------------------------------------------------------
$studioZip = Join-Path $Downloads 'YuVoice-Studio-1.3.0-win64.zip'
$studioSha = 'ae64c301b81c06df8ba04c2a0ecf5d1341e03da67b6229507f2f37725ce8b988'
$studioUrl = 'https://www.modelscope.cn/api/v1/models/seed200/MYSIR_DFY_YU1/repo?Revision=master&FilePath=YuVoice-Studio-1.3.0-win64.zip'

if ($SkipStudio) {
  Warn '跳过 Studio（-SkipStudio）'
} elseif ((Test-Path -LiteralPath (Join-Path $studioRoot 'run.py')) -and (Test-Path -LiteralPath (Join-Path $studioRoot 'rvc\runtime\python.exe'))) {
  # 再确认 yu01 权重在
  $yu01 = Join-Path $studioRoot 'rvc\assets\weights\yu01.pth'
  if (Test-Path -LiteralPath $yu01) {
    Ok "Studio 已就位：$studioRoot"
  } else {
    Fail "Studio 目录在，但缺少 rvc\assets\weights\yu01.pth：$yu01"
  }
} else {
  Say 'Studio 未解压，开始准备 zip'
  if (-not (Test-Sha $studioZip $studioSha)) {
    if (Test-Path -LiteralPath $studioZip) { Warn '本地 zip 校验不符，需要重下' }
    if (-not (Invoke-Download $studioUrl $studioZip)) {
      Fail "缺少 YuVoice-Studio-1.3.0-win64.zip（$studioZip）。手动放到 downloads/ 后重跑，或加 -AcceptDownload 允许联网下载（约 3.9 GB）。"
    }
  }
  if (Test-Sha $studioZip $studioSha) {
    Ok 'Studio zip 校验通过'
    Say '解压中（约 6.5 GB / 3.5 万文件，5–15 分钟）…'
    Ensure-Dir (Split-Path -Parent $studioRoot)
    & "$env:SystemRoot\System32\tar.exe" -xf $studioZip -C (Split-Path -Parent $studioRoot)
    if ($LASTEXITCODE -ne 0) { Fail 'tar 解压失败' } else { Ok 'Studio 解压完成' }
  }
}

# ---------------------------------------------------------------------------
# 2/3. GPT 权重 + V5 底座
# ---------------------------------------------------------------------------
$gptFiles = @(
  @{ Name = 'yu_kaiyuan3-e15.ckpt'; Sha = '67c5e94a18497ba28a41ca339a50035ac591b5d635931d6701835591d0d6f0b6'; Size = 155313376
     Dest = Join-Path $gptRoot 'GPT_weights\yu_kaiyuan3-e15.ckpt'
     Url = 'https://www.modelscope.cn/api/v1/models/seed200/MYSIR_DFY_YU1/repo?Revision=master&FilePath=%E7%94%A8%E4%BA%8E%E5%81%9ATTS%EF%BC%88%E6%96%87%E6%9C%AC%E8%BD%AC%E8%AF%AD%E9%9F%B3%EF%BC%89%E7%9A%84%E6%A8%A1%E5%9E%8B%EF%BC%8C%E5%9F%BA%E4%BA%8EGPT-SOVITS-5%2Fyu_kaiyuan3-e15.ckpt'
     Skip = $SkipGpt }
  @{ Name = 'yu_kaiyuan3_e5_s690_l32.pth'; Sha = '89ced71796e438ce986e19a77ea7ff8bf7847c66eec2bef14ae68d66f4c0e9f7'; Size = 75550395
     Dest = Join-Path $gptRoot 'SoVITS_weights\yu_kaiyuan3_e5_s690_l32.pth'
     Url = 'https://www.modelscope.cn/api/v1/models/seed200/MYSIR_DFY_YU1/repo?Revision=master&FilePath=%E7%94%A8%E4%BA%8E%E5%81%9ATTS%EF%BC%88%E6%96%87%E6%9C%AC%E8%BD%AC%E8%AF%AD%E9%9F%B3%EF%BC%89%E7%9A%84%E6%A8%A1%E5%9E%8B%EF%BC%8C%E5%9F%BA%E4%BA%8EGPT-SOVITS-5%2Fyu_kaiyuan3_e5_s690_l32.pth'
     Skip = $SkipGpt }
  @{ Name = 's2Gv5turbo.pth'; Sha = '287b32a06b7d486f5303ec520468b0728fb01aac8b0f5d86fd5455c9a1d3e022'; Size = 766406144
     Dest = Join-Path $gptRoot 'GPT_SoVITS\pretrained_models\gsv-v5-pretrained\s2Gv5turbo.pth'
     Url = 'https://hf-mirror.com/lj1995/GPT-SoVITS/resolve/main/gsv-v5-pretrained/s2Gv5turbo.pth'
     Skip = $SkipBase }
  @{ Name = 'vocoder.pth'; Sha = 'b7543c83222aa2105bb4efb56845086bc5f2eeba61243d723ffa062052b3221f'; Size = 57761163
     Dest = Join-Path $gptRoot 'GPT_SoVITS\pretrained_models\gsv-v5-pretrained\vocoder.pth'
     Url = 'https://hf-mirror.com/lj1995/GPT-SoVITS/resolve/main/gsv-v5-pretrained/vocoder.pth'
     Skip = $SkipBase }
)

foreach ($item in $gptFiles) {
  if ($item.Skip) { Warn "跳过 $($item.Name)"; continue }
  if (Test-Sha $item.Dest $item.Sha) { Ok "$($item.Name) 已就位"; continue }
  $local = Join-Path $Downloads $item.Name
  Ensure-Dir (Split-Path -Parent $item.Dest)
  if (Test-Sha $local $item.Sha) {
    Say "从 downloads 复制 $($item.Name)"
    Copy-Item -LiteralPath $local -Destination $item.Dest -Force
  } else {
    if (-not (Invoke-Download $item.Url $local)) {
      Fail "缺少 $($item.Name)。放到 downloads/ 后重跑，或加 -AcceptDownload 允许联网下载。"
      continue
    }
    Copy-Item -LiteralPath $local -Destination $item.Dest -Force
  }
  if (Test-Sha $item.Dest $item.Sha) { Ok "$($item.Name) 校验通过" } else { Fail "$($item.Name) 校验失败" }
}

# ---------------------------------------------------------------------------
# 4. GPT-SoVITS 项目 Python 的依赖
# ---------------------------------------------------------------------------
if (-not (Test-Path -LiteralPath $gptPython)) {
  Fail "找不到 GPT-SoVITS 的 Python：$gptPython"
} else {
  Say '检查 GPT 模式依赖（OpenCC / wordsegment / nltk 数据）'

  $needOpencc = $true
  & $gptPython -c "import opencc" 2>$null
  if ($LASTEXITCODE -eq 0 -and -not $Force) { $needOpencc = $false; Ok 'opencc 已安装' }
  if ($needOpencc) {
    Say '安装 opencc==1.4.2（中文 G2P 硬依赖）'
    & $gptPython -m pip install --disable-pip-version-check --no-warn-script-location 'opencc==1.4.2'
    if ($LASTEXITCODE -ne 0) { Fail 'opencc 安装失败' }
  }
  & $gptPython -c "import opencc; print('opencc', opencc.__version__ if hasattr(opencc,'__version__') else 'ok')" 2>$null
  if ($LASTEXITCODE -ne 0) { Fail 'opencc 仍不可用' } else { Ok 'opencc 可用' }

  $needWordsegment = $true
  & $gptPython -c "import wordsegment" 2>$null
  if ($LASTEXITCODE -eq 0 -and -not $Force) { $needWordsegment = $false; Ok 'wordsegment 已安装' }
  if ($needWordsegment) {
    Say '安装 wordsegment（中英混排时的英文 G2P）'
    & $gptPython -m pip install --disable-pip-version-check --no-warn-script-location wordsegment
    if ($LASTEXITCODE -ne 0) { Warn 'wordsegment 安装失败；纯中文仍可用，中英混排会报错' }
  }

  # nltk 语料：cmudict + averaged_perceptron_tagger_eng
  & $gptPython -c "from nltk.corpus import cmudict; cmudict.dict()" 2>$null
  $hasCmudict = $LASTEXITCODE -eq 0
  & $gptPython -c "import nltk; nltk.data.find('taggers/averaged_perceptron_tagger_eng')" 2>$null
  $hasTagger = $LASTEXITCODE -eq 0
  if ($hasCmudict -and $hasTagger) {
    Ok 'nltk 语料齐（cmudict / tagger_eng）'
  } else {
    Warn 'nltk 语料不全，尝试从镜像下载'
    $nltkDest = Join-Path $env:USERPROFILE '.dsh\gpt-sovits\python\nltk_data'
    $mirror = 'https://gh-proxy.com/https://raw.githubusercontent.com/nltk/nltk_data/gh-pages/packages'
    $items = @(
      @{ Url = "$mirror/corpora/cmudict.zip"; Dir = 'corpora'; Need = -not $hasCmudict }
      @{ Url = "$mirror/taggers/averaged_perceptron_tagger_eng.zip"; Dir = 'taggers'; Need = -not $hasTagger }
    )
    foreach ($nltkItem in $items) {
      if (-not $nltkItem.Need) { continue }
      $zip = Join-Path $env:TEMP (Split-Path $nltkItem.Url -Leaf)
      try {
        Invoke-WebRequest -Uri $nltkItem.Url -OutFile $zip -TimeoutSec 60 -UseBasicParsing
        $target = Join-Path $nltkDest $nltkItem.Dir
        Ensure-Dir $target
        Expand-Archive -Path $zip -DestinationPath $target -Force
        Ok "nltk $(Split-Path $nltkItem.Url -Leaf) 就位"
      } catch {
        Warn "nltk $(Split-Path $nltkItem.Url -Leaf) 下载失败：$($_.Exception.Message)"
        Warn '纯中文不需要它；需要中英混排时请手动补 nltk 语料'
      }
    }
  }
}

# ---------------------------------------------------------------------------
# 5. edge-tts 独立 venv
# ---------------------------------------------------------------------------
if (Test-Path -LiteralPath $edgePython) {
  & $edgePython -c "import edge_tts" 2>$null
  if ($LASTEXITCODE -eq 0) { Ok 'edge-tts venv 可用' } else { Fail "edge-tts venv 存在但 import 失败：$edgePython" }
} else {
  Warn "edge-tts venv 不存在：$edgePython"
  $venvRoot = Split-Path -Parent (Split-Path -Parent $edgePython)
  # 2.1：不能用 PATH 里的 python —— 那可能是 Microsoft Store 的 0.0.0.0 占位 stub
  $basePython = Resolve-RealPython
  if ($basePython) {
    Say "用 $basePython 建 venv 并安装 edge-tts"
    & $basePython -m venv $venvRoot
    if ($LASTEXITCODE -eq 0) {
      & $edgePython -m pip install --disable-pip-version-check -q edge-tts
      if ($LASTEXITCODE -eq 0) { Ok 'edge-tts 安装完成' } else { Fail 'edge-tts 安装失败' }
    } else {
      Fail '创建 venv 失败（该 Python 可能缺少 venv 模块）'
    }
  } else {
    $pythonHint = '找不到真实可用的 Python（WindowsApps 的 python.exe 是 0.0.0.0 占位 stub，不能用）。'
    $pythonHint = $pythonHint + '装一个真 Python，或把 DFY_PYTHON 环境变量指向它；也可以手动建 venv：'
    $pythonHint = $pythonHint + "$venvRoot 然后 $venvRoot\Scripts\python.exe -m pip install edge-tts"
    Fail $pythonHint
  }
}

# ---------------------------------------------------------------------------
# 6. 默认 GPT 参考音频（全新机器上必须补，否则 yu01-gpt 不可用）
# ---------------------------------------------------------------------------
$refDir = Join-Path $voicesDir 'yu01-gpt'
$refWav = Join-Path $refDir 'ref.wav'
$refTxt = Join-Path $refDir 'ref.txt'
$refSourceWav = Join-Path $workspaceRoot 'phase0\work\ref.wav'
$refSourceTxt = Join-Path $workspaceRoot 'phase0\work\ref.txt'
Ensure-Dir $refDir

if ((Test-Path -LiteralPath $refWav) -and (Test-Path -LiteralPath $refTxt)) {
  Ok '参考音频已就位'
} else {
  $refReady = $false

  # 优先复用 phase0 已经验证过的参考（有的话最省事）
  if ((Test-Path -LiteralPath $refSourceWav) -and (Test-Path -LiteralPath $refSourceTxt)) {
    $probe = & $node -e "const {loadConfig}=await import('./lib/config.js');const {probeAudio}=await import('./lib/audio.js');const cfg=loadConfig({});const r=await probeAudio(cfg,process.argv[1]);console.log(JSON.stringify(r));" $refSourceWav 2>$null
    $duration = 0
    try { $duration = (($probe | Out-String | ConvertFrom-Json).duration) } catch { }
    if ($duration -ge 3 -and $duration -le 15) {
      Copy-Item -LiteralPath $refSourceWav -Destination $refWav -Force
      Copy-Item -LiteralPath $refSourceTxt -Destination $refTxt -Force
      Ok ("参考音频就位（{0:N2}s，来自 phase0/work）" -f $duration)
      $refReady = $true
    } else {
      Warn ("phase0/work/ref.wav 时长 {0:N2}s 不在 3–15 秒内，改为现场生成" -f $duration)
    }
  }

  # 2.2：没有现成参考就必须现场生成，不能只 warn 就继续（否则 GPT 自检必挂）
  if (-not $refReady) {
    Say '参考音频缺失，调用 prepare_reference 现场生成（Edge 干声 → RVC → loudnorm）…'
    $prep = & $node (Join-Path $pluginRoot 'scripts\cli.mjs') prepare_reference --voice yu01 2>&1
    $prepText = ($prep | Out-String)
    if ($LASTEXITCODE -eq 0 -and $prepText -match '"ok":\s*true' -and (Test-Path -LiteralPath $refWav)) {
      Ok '参考音频已生成'
      $refReady = $true
    } else {
      Fail ("参考音频生成失败（prepare_reference）：" + (($prep | Select-Object -Last 5) -join ' '))
    }
  }
}

# ---------------------------------------------------------------------------
# 7. 写默认用户配置
# ---------------------------------------------------------------------------
$userConfig = Join-Path $dfyHome 'config.json'
if ((Test-Path -LiteralPath $userConfig) -and -not $Force) {
  Ok "用户配置已存在（保留）：$userConfig"
} else {
  # 必须写无 BOM 的 UTF-8：带 BOM 的 JSON 会让 Node 的 JSON.parse 直接报错
  $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
  [System.IO.File]::WriteAllText($userConfig, ($configJson | Out-String), $utf8NoBom)
  Ok "写入用户配置：$userConfig"
}

# ---------------------------------------------------------------------------
# 8. 自检：真的合成一句
# ---------------------------------------------------------------------------
if ($SkipSelfCheck) {
  Warn '跳过 /tts 自检（-SkipSelfCheck）'
} else {
  Say '自检：用 mode=gpt 合成"你好"（会启动服务，约 1–2 分钟）'
  $check = & $node (Join-Path $pluginRoot 'scripts\cli.mjs') synthesize --text '你好' --mode gpt 2>&1
  if ($LASTEXITCODE -eq 0 -and ($check -join "`n") -match '"ok":\s*true') {
    Ok 'GPT 模式自检通过（真的出了音频）'
  } else {
    Fail "GPT 自检失败：$($check | Select-Object -Last 6 | Out-String)"
  }
  & $node (Join-Path $pluginRoot 'scripts\cli.mjs') stop 2>$null | Out-Null
}

# ---------------------------------------------------------------------------
# 汇总
# ---------------------------------------------------------------------------
if ($script:problems.Count -eq 0) {
  Write-Host ''
  Ok 'setup 全部通过。下一步：node scripts/cli.mjs voices 看一下音色，然后再装进 DSH（install.ps1）。'
  exit 0
}
Write-Host ''
Write-Host "有 $($script:problems.Count) 项没通过：" -ForegroundColor Red
$script:problems | ForEach-Object { Write-Host "  - $_" -ForegroundColor Red }
exit 1

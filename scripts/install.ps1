<#
.SYNOPSIS
  把 dsh-voice-studio 挂到 DSH profile（默认 dry-run，只打印将要做的改动）。

.DESCRIPTION
  默认不动任何文件；加 -Apply 才备份并写入：
    - dependencies 里加 "dsh-voice-studio": "link:<插件目录>"
    - dsh.profile.bundles 里加 "dsh-voice-studio"
  不会自动重启 DSH。

  pnpm 不在 PATH 也能用：脚本会自动找 DSH 自带的 pnpm（node + pnpm.mjs/cjs），
  打印出来的安装命令是**本机可直接复制执行**的完整形式。
  加 -RunInstall 会顺手把这一步跑掉（仍然不会重启 DSH）。

  注意：DSH 官方推荐用 Plugin Manager 的 install_bundle 安装本地目录；
  手改 package.json 只是给不方便用 GUI 时留的后门，改完要自己重启 DSH 才生效。

.EXAMPLE
  powershell -File scripts/install.ps1
  powershell -File scripts/install.ps1 -Apply
  powershell -File scripts/install.ps1 -Apply -RunInstall
#>
[CmdletBinding()]
param(
  [switch]$Apply,
  [switch]$RunInstall,
  [string]$Profile = 'desktop',
  # 仅供测试/特殊布局：直接指定 profile 目录，默认 ~/.dsh/profiles/<Profile>
  [string]$ProfileDir = ''
)

$ErrorActionPreference = 'Stop'

$pluginRoot = Split-Path -Parent $PSScriptRoot
$pluginLink = 'link:' + ($pluginRoot -replace '\\', '/')
$profileDir = if ($ProfileDir) { $ProfileDir } else { Join-Path (Join-Path $env:USERPROFILE '.dsh\profiles') $Profile }
$packageFile = Join-Path $profileDir 'package.json'

function Say([string]$Message) { Write-Host "[install] $Message" }

# --- pnpm 解析：PATH → corepack → DSH 自带 ---------------------------------
function Test-PnpmScript([string]$NodeExe, [string]$Script) {
  if (-not $Script -or -not (Test-Path -LiteralPath $Script)) { return $null }
  $version = & $NodeExe $Script --version 2>$null
  if ($LASTEXITCODE -ne 0) { return $null }
  $text = ($version | Out-String).Trim()
  if ($text -notmatch '^\d+\.\d+\.\d+') { return $null }
  return $text
}

function Resolve-Pnpm([string]$NodeExe) {
  $onPath = Get-Command pnpm -ErrorAction SilentlyContinue
  if ($onPath -and $onPath.Source) {
    $version = & $onPath.Source --version 2>$null
    if ($LASTEXITCODE -eq 0 -and (($version | Out-String).Trim() -match '^\d+\.')) {
      return @{ kind = 'exe'; version = (($version | Out-String).Trim()); command = "`"$($onPath.Source)`" install" }
    }
  }

  $corepack = Get-Command corepack -ErrorAction SilentlyContinue
  if ($corepack -and $corepack.Source) {
    return @{ kind = 'corepack'; version = 'corepack'; command = "corepack pnpm install" }
  }

  $candidates = New-Object System.Collections.Generic.List[string]
  # DSH 运行时里自带的 pnpm（优先）
  $runtimes = Join-Path $env:USERPROFILE '.dsh\dsh-runtimes'
  if (Test-Path -LiteralPath $runtimes) {
    Get-ChildItem -LiteralPath $runtimes -Directory -ErrorAction SilentlyContinue | ForEach-Object {
      foreach ($rel in @('dependencies\pnpm\bin\pnpm.mjs', 'dependencies\pnpm\bin\pnpm.cjs')) {
        $candidate = Join-Path $_.FullName $rel
        if (Test-Path -LiteralPath $candidate) { $candidates.Add($candidate) }
      }
    }
  }
  # 安装目录里的 pnpm
  foreach ($base in @($env:LOCALAPPDATA, $env:ProgramFiles)) {
    if (-not $base) { continue }
    foreach ($rel in @('Programs\DSH NEXT\resources\app.asar.unpacked\node_modules\pnpm\bin\pnpm.cjs', 'DSH NEXT\resources\app.asar.unpacked\node_modules\pnpm\bin\pnpm.cjs')) {
      $candidate = Join-Path $base $rel
      if (Test-Path -LiteralPath $candidate) { $candidates.Add($candidate) }
    }
  }

  foreach ($candidate in $candidates) {
    $version = Test-PnpmScript $NodeExe $candidate
    if ($version) {
      return @{
        kind       = 'bundled'
        version    = $version
        nodeExe    = $NodeExe
        scriptPath = $candidate
        command    = "& `"$NodeExe`" `"$candidate`" install"
      }
    }
  }
  return $null
}

$nodeExe = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $nodeExe) {
  $bundledNode = Join-Path $env:USERPROFILE '.dsh\dsh-runtimes\dsh-next-primary-runtime\dependencies\node\bin\node.exe'
  if (Test-Path -LiteralPath $bundledNode) { $nodeExe = $bundledNode }
}
$pnpm = if ($nodeExe) { Resolve-Pnpm $nodeExe } else { $null }

if (-not (Test-Path -LiteralPath $packageFile)) {
  Write-Host "找不到 profile 的 package.json：$packageFile" -ForegroundColor Red
  Write-Host '先确认 profile 名字（默认 desktop），或用 DSH 的 Plugin Manager 安装本地目录。'
  exit 1
}

$raw = Get-Content -LiteralPath $packageFile -Raw -Encoding utf8
$pkg = $raw | ConvertFrom-Json

# -Apply 之前先确认"要装的确实是这个插件的包"，别把 profile 写坏
$pluginPkgFile = Join-Path $pluginRoot 'package.json'
if (-not (Test-Path -LiteralPath $pluginPkgFile)) {
  Write-Host "插件目录里没有 package.json：$pluginPkgFile" -ForegroundColor Red
  exit 1
}
try {
  $pluginPkg = Get-Content -LiteralPath $pluginPkgFile -Raw -Encoding utf8 | ConvertFrom-Json
} catch {
  Write-Host "插件 package.json 不是合法 JSON：$($_.Exception.Message)" -ForegroundColor Red
  exit 1
}
if ($pluginPkg.name -ne 'dsh-voice-studio') {
  Write-Host "插件 package.json 的 name 是 '$($pluginPkg.name)'，不是 dsh-voice-studio" -ForegroundColor Red
  exit 1
}
if (-not $pluginPkg.dsh.bundle.patch) {
  Write-Host '插件 package.json 缺少 dsh.bundle.patch，装进 DSH 也不会被当成 bundle' -ForegroundColor Red
  exit 1
}
if (-not (Test-Path -LiteralPath (Join-Path $pluginRoot $pluginPkg.dsh.bundle.patch))) {
  Write-Host "dsh.bundle.patch 指向的文件不存在：$($pluginPkg.dsh.bundle.patch)" -ForegroundColor Red
  exit 1
}

$alreadyDependency = $null -ne $pkg.dependencies.'dsh-voice-studio'
$alreadyBundle = @($pkg.dsh.profile.bundles) -contains 'dsh-voice-studio'

Write-Host ''
Say "profile      : $Profile"
Say "package.json : $packageFile"
Say "plugin       : $pluginRoot"
if ($pnpm) {
  Say "pnpm         : $($pnpm.version)（来源：$($pnpm.kind)）"
} else {
  Write-Host '[install] pnpm         : 找不到（PATH / corepack / DSH 自带都没有）' -ForegroundColor Yellow
}
Write-Host ''
Say '将要做的改动：'
Write-Host ("  dependencies.""dsh-voice-studio"" = `"{0}`"   （现在是 {1}）" -f $pluginLink, $(if ($alreadyDependency) { $pkg.dependencies.'dsh-voice-studio' } else { '未安装' }))
Write-Host ("  dsh.profile.bundles += ""dsh-voice-studio""      （现在是 {0}）" -f $(if ($alreadyBundle) { '已存在' } else { '不包含' }))

# “装好了”必须三件齐：package.json 的依赖、bundles、node_modules 里的 link。
# 只看 package.json 会把“上次 pnpm 失败”误判成已安装，然后永远修不好（复核 2.1）。
$nodeModulesLink = Join-Path $profileDir 'node_modules\dsh-voice-studio'
$linkedInstalled = Test-Path -LiteralPath $nodeModulesLink
$needsWrite = -not ($alreadyDependency -and $alreadyBundle)
$needsInstall = -not $linkedInstalled
Write-Host ("  package.json ：{0}" -f $(if ($needsWrite) { '需要写入' } else { '已就绪' }))
Write-Host ("  node_modules ：{0}（{1}）" -f $(if ($needsInstall) { '缺 link' } else { '已就绪' }), $nodeModulesLink)
Write-Host ''
Say '装完要跑的 pnpm 安装命令（本机可直接复制）：'
if ($pnpm) {
  Write-Host "  cd `"$profileDir`""
  Write-Host "  $($pnpm.command)"
} else {
  Write-Host '  （找不到 pnpm —— 请改用 DSH Plugin Manager 的「添加本地插件」）' -ForegroundColor Yellow
}
Write-Host ''

if (-not $Apply -and -not $RunInstall) {
  Say '这是 dry-run，没有改任何文件。确认无误后加 -Apply 执行（再加 -RunInstall 会顺手跑上面那条 pnpm 命令）。'
  Write-Host ''
  Say '装完需要重启 DSH（本脚本不会替你重启）。'
  exit 0
}

if (-not $Apply -and $RunInstall -and $needsWrite) {
  Write-Host '[install] package.json 里还没有这个依赖，只跑 -RunInstall 装不上；请用 -Apply -RunInstall。' -ForegroundColor Red
  exit 1
}

if (-not $needsWrite -and -not $needsInstall -and -not $RunInstall) {
  Say '已经是安装状态（package.json + node_modules 都在），不需要改。'
  exit 0
}

# --- 写 package.json（需要时） ---------------------------------------------
$backup = $null
if ($Apply -and $needsWrite) {
  $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
  $backup = "$packageFile.bak-$stamp"
  Copy-Item -LiteralPath $packageFile -Destination $backup -Force
  Say "已备份：$backup"

  $pkg.dependencies | Add-Member -NotePropertyName 'dsh-voice-studio' -NotePropertyValue $pluginLink -Force
  if (-not $alreadyBundle) {
    $pkg.dsh.profile.bundles = @($pkg.dsh.profile.bundles) + 'dsh-voice-studio'
  }

  $json = $pkg | ConvertTo-Json -Depth 32
  $utf8 = New-Object System.Text.UTF8Encoding($false)
  [System.IO.File]::WriteAllText($packageFile, $json, $utf8)
  Say "已写入：$packageFile"

  # 写完立刻读回来验一遍，防止 JSON 写坏
  try {
    $check = Get-Content -LiteralPath $packageFile -Raw -Encoding utf8 | ConvertFrom-Json
    if ($check.dependencies.'dsh-voice-studio' -ne $pluginLink) { throw 'dependencies 没写进去' }
    if (-not (@($check.dsh.profile.bundles) -contains 'dsh-voice-studio')) { throw 'bundles 没写进去' }
    Say '写回校验通过。'
  } catch {
    Write-Host "写回校验失败：$($_.Exception.Message)" -ForegroundColor Red
    Copy-Item -LiteralPath $backup -Destination $packageFile -Force
    Write-Host '已回滚到备份。' -ForegroundColor Yellow
    exit 1
  }
} elseif ($needsWrite) {
  Say '没有 -Apply：不改 package.json，只做依赖安装这一步。'
} else {
  Say 'package.json 已就绪，跳过写入。'
}

# --- 跑 pnpm（需要时） ------------------------------------------------------
function Restore-PackageJson([string]$Reason) {
  if ($backup -and (Test-Path -LiteralPath $backup)) {
    Copy-Item -LiteralPath $backup -Destination $packageFile -Force
    Write-Host "[install] $Reason —— 已把 package.json 回滚到备份（$backup）" -ForegroundColor Yellow
  } else {
    Write-Host "[install] $Reason —— package.json 本轮没改过，无需回滚" -ForegroundColor Yellow
  }
}

Write-Host ''
if ($RunInstall) {
  if (-not $pnpm) {
    Write-Host '[install] 找不到 pnpm，无法自动安装依赖；请用 DSH Plugin Manager。' -ForegroundColor Red
    Restore-PackageJson 'pnpm 不可用'
    exit 1
  }
  Say "执行：$($pnpm.command)"
  Push-Location -LiteralPath $profileDir
  try {
    if ($pnpm.kind -eq 'bundled') {
      & $pnpm.nodeExe $pnpm.scriptPath install
    } elseif ($pnpm.kind -eq 'corepack') {
      & corepack pnpm install
    } else {
      & (Get-Command pnpm).Source install
    }
    $installExit = $LASTEXITCODE
  } catch {
    $installExit = 1
    Write-Host "[install] pnpm 抛错：$($_.Exception.Message)" -ForegroundColor Red
  } finally {
    Pop-Location
  }

  if ($installExit -ne 0) {
    Restore-PackageJson "pnpm 安装失败（exit=$installExit）"
    Write-Host "  手工重试：cd `"$profileDir`" ; $($pnpm.command)" -ForegroundColor Yellow
    exit 1
  }

  $linkedInstalled = Test-Path -LiteralPath $nodeModulesLink
  if ($linkedInstalled) {
    Say 'pnpm 安装完成，node_modules 里已经有 link。'
  } else {
    Restore-PackageJson 'pnpm 返回成功但 node_modules 里没有 link'
    Write-Host "  可能需要锁文件/网络问题；手工检查：cd `"$profileDir`" ; $($pnpm.command)" -ForegroundColor Yellow
    exit 1
  }
} else {
  Say '下一步：'
  Write-Host "  1) cd `"$profileDir`""
  Write-Host "     $($pnpm.command)      # 不跑这一步，link 依赖不会生效"
  Write-Host '     或者重新执行：scripts\install.ps1 -Apply -RunInstall'
  Write-Host '  2) 重启 DSH'
  Write-Host '  3) 在新会话里让模型调用 voice_studio，确认工具真的出现'
}
Write-Host ''
Say '本脚本不会重启 DSH。'
exit 0

#requires -Version 7.0
<#
.SYNOPSIS
  sdlc-skills v4.0 自动化黑盒回归套件（安装器、kit 策略、bundle fail-closed、已删旧资产）。

.DESCRIPTION
  全部用例在系统临时目录的独立沙箱中真实执行子进程（pwsh / node），绝不修改仓库文件，
  绝不触碰默认 ~/.agents/skills 或任何真实项目目录；结束时自动清理沙箱（-KeepTemp 可保留）。
  覆盖：
    1. verify-kit.ps1 校验通过
    2. 全仓 .ps1 语法静态解析零错误
    3. kit bundle 与 dist 字节一致、kit scripts 仅 sdlc-gate.cjs
    4. install.ps1 -Target 临时目录 -Force：16 技能、版本 4.1.0、安装记录字段与 UTF-8
    5. install.ps1 -Check 只读、冲突不覆盖、-Force 备份覆盖
    6. install-kit.ps1 init -Json：纯 JSON/字段/计数/UTF-8/constitution/manifest
    7. 重复 init 返回 exit 2 且零写入
    8. replace 冲突预检 exit 2 零写盘；-BackupConflicts 备份后覆盖
    9. check 检出漂移 exit 1；upgrade 修复 replace 漂移并保留 living/seed/managed 自定义与备份
   10. bundle version 4.1.0 与 meta 一致
   11. 已删命令与未知参数 fail-closed exit 2 GATE-ARGS-UNKNOWN
   12. 已删旧脚本/旧 kit 文件不存在

.EXAMPLE
  pwsh -NoProfile -File scripts/test-pack.ps1
#>
[CmdletBinding()]
param(
    [switch]$KeepTemp
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
try {
    [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
    $OutputEncoding = [System.Text.UTF8Encoding]::new($false)
} catch { }

$PackRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$KitAssets = Join-Path $PackRoot 'sdlc-install\assets\kit'
$InstallKit = Join-Path $PackRoot 'sdlc-install\scripts\install-kit.ps1'
$InstallSkills = Join-Path $PackRoot 'install.ps1'
$VerifyKit = Join-Path $PackRoot 'scripts\verify-kit.ps1'
$DistGate = Join-Path $PackRoot 'tools\gate\dist\sdlc-gate.cjs'
$MetaJson = Get-Content -LiteralPath (Join-Path $PackRoot 'contracts\meta.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$Policy = Get-Content -LiteralPath (Join-Path $PackRoot 'sdlc-install\assets\kit-policy.json') -Raw -Encoding UTF8 | ConvertFrom-Json

if (-not (Test-Path -LiteralPath $DistGate -PathType Leaf)) {
    Write-Output '[FAIL] 缺少 tools/gate/dist/sdlc-gate.cjs，请先运行 node tools/gate/scripts/build.mjs'
    exit 2
}

$TempRoot = Join-Path ([System.IO.Path]::GetTempPath()) ('sdlc-pack-v4-' + [guid]::NewGuid().ToString('N').Substring(0, 10))
New-Item -ItemType Directory -Path $TempRoot -Force | Out-Null
$script:Passed = 0
$script:Failed = 0
$script:Results = [System.Collections.Generic.List[object]]::new()
$swTotal = [System.Diagnostics.Stopwatch]::StartNew()

function Assert-True {
    param([bool]$Condition, [string]$Message)
    if (-not $Condition) { throw $Message }
}
function Assert-Equal {
    param($Actual, $Expected, [string]$Message)
    if ("$Actual" -ne "$Expected") { throw "$Message（期望 [$Expected]，实际 [$Actual]）" }
}
function Assert-NoReplacementChar {
    param([string]$Text, [string]$Label)
    if ($null -ne $Text -and $Text.Contains([char]0xFFFD)) { throw "$Label 含 UTF-8 替换字符 U+FFFD（编码损坏）" }
}
function Write-Utf8NoBom {
    param([string]$Path, [string]$Content)
    $dir = Split-Path -Parent $Path
    if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    [System.IO.File]::WriteAllText($Path, $Content, [System.Text.UTF8Encoding]::new($false))
}
function Read-Utf8 {
    param([string]$Path)
    return [System.IO.File]::ReadAllText($Path, [System.Text.UTF8Encoding]::new($false))
}
function Get-FileSha {
    param([string]$Path)
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try { return (([System.BitConverter]::ToString($sha.ComputeHash([System.IO.File]::ReadAllBytes($Path))) -replace '-', '').ToLowerInvariant()) }
    finally { $sha.Dispose() }
}
function Get-TreeSnapshot {
    param([string]$Root)
    $map = [ordered]@{}
    if (-not (Test-Path -LiteralPath $Root -PathType Container)) { return $map }
    $baseLen = $Root.TrimEnd('\', '/').Length + 1
    foreach ($f in @(Get-ChildItem -LiteralPath $Root -Recurse -File -Force | Sort-Object FullName)) {
        $rel = $f.FullName.Substring($baseLen) -replace '\\', '/'
        $map[$rel] = Get-FileSha $f.FullName
    }
    return $map
}
function Assert-TreeEqual {
    param($Before, $After, [string]$Message)
    $b = @($Before.Keys | Sort-Object)
    $a = @($After.Keys | Sort-Object)
    Assert-Equal ($a -join '|') ($b -join '|') "$Message（文件集合发生变化）"
    foreach ($k in $b) {
        if ($Before[$k] -ne $After[$k]) { throw "$Message（文件内容发生变化：$k）" }
    }
}
function Invoke-Proc {
    param(
        [string]$FileName,
        [string[]]$Arguments,
        [string]$WorkingDirectory = $PackRoot
    )
    $psi = [System.Diagnostics.ProcessStartInfo]::new()
    $psi.FileName = $FileName
    foreach ($a in $Arguments) { $psi.ArgumentList.Add([string]$a) }
    $psi.WorkingDirectory = $WorkingDirectory
    $psi.UseShellExecute = $false
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.CreateNoWindow = $true
    $psi.StandardOutputEncoding = [System.Text.UTF8Encoding]::new($false)
    $psi.StandardErrorEncoding = [System.Text.UTF8Encoding]::new($false)
    $p = [System.Diagnostics.Process]::Start($psi)
    $soTask = $p.StandardOutput.ReadToEndAsync()
    $seTask = $p.StandardError.ReadToEndAsync()
    $p.WaitForExit()
    $so = $soTask.GetAwaiter().GetResult()
    $se = $seTask.GetAwaiter().GetResult()
    return [pscustomobject]@{ Code = $p.ExitCode; Stdout = $so; Stderr = $se; Out = ($so + $se) }
}
function Invoke-PwshScript {
    param([string]$ScriptPath, [string[]]$ArgList = @())
    $argsAll = @('-NoProfile', '-NonInteractive', '-File', $ScriptPath) + $ArgList
    return (Invoke-Proc -FileName 'pwsh' -Arguments $argsAll)
}
function Invoke-Node {
    param([string[]]$ArgList)
    return (Invoke-Proc -FileName 'node' -Arguments $ArgList)
}
function New-Sandbox {
    param([string]$Name)
    $dir = Join-Path $TempRoot $Name
    New-Item -ItemType Directory -Path $dir -Force | Out-Null
    return $dir
}
function Initialize-KitProject {
    param([string]$Name)
    $dir = New-Sandbox $Name
    $r = Invoke-PwshScript $InstallKit @('-Action', 'init', '-ProjectRoot', $dir)
    Assert-Equal $r.Code 0 "install-kit init 失败：`n$($r.Out)"
    return $dir
}
function Run-Test {
    param([string]$Name, [scriptblock]$Body)
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    try {
        & $Body
        $sw.Stop()
        $script:Passed++
        $script:Results.Add([pscustomobject]@{ Name = $Name; Status = 'PASS'; Ms = $sw.ElapsedMilliseconds; Detail = '' })
        Write-Output ("[PASS] {0} ({1} ms)" -f $Name, $sw.ElapsedMilliseconds)
    } catch {
        $sw.Stop()
        $script:Failed++
        $msg = $_.Exception.Message
        $script:Results.Add([pscustomobject]@{ Name = $Name; Status = 'FAIL'; Ms = $sw.ElapsedMilliseconds; Detail = $msg })
        Write-Output "[FAIL] $Name：$msg"
    }
}

try {
    Write-Output "=== sdlc-skills v4.0 test-pack 黑盒回归开始（沙箱：$TempRoot） ==="

    Run-Test 'PKG-01 verify-kit.ps1 校验通过' {
        $r = Invoke-PwshScript $VerifyKit @()
        Assert-Equal $r.Code 0 "verify-kit 失败：`n$($r.Out)"
        Assert-NoReplacementChar $r.Out 'verify-kit 输出'
        Assert-True ($r.Stdout.Contains('校验通过')) 'verify-kit 未输出 校验通过'
    }

    Run-Test 'PKG-02 全仓 PowerShell 脚本语法静态解析零错误' {
        $files = @(Get-ChildItem -LiteralPath $PackRoot -Recurse -File -Filter '*.ps1' -Force | Where-Object { $_.FullName -notlike '*\.git\*' -and $_.FullName -notlike '*\node_modules\*' })
        Assert-True ($files.Count -ge 3) "未找到足够的 .ps1 文件（$($files.Count)）"
        foreach ($f in $files) {
            $tok = $null; $errs = $null
            [void][System.Management.Automation.Language.Parser]::ParseFile($f.FullName, [ref]$tok, [ref]$errs)
            Assert-Equal @($errs).Count 0 "脚本语法错误：$($f.FullName) -> $(@($errs | ForEach-Object { $_.Message }) -join '; ')"
        }
    }

    Run-Test 'PKG-03 kit bundle 与 dist 字节一致且 kit scripts 仅 sdlc-gate.cjs' {
        $kitGate = Join-Path $KitAssets 'docs\00-governance\scripts\sdlc-gate.cjs'
        Assert-True (Test-Path -LiteralPath $kitGate -PathType Leaf) 'kit 缺少 sdlc-gate.cjs'
        Assert-Equal (Get-FileSha $kitGate) (Get-FileSha $DistGate) 'kit sdlc-gate.cjs 与 dist 哈希不一致'
        $scriptsDir = Join-Path $KitAssets 'docs\00-governance\scripts'
        $names = @(Get-ChildItem -LiteralPath $scriptsDir -File -Force | ForEach-Object { $_.Name } | Sort-Object)
        Assert-Equal ($names -join ',') 'sdlc-gate.cjs' 'kit scripts 目录必须仅含 sdlc-gate.cjs'
        Assert-True (-not (Test-Path -LiteralPath (Join-Path $PackRoot 'tools\gate\dist\sdlc-context.cjs'))) 'dist 不应残留 sdlc-context.cjs'
    }

    Run-Test 'INST-01 install.ps1 -Target 临时目录 -Force：16 技能、版本 4.1.0、记录字段与 UTF-8' {
        $target = Join-Path (New-Sandbox 'inst-01') 'skills'
        $r = Invoke-PwshScript $InstallSkills @('-Target', $target, '-Force')
        Assert-Equal $r.Code 0 "install.ps1 失败：`n$($r.Out)"
        Assert-NoReplacementChar $r.Out 'install.ps1 输出'
        $skillDirs = @(Get-ChildItem -LiteralPath $target -Directory -Force | Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName 'SKILL.md') -PathType Leaf })
        Assert-Equal $skillDirs.Count 16 '应安装 16 个技能目录'
        foreach ($d in $skillDirs) {
            Assert-True ($d.Name -match '^sdlc-[a-z0-9-]+$') "技能目录缺少 sdlc- 前缀：$($d.Name)"
            $sk = Join-Path $d.FullName 'SKILL.md'
            $sz = (Get-Item -LiteralPath $sk).Length
            Assert-True ($sz -lt 8192) "$($d.Name)/SKILL.md 超过 8KB（$sz 字节）"
            $skTxt = Read-Utf8 $sk
            Assert-NoReplacementChar $skTxt "$($d.Name)/SKILL.md"
            Assert-True ($skTxt -match "(?m)^version:\s*`"?$([regex]::Escape([string]$MetaJson.packVersion))`"?\s*$") "$($d.Name)/SKILL.md version 不是 $($MetaJson.packVersion)"
        }
        Assert-True (-not (Test-Path -LiteralPath (Join-Path $target 'grilling'))) '不应存在旧 grilling 目录'
        Assert-True (-not (Test-Path -LiteralPath (Join-Path $target 'test-driven-development'))) '不应存在旧 test-driven-development 目录'
        $recPath = Join-Path $target '.sdlc-skills-install.json'
        Assert-True (Test-Path -LiteralPath $recPath -PathType Leaf) '缺少安装记录 .sdlc-skills-install.json'
        $recRaw = Read-Utf8 $recPath
        Assert-NoReplacementChar $recRaw '安装记录'
        $rec = $recRaw | ConvertFrom-Json
        Assert-Equal $rec.packVersion ([string]$MetaJson.packVersion) '安装记录 packVersion 不一致'
        Assert-Equal $rec.kitVersion ([string]$MetaJson.kitVersion) '安装记录 kitVersion 不一致'
        Assert-Equal $rec.templateVersion ([string]$MetaJson.templateVersion) '安装记录 templateVersion 不一致'
        Assert-True (-not [string]::IsNullOrWhiteSpace([string]$rec.installedAt)) '安装记录缺少 installedAt'
        Assert-True (@($rec.skills.PSObject.Properties).Count -eq 16) "安装记录 skills 数量应为 16，实际 $(@($rec.skills.PSObject.Properties).Count)"
        Assert-True ([string]$rec.sourceCommit -match '^[0-9a-f]{40}$') "sourceCommit 应为 40 位 git commit：$($rec.sourceCommit)"
        Assert-True (-not [string]::IsNullOrWhiteSpace([string]$rec.sourceBranch)) 'sourceBranch 不得为空'
        Assert-True ($rec.sourceDirty -is [bool]) 'sourceDirty 应为布尔值'
    }

    Run-Test 'INST-02 install.ps1 -Check 只读、冲突不覆盖、-Force 备份覆盖' {
        $target = Join-Path (New-Sandbox 'inst-02') 'skills'
        Assert-Equal (Invoke-PwshScript $InstallSkills @('-Target', $target)).Code 0 '首次安装应成功'
        Assert-Equal (Invoke-PwshScript $InstallSkills @('-Target', $target, '-Check')).Code 0 '干净态 -Check 应返回 0'
        $victim = Join-Path $target 'sdlc-grilling\SKILL.md'
        Write-Utf8NoBom $victim ("本地篡改标记`n" + (Read-Utf8 $victim))
        $tamperedSha = Get-FileSha $victim
        $chk = Invoke-PwshScript $InstallSkills @('-Target', $target, '-Check')
        Assert-Equal $chk.Code 1 '篡改后 -Check 应返回 1'
        Assert-Equal (Get-FileSha $victim) $tamperedSha '-Check 必须只读，不得改写文件'
        $noForce = Invoke-PwshScript $InstallSkills @('-Target', $target)
        Assert-Equal $noForce.Code 1 '存在冲突且未加 -Force 应返回 1'
        Assert-Equal (Get-FileSha $victim) $tamperedSha '未加 -Force 不得覆盖本地修改'
        $force = Invoke-PwshScript $InstallSkills @('-Target', $target, '-Force')
        Assert-Equal $force.Code 0 "-Force 覆盖失败：`n$($force.Out)"
        $srcVictim = Join-Path $PackRoot 'sdlc-grilling\SKILL.md'
        Assert-Equal (Get-FileSha $victim) (Get-FileSha $srcVictim) '-Force 后文件未恢复为源版本'
        $backupRoot = Join-Path $target '.sdlc-backup'
        Assert-True (Test-Path -LiteralPath $backupRoot -PathType Container) '-Force 未生成 .sdlc-backup'
        $backupHits = @(Get-ChildItem -LiteralPath $backupRoot -Recurse -File -Filter 'SKILL.md' | Where-Object { (Get-FileSha $_.FullName) -eq $tamperedSha })
        Assert-True ($backupHits.Count -ge 1) '备份目录中未找到篡改前文件副本'
        Assert-Equal (Invoke-PwshScript $InstallSkills @('-Target', $target, '-Check')).Code 0 '恢复后 -Check 应返回 0'
    }

    Run-Test 'KIT-01 install-kit init -Json：纯 JSON、字段/计数、UTF-8、constitution 与 manifest' {
        $proj = New-Sandbox 'kit-01'
        $r = Invoke-PwshScript $InstallKit @('-Action', 'init', '-ProjectRoot', $proj, '-Json')
        Assert-Equal $r.Code 0 "init -Json 失败：`n$($r.Out)"
        Assert-NoReplacementChar $r.Stdout 'init -Json 输出'
        $raw = $r.Stdout.Trim()
        Assert-True ($raw.StartsWith('{') -and $raw.EndsWith('}')) 'init -Json stdout 不是单一 JSON 对象'
        $j = $raw | ConvertFrom-Json
        Assert-Equal $j.action 'init' 'action 字段'
        Assert-Equal $j.ok $true 'ok 字段'
        Assert-Equal $j.exitCode 0 'exitCode 字段'
        Assert-Equal ([string]$j.kitVersion) ([string]$Policy.kitVersion) 'kitVersion 字段'
        Assert-Equal ([string]$j.packVersion) ([string]$Policy.packVersion) 'packVersion 字段'
        Assert-Equal ([string]$j.templateVersion) ([string]$Policy.templateVersion) 'templateVersion 字段'
        Assert-True ([int]$j.created -gt 0) 'created 应大于 0'
        Assert-Equal ([int]$j.totalCreated) ([int]$j.created + 1) 'totalCreated 应为 created + constitution'
        Assert-Equal ([int]$j.overwritten) 0 'overwritten 应为 0'
        Assert-Equal ([int]$j.merged) 0 'merged 应为 0'
        Assert-Equal ([int]$j.keptSame) 0 'keptSame 应为 0'
        Assert-Equal ([int]$j.keptLocal) 0 'keptLocal 应为 0'
        Assert-Equal $j.constitutionCreated $true 'constitutionCreated 应为 true'
        Assert-Equal ([string]$j.manifest) 'docs/00-governance/kit-manifest.json' 'manifest 路径字段'
        Assert-Equal ([string]$j.constitution) '.sdlc/constitution.yaml' 'constitution 路径字段'
        $manifestPath = Join-Path $proj 'docs\00-governance\kit-manifest.json'
        Assert-True (Test-Path -LiteralPath $manifestPath -PathType Leaf) '缺少 kit-manifest.json'
        $mRaw = Read-Utf8 $manifestPath
        Assert-NoReplacementChar $mRaw 'kit-manifest.json'
        $m = $mRaw | ConvertFrom-Json
        Assert-Equal ([string]$m.kitVersion) '4.1.0' 'manifest kitVersion'
        Assert-Equal ([string]$m.packVersion) '4.1.0' 'manifest packVersion'
        Assert-Equal ([string]$m.templateVersion) 'v4.0' 'manifest templateVersion'
        Assert-Equal (@($m.files.PSObject.Properties).Count) ([int]$j.created) 'manifest files 数量应等于 created'
        $constPath = Join-Path $proj '.sdlc\constitution.yaml'
        Assert-True (Test-Path -LiteralPath $constPath -PathType Leaf) '缺少 .sdlc/constitution.yaml'
        $cRaw = Read-Utf8 $constPath
        Assert-NoReplacementChar $cRaw 'constitution.yaml'
        Assert-True ($cRaw -match '(?m)^project:\s*"kit-01"\s*$') "constitution project 非有效项目名：$cRaw"
        Assert-True ($cRaw -match '(?m)^principles:\s*$' -and $cRaw -notmatch '待填写') 'constitution principles 未生成非占位内容'
        Assert-True (-not (Test-Path -LiteralPath (Join-Path $proj 'docs\00-governance\governance-seeds'))) '不应生成 governance-seeds'
    }

    Run-Test 'KIT-02 重复 init 返回 exit 2 且不改写 manifest' {
        $proj = Initialize-KitProject 'kit-02'
        $mPath = Join-Path $proj 'docs\00-governance\kit-manifest.json'
        $before = Get-FileSha $mPath
        $r = Invoke-PwshScript $InstallKit @('-Action', 'init', '-ProjectRoot', $proj, '-Json')
        Assert-Equal $r.Code 2 '重复 init 应返回 exit 2'
        $j = $r.Stdout.Trim() | ConvertFrom-Json
        Assert-Equal $j.ok $false '重复 init JSON ok=false'
        Assert-Equal $j.exitCode 2 '重复 init JSON exitCode=2'
        Assert-True ($j.error -match '已初始化') "重复 init error 文案异常：$($j.error)"
        Assert-Equal (Get-FileSha $mPath) $before '重复 init 不得改写 manifest'
    }

    Run-Test 'KIT-03 replace 冲突零写盘 exit 2；-BackupConflicts 备份后覆盖' {
        $proj = New-Sandbox 'kit-03'
        $rel = 'docs/standards/technical-design-standard.md'
        $dst = Join-Path $proj ($rel -replace '/', '\')
        Write-Utf8NoBom $dst "CONFLICT_SENTINEL_001 用户预置内容`n"
        $before = Get-TreeSnapshot $proj
        $r1 = Invoke-PwshScript $InstallKit @('-Action', 'init', '-ProjectRoot', $proj, '-Json')
        Assert-Equal $r1.Code 2 '冲突未加 -BackupConflicts 应 exit 2'
        $j1 = $r1.Stdout.Trim() | ConvertFrom-Json
        Assert-Equal $j1.ok $false '冲突 JSON ok=false'
        Assert-True (@($j1.conflicts).Count -ge 1) '冲突 JSON 应列出 conflicts'
        Assert-TreeEqual $before (Get-TreeSnapshot $proj) '冲突预检失败不得写任何文件'
        $r2 = Invoke-PwshScript $InstallKit @('-Action', 'init', '-ProjectRoot', $proj, '-BackupConflicts', '-Json')
        Assert-Equal $r2.Code 0 "-BackupConflicts 失败：`n$($r2.Out)"
        $kitSrc = Join-Path $KitAssets ($rel -replace '/', '\')
        Assert-Equal (Get-FileSha $dst) (Get-FileSha $kitSrc) '冲突文件覆盖后应等于 kit 原版'
        $backupHits = @(Get-ChildItem -LiteralPath (Join-Path $proj '.sdlc-backup') -Recurse -File | Where-Object { (Read-Utf8 $_.FullName).Contains('CONFLICT_SENTINEL_001') })
        Assert-True ($backupHits.Count -ge 1) '备份中未找到冲突原文件'
    }

    Run-Test 'KIT-04 check 漂移 exit 1；upgrade 修复 replace 并保留 living/seed/managed 自定义与备份' {
        $proj = Initialize-KitProject 'kit-04'
        $replaceRel = 'docs/standards/technical-design-standard.md'
        $replacePath = Join-Path $proj ($replaceRel -replace '/', '\')
        Write-Utf8NoBom $replacePath ((Read-Utf8 $replacePath) + "`nLOCAL_TAMPER_SENTINEL_42`n")
        $livingPath = Join-Path $proj 'docs\00-governance\traceability-matrix.md'
        Write-Utf8NoBom $livingPath ((Read-Utf8 $livingPath) + "`nLIVING_USER_SENTINEL_77`n")
        $seedPath = Join-Path $proj 'docs\README.md'
        Write-Utf8NoBom $seedPath ((Read-Utf8 $seedPath) + "`nSEED_LOCAL_SENTINEL_44`n")
        $agentsPath = Join-Path $proj 'AGENTS.md'
        Write-Utf8NoBom $agentsPath ((Read-Utf8 $agentsPath) + "`nCUSTOM_AGENTS_SENTINEL_99`n")

        $chk = Invoke-PwshScript $InstallKit @('-Action', 'check', '-ProjectRoot', $proj, '-Json')
        Assert-Equal $chk.Code 1 'replace 漂移后 check 应返回 1'
        $cj = $chk.Stdout.Trim() | ConvertFrom-Json
        Assert-True (@($cj.drift | Where-Object { "$_".Contains('replace-drift:docs/standards/technical-design-standard.md') }).Count -ge 1) "check 未报告 replace 漂移：$($cj.drift -join ',')"

        $up = Invoke-PwshScript $InstallKit @('-Action', 'upgrade', '-ProjectRoot', $proj, '-Json')
        Assert-Equal $up.Code 0 "upgrade 失败：`n$($up.Out)"
        $uj = $up.Stdout.Trim() | ConvertFrom-Json
        Assert-Equal $uj.ok $true 'upgrade JSON ok=true'
        Assert-True ([int]$uj.updated -ge 1) 'upgrade 应更新 replace 漂移文件'
        $kitSrc = Join-Path $KitAssets ($replaceRel -replace '/', '\')
        Assert-Equal (Get-FileSha $replacePath) (Get-FileSha $kitSrc) 'upgrade 未修复 replace 漂移文件'
        Assert-True ((Read-Utf8 $livingPath).Contains('LIVING_USER_SENTINEL_77')) 'living 文件被覆盖丢失用户内容'
        Assert-True ((Read-Utf8 $seedPath).Contains('SEED_LOCAL_SENTINEL_44')) 'seed 文件被覆盖丢失用户内容'
        $agAfter = Read-Utf8 $agentsPath
        Assert-True ($agAfter.Contains('CUSTOM_AGENTS_SENTINEL_99')) 'managed AGENTS.md 托管块外自定义内容丢失'
        Assert-True ($agAfter.Contains('SDLC-KIT:MANAGED:BEGIN') -and $agAfter.Contains('SDLC-KIT:MANAGED:END')) 'managed AGENTS.md 托管块标记丢失'
        $backupHits = @(Get-ChildItem -LiteralPath (Join-Path $proj '.sdlc-backup') -Recurse -File | Where-Object { (Read-Utf8 $_.FullName).Contains('LOCAL_TAMPER_SENTINEL_42') })
        Assert-True ($backupHits.Count -ge 1) 'upgrade 覆盖前未备份被改 replace 文件'
        $chk2 = Invoke-PwshScript $InstallKit @('-Action', 'check', '-ProjectRoot', $proj)
        Assert-Equal $chk2.Code 0 "升级后 check 应返回 0：`n$($chk2.Out)"
    }

    Run-Test 'KIT-05 CRLF 工作区不误报漂移：check/G0 通过且 upgrade 不重写' {
        $proj = Initialize-KitProject 'kit-05'
        $manifestPath = Join-Path $proj 'docs\00-governance\kit-manifest.json'
        $manifest = Read-Utf8 $manifestPath | ConvertFrom-Json
        $replaceProps = @($manifest.files.PSObject.Properties | Where-Object { $_.Value.policy -eq 'replace' })
        Assert-True ($replaceProps.Count -ge 60) "manifest replace 条目不足：$($replaceProps.Count)"

        $attrPath = Join-Path $proj '.gitattributes'
        Assert-True (Test-Path -LiteralPath $attrPath -PathType Leaf) 'init 未生成 .gitattributes seed'
        $attrBytes = [System.IO.File]::ReadAllBytes($attrPath)
        Assert-True (@($attrBytes | Where-Object { $_ -eq 13 }).Count -eq 0) '.gitattributes 应为 LF'

        $origHashes = @{}
        foreach ($prop in $replaceProps) {
            $rel = [string]$prop.Name
            $origHashes[$rel] = [string]$prop.Value.kitSha256
            $p = Join-Path $proj ($rel -replace '/', '\')
            $raw = Read-Utf8 $p
            if ($raw.Contains("`n")) {
                $crlf = ($raw -replace "`r`n", "`n") -replace "`n", "`r`n"
                [System.IO.File]::WriteAllText($p, $crlf, [System.Text.UTF8Encoding]::new($false))
            }
        }
        $chk = Invoke-PwshScript $InstallKit @('-Action', 'check', '-ProjectRoot', $proj, '-Json')
        Assert-Equal $chk.Code 0 "CRLF 工作区 check 应返回 0：`n$($chk.Out)"
        $gate = Join-Path $proj 'docs\00-governance\scripts\sdlc-gate.cjs'
        $g = Invoke-Node @($gate, 'stage-check', '--phase', 'G0', '--repo-root', $proj, '--json')
        Assert-Equal $g.Code 0 "CRLF 工作区 G0 应通过：`n$($g.Out)"
        $up = Invoke-PwshScript $InstallKit @('-Action', 'upgrade', '-ProjectRoot', $proj, '-Json')
        Assert-Equal $up.Code 0 "CRLF 工作区 upgrade 失败：`n$($up.Out)"
        $uj = $up.Stdout.Trim() | ConvertFrom-Json
        Assert-Equal ([int]$uj.updated) 0 'CRLF 工作区 upgrade 不应重写 replace 文件'
        $manifest2 = Read-Utf8 $manifestPath | ConvertFrom-Json
        foreach ($prop in $replaceProps) {
            $rel = [string]$prop.Name
            $entry = $manifest2.files.PSObject.Properties[$rel].Value
            Assert-Equal ([string]$entry.kitSha256) $origHashes[$rel] "CRLF 工作区 manifest 哈希变化：$rel"
        }
    }

    Run-Test 'KIT-06 CRLF kit 源文件：init 规范化为 LF 且 manifest 使用 LF 规范哈希' {
        $srcSkill = Join-Path $TempRoot 'kit-06-sdlc-install'
        Copy-Item -LiteralPath (Join-Path $PackRoot 'sdlc-install') -Destination $srcSkill -Recurse -Force
        $crlfTargets = @('contracts\meta.json', 'docs\00-governance\.mcp-cache\.gitignore', 'docs\standards\technical-design-standard.md')
        foreach ($rel in $crlfTargets) {
            $p = Join-Path $srcSkill "assets\kit\$rel"
            $raw = Read-Utf8 $p
            [System.IO.File]::WriteAllText($p, (($raw -replace "`r`n", "`n") -replace "`n", "`r`n"), [System.Text.UTF8Encoding]::new($false))
        }
        $proj = New-Sandbox 'kit-06'
        $script = Join-Path $srcSkill 'scripts\install-kit.ps1'
        $r = Invoke-PwshScript $script @('-Action', 'init', '-ProjectRoot', $proj, '-Json')
        Assert-Equal $r.Code 0 "CRLF kit 源 init 失败：`n$($r.Out)"
        foreach ($rel in $crlfTargets) {
            $p = Join-Path $proj $rel
            $bytes = [System.IO.File]::ReadAllBytes($p)
            Assert-True (@($bytes | Where-Object { $_ -eq 13 }).Count -eq 0) "项目落盘文件应为 LF：$rel"
            Assert-Equal (Get-FileSha $p) (Get-FileSha (Join-Path $KitAssets $rel)) "CRLF kit 源落盘后应与 LF 源字节一致：$rel"
        }
        $manifest = Read-Utf8 (Join-Path $proj 'docs\00-governance\kit-manifest.json') | ConvertFrom-Json
        foreach ($rel in $crlfTargets) {
            $relSlash = $rel -replace '\\', '/'
            $entry = $manifest.files.PSObject.Properties[$relSlash].Value
            $canonicalHash = Get-FileSha (Join-Path $KitAssets $rel)
            Assert-Equal ([string]$entry.kitSha256) $canonicalHash "CRLF kit 源 manifest 哈希应为 LF 规范哈希：$relSlash"
        }
        $gate = Join-Path $proj 'docs\00-governance\scripts\sdlc-gate.cjs'
        $g = Invoke-Node @($gate, 'stage-check', '--phase', 'G0', '--repo-root', $proj, '--json')
        Assert-Equal $g.Code 0 "CRLF kit 源 init 后 G0 应通过：`n$($g.Out)"
    }

    Run-Test 'CLI-01 bundle version 4.1.0 与 contracts/meta.json 一致' {
        $v = Invoke-Node @($DistGate, 'version', '--json')
        Assert-Equal $v.Code 0 "version --json 失败：`n$($v.Out)"
        $j = $v.Stdout.Trim() | ConvertFrom-Json
        Assert-Equal ([string]$j.packVersion) '4.1.0' 'bundle packVersion'
        Assert-Equal ([string]$j.kitVersion) '4.1.0' 'bundle kitVersion'
        Assert-Equal ([string]$j.templateVersion) 'v4.0' 'bundle templateVersion'
        $vh = Invoke-Node @($DistGate, 'version')
        Assert-Equal $vh.Code 0 'human version 失败'
        Assert-True ($vh.Stdout.Contains('sdlc-gate 4.1.0')) "human version 输出异常：$($vh.Stdout)"
    }

    Run-Test 'CLI-02 已删命令与未知参数 fail-closed exit 2 GATE-ARGS-UNKNOWN' {
        $proj = Initialize-KitProject 'cli-02'
        $b = Join-Path $proj 'docs\00-governance\scripts\sdlc-gate.cjs'
        foreach ($cmd in @('approve', 'review-card', 'context', 'handoff', 'metrics', 'migrate')) {
            $r = Invoke-Node @($b, $cmd, '--json')
            Assert-Equal $r.Code 2 "已删命令 $cmd 应 exit 2，实际 $($r.Code)：$($r.Out)"
            $j = $r.Stdout.Trim() | ConvertFrom-Json
            Assert-Equal $j.rule_id 'GATE-ARGS-UNKNOWN' "$cmd rule_id"
        }
        $unk = Invoke-Node @($b, 'lint', '--bogus-flag', '--repo-root', $proj, '--json')
        Assert-Equal $unk.Code 2 '未知参数应 exit 2'
        Assert-Equal (($unk.Stdout.Trim() | ConvertFrom-Json).rule_id) 'GATE-ARGS-UNKNOWN' '未知参数 rule_id'
        $miss = Invoke-Node @($b, 'stage-check', '--repo-root', $proj, '--json')
        Assert-Equal $miss.Code 2 'stage-check 缺 --phase 应 exit 2'
        Assert-Equal (($miss.Stdout.Trim() | ConvertFrom-Json).rule_id) 'GATE-ARGS-UNKNOWN' '缺参 rule_id'
    }

    Run-Test 'LEG-01 已删旧脚本与旧 kit 文件不存在，新示例入口存在' {
        $removedRepo = @(
            'scripts/check-pilot-readiness.mjs', 'scripts/check-promotion-evidence.mjs', 'scripts/collect-readability-pilot.mjs',
            'scripts/install-role-bundle.ps1', 'scripts/rehearse-v3-migration.mjs', 'scripts/run-full-flow-sim.mjs',
            'scripts/run-pilot-converge-closure.mjs', 'scripts/run-runner-equivalence.mjs', 'scripts/run-simulated-evals.mjs',
            'scripts/check-contract-enforcement.mjs', 'evals/run-golden-eval.mjs', 'evals/run-v21-eval.mjs',
            'evals/golden', 'evals/fixtures', 'evals/pilot-evidence', 'evals/reports',
            'examples/0to1-demo/run-full-flow.mjs',
            'docs/user-guide/ci-audit-anchor.md', 'docs/user-guide/role-playbooks'
        )
        foreach ($rel in $removedRepo) {
            Assert-True (-not (Test-Path -LiteralPath (Join-Path $PackRoot ($rel -replace '/', '\')))) "旧资产仍存在：$rel"
        }
        Assert-True (Test-Path -LiteralPath (Join-Path $PackRoot 'examples\0to1-demo\run-demo.mjs') -PathType Leaf) '缺少 examples/0to1-demo/run-demo.mjs'
        $removedKit = @(
            'docs/00-governance/governance-seeds', 'docs/00-governance/ownership-matrix.md',
            'docs/00-governance/ssot-rules.md', 'docs/00-governance/design-decisions.md',
            'docs/00-governance/error-codes.yaml', 'docs/00-governance/templates/review-prompt.md',
            'docs/00-governance/scripts/sdlc-context.cjs', 'docs/00-governance/scripts/doc-lint.ps1',
            'docs/00-governance/scripts/doc-inventory.ps1', 'docs/00-governance/scripts/check-traceability.ps1',
            'docs/00-governance/scripts/check-req-layering.ps1', 'docs/00-governance/scripts/docpack.ps1',
            'docs/00-governance/scripts/build-dependency-index.ps1', 'docs/00-governance/scripts/sync-standards.ps1',
            'docs/examples'
        )
        foreach ($rel in $removedKit) {
            Assert-True (-not (Test-Path -LiteralPath (Join-Path $KitAssets ($rel -replace '/', '\')))) "kit 旧文件仍存在：$rel"
        }
    }

    $swTotal.Stop()
    Write-Output ''
    Write-Output "=== test-pack 汇总：共 $($script:Passed + $script:Failed) 项，通过 $($script:Passed)，失败 $($script:Failed)，耗时 $($swTotal.ElapsedMilliseconds) ms ==="
    if ($script:Failed -gt 0) {
        Write-Output '失败明细：'
        foreach ($x in ($script:Results | Where-Object { $_.Status -eq 'FAIL' })) { Write-Output ("  - " + $x.Name + "：" + $x.Detail) }
        exit 1
    }
    exit 0
}
finally {
    if (-not $KeepTemp) {
        if (Test-Path -LiteralPath $TempRoot) { Remove-Item -LiteralPath $TempRoot -Recurse -Force -ErrorAction SilentlyContinue }
    } else {
        Write-Output "保留沙箱目录：$TempRoot"
    }
}

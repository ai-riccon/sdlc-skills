#requires -Version 7.0
<#
.SYNOPSIS
sdlc-skills v2.1 自动化黑盒回归与负向测试套件（安装器、策略合并、CLI、薄包装与诚实性门禁）。

.DESCRIPTION
全部用例在 %TEMP% 下的独立沙箱目录中真实执行子进程（pwsh / node），绝不修改仓库文件，
绝不触碰默认的 ~/.agents/skills 或任何真实用户目录。结束时自动清理沙箱（除非指定 -KeepTemp）。

覆盖范围：
  1. verify-kit.ps1 一致性校验、全仓 .ps1 语法静态解析
  2. 根 install.ps1 技能安装（16 技能、版本一致性、安装记录、-Check 只读比对、冲突不覆盖与 -Force 备份覆盖）
  3. install-kit.ps1 init/check/upgrade：
     - init 冲突预检（exit 2 零写盘）与 -BackupConflicts 备份覆盖
     - replace 漂移 check exit 1、upgrade 恢复 replace 文件
     - managed（AGENTS.md 托管块外自定义内容保留）
     - living（traceability-matrix.md / design-decisions.md / error-codes.yaml 永不覆盖）
     - seed（本地修改过的种子文件不被静默冲掉）
     - 破坏性升级未加 -ApplyMigration → exit 3 且全目录字节零改动；-ApplyMigration 备份并迁移
  4. CLI 自包含 bundle（version / sdlc-context 版本、未知参数与缺参 fail-closed exit 2、
     INSTALL-VERSION-LOCK exit 2、多规则人类可读文本模式不崩溃）
  5. 7 个 kit 薄包装 .ps1 参数转发与退出码与直接调用 sdlc-gate.cjs 完全一致
  6. M2 metrics 诚实性门槛（非实测 dataSource 不支持 100x 宣称、冻结基线不被覆盖、篡改基线 exit 3）

.EXAMPLE
pwsh -NoProfile -File scripts/test-pack.ps1
#>
[CmdletBinding()]
param(
    [switch]$KeepTemp
)

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false

# D-12：zh-CN/GBK 控制台下 node/pwsh 子进程输出 UTF-8 中文时，强制按 UTF-8 解码，避免 mojibake 导致 JSON 解析失败
try {
    [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
    $OutputEncoding = [System.Text.Encoding]::UTF8
} catch { }

$PackRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$KitAssets = Join-Path $PackRoot 'sdlc-install\assets\kit'
$PolicyPath = Join-Path $PackRoot 'sdlc-install\assets\kit-policy.json'
$InstallKit = Join-Path $PackRoot 'sdlc-install\scripts\install-kit.ps1'
$InstallSkills = Join-Path $PackRoot 'install.ps1'
$VerifyKit = Join-Path $PackRoot 'scripts\verify-kit.ps1'
$DistGate = Join-Path $PackRoot 'tools\gate\dist\sdlc-gate.cjs'
$MetaJson = Get-Content -LiteralPath (Join-Path $PackRoot 'contracts\meta.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$Policy = Get-Content -LiteralPath $PolicyPath -Raw -Encoding UTF8 | ConvertFrom-Json

if (-not (Test-Path -LiteralPath $DistGate -PathType Leaf)) {
    Write-Error "[FAIL] 缺少 tools/gate/dist/sdlc-gate.cjs，请先运行 node tools/gate/scripts/build.mjs"
    exit 2
}

$TempRoot = Join-Path ([System.IO.Path]::GetTempPath()) ('sdlc-pack-v2-tests-' + [guid]::NewGuid().ToString('N').Substring(0, 10))
New-Item -ItemType Directory -Path $TempRoot -Force | Out-Null

$script:Passed = 0
$script:Failed = 0
$script:Results = [System.Collections.Generic.List[object]]::new()

function Assert-True {
    param([bool]$Condition, [string]$Message)
    if (-not $Condition) { throw $Message }
}

function Assert-Equal {
    param($Actual, $Expected, [string]$Message)
    if ("$Actual" -ne "$Expected") { throw "$Message（期望 [$Expected]，实际 [$Actual]）" }
}

function Assert-In {
    param($Actual, $ExpectedList, [string]$Message)
    $strExp = @($ExpectedList | ForEach-Object { "$_" })
    if ($strExp -notcontains "$Actual") { throw "$Message（期望之一 [$($strExp -join ', ')]，实际 [$Actual]）" }
}

function Write-Utf8NoBom {
    param([string]$Path, [string]$Content)
    $dir = Split-Path -Parent $Path
    if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    [System.IO.File]::WriteAllText($Path, $Content, [System.Text.UTF8Encoding]::new($false))
}

function Read-Utf8 {
    param([string]$Path)
    return [System.IO.File]::ReadAllText($Path, [System.Text.Encoding]::UTF8)
}

function Get-FileSha {
    param([string]$Path)
    return (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant()
}

function Get-TreeSnapshot {
    param([string]$Root)
    $map = [ordered]@{}
    if (-not (Test-Path -LiteralPath $Root -PathType Container)) { return $map }
    $baseLen = $Root.TrimEnd('\', '/').Length + 1
    $files = @(Get-ChildItem -LiteralPath $Root -Recurse -File -Force | Sort-Object FullName)
    foreach ($f in $files) {
        $rel = $f.FullName.Substring($baseLen) -replace '\\', '/'
        $map[$rel] = Get-FileSha $f.FullName
    }
    return $map
}

function Assert-TreeEqual {
    param($Before, $After, [string]$Message)
    $bKeys = @($Before.Keys | Sort-Object)
    $aKeys = @($After.Keys | Sort-Object)
    Assert-Equal ($aKeys -join '|') ($bKeys -join '|') "$Message（文件集合发生变化）"
    foreach ($k in $bKeys) {
        if ($Before[$k] -ne $After[$k]) { throw "$Message（文件内容发生变化：$k）" }
    }
}

function Invoke-PwshScript {
    param([string]$ScriptPath, [string[]]$ArgList = @())
    $out = (& pwsh -NoProfile -File $ScriptPath @ArgList 2>&1 | Out-String)
    return [pscustomobject]@{ Code = $LASTEXITCODE; Output = $out }
}

function Invoke-Node {
    param([string[]]$ArgList)
    $out = (& node @ArgList 2>&1 | Out-String)
    return [pscustomobject]@{ Code = $LASTEXITCODE; Output = $out }
}

function Invoke-Bundle {
    param([string]$RepoRoot, [string[]]$GateArgs, [string]$BundlePath = '')
    $bundle = $BundlePath
    if ([string]::IsNullOrWhiteSpace($bundle)) {
        $installed = Join-Path $RepoRoot 'docs\00-governance\scripts\sdlc-gate.cjs'
        $bundle = if (Test-Path -LiteralPath $installed -PathType Leaf) { $installed } else { $DistGate }
    }
    $argsList = @($bundle) + @($GateArgs) + @('--repo-root', $RepoRoot)
    return (Invoke-Node $argsList)
}

function New-Sandbox {
    param([string]$Name)
    $dir = Join-Path $TempRoot $Name
    New-Item -ItemType Directory -Path $dir -Force | Out-Null
    return $dir
}

function Initialize-KitSandbox {
    param([string]$Name)
    $dir = New-Sandbox $Name
    $r = Invoke-PwshScript $InstallKit @('-Action', 'init', '-ProjectRoot', $dir)
    Assert-Equal $r.Code 0 "install-kit init 失败：`n$($r.Output)"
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
    }
    catch {
        $sw.Stop()
        $script:Failed++
        $msg = $_.Exception.Message
        $script:Results.Add([pscustomobject]@{ Name = $Name; Status = 'FAIL'; Ms = $sw.ElapsedMilliseconds; Detail = $msg })
        Write-Output "[FAIL] $Name：$msg"
    }
}

try {
    Write-Output "=== sdlc-skills v2.1 test-pack 黑盒回归开始（沙箱：$TempRoot） ==="

    # ---------------- 1. 静态与源一致性 ----------------
    Run-Test 'PKG-01 verify-kit.ps1 校验通过' {
        $r = Invoke-PwshScript $VerifyKit @()
        Assert-Equal $r.Code 0 "verify-kit 失败：`n$($r.Output)"
    }

    Run-Test 'PKG-02 全仓 PowerShell 脚本语法静态解析零错误' {
        $files = @(Get-ChildItem -LiteralPath $PackRoot -Recurse -File -Filter '*.ps1' -Force | Where-Object { $_.FullName -notlike '*\.git\*' })
        Assert-True ($files.Count -ge 10) "未找到足够的 .ps1 文件"
        foreach ($f in $files) {
            $tok = $null
            $errs = $null
            [void][System.Management.Automation.Language.Parser]::ParseFile($f.FullName, [ref]$tok, [ref]$errs)
            Assert-Equal @($errs).Count 0 "脚本存在语法错误：$($f.FullName) -> $(@($errs | ForEach-Object { $_.Message }) -join '; ')"
        }
    }

    Run-Test 'PKG-03 kit 自包含 bundle 与 dist 字节一致' {
        foreach ($name in @('sdlc-gate.cjs', 'sdlc-context.cjs')) {
            $a = Join-Path $KitAssets "docs\00-governance\scripts\$name"
            $b = Join-Path $PackRoot "tools\gate\dist\$name"
            Assert-True (Test-Path -LiteralPath $a -PathType Leaf) "kit 缺少 $name"
            Assert-Equal (Get-FileSha $a) (Get-FileSha $b) "kit $name 与 dist/$name 字节哈希不一致"
        }
    }

    # ---------------- 2. 根 install.ps1 技能安装链 ----------------
    Run-Test 'INST-01 技能安装到自定义 Target：16 技能齐全、版本 $($MetaJson.packVersion)、SKILL.md <6KB、记录文件完整' {
        $target = Join-Path (New-Sandbox 'inst-01') 'skills'
        $r = Invoke-PwshScript $InstallSkills @('-Target', $target)
        Assert-Equal $r.Code 0 "install.ps1 首次安装失败：`n$($r.Output)"
        $manifest = Get-Content -LiteralPath (Join-Path $PackRoot 'manifest.yaml') -Raw -Encoding UTF8
        $skillNames = @()
        foreach ($line in ($manifest -split "`n")) {
            if ($line -match '^\s*-\s*([a-z0-9\-]+)\s*$') { $skillNames += $Matches[1] }
        }
        Assert-Equal $skillNames.Count 16 'manifest.yaml 技能数量应为 16'
        foreach ($s in $skillNames) {
            $sk = Join-Path $target "$s\SKILL.md"
            Assert-True (Test-Path -LiteralPath $sk -PathType Leaf) "缺少技能 $s 的 SKILL.md"
            $txt = Read-Utf8 $sk
            Assert-True ($txt -match ('(?m)^version:\s*["'']?' + [regex]::Escape([string]$MetaJson.packVersion))) "技能 $s 的 SKILL.md version 不是 $($MetaJson.packVersion)"
            Assert-True ((Get-Item -LiteralPath $sk).Length -lt 6144) "技能 $s 的 SKILL.md 超过 6KB（$((Get-Item -LiteralPath $sk).Length) 字节）"
        }
        $recPath = Join-Path $target '.sdlc-skills-install.json'
        Assert-True (Test-Path -LiteralPath $recPath -PathType Leaf) '缺少 .sdlc-skills-install.json'
        $rec = Get-Content -LiteralPath $recPath -Raw -Encoding UTF8 | ConvertFrom-Json
        Assert-Equal $rec.packVersion $MetaJson.packVersion '安装记录 packVersion 不一致'
    }

    Run-Test 'INST-02 技能安装 -Check 只读、冲突不覆盖、-Force 自动备份后覆盖' {
        $target = Join-Path (New-Sandbox 'inst-02') 'skills'
        $r0 = Invoke-PwshScript $InstallSkills @('-Target', $target)
        Assert-Equal $r0.Code 0 "初始安装失败"
        $rClean = Invoke-PwshScript $InstallSkills @('-Target', $target, '-Check')
        Assert-Equal $rClean.Code 0 "-Check 干净态应返回 0：$($rClean.Output)"

        $victim = Join-Path $target 'sdlc-grilling\SKILL.md'
        Write-Utf8NoBom $victim ("本地篡改测试标记`n" + (Read-Utf8 $victim))
        $tamperedSha = Get-FileSha $victim

        $rCheckDirty = Invoke-PwshScript $InstallSkills @('-Target', $target, '-Check')
        Assert-Equal $rCheckDirty.Code 1 '篡改后 -Check 应返回 1'
        Assert-Equal (Get-FileSha $victim) $tamperedSha '-Check 不得修改被篡改文件（只读约束）'

        $rNoForce = Invoke-PwshScript $InstallSkills @('-Target', $target)
        Assert-Equal $rNoForce.Code 1 '存在不一致技能时未加 -Force 应返回非 0'
        Assert-Equal (Get-FileSha $victim) $tamperedSha '未加 -Force 不得覆盖本地修改的技能'

        $rForce = Invoke-PwshScript $InstallSkills @('-Target', $target, '-Force')
        Assert-Equal $rForce.Code 0 "-Force 安装失败：`n$($rForce.Output)"
        $srcVic = Join-Path $PackRoot 'sdlc-grilling\SKILL.md'
        Assert-Equal (Get-FileSha $victim) (Get-FileSha $srcVic) '-Force 后 SKILL.md 未恢复为源版本'
        $backupRoot = Join-Path $target '.sdlc-backup'
        Assert-True (Test-Path -LiteralPath $backupRoot -PathType Container) '-Force 未创建 .sdlc-backup 目录'
        $backups = @(Get-ChildItem -LiteralPath $backupRoot -Recurse -File -Filter 'SKILL.md')
        Assert-True (@($backups | Where-Object { (Get-FileSha $_.FullName) -eq $tamperedSha }).Count -ge 1) '备份目录中未找到篡改前（含篡改标记）的文件副本'
        Assert-True (-not (Test-Path (Join-Path $target 'grilling'))) '本包安装后不应在技能目录留下未加前缀的 grilling'
        Assert-True (-not (Test-Path (Join-Path $target 'test-driven-development'))) '本包安装后不应在技能目录留下未加前缀的 test-driven-development'

        # 第三方同名技能零干扰：未在本包安装记录登记且哈希不匹配时，-Force 也不覆盖/移动/删除，-Check 也不报错
        $tpGrillDir = Join-Path $target 'grilling'
        $tpTddDir = Join-Path $target 'test-driven-development'
        New-Item -ItemType Directory -Force -Path $tpGrillDir, $tpTddDir | Out-Null
        Write-Utf8NoBom (Join-Path $tpGrillDir 'SKILL.md') 'third-party grilling skill (not from sdlc-skills)'
        Write-Utf8NoBom (Join-Path $tpTddDir 'SKILL.md') 'third-party tdd skill (not from sdlc-skills)'
        $tpGHash = Get-FileSha (Join-Path $tpGrillDir 'SKILL.md')
        $tpTHash = Get-FileSha (Join-Path $tpTddDir 'SKILL.md')
        $rTpForce = Invoke-PwshScript $InstallSkills @('-Target', $target, '-Force')
        Assert-Equal $rTpForce.Code 0 "第三方同名目录并存时 -Force 安装应成功：$($rTpForce.Output)"
        Assert-Equal (Get-FileSha (Join-Path $tpGrillDir 'SKILL.md')) $tpGHash '第三方 grilling 被误改'
        Assert-Equal (Get-FileSha (Join-Path $tpTddDir 'SKILL.md')) $tpTHash '第三方 test-driven-development 被误改'
        $rTpCheck = Invoke-PwshScript $InstallSkills @('-Target', $target, '-Check')
        Assert-Equal $rTpCheck.Code 0 "存在第三方同名目录时 -Check 应通过：$($rTpCheck.Output)"

        # 本包旧版遗留目录：未改动的按记录退休进 .sdlc-backup；本地改过的保留不动
        $legacyTarget = Join-Path (New-Sandbox 'inst-02-legacy') 'skills'
        $legGrill = Join-Path $legacyTarget 'grilling'
        $legTdd = Join-Path $legacyTarget 'test-driven-development'
        New-Item -ItemType Directory -Force -Path $legGrill, $legTdd | Out-Null
        $legacyGrillText = 'name: grilling' + [char]10 + 'version: 2.0.0' + [char]10 + 'legacy body clean'
        $legacyTddText = 'name: test-driven-development' + [char]10 + 'version: 2.0.0' + [char]10 + 'legacy body clean'
        Write-Utf8NoBom (Join-Path $legGrill 'SKILL.md') $legacyGrillText
        Write-Utf8NoBom (Join-Path $legTdd 'SKILL.md') $legacyTddText
        $legGrillShaBefore = Get-FileSha (Join-Path $legGrill 'SKILL.md')

        $digestOf = {
            param([string]$dir)
            $root = (Get-Item -LiteralPath $dir).FullName
            $entries = @(Get-ChildItem -LiteralPath $root -Recurse -File | ForEach-Object {
                $rel = [System.IO.Path]::GetRelativePath($root, $_.FullName).Replace('\', '/')
                $fh = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
                $rel + '=' + $fh
            } | Sort-Object)
            $txt = if ($entries.Count -eq 0) { '' } else { $entries -join ([string][char]10) }
            $sha = [System.Security.Cryptography.SHA256]::Create()
            try { return ([BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($txt)))).Replace('-', '').ToLowerInvariant() } finally { $sha.Dispose() }
        }
        $recObj = [ordered]@{
            packVersion = '2.0.0'
            skills = @{}
            skillTreeDigests = @{
                grilling = (& $digestOf $legGrill)
                'test-driven-development' = (& $digestOf $legTdd)
            }
        }
        [IO.File]::WriteAllText((Join-Path $legacyTarget '.sdlc-skills-install.json'), ($recObj | ConvertTo-Json -Depth 5), [Text.UTF8Encoding]::new($false))
        [IO.File]::AppendAllText((Join-Path $legTdd 'SKILL.md'), [char]10 + 'local user edit', [Text.UTF8Encoding]::new($false))
        $legTddDirtySha = Get-FileSha (Join-Path $legTdd 'SKILL.md')

        $rLeg = Invoke-PwshScript $InstallSkills @('-Target', $legacyTarget)
        Assert-Equal $rLeg.Code 0 "旧版遗留目录退休安装应 exit 0：$($rLeg.Output)"
        Assert-True (-not (Test-Path -LiteralPath $legGrill)) '未改动的旧版 grilling 应已退休移出技能目录'
        Assert-True (Test-Path -LiteralPath (Join-Path $legacyTarget 'sdlc-grilling\SKILL.md')) '新版 sdlc-grilling 未安装'
        $retiredGrill = @(Get-ChildItem -LiteralPath (Join-Path $legacyTarget '.sdlc-backup') -Recurse -Filter 'SKILL.md' -File | Where-Object { $_.FullName -like '*retired*grilling*SKILL.md' })
        Assert-True ($retiredGrill.Count -eq 1) '退休的 grilling 未在 .sdlc-backup/*/retired 中备份'
        Assert-Equal (Get-FileSha $retiredGrill[0].FullName) $legGrillShaBefore '退休备份文件哈希与原文件不一致'
        Assert-Equal (Get-FileSha (Join-Path $legTdd 'SKILL.md')) $legTddDirtySha '本地改动过的旧目录被误移动'
        $newRec = Read-Utf8 (Join-Path $legacyTarget '.sdlc-skills-install.json') | ConvertFrom-Json
        Assert-True (@($newRec.retiredLegacySkills) -contains 'grilling') '新安装记录未记录 retiredLegacySkills'

        Remove-Item -LiteralPath $legTdd -Recurse -Force
        $rLegCheck = Invoke-PwshScript $InstallSkills @('-Target', $legacyTarget, '-Check')
        Assert-Equal $rLegCheck.Code 0 "旧版退休完成后 -Check 应通过：$($rLegCheck.Output)"
    }

    # ---------------- 3. install-kit.ps1 init / check / upgrade 策略 ----------------
    Run-Test 'KIT-01 干净目录 init + check 闭环与 bundle 字节一致' {
        $proj = New-Sandbox 'kit-01'
        $r = Invoke-PwshScript $InstallKit @('-Action', 'init', '-ProjectRoot', $proj)
        Assert-Equal $r.Code 0 "init 失败：`n$($r.Output)"
        $mPath = Join-Path $proj 'docs\00-governance\kit-manifest.json'
        Assert-True (Test-Path -LiteralPath $mPath -PathType Leaf) '缺少生成的 kit-manifest.json'
        $m = Get-Content -LiteralPath $mPath -Raw -Encoding UTF8 | ConvertFrom-Json
        Assert-Equal $m.kitVersion $Policy.kitVersion 'manifest kitVersion 不一致'
        Assert-Equal $m.packVersion $Policy.packVersion 'manifest packVersion 不一致'
        Assert-Equal $m.templateVersion $Policy.templateVersion 'manifest templateVersion 不一致'
        Assert-Equal (Get-FileSha (Join-Path $proj 'docs\00-governance\scripts\sdlc-gate.cjs')) (Get-FileSha $DistGate) '安装后 sdlc-gate.cjs 与 dist 不一致'
        $c = Invoke-PwshScript $InstallKit @('-Action', 'check', '-ProjectRoot', $proj)
        Assert-Equal $c.Code 0 "干净 init 后 check 应返回 0：`n$($c.Output)"
    }

    Run-Test 'KIT-02 init replace 同名不同内容冲突：默认 exit 2 零写盘，-BackupConflicts 备份后覆盖' {
        $proj = New-Sandbox 'kit-02'
        $rel = 'docs/standards/technical-design-standard.md'
        $dst = Join-Path $proj ($rel -replace '/', '\')
        Write-Utf8NoBom $dst "用户预置自定义内容 CONFLICT_SENTINEL_001（覆盖前不得丢失）`n"
        $before = Get-TreeSnapshot $proj

        $r1 = Invoke-PwshScript $InstallKit @('-Action', 'init', '-ProjectRoot', $proj)
        Assert-Equal $r1.Code 2 'init 遇 replace 冲突未加 -BackupConflicts 应返回 2'
        Assert-TreeEqual $before (Get-TreeSnapshot $proj) '预检失败（exit 2）不得写任何文件'

        $r2 = Invoke-PwshScript $InstallKit @('-Action', 'init', '-ProjectRoot', $proj, '-BackupConflicts')
        Assert-Equal $r2.Code 0 "-BackupConflicts 覆盖失败：`n$($r2.Output)"
        $kitBytes = Get-FileSha (Join-Path $KitAssets ($rel -replace '/', '\'))
        Assert-Equal (Get-FileSha $dst) $kitBytes '冲突文件覆盖后内容不等于 kit 版本'
        $bkFiles = @(Get-ChildItem -LiteralPath (Join-Path $proj '.sdlc-backup') -Recurse -File -Filter 'technical-design-standard.md')
        Assert-True (@($bkFiles | Where-Object { (Read-Utf8 $_.FullName).Contains('CONFLICT_SENTINEL_001') }).Count -ge 1) '备份中未找到原始用户自定义文件'
    }

    Run-Test 'KIT-03 replace 漂移被 check 检出（exit 1），非破坏 upgrade 恢复 replace 文件' {
        $proj = Initialize-KitSandbox 'kit-03'
        $victim = Join-Path $proj 'docs\00-governance\scripts\doc-lint.ps1'
        $kitSha = Get-FileSha (Join-Path $KitAssets 'docs\00-governance\scripts\doc-lint.ps1')
        Write-Utf8NoBom $victim ((Read-Utf8 $victim) + "`n# local tamper marker`n")
        $chk = Invoke-PwshScript $InstallKit @('-Action', 'check', '-ProjectRoot', $proj)
        Assert-Equal $chk.Code 1 'replace 文件被篡改后 check 应返回 1'

        $up = Invoke-PwshScript $InstallKit @('-Action', 'upgrade', '-ProjectRoot', $proj, '-Json')
        Assert-In $up.Code @(0, 3) '非破坏 upgrade 退出码应为 0（lint 全过）或 3（待处理文档 error），不应为 1/2'
        Assert-Equal (Get-FileSha $victim) $kitSha '非破坏 upgrade 未恢复被篡改的 replace 脚本'
    }

    Run-Test 'KIT-04 managed 策略：AGENTS.md 托管块合并保留自定义内容（含无标记旧 AGENTS.md 补齐 PROJECT:CUSTOM）' {
        $proj = Initialize-KitSandbox 'kit-04'
        $ag = Join-Path $proj 'AGENTS.md'
        $txt = Read-Utf8 $ag
        Assert-True ($txt.Contains('SDLC-KIT:MANAGED:BEGIN') -and $txt.Contains('SDLC-KIT:MANAGED:END')) 'kit AGENTS.md 缺少托管块标记'
        $endMarker = ($txt -split "`n" | Where-Object { $_ -like '*SDLC-KIT:MANAGED:END*' } | Select-Object -First 1).Trim()
        $customBlock = "`n`n## 项目自定义约定`n`nCUSTOM_RULE_SENTINEL_98765 本项目特殊审批要求必须保留。`n"
        $idx = $txt.IndexOf($endMarker)
        $newTxt = $txt.Insert($idx + $endMarker.Length, $customBlock)
        Write-Utf8NoBom $ag $newTxt

        $up = Invoke-PwshScript $InstallKit @('-Action', 'upgrade', '-ProjectRoot', $proj, '-Json')
        Assert-In $up.Code @(0, 3) "AGENTS.md 非破坏升级返回码异常：$($up.Code)`n$($up.Output)"
        $after = Read-Utf8 $ag
        Assert-True ($after.Contains('CUSTOM_RULE_SENTINEL_98765')) 'managed 合并丢失了托管块外的用户自定义内容'
        Assert-True ($after.Contains('SDLC-KIT:MANAGED:BEGIN')) 'managed 合并后丢失托管块'

        # Subcase 2: legacy marker-less AGENTS.md (real riccon-rbac v1 state) -> prepend managed block, keep 100% local text, ensure PROJECT:CUSTOM
        $proj2 = Initialize-KitSandbox 'kit-04-nomarker'
        $ag2 = Join-Path $proj2 'AGENTS.md'
        $legacyTxt = "# 项目原有协作约定`n`nLEGACY_V1_CUSTOM_SENTINEL_5555 本项目原有审批要求必须保留。`n`n## 本地自定义流程`n本地无托管块标记的旧版 AGENTS.md 内容。`n"
        Write-Utf8NoBom $ag2 $legacyTxt
        $up2 = Invoke-PwshScript $InstallKit @('-Action', 'upgrade', '-ProjectRoot', $proj2, '-Json')
        Assert-In $up2.Code @(0, 3) "无标记 AGENTS.md 升级返回码异常：$($up2.Code)`n$($up2.Output)"
        $after2 = Read-Utf8 $ag2
        $after2Norm = ($after2 -replace "`r", '')
        $legacyNorm = ($legacyTxt -replace "`r", '').Trim()
        Assert-True ($after2Norm.Contains($legacyNorm)) '无标记旧 AGENTS.md 原文未被完整保留'
        Assert-True ($after2.Contains('SDLC-KIT:MANAGED:BEGIN') -and $after2.Contains('SDLC-KIT:MANAGED:END')) '无标记 AGENTS.md 升级后缺少托管块'
        Assert-True ($after2.Contains('PROJECT:CUSTOM:BEGIN') -and $after2.Contains('PROJECT:CUSTOM:END')) '无标记 AGENTS.md 首次合并后未补齐 PROJECT:CUSTOM 块'
    }

    Run-Test 'KIT-05 living 策略：traceability-matrix.md 与 design-decisions.md 升级永不覆盖' {
        $proj = Initialize-KitSandbox 'kit-05'
        $files = @('docs\00-governance\traceability-matrix.md', 'docs\00-governance\design-decisions.md')
        foreach ($rel in $files) {
            $p = Join-Path $proj $rel
            Write-Utf8NoBom $p ((Read-Utf8 $p) + "`n`nLIVING_USER_ENTRY_SENTINEL_77（用户活文档条目）`n")
        }
        $up = Invoke-PwshScript $InstallKit @('-Action', 'upgrade', '-ProjectRoot', $proj, '-Json')
        Assert-In $up.Code @(0, 3) "upgrade 返回码异常：$($up.Code)`n$($up.Output)"
        foreach ($rel in $files) {
            Assert-True ((Read-Utf8 (Join-Path $proj $rel)).Contains('LIVING_USER_ENTRY_SENTINEL_77')) "living 文件被覆盖丢失了用户内容：$rel"
        }
    }

    Run-Test 'KIT-06 seed 策略：本地修改过的种子文件在升级时不被静默冲掉' {
        $proj = Initialize-KitSandbox 'kit-06'
        $seedPath = Join-Path $proj 'docs\README.md'
        Write-Utf8NoBom $seedPath ((Read-Utf8 $seedPath) + "`nSEED_LOCAL_MODIFICATION_SENTINEL_44`n")
        $up = Invoke-PwshScript $InstallKit @('-Action', 'upgrade', '-ProjectRoot', $proj, '-Json')
        Assert-In $up.Code @(0, 3) "upgrade 返回码异常：$($up.Code)`n$($up.Output)"
        Assert-True ((Read-Utf8 $seedPath).Contains('SEED_LOCAL_MODIFICATION_SENTINEL_44')) 'seed 本地修改被静默覆盖'
    }

    Run-Test 'KIT-07 破坏性 upgrade 预检 exit 3 零写盘，-ApplyMigration 备份并执行迁移' {
        $proj = Initialize-KitSandbox 'kit-07'
        $mPath = Join-Path $proj 'docs\00-governance\kit-manifest.json'
        $m = Get-Content -LiteralPath $mPath -Raw -Encoding UTF8 | ConvertFrom-Json
        $m.kitVersion = '1.9.9'
        Write-Utf8NoBom $mPath ($m | ConvertTo-Json -Depth 20)
        $before = Get-TreeSnapshot $proj

        $pre = Invoke-PwshScript $InstallKit @('-Action', 'upgrade', '-ProjectRoot', $proj)
        Assert-Equal $pre.Code 3 '破坏性升级未加 -ApplyMigration 应返回 ACTION_REQUIRED（3）'
        Assert-TreeEqual $before (Get-TreeSnapshot $proj) '破坏性升级预检不得写任何文件'

        # 同时篡改一个 replace 文件，确保 upgrade 覆盖前触发真实备份（Backup-TargetFile 按实际覆盖懒创建备份目录）
        $repFile = Join-Path $proj 'docs\00-governance\scripts\doc-lint.ps1'
        $repTamperedMarker = 'REPLACE_BACKUP_SENTINEL_5566'
        Write-Utf8NoBom $repFile ((Read-Utf8 $repFile) + "\n" + $repTamperedMarker + "\n")
        $apply = Invoke-PwshScript $InstallKit @('-Action', 'upgrade', '-ProjectRoot', $proj, '-ApplyMigration')
        Assert-In $apply.Code @(0, 3) "破坏性 upgrade -ApplyMigration 执行返回码异常：$($apply.Code)`n$($apply.Output)"
        $mAfter = Get-Content -LiteralPath $mPath -Raw -Encoding UTF8 | ConvertFrom-Json
        Assert-Equal $mAfter.kitVersion $Policy.kitVersion 'ApplyMigration 后 kit-manifest kitVersion 未更新到当前版本'
        Assert-True (Test-Path -LiteralPath (Join-Path $proj '.sdlc-backup') -PathType Container) 'ApplyMigration 覆盖前未生成 .sdlc-backup 备份目录'
        $bkRep = @(Get-ChildItem -LiteralPath (Join-Path $proj '.sdlc-backup') -Recurse -File -Filter 'doc-lint.ps1')
        Assert-True (@($bkRep | Where-Object { (Read-Utf8 $_.FullName).Contains($repTamperedMarker) }).Count -ge 1) '备份目录中未找到含篡改标记的原始 replace 文件副本'
        Assert-Equal (Get-FileSha $repFile) (Get-FileSha (Join-Path $KitAssets 'docs\00-governance\scripts\doc-lint.ps1')) 'upgrade 后 replace 文件未恢复为 kit 原版'
    }

    # ---------------- 4. CLI 自包含 bundle 契约 ----------------
    Run-Test 'CLI-01 version 与 sdlc-context 入口版本元数据与 contracts/meta.json 一致' {
        $proj = Initialize-KitSandbox 'cli-01'
        $gateBundle = Join-Path $proj 'docs\00-governance\scripts\sdlc-gate.cjs'
        $ctxBundle = Join-Path $proj 'docs\00-governance\scripts\sdlc-context.cjs'
        $v = Invoke-Node @($gateBundle, 'version', '--json', '--repo-root', $proj)
        Assert-Equal $v.Code 0 "version --json 失败：$($v.Output)"
        $vj = $v.Output | ConvertFrom-Json
        Assert-Equal $vj.packVersion $MetaJson.packVersion 'bundle packVersion 与 meta.json 不一致'
        Assert-Equal $vj.kitVersion $MetaJson.kitVersion 'bundle kitVersion 与 meta.json 不一致'
        Assert-Equal $vj.templateVersion $MetaJson.templateVersion 'bundle templateVersion 与 meta.json 不一致'

        $cv = Invoke-Node @($ctxBundle, '--version', '--json', '--repo-root', $proj)
        Assert-Equal $cv.Code 0 "sdlc-context --version --json 失败：$($cv.Output)"
        $cvj = $cv.Output | ConvertFrom-Json
        Assert-Equal $cvj.packVersion $MetaJson.packVersion 'sdlc-context packVersion 不一致'
        Assert-Equal $cvj.entry 'sdlc-context' 'sdlc-context entry 标识不一致'
    }

    Run-Test 'CLI-02 fail-closed 参数契约：未知参数与缺失必填参数返回 exit 2' {
        $proj = Initialize-KitSandbox 'cli-02'
        $b = Join-Path $proj 'docs\00-governance\scripts\sdlc-gate.cjs'
        Assert-Equal (Invoke-Node @($b, 'lint', '--totally-unknown-flag-xyz', '--repo-root', $proj)).Code 2 '未知参数应 exit 2'
        Assert-Equal (Invoke-Node @($b, 'review-pack', '--repo-root', $proj)).Code 2 'review-pack 缺 --file 应 exit 2'
        Assert-Equal (Invoke-Node @($b, 'approve', '--repo-root', $proj)).Code 2 'approve 缺参数应 exit 2'
        Assert-Equal (Invoke-Node @($b, 'review-submit', '--file', 'x.md', '--repo-root', $proj)).Code 2 'review-submit 缺 --report 应 exit 2'
    }

    Run-Test 'CLI-03 INSTALL-VERSION-LOCK：调用方包版本不一致 exit 2' {
        $proj = Initialize-KitSandbox 'cli-03'
        $b = Join-Path $proj 'docs\00-governance\scripts\sdlc-gate.cjs'
        $r = Invoke-Node @($b, 'lint', '--caller-pack-version', '1.9.0', '--json', '--repo-root', $proj)
        Assert-Equal $r.Code 2 "版本锁拦截应 exit 2：`n$($r.Output)"
        $rj = $r.Output | ConvertFrom-Json
        $ids = @($rj.findings | ForEach-Object { $_.rule_id })
        Assert-In 'INSTALL-VERSION-LOCK' $ids 'findings 中应包含 INSTALL-VERSION-LOCK'
    }

    Run-Test 'CLI-04 多规则人类可读文本模式不崩溃且输出真实规则编号' {
        $proj = Initialize-KitSandbox 'cli-04'
        $b = Join-Path $proj 'docs\00-governance\scripts\sdlc-gate.cjs'
        $badDir = Join-Path $proj 'docs\requirements'
        Write-Utf8NoBom (Join-Path $badDir 'bad-prd-01.md') "---`ncode: PRD-BAD-1`nstatus: effective`ntemplate_version: v1.0`n---`n# 坏文档`nTODO 占位`n正文含 UPDATE foo SET a = 1 和任何人可操作。`n"
        Write-Utf8NoBom (Join-Path $badDir 'bad-prd-02.md') "---`ncode: PRD-BAD-1`nstatus: draft`n---`n# 重复编号`n[待定] 占位文本。`n"
        $r = Invoke-Node @($b, 'lint', '--repo-root', $proj)
        Assert-In $r.Code @(1, 2) "多违规文档 lint 应返回非零违规/环境退出码：$($r.Code)"
        Assert-True ($r.Output -notmatch 'TypeError|RangeError|is not a function|Cannot read propert|at Object\.|node:internal') "人类可读文本模式发生运行时崩溃：`n$($r.Output)"
        Assert-True ($r.Output -match '[A-Z]+-[A-Z0-9-]{2,}') '人类可读文本输出未包含规则编号'
    }

    # ---------------- 5. 薄包装参数转发与退出码一致性 ----------------
    Run-Test 'WRAP-01 7 个薄包装 .ps1 与直接调用 sdlc-gate.cjs 退出码一致' {
        $proj = Initialize-KitSandbox 'wrap-01'
        $scriptsDir = Join-Path $proj 'docs\00-governance\scripts'
        $bundle = Join-Path $scriptsDir 'sdlc-gate.cjs'

        $cases = @(
            @{ W = 'doc-lint.ps1'; WArgs = @('-Root', $proj); DArgs = @('lint') },
            @{ W = 'doc-lint.ps1'; WArgs = @('-Root', $proj, '-Path', 'docs/00-governance/traceability-matrix.md'); DArgs = @('lint', '--path', 'docs/00-governance/traceability-matrix.md') },
            @{ W = 'doc-inventory.ps1'; WArgs = @('-Root', $proj); DArgs = @('inventory') },
            @{ W = 'check-traceability.ps1'; WArgs = @('-Root', $proj); DArgs = @('trace') },
            @{ W = 'check-req-layering.ps1'; WArgs = @('-Root', $proj); DArgs = @('lint', '--rules', 'REQ-LAYERING-AST', '--scan-explicit-any') },
            @{ W = 'docpack.ps1'; WArgs = @('-Root', $proj, '-Action', 'verify'); DArgs = @('docpack', 'verify') },
            @{ W = 'build-dependency-index.ps1'; WArgs = @('-Root', $proj); DArgs = @('dependency-index') },
            @{ W = 'sync-standards.ps1'; WArgs = @('-Root', $proj); DArgs = @('sync-standards') }
        )
        foreach ($c in $cases) {
            $rw = Invoke-PwshScript (Join-Path $scriptsDir $c.W) $c.WArgs
            $rd = Invoke-Node (@($bundle) + @($c.DArgs) + @('--repo-root', $proj))
            Assert-Equal $rw.Code $rd.Code "$($c.W) 转发退出码与直接调用 bundle 不一致：`nwrapper=$($rw.Output)`ndirect=$($rd.Output)"
        }
    }

    # ---------------- 6. M2 metrics 诚实性契约 ----------------
    Run-Test 'MET-01 非实测来源不支持 100x 宣称、基线冻结不覆盖、篡改基线 exit 3' {
        $proj = New-Sandbox 'met-01'
        New-Item -ItemType Directory -Path (Join-Path $proj '.sdlc') -Force | Out-Null
        $inputPath = Join-Path $proj 'metrics-input.json'
        $input = [ordered]@{
            dataSource = 'simulation'
            baseline = [ordered]@{
                dataSource = 'measured'
                escape = [ordered]@{ escapeCount = 100; frTotal = 1000; byStage = [ordered]@{ requirement = 50; implementation = 50 } }
            }
            escape = [ordered]@{ escapeCount = 0; frTotal = 50000; byStage = [ordered]@{} }
            golden = [ordered]@{ totalBySeverity = [ordered]@{ P0 = 10; P1 = 10; P2 = 10 }; recalledBySeverity = [ordered]@{ P0 = 10; P1 = 10; P2 = 10 }; falsePositiveCount = 0; negativeTotal = 50 }
            mutation = [ordered]@{ killed = 100; total = 100; p0Killed = 50; p0Total = 50 }
            review = [ordered]@{ byType = [ordered]@{} }
            context = [ordered]@{ samples = @(); docpackVerify = [ordered]@{ total = 10; firstPassOk = 10 } }
        }
        Write-Utf8NoBom $inputPath ($input | ConvertTo-Json -Depth 20)
        $b = $DistGate

        $r1 = Invoke-Node @($b, 'metrics', '--input', $inputPath, '--freeze-baseline', '--json', '--repo-root', $proj)
        Assert-Equal $r1.Code 0 "首次冻结基线失败：$($r1.Output)"
        $j1 = $r1.Output | ConvertFrom-Json
        Assert-Equal ($j1.baselineFrozen -eq $true) $true 'baselineFrozen 应为 true'
        Assert-Equal ($j1.claimed100xSupported -eq $true) $false 'simulation 来源不得支持 100x 宣称'

        $baseFile = Join-Path $proj '.sdlc\metrics-baseline.json'
        Assert-True (Test-Path -LiteralPath $baseFile -PathType Leaf) '基线文件未生成'
        $baseSha = Get-FileSha $baseFile
        $r2 = Invoke-Node @($b, 'metrics', '--input', $inputPath, '--freeze-baseline', '--json', '--repo-root', $proj)
        Assert-Equal $r2.Code 0 '二次冻结命令应正常返回 0'
        Assert-Equal (Get-FileSha $baseFile) $baseSha '重复 --freeze-baseline 覆盖了已冻结基线文件'

        $rawBase = Read-Utf8 $baseFile
        $tampered = $rawBase -replace '"escapeCount"\s*:\s*100', '"escapeCount": 1'
        Assert-True ($tampered -ne $rawBase) '基线 JSON 中未定位到 escapeCount 字段'
        Write-Utf8NoBom $baseFile $tampered
        $r3 = Invoke-Node @($b, 'metrics', '--input', $inputPath, '--json', '--repo-root', $proj)
        Assert-Equal $r3.Code 3 "篡改基线后 metrics 应返回 exit 3：`n$($r3.Output)"
    }

    # ---------------- 19. v2.1 黑盒：安装/迁移种子、角色/评审/迁移 fail-closed、双 runner 等价路径 ----------------
    Run-Test 'V21-PACK-01 kit 生成 governance-seeds（actors/runners/constitution）且 migrate 保留旧 owners' {
        $proj = Initialize-KitSandbox 'v21-pack-01'
        $seeds = Join-Path $proj 'docs\00-governance\governance-seeds'
        foreach ($f in @('actors.yaml.template', 'runners.yaml.template', 'constitution.yaml.template')) {
            Assert-True (Test-Path -LiteralPath (Join-Path $seeds $f) -PathType Leaf) "缺少 governance seed：$f"
        }
        $customOwner = "owners:`n  - id: legacy-human`n    name: Legacy Human`n"
        Write-Utf8NoBom (Join-Path $proj '.sdlc\owners.yaml') $customOwner
        $r = Invoke-Node @($DistGate, 'migrate', '--write', '--repo-root', $proj)
        Assert-Equal $r.Code 0 "migrate --write 失败：$($r.Output)"
        $owners = Read-Utf8 (Join-Path $proj '.sdlc\owners.yaml')
        Assert-True ($owners -match 'legacy-human') 'migrate 覆盖了已有 .sdlc/owners.yaml（旧 owners 迁移应保留）'
        Assert-True (Test-Path -LiteralPath (Join-Path $proj '.sdlc\roles.yaml') -PathType Leaf) 'migrate 未生成 .sdlc/roles.yaml'
    }

    Run-Test 'V21-PACK-02 v3 写迁移 fail-closed 零副作用 + runner capability 默认 prompt_only' {
        $proj = Initialize-KitSandbox 'v21-pack-02'
        $before = Get-TreeSnapshot $proj
        $r = Invoke-Node @($DistGate, 'migrate', '--to', 'v3', '--write', '--repo-root', $proj)
        Assert-True ($r.Code -ne 0) 'v3 --write 在 2.1.x 必须失败退出'
        Assert-TreeEqual $before (Get-TreeSnapshot $proj) 'v3 --write 被拒前已修改文件'
        $cap = Invoke-Node @($DistGate, 'runners', 'capability', '--json', '--repo-root', $proj)
        Assert-Equal $cap.Code 0 "runners capability 失败：$($cap.Output)"
        $cj = $cap.Output | ConvertFrom-Json
        Assert-True ($cj.mode -eq 'prompt_only' -or $cj.can_auto_dispatch -eq $false) '默认 runner 能力应为 prompt_only/不可自动派发'
    }

    Run-Test 'V21-PACK-03 工具无关 0→1 demo：角色隔离/自检→独立评审(prompt 与自动派发双路径)/converge 闭环' {
        $r = Invoke-Node @((Join-Path $PackRoot 'examples\0to1-demo\run-demo.mjs'))
        Assert-Equal $r.Code 0 "0to1 demo 失败：$($r.Output)"
        Assert-True ($r.Output -match '\[DEMO PASS\]') '0to1 demo 未输出 [DEMO PASS]'
    }

    Run-Test 'V21-PACK-04 v21.test 全量语义（隔离/旧 accept 失效/自动派发隔离校验/retry-limit/reflow）' {
        $r = Invoke-Node @('--test', '--test-concurrency=1', (Join-Path $PackRoot 'tools\gate\test\v21.test.mjs'))
        Assert-Equal $r.Code 0 "v21.test 失败：`n$($r.Output)"
    }

    Write-Output ""
    Write-Output "=== test-pack 汇总：共 $($script:Passed + $script:Failed) 项，通过 $($script:Passed)，失败 $($script:Failed) ==="
    if ($script:Failed -gt 0) {
        Write-Output "失败明细："
        foreach ($x in ($script:Results | Where-Object { $_.Status -eq 'FAIL' })) {
            Write-Output ("  - " + $x.Name + "：" + $x.Detail)
        }
    }
    $reportOut = Join-Path ([System.IO.Path]::GetTempPath()) 'sdlc-test-pack-last-report.json'
    $reportPayload = [ordered]@{
        packVersion = $MetaJson.packVersion
        passed = $script:Passed
        failed = $script:Failed
        total = $script:Passed + $script:Failed
        ok = ($script:Failed -eq 0)
        cases = $script:Results
    }
    Write-Utf8NoBom $reportOut ($reportPayload | ConvertTo-Json -Depth 10)
    if ($script:Failed -gt 0) { exit 1 }
    exit 0
}
finally {
    if (-not $KeepTemp) {
        if (Test-Path -LiteralPath $TempRoot) {
            Remove-Item -LiteralPath $TempRoot -Recurse -Force -ErrorAction SilentlyContinue
        }
    }
    else {
        Write-Output "保留沙箱目录：$TempRoot"
    }
}

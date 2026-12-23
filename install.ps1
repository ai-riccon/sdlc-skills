#requires -Version 7.0
<#
.SYNOPSIS
安装/升级 sdlc-skills 技能包（pack v2.0.0）到 Agent 的 skills 目录。

.DESCRIPTION
从本仓库 manifest.yaml 读取 16 个权威技能列表，校验每个 SKILL.md frontmatter version 与 packVersion 一致后复制。
- 默认 Target 为 ~/.agents/skills，可用 -Target 指定任意临时或项目级目录（测试安全，自定义 Target 绝不写全局 ~/.sdlc-skills）。
- 目标已存在且内容不一致时，不加 -Force 不覆盖该技能（列出跳过并 exit 1）。
- 加 -Force 时先把旧目录备份到 <Target>/.sdlc-backup/<时间戳>/<技能名>/，再覆盖安装。
- 安装完成后写入 <Target>/.sdlc-skills-install.json（记录 packVersion/kitVersion/templateVersion/安装时间/各技能哈希）。
- -Check 只读比对源与已安装目录逐文件 SHA-256 及版本锁，完全一致 exit 0，有缺失/漂移 exit 1。

.PARAMETER Target
目标 skills 目录。

.PARAMETER Force
允许覆盖不一致的已安装技能（自动备份）。

.PARAMETER Check
只读检查安装一致性，不修改任何文件。
#>
[CmdletBinding()]
param(
    [string]$Target = (Join-Path $HOME '.agents/skills'),
    [switch]$Force,
    [switch]$Check
)

$ErrorActionPreference = 'Stop'
$SourceRoot = (Resolve-Path -LiteralPath $PSScriptRoot).Path
$TargetResolved = $PSCmdlet.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Target)
$DefaultTarget = (Join-Path $HOME '.agents/skills')

function Write-Utf8Lf {
    param([string]$Path, [string]$Text)
    $norm = ($Text -replace [char]13, '').TrimEnd() + [char]10
    $parent = Split-Path -Parent $Path
    if (-not (Test-Path -LiteralPath $parent)) { New-Item -ItemType Directory -Path $parent -Force | Out-Null }
    [System.IO.File]::WriteAllText($Path, $norm, [System.Text.UTF8Encoding]::new($false))
}

function Get-Sha256Hex {
    param([byte[]]$Bytes)
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try { return (([System.BitConverter]::ToString($sha.ComputeHash($Bytes))) -replace '-', '').ToLowerInvariant() }
    finally { $sha.Dispose() }
}

function Get-TreeHashes {
    param([string]$Root)
    $h = @{}
    if (-not (Test-Path -LiteralPath $Root -PathType Container)) { return $h }
    $prefixLen = $Root.TrimEnd('\', '/').Length + 1
    foreach ($f in Get-ChildItem -LiteralPath $Root -Recurse -File -Force) {
        $rel = $f.FullName.Substring($prefixLen).Replace('\', '/')
        $h[$rel] = Get-Sha256Hex ([System.IO.File]::ReadAllBytes($f.FullName))
    }
    return $h
}

function Compare-Skill {
    param([string]$Src, [string]$Dst)
    if (-not (Test-Path -LiteralPath $Dst -PathType Container)) { return 'missing' }
    $a = Get-TreeHashes $Src
    $b = Get-TreeHashes $Dst
    if ($a.Count -ne $b.Count) { return 'different' }
    foreach ($k in $a.Keys) { if (-not $b.ContainsKey($k) -or $b[$k] -ne $a[$k]) { return 'different' } }
    return 'same'
}

# Read pack metadata from manifest.yaml (single source for skill list and pack version)
$manifestPath = Join-Path $SourceRoot 'manifest.yaml'
if (-not (Test-Path -LiteralPath $manifestPath)) { Write-Output "[FAIL] 缺少 manifest.yaml：$manifestPath"; exit 2 }
$manifestText = [System.IO.File]::ReadAllText($manifestPath)
$mVer = [regex]::Match($manifestText, '(?m)^version:\s*"?([^"\r\n]+)"?\s*$')
$packVersion = if ($mVer.Success) { $mVer.Groups[1].Value.Trim() } else { '' }
if (-not $packVersion) { Write-Output '[FAIL] manifest.yaml 缺少 version 字段'; exit 2 }

$mKit = [regex]::Match($manifestText, '(?m)^kitVersion:\s*"?([^"\r\n]+)"?\s*$')
$kitVersion = if ($mKit.Success) { $mKit.Groups[1].Value.Trim() } else { $packVersion }

$skillNames = @([regex]::Matches($manifestText, '(?m)^\s*-\s+(sdlc-[a-z0-9-]+|grilling|test-driven-development)\s*$') | ForEach-Object { $_.Groups[1].Value.Trim() })
$skillNames = @($skillNames | Select-Object -Unique)
if ($skillNames.Count -eq 0) { Write-Output '[FAIL] manifest.yaml 未解析到任何技能列表'; exit 2 }

# Verify version lock across all SKILL.md before touching target
$versionErrors = @()
$skills = @()
foreach ($name in $skillNames) {
    $dir = Join-Path $SourceRoot $name
    $skMd = Join-Path $dir 'SKILL.md'
    if (-not (Test-Path -LiteralPath $skMd -PathType Leaf)) { $versionErrors += "缺少技能 SKILL.md：$name"; continue }
    $txt = [System.IO.File]::ReadAllText($skMd)
    $fmMatch = [regex]::Match($txt, '(?s)^---\s*\n(.*?)\n---')
    $verMatch = if ($fmMatch.Success) { [regex]::Match($fmMatch.Groups[1].Value, '(?m)^version:\s*"?([^"\r\n]+)"?\s*$') } else { $null }
    $skillVer = if ($verMatch -and $verMatch.Success) { $verMatch.Groups[1].Value.Trim() } else { '' }
    if ($skillVer -ne $packVersion) { $versionErrors += "$name SKILL.md version='$skillVer' 与 manifest packVersion='$packVersion' 不一致（违反版本锁）" }
    $skills += [pscustomobject]@{ Name = $name; FullName = $dir }
}
if ($versionErrors.Count -gt 0) {
    Write-Output ("[FAIL] 技能包版本锁校验失败：" + [char]10 + ($versionErrors -join [char]10))
    exit 2
}

$recordPath = Join-Path $TargetResolved '.sdlc-skills-install.json'
$prevRecord = $null
if (Test-Path -LiteralPath $recordPath -PathType Leaf) {
    try { $prevRecord = Get-Content -LiteralPath $recordPath -Raw -Encoding UTF8 | ConvertFrom-Json -AsHashtable } catch {}
}

if ($Check) {
    $diff = 0
    $prevVer = if ($prevRecord) { [string]$prevRecord['packVersion'] } else { '(未记录)' }
    Write-Output "已安装记录 packVersion：$prevVer；本技能包 packVersion：$packVersion"
    if ($prevRecord -and $prevVer -ne $packVersion) { $diff++ }
    foreach ($s in $skills) {
        $dst = Join-Path $TargetResolved $s.Name
        $state = Compare-Skill -Src $s.FullName -Dst $dst
        switch ($state) {
            'same' { Write-Output "[OK] $($s.Name)：一致" }
            'missing' { Write-Output "[MISSING] $($s.Name)：未安装"; $diff++ }
            default { Write-Output "[DIFF] $($s.Name)：内容不一致（需 -Force 更新）"; $diff++ }
        }
    }
    Write-Output "目标目录：$TargetResolved；共 $($skills.Count) 个技能，差异 $diff 项"
    if ($diff -gt 0) { exit 1 }
    exit 0
}

if (-not (Test-Path -LiteralPath $TargetResolved -PathType Container)) { New-Item -ItemType Directory -Path $TargetResolved -Force | Out-Null }

$installed = 0; $same = 0; $skipped = @(); $backups = @()
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$skillHashes = [ordered]@{}
foreach ($s in $skills) {
    $dst = Join-Path $TargetResolved $s.Name
    $state = Compare-Skill -Src $s.FullName -Dst $dst
    if ($state -eq 'same') {
        Write-Output "[SKIP] $($s.Name)：已是最新"
        $same++
    } else {
        if ($state -eq 'different' -and -not $Force) {
            Write-Output "[SKIP] $($s.Name)：目标已存在且不一致，未覆盖（使用 -Force 更新，升级将自动备份）"
            $skipped += $s.Name
            continue
        }
        if ($state -eq 'different') {
            $backup = Join-Path $TargetResolved (Join-Path '.sdlc-backup' (Join-Path $stamp $s.Name))
            New-Item -ItemType Directory -Path (Split-Path -Parent $backup) -Force | Out-Null
            Copy-Item -LiteralPath $dst -Destination $backup -Recurse -Force
            Remove-Item -LiteralPath $dst -Recurse -Force
            $backups += $backup.Substring($TargetResolved.Length + 1)
            Write-Output "[BACKUP] $($s.Name)：旧版本已备份到 $backup"
        }
        Copy-Item -LiteralPath $s.FullName -Destination $dst -Recurse -Force
        Write-Output "[OK] $($s.Name)：已安装"
        $installed++
    }
    $skillHashes[$s.Name] = (Get-TreeHashes $s.FullName) | ConvertTo-Json -Compress -Depth 5 | ForEach-Object { (Get-Sha256Hex ([System.Text.Encoding]::UTF8.GetBytes($_))) }
}

# Record install manifest only when no skill was skipped due to conflict
if ($skipped.Count -eq 0) {
    $rec = [ordered]@{
        packVersion = $packVersion
        kitVersion = $kitVersion
        previousPackVersion = if ($prevRecord) { $prevRecord['packVersion'] } else { $null }
        installedAt = (Get-Date).ToString('yyyy-MM-ddTHH:mm:ssK')
        target = $TargetResolved
        skills = $skillHashes
    }
    Write-Utf8Lf -Path $recordPath -Text ($rec | ConvertTo-Json -Depth 8)

    # Update global current.json pointer ONLY for the default user-level install target
    if (($TargetResolved.TrimEnd('\', '/')) -eq ($DefaultTarget.TrimEnd('\', '/'))) {
        $globalDir = Join-Path $HOME '.sdlc-skills'
        New-Item -ItemType Directory -Path $globalDir -Force | Out-Null
        $cur = [ordered]@{
            packVersion = $packVersion
            kitVersion = $kitVersion
            packPath = $SourceRoot
            kitPath = Join-Path $SourceRoot 'sdlc-install\assets\kit'
            skillsPath = $TargetResolved
            updatedAt = (Get-Date).ToString('yyyy-MM-ddTHH:mm:ssK')
        }
        Write-Utf8Lf -Path (Join-Path $globalDir 'current.json') -Text ($cur | ConvertTo-Json -Depth 5)
    }
}

Write-Output "目标目录：$TargetResolved；新装/更新 $installed 个，已是最新 $same 个，跳过 $($skipped.Count) 个"
if ($skipped.Count -gt 0) { exit 1 }
exit 0

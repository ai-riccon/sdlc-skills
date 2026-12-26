#requires -Version 7.0
<#
.SYNOPSIS
  把 sdlc-skills 中的 16 个技能安装到本机 Agent 技能目录（默认 ~/.agents/skills）。

.DESCRIPTION
  - 普通安装：缺失技能直接安装；已存在且内容不一致的技能在未加 -Force 时跳过并报告差异（exit 1）。
  - -Force：覆盖前把旧技能目录备份到 <Target>/.sdlc-backup/<时间戳>/<技能名>，再覆盖。
  - -Check：严格只读比对，不写任何文件；存在差异或缺失时 exit 1，完全一致 exit 0。
  - 安装成功后写入 <Target>/.sdlc-skills-install.json：
    packVersion / kitVersion / templateVersion / installedAt / skills 哈希 / sourceCommit / sourceBranch / sourceDirty
    （非 git 仓库时 source* 为 null）。
  - 版本来源：manifest.yaml 解析技能列表；templateVersion 从 contracts/meta.json 读取（回退 kit-policy.json）。
#>
param(
    [string]$Target = (Join-Path $HOME '.agents/skills'),
    [switch]$Check,
    [switch]$Force
)

$ErrorActionPreference = 'Stop'
try {
    [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
    $OutputEncoding = [System.Text.UTF8Encoding]::new($false)
} catch {}

$PackRoot = (Get-Item -LiteralPath $PSScriptRoot).FullName
$manifestPath = Join-Path $PackRoot 'manifest.yaml'

if (-not (Test-Path -LiteralPath $manifestPath -PathType Leaf)) {
    Write-Output "[FAIL] manifest.yaml 不存在: $manifestPath"
    exit 2
}

$lines = Get-Content -LiteralPath $manifestPath -Encoding UTF8
$inSkills = $false
$skills = New-Object System.Collections.Generic.List[string]
foreach ($line in $lines) {
    if ($line -match '^\s*skills\s*:\s*$') { $inSkills = $true; continue }
    if ($inSkills) {
        if ($line -match '^\s*-\s+(sdlc-[a-z0-9-]+)\s*$') {
            $skills.Add($Matches[1])
        }
        elseif ($line -match '^\s*\S' -and $line -notmatch '^\s*#') {
            $inSkills = $false
        }
    }
}

$packVersion = 'unknown'
$kitVersion = 'unknown'
$templateVersion = 'unknown'
foreach ($l in $lines) {
    if ($l -match '^\s*version:\s*["'']?([^"''\s#]+)') { $packVersion = $Matches[1] }
    if ($l -match '^\s*kitVersion:\s*["'']?([^"''\s#]+)') { $kitVersion = $Matches[1] }
}

$metaPath = Join-Path $PackRoot 'contracts/meta.json'
$policyPath = Join-Path $PackRoot 'sdlc-install/assets/kit-policy.json'
foreach ($srcJson in @($metaPath, $policyPath)) {
    if (-not (Test-Path -LiteralPath $srcJson -PathType Leaf)) { continue }
    try {
        $obj = Get-Content -LiteralPath $srcJson -Raw -Encoding UTF8 | ConvertFrom-Json
        if ($obj.PSObject.Properties['packVersion'] -and $obj.packVersion) { $packVersion = [string]$obj.packVersion }
        if ($obj.PSObject.Properties['kitVersion'] -and $obj.kitVersion) { $kitVersion = [string]$obj.kitVersion }
        if ($obj.PSObject.Properties['templateVersion'] -and $obj.templateVersion) { $templateVersion = [string]$obj.templateVersion; break }
    } catch {}
}

if ($skills.Count -eq 0) {
    Write-Output '[FAIL] manifest.yaml 中未解析到 skills 列表'
    exit 2
}
foreach ($s in $skills) {
    if ($s -notmatch '^sdlc-[a-z0-9-]+$') {
        Write-Output "[FAIL] 技能名不符合 sdlc- 前缀契约: $s"
        exit 2
    }
}

function Get-TreeHashes([string]$dir) {
    $h = @{}
    if (-not (Test-Path -LiteralPath $dir)) { return $h }
    $root = (Get-Item -LiteralPath $dir).FullName
    Get-ChildItem -LiteralPath $root -Recurse -File -Force | ForEach-Object {
        $rel = [System.IO.Path]::GetRelativePath($root, $_.FullName).Replace('\', '/')
        $sha = [System.Security.Cryptography.SHA256]::Create()
        try {
            $h[$rel] = ([System.BitConverter]::ToString($sha.ComputeHash([System.IO.File]::ReadAllBytes($_.FullName))) -replace '-', '').ToLowerInvariant()
        } finally { $sha.Dispose() }
    }
    return $h
}

function Get-StringSha256([string]$text) {
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try {
        return ([System.BitConverter]::ToString($sha.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($text))) -replace '-', '').ToLowerInvariant()
    } finally { $sha.Dispose() }
}

# 确定性目录摘要：按相对路径排序后逐行拼接 path=sha256
function Get-TreeDigest([string]$dir) {
    $h = Get-TreeHashes $dir
    if ($h.Count -eq 0) { return (Get-StringSha256 '') }
    $entries = @($h.GetEnumerator() | Sort-Object Name | ForEach-Object { "$($_.Name)=$($_.Value)" })
    return (Get-StringSha256 ($entries -join "`n"))
}

function Get-GitSourceInfo {
    $info = @{ commit = $null; branch = $null; dirty = $null }
    try {
        $commit = (& git -C $PackRoot rev-parse HEAD 2>$null | Out-String).Trim()
        if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($commit)) { return $info }
        $branch = (& git -C $PackRoot rev-parse --abbrev-ref HEAD 2>$null | Out-String).Trim()
        if ($LASTEXITCODE -ne 0) { $branch = $null }
        $status = (& git -C $PackRoot status --porcelain 2>$null | Out-String)
        if ($LASTEXITCODE -ne 0) { return $info }
        $info.commit = $commit
        $info.branch = if ([string]::IsNullOrWhiteSpace($branch)) { $null } else { $branch }
        $info.dirty = -not [string]::IsNullOrWhiteSpace($status)
    } catch {}
    return $info
}

$TargetResolved = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Target)

if ($Check) {
    $targetExists = Test-Path -LiteralPath $TargetResolved -PathType Container
    if ($targetExists) { $TargetResolved = (Get-Item -LiteralPath $TargetResolved).FullName }
    $diffSkills = New-Object System.Collections.Generic.List[string]
    foreach ($s in $skills) {
        $srcSkill = Join-Path $PackRoot $s
        if (-not (Test-Path -LiteralPath $srcSkill -PathType Container)) {
            Write-Output "[FAIL] manifest 中的技能目录不存在: $srcSkill"
            exit 2
        }
        $dstSkill = Join-Path $TargetResolved $s
        if (-not $targetExists -or -not (Test-Path -LiteralPath $dstSkill -PathType Container)) {
            Write-Output "  [DIFF] ${s}: 目标技能目录缺失"
            $diffSkills.Add($s)
            continue
        }
        $srcHashes = Get-TreeHashes $srcSkill
        $dstHashes = Get-TreeHashes $dstSkill
        $allRel = @($srcHashes.Keys + $dstHashes.Keys | Sort-Object -Unique)
        $diffs = New-Object System.Collections.Generic.List[string]
        foreach ($rel in $allRel) {
            $inSrc = $srcHashes.ContainsKey($rel)
            $inDst = $dstHashes.ContainsKey($rel)
            if (-not $inDst) { $diffs.Add("新增 $rel") }
            elseif (-not $inSrc) { $diffs.Add("多余 $rel") }
            elseif ($srcHashes[$rel] -ne $dstHashes[$rel]) { $diffs.Add("变更 $rel") }
        }
        if ($diffs.Count -eq 0) {
            Write-Output "  [OK] $s（已一致）"
        } else {
            Write-Output ("  [DIFF] ${s}: " + ($diffs -join '; '))
            $diffSkills.Add($s)
        }
    }
    if ($diffSkills.Count -gt 0) {
        Write-Output "[CHECK] 未通过：$($diffSkills.Count) 个技能存在差异或缺失（共 $($skills.Count) 个）。"
        exit 1
    }
    Write-Output "[CHECK] 通过：$($skills.Count) 个 sdlc- 技能与源完全一致。"
    exit 0
}

New-Item -ItemType Directory -Force -Path $TargetResolved | Out-Null
$TargetResolved = (Get-Item -LiteralPath $TargetResolved).FullName
$stamp = Get-Date -Format 'yyyyMMddHHmmss'

$skipped = New-Object System.Collections.Generic.List[string]
$installed = New-Object System.Collections.Generic.List[string]
$overwritten = New-Object System.Collections.Generic.List[string]
$unchanged = New-Object System.Collections.Generic.List[string]
$skillDigests = @{}

foreach ($s in $skills) {
    $srcSkill = Join-Path $PackRoot $s
    $dstSkill = Join-Path $TargetResolved $s
    if (-not (Test-Path -LiteralPath $srcSkill -PathType Container)) {
        Write-Output "[FAIL] manifest 中的技能目录不存在: $srcSkill"
        exit 2
    }
    $srcHashes = Get-TreeHashes $srcSkill
    $dstHashes = Get-TreeHashes $dstSkill
    $skillDigests[$s] = Get-TreeDigest $srcSkill

    $allRel = @($srcHashes.Keys + $dstHashes.Keys | Sort-Object -Unique)
    $diffs = New-Object System.Collections.Generic.List[string]
    foreach ($rel in $allRel) {
        $inSrc = $srcHashes.ContainsKey($rel)
        $inDst = $dstHashes.ContainsKey($rel)
        if (-not $inDst) { $diffs.Add("新增 $rel") }
        elseif (-not $inSrc) { $diffs.Add("多余 $rel") }
        elseif ($srcHashes[$rel] -ne $dstHashes[$rel]) { $diffs.Add("变更 $rel") }
    }

    if ($dstHashes.Count -eq 0) {
        New-Item -ItemType Directory -Force -Path $dstSkill | Out-Null
        Copy-Item -Path (Join-Path $srcSkill '*') -Destination $dstSkill -Recurse -Force
        $installed.Add($s)
        Write-Output "  [INSTALL] $s"
        continue
    }
    if ($diffs.Count -eq 0) {
        $unchanged.Add($s)
        Write-Output "  [OK] $s（已一致）"
        continue
    }
    if (-not $Force) {
        Write-Output ("  [SKIP] $s 存在差异（$($diffs.Count) 项），未加 -Force 不覆盖")
        $skipped.Add($s)
        continue
    }
    $backupDir = Join-Path $TargetResolved (".sdlc-backup/$stamp/$s" -replace '/', [System.IO.Path]::DirectorySeparatorChar)
    New-Item -ItemType Directory -Force -Path $backupDir | Out-Null
    Copy-Item -Path (Join-Path $dstSkill '*') -Destination $backupDir -Recurse -Force
    Get-ChildItem -LiteralPath $dstSkill -Force | ForEach-Object { Remove-Item -LiteralPath $_.FullName -Recurse -Force }
    Copy-Item -Path (Join-Path $srcSkill '*') -Destination $dstSkill -Recurse -Force
    $overwritten.Add($s)
    Write-Output "  [OVERWRITE->BACKUP] $s -> .sdlc-backup/$stamp/$s"
}

if ($skipped.Count -gt 0) {
    Write-Output "[INSTALL] 未完成：新装 $($installed.Count)，覆盖 $($overwritten.Count)，一致 $($unchanged.Count)，跳过冲突 $($skipped.Count)（如需覆盖请先备份并加 -Force）。"
    exit 1
}

$gitInfo = Get-GitSourceInfo
$recordPath = Join-Path $TargetResolved '.sdlc-skills-install.json'
$record = [ordered]@{
    packVersion = $packVersion
    kitVersion = $kitVersion
    templateVersion = $templateVersion
    installedAt = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
    sourceCommit = $gitInfo.commit
    sourceBranch = $gitInfo.branch
    sourceDirty = $gitInfo.dirty
    skills = $skillDigests
}
$recordJson = ($record | ConvertTo-Json -Depth 6) -replace [char]13, ''
[System.IO.File]::WriteAllText($recordPath, $recordJson + [char]10, [System.Text.UTF8Encoding]::new($false))

Write-Output "[OK] 安装完成：新装 $($installed.Count)，覆盖 $($overwritten.Count)，一致 $($unchanged.Count)；共 $($skills.Count) 个技能 -> $TargetResolved"
Write-Output "[INFO] 安装记录：$recordPath（pack $packVersion / kit $kitVersion / 模板 $templateVersion）"
exit 0

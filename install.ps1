#requires -Version 7.0
<#
.SYNOPSIS
  把 sdlc-skills 中的 16 个技能（全部 sdlc- 前缀）安装到本机 Agent 技能目录（默认 ~/.agents/skills）。
.DESCRIPTION
  - 普通安装：若目标技能目录已存在同名内容且与本包不一致，跳过且不覆盖（报告差异清单，exit 1）。
    使用 -Force 时覆盖前先备份到 <Target>/.sdlc-backup/<时间戳>/<技能名>（包括“安装后被本地改过”的情况）。
  - 旧版遗留技能退休（不依赖 -Force）：本包早期版本可能曾安装无前缀目录 grilling/ 与 test-driven-development/。
    仅当安装记录 .sdlc-skills-install.json 中的哈希与磁盘当前内容完全一致（证明是本包旧版安装且未被改动）时，
    才把该旧目录移入 <Target>/.sdlc-backup/<时间戳>/retired/ 完成退休，避免与第三方同名技能并存造成歧义。
    未在安装记录中登记或内容哈希不一致的 grilling/、test-driven-development/ 目录一律视为第三方或本地自定义技能，
    绝不覆盖、绝不移动、绝不删除（即使加 -Force），并在输出中以 [INFO] 说明。
  - -Check 模式：严格只读比对，不写任何文件；存在内容差异、缺失、多余文件或本包旧版未退休目录时 exit 1。
  - 安装完成后写入 <Target>/.sdlc-skills-install.json（记录 packVersion/kitVersion/templateVersion/安装时间/各技能哈希）。
  - 本脚本不含 ConvertFrom-Yaml 依赖，直接从 manifest.yaml 解析 skills 列表，离线可执行。
#>
param(
    [string]$Target = (Join-Path $HOME '.agents/skills'),
    [switch]$Check,
    [switch]$Force
)

$ErrorActionPreference = 'Stop'
$PackRoot = (Get-Item -LiteralPath $PSScriptRoot).FullName
$manifestPath = Join-Path $PackRoot 'manifest.yaml'

if (-not (Test-Path -LiteralPath $manifestPath -PathType Leaf)) {
    Write-Error "manifest.yaml 不存在: $manifestPath"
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
    if ($l -match '^\s*templateVersion:\s*["'']?([^"''\s#]+)') { $templateVersion = $Matches[1] }
}

if ($skills.Count -eq 0) {
    Write-Error 'manifest.yaml 中未解析到 skills 列表'
    exit 2
}

# 防呆：任何不在 manifest 或未带 sdlc- 前缀的源目录都拒绝安装
foreach ($s in $skills) {
    if ($s -notmatch '^sdlc-[a-z0-9-]+$') {
        Write-Error "技能名不符合 sdlc- 前缀契约: $s"
        exit 2
    }
}

function Get-TreeHashes([string]$dir) {
    $h = @{}
    if (-not (Test-Path -LiteralPath $dir)) { return $h }
    $root = (Get-Item -LiteralPath $dir).FullName
    Get-ChildItem -LiteralPath $root -Recurse -File -Force | ForEach-Object {
        $rel = [System.IO.Path]::GetRelativePath($root, $_.FullName).Replace('\', '/')
        $h[$rel] = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
    }
    return $h
}

function Get-StringSha256([string]$text) {
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($text)
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try {
        return ([BitConverter]::ToString($sha.ComputeHash($bytes))).Replace('-', '').ToLowerInvariant()
    } finally {
        $sha.Dispose()
    }
}

# 旧版记录使用的树哈希（ConvertTo-Json -Compress），用于兼容校验早期安装记录
function Get-LegacyTreeJsonHash([string]$dir) {
    $h = Get-TreeHashes $dir
    $json = $h | ConvertTo-Json -Compress -Depth 5
    return (Get-StringSha256 $json)
}

# 确定性目录摘要：按相对路径排序后逐行拼接 path=sha256，不受 hashtable 枚举顺序影响
function Get-TreeDigest([string]$dir) {
    $h = Get-TreeHashes $dir
    if ($h.Count -eq 0) { return (Get-StringSha256 '') }
    $entries = @($h.GetEnumerator() | Sort-Object Name | ForEach-Object { "$($_.Name)=$($_.Value)" })
    return (Get-StringSha256 ($entries -join "`n"))
}

function Test-OwnLegacyTree([string]$dir, [string]$name, $prevRecord) {
    if (-not $prevRecord) { return $false }
    $curDigest = Get-TreeDigest $dir
    if ($prevRecord.PSObject.Properties['skillTreeDigests'] -and $prevRecord.skillTreeDigests -and $prevRecord.skillTreeDigests.PSObject.Properties[$name]) {
        if ([string]$prevRecord.skillTreeDigests.$name -eq $curDigest) { return $true }
    }
    if ($prevRecord.PSObject.Properties['skills'] -and $prevRecord.skills -and $prevRecord.skills.PSObject.Properties[$name]) {
        $curLegacyHash = Get-LegacyTreeJsonHash $dir
        if ([string]$prevRecord.skills.$name -eq $curLegacyHash) { return $true }
    }
    return $false
}

$TargetResolved = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Target)
New-Item -ItemType Directory -Force -Path $TargetResolved | Out-Null
$TargetResolved = (Get-Item -LiteralPath $TargetResolved).FullName
$stamp = Get-Date -Format 'yyyyMMddHHmmss'

$recordPath = Join-Path $TargetResolved '.sdlc-skills-install.json'
$prevRecord = $null
if (Test-Path -LiteralPath $recordPath -PathType Leaf) {
    try { $prevRecord = Get-Content -LiteralPath $recordPath -Raw -Encoding UTF8 | ConvertFrom-Json } catch { $prevRecord = $null }
}

$skipped = New-Object System.Collections.Generic.List[string]
$installed = New-Object System.Collections.Generic.List[string]
$skillHashes = @{}
$skillTreeDigests = @{}
$retiredLegacy = New-Object System.Collections.Generic.List[string]
$ownLegacyLeftovers = New-Object System.Collections.Generic.List[string]

foreach ($s in $skills) {
    $srcSkill = Join-Path $PackRoot $s
    $dstSkill = Join-Path $TargetResolved $s
    if (-not (Test-Path -LiteralPath $srcSkill -PathType Container)) {
        Write-Error "manifest 中的技能目录不存在: $srcSkill"
        exit 2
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

    $skillHashes[$s] = ($srcHashes | ConvertTo-Json -Compress -Depth 5 | ForEach-Object { Get-StringSha256 $_ })
    $skillTreeDigests[$s] = Get-TreeDigest $srcSkill

    if ($dstHashes.Count -eq 0) {
        if ($Check) {
            Write-Host ("  [DIFF] {0}: 目标技能目录缺失或为空（缺失 {1} 个源文件）" -f $s, $srcHashes.Count) -ForegroundColor Yellow
            $skipped.Add($s)
            continue
        }
        New-Item -ItemType Directory -Force -Path $dstSkill | Out-Null
        Copy-Item -Path (Join-Path $srcSkill '*') -Destination $dstSkill -Recurse -Force
        $installed.Add($s)
        Write-Host ("  [INSTALL] {0}" -f $s)
        continue
    }

    if ($diffs.Count -eq 0) {
        Write-Host ("  [OK] {0}（已一致）" -f $s)
        continue
    }

    if ($Check) {
        Write-Host ("  [DIFF] {0}: {1}" -f $s, ($diffs -join '; ')) -ForegroundColor Yellow
        $skipped.Add($s)
        continue
    }

    if (-not $Force) {
        Write-Host ("  [SKIP] {0} 存在差异（{1} 项），未加 -Force 不覆盖" -f $s, $diffs.Count) -ForegroundColor Yellow
        $skipped.Add($s)
        continue
    }

    $backupRoot = Join-Path $TargetResolved ".sdlc-backup/$stamp"
    $backupDir = Join-Path $backupRoot $s
    if (Test-Path -LiteralPath $backupDir) { $backupDir = Join-Path $backupRoot ("{0}-{1}" -f $s, (Get-Date -Format 'fff')) }
    New-Item -ItemType Directory -Force -Path $backupDir | Out-Null
    Copy-Item -Path (Join-Path $dstSkill '*') -Destination $backupDir -Recurse -Force

    if (Test-Path -LiteralPath $dstSkill) {
        Get-ChildItem -LiteralPath $dstSkill -Force | ForEach-Object {
            Remove-Item -LiteralPath $_.FullName -Recurse -Force
        }
    }
    Copy-Item -Path (Join-Path $srcSkill '*') -Destination $dstSkill -Recurse -Force
    Write-Host ("  [OVERWRITE->BACKUP] {0} -> .sdlc-backup/{1}/{0}" -f $s, $stamp)
    $installed.Add($s)
}

# 旧版未加前缀目录退休与第三方同名目录保护（不受 -Force 影响，绝不误伤非本包内容）
foreach ($legacyName in @('grilling', 'test-driven-development')) {
    if ($skills -contains $legacyName) { continue }
    $legacyPath = Join-Path $TargetResolved $legacyName
    if (-not (Test-Path -LiteralPath $legacyPath -PathType Container)) { continue }

    if (Test-OwnLegacyTree $legacyPath $legacyName $prevRecord) {
        if ($Check) {
            Write-Host ("  [LEGACY] 检测到本包旧版未退休目录 {0}（将计入漂移；运行不带 -Check 的安装可自动移入 .sdlc-backup）" -f $legacyName) -ForegroundColor Yellow
            $ownLegacyLeftovers.Add($legacyName)
            continue
        }
        $retireDir = Join-Path $TargetResolved ".sdlc-backup/$stamp/retired"
        New-Item -ItemType Directory -Force -Path $retireDir | Out-Null
        $dstRetired = Join-Path $retireDir $legacyName
        if (Test-Path -LiteralPath $dstRetired) { $dstRetired = Join-Path $retireDir ("{0}-{1}" -f $legacyName, (Get-Date -Format 'fff')) }
        Move-Item -LiteralPath $legacyPath -Destination $dstRetired
        $retiredLegacy.Add($legacyName)
        $relBackup = [System.IO.Path]::GetRelativePath($TargetResolved, $dstRetired).Replace('\', '/')
        Write-Host ("  [RETIRED->BACKUP] {0} -> {1}" -f $legacyName, $relBackup) -ForegroundColor Cyan
    }
    else {
        Write-Host ("  [INFO] 目录 {0} 不是本包未改动的旧版安装（可能为第三方同名技能或已被本地修改），已原样保留、未做任何改动。" -f $legacyName) -ForegroundColor DarkYellow
    }
}

if ($Check) {
    if ($skipped.Count -gt 0 -or $ownLegacyLeftovers.Count -gt 0) {
        Write-Host ("检查未通过：{0} 个技能存在差异，{1} 个本包旧版目录待退休。" -f $skipped.Count, $ownLegacyLeftovers.Count) -ForegroundColor Red
        exit 1
    }
    Write-Host ("检查通过：{0} 个 sdlc- 技能目录与源完全一致。" -f $skills.Count) -ForegroundColor Green
    exit 0
}

if ($skipped.Count -eq 0) {
    $record = [ordered]@{
        packVersion = $packVersion
        kitVersion = $kitVersion
        templateVersion = $templateVersion
        installedAt = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
        skills = $skillHashes
        skillTreeDigests = $skillTreeDigests
        retiredLegacySkills = @($retiredLegacy)
    }
    $record | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $recordPath -Encoding UTF8
}

if ($skipped.Count -gt 0) {
    Write-Host ("安装结束：新装/覆盖 {0} 个，跳过冲突 {1} 个（如需覆盖请先备份并加 -Force）。" -f $installed.Count, $skipped.Count) -ForegroundColor Yellow
    exit 1
}

Write-Host ("安装完成：{0} 个技能已同步到 {1}，记录见 {2}" -f $skills.Count, $TargetResolved, $recordPath) -ForegroundColor Green
exit 0

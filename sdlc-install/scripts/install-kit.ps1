#requires -Version 7.0
<#
.SYNOPSIS
项目文档 kit 的初始化、检查与升级（由 sdlc-install 技能调用）。

.DESCRIPTION
以本技能 assets/kit 为 kit 快照，按 assets/kit-policy.json 的三类策略维护目标项目：

  replace  模板、脚本、规范库：kit 升级时整体覆盖（覆盖前备份到 .sdlc-backup/<时间>/）
  seed     治理种子文件：仅当本地未改过（当前哈希 = 上次安装记录）才自动更新，改过则保留并列冲突
  living   活文档（追溯矩阵、设计决策记录）：只初始化，永不覆盖

在 docs/00-governance/kit-manifest.json 记录 kit 版本与每个文件的 kit 哈希。

.PARAMETER Action
init | upgrade | check

.PARAMETER ProjectRoot
目标项目根目录，默认当前目录。

.PARAMETER BackupConflicts
仅 init 使用：初始化时若存在内容不同的同名文件，先备份到 .sdlc-backup/<时间>/ 再写入。
不加此开关时遇到冲突直接停止（退出码 2）。

.EXAMPLE
pwsh sdlc-install\scripts\install-kit.ps1 -Action check -ProjectRoot .
pwsh sdlc-install\scripts\install-kit.ps1 -Action init -ProjectRoot .
pwsh sdlc-install\scripts\install-kit.ps1 -Action upgrade -ProjectRoot .
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory, Position = 0)]
    [ValidateSet('init', 'upgrade', 'check')]
    [string]$Action,

    [string]$ProjectRoot = (Get-Location).Path,
    [switch]$BackupConflicts
)

$ErrorActionPreference = 'Stop'

$SkillRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$AssetsRoot = Join-Path $SkillRoot 'assets'
$KitRoot = Join-Path $AssetsRoot 'kit'
$PolicyPath = Join-Path $AssetsRoot 'kit-policy.json'
$ManifestRel = 'docs/00-governance/kit-manifest.json'

if (-not (Test-Path -LiteralPath $KitRoot -PathType Container)) { Write-Host "[FAIL] 缺少 kit 快照：$KitRoot"; exit 2 }
if (-not (Test-Path -LiteralPath $PolicyPath -PathType Leaf)) { Write-Host "[FAIL] 缺少 kit-policy.json：$PolicyPath"; exit 2 }
if (-not (Test-Path -LiteralPath $ProjectRoot -PathType Container)) { Write-Host "[FAIL] 项目根目录不存在：$ProjectRoot"; exit 2 }

$ProjectRoot = (Resolve-Path -LiteralPath $ProjectRoot).Path
$policy = Get-Content -LiteralPath $PolicyPath -Raw -Encoding UTF8 | ConvertFrom-Json -AsHashtable
$manifestPath = Join-Path $ProjectRoot ($ManifestRel -replace '/', [System.IO.Path]::DirectorySeparatorChar)

function Get-Sha256 {
    param([string]$Path)
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try {
        $bytes = [System.IO.File]::ReadAllBytes($Path)
        return (([System.BitConverter]::ToString($sha.ComputeHash($bytes)) -replace '-', '').ToLowerInvariant())
    }
    finally { $sha.Dispose() }
}

function Get-KitFiles {
    $prefixLen = $KitRoot.TrimEnd('\', '/').Length + 1
    $list = Get-ChildItem -LiteralPath $KitRoot -Recurse -File -Force | ForEach-Object {
        $_.FullName.Substring($prefixLen) -replace '\\', '/'
    } | Sort-Object
    return @($list)
}

function Get-FilePolicy {
    param([string]$Rel)
    foreach ($p in @($policy['replacePrefixes'])) {
        if ($Rel.StartsWith($p, [System.StringComparison]::OrdinalIgnoreCase)) { return 'replace' }
    }
    if (@($policy['livingFiles']) -contains $Rel) { return 'living' }
    return 'seed'
}

function Get-TargetPath {
    param([string]$Rel)
    return (Join-Path $ProjectRoot ($Rel -replace '/', [System.IO.Path]::DirectorySeparatorChar))
}

function Copy-KitFile {
    param([string]$Rel)
    $src = Join-Path $KitRoot ($Rel -replace '/', [System.IO.Path]::DirectorySeparatorChar)
    $dst = Get-TargetPath $Rel
    $parent = Split-Path -Parent $dst
    if (-not (Test-Path -LiteralPath $parent)) { New-Item -ItemType Directory -Path $parent -Force | Out-Null }
    Copy-Item -LiteralPath $src -Destination $dst -Force
}

$script:BackupDir = $null
function Backup-TargetFile {
    param([string]$Rel)
    $src = Get-TargetPath $Rel
    if (-not (Test-Path -LiteralPath $src -PathType Leaf)) { return }
    if (-not $script:BackupDir) {
        $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
        $script:BackupDir = Join-Path $ProjectRoot (Join-Path '.sdlc-backup' $stamp)
    }
    $dst = Join-Path $script:BackupDir ($Rel -replace '/', [System.IO.Path]::DirectorySeparatorChar)
    $parent = Split-Path -Parent $dst
    if (-not (Test-Path -LiteralPath $parent)) { New-Item -ItemType Directory -Path $parent -Force | Out-Null }
    Copy-Item -LiteralPath $src -Destination $dst -Force
}

function Read-Manifest {
    if (-not (Test-Path -LiteralPath $manifestPath -PathType Leaf)) { return $null }
    return (Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json -AsHashtable)
}

function Write-Manifest {
    param([hashtable]$Manifest)
    $parent = Split-Path -Parent $manifestPath
    if (-not (Test-Path -LiteralPath $parent)) { New-Item -ItemType Directory -Path $parent -Force | Out-Null }
    $json = $Manifest | ConvertTo-Json -Depth 8
    [System.IO.File]::WriteAllText($manifestPath, $json + "`n", [System.Text.UTF8Encoding]::new($false))
}

function New-Manifest {
    param([hashtable]$Old)
    $files = [ordered]@{}
    foreach ($rel in (Get-KitFiles)) {
        $src = Join-Path $KitRoot ($rel -replace '/', [System.IO.Path]::DirectorySeparatorChar)
        $files[$rel] = [ordered]@{
            policy    = (Get-FilePolicy $rel)
            kitSha256 = (Get-Sha256 $src)
        }
    }
    $now = (Get-Date).ToString('yyyy-MM-ddTHH:mm:ssK')
    $m = [ordered]@{
        kitVersion    = [string]$policy['kitVersion']
        packVersion   = [string]$policy['packVersion']
        installedAt   = if ($Old -and $Old['installedAt']) { $Old['installedAt'] } else { $now }
        updatedAt     = $now
        replacePrefixes = @($policy['replacePrefixes'])
        livingFiles     = @($policy['livingFiles'])
        files         = $files
    }
    return $m
}

function Show-BackupNote {
    if ($script:BackupDir) { Write-Output "[INFO] 覆盖前备份已保存：$($script:BackupDir.Substring($ProjectRoot.Length + 1))" }
}

# ---------------- init ----------------
if ($Action -eq 'init') {
    if ($null -ne (Read-Manifest)) {
        Write-Host "[FAIL] 项目已初始化（存在 $ManifestRel），请改用 -Action check 或 -Action upgrade。"
        exit 2
    }

    $kitFiles = Get-KitFiles
    $conflicts = @()
    foreach ($rel in $kitFiles) {
        $dst = Get-TargetPath $rel
        if (Test-Path -LiteralPath $dst -PathType Leaf) {
            $src = Join-Path $KitRoot ($rel -replace '/', [System.IO.Path]::DirectorySeparatorChar)
            if ((Get-Sha256 $dst) -ne (Get-Sha256 $src)) { $conflicts += $rel }
        }
    }

    if ($conflicts.Count -gt 0 -and -not $BackupConflicts) {
        Write-Output "[BLOCKED] 目标项目存在内容不同的同名文件 $($conflicts.Count) 个，未做任何修改："
        $conflicts | Select-Object -First 20 | ForEach-Object { Write-Output "  - $_" }
        if ($conflicts.Count -gt 20) { Write-Output "  ...（共 $($conflicts.Count) 个）" }
        Write-Output "请向用户确认是否备份后覆盖；确认后加 -BackupConflicts 重新执行。"
        exit 2
    }

    $created = 0; $keptSame = 0; $overwritten = 0
    foreach ($rel in $kitFiles) {
        $dst = Get-TargetPath $rel
        if (Test-Path -LiteralPath $dst -PathType Leaf) {
            $src = Join-Path $KitRoot ($rel -replace '/', [System.IO.Path]::DirectorySeparatorChar)
            if ((Get-Sha256 $dst) -eq (Get-Sha256 $src)) { $keptSame++ }
            else {
                if ($BackupConflicts) { Backup-TargetFile $rel }
                Copy-KitFile $rel
                $overwritten++
            }
        }
        else {
            Copy-KitFile $rel
            $created++
        }
    }

    $m = New-Manifest -Old $null
    Write-Manifest $m
    Write-Output "[OK] 项目 kit 初始化完成（kit $($policy['kitVersion'])）"
    Write-Output "  新建 $created 个，覆盖 $overwritten 个（已备份），内容一致保留 $keptSame 个"
    Write-Output "  清单：$ManifestRel"
    Show-BackupNote
    exit 0
}

# ---------------- check / upgrade 共用：加载清单 ----------------
$manifest = Read-Manifest
if ($null -eq $manifest) {
    Write-Host "[FAIL] 项目尚未初始化（缺少 $ManifestRel），请先执行 sdlc-install 初始化。"
    exit 2
}

$kitFiles = Get-KitFiles
$kitSet = @{}
foreach ($k in $kitFiles) { $kitSet[$k] = $true }
$oldFiles = @{}
if ($manifest.ContainsKey('files') -and $manifest['files']) { $oldFiles = $manifest['files'] }

# ---------------- check ----------------
if ($Action -eq 'check') {
    $missing = @(); $willUpdate = @(); $ok = 0; $conflict = @(); $livingModified = @()
    foreach ($rel in $kitFiles) {
        $pol = Get-FilePolicy $rel
        $dst = Get-TargetPath $rel
        $src = Join-Path $KitRoot ($rel -replace '/', [System.IO.Path]::DirectorySeparatorChar)
        $kitHash = Get-Sha256 $src
        if (-not (Test-Path -LiteralPath $dst -PathType Leaf)) { $missing += $rel; continue }
        $curHash = Get-Sha256 $dst
        if ($curHash -eq $kitHash) { $ok++; continue }
        if ($pol -eq 'replace') { $willUpdate += $rel; continue }
        if ($pol -eq 'living') { $livingModified += $rel; continue }
        # seed
        if ($oldFiles.ContainsKey($rel) -and $oldFiles[$rel]['kitSha256'] -eq $curHash) { $willUpdate += $rel }
        else { $conflict += $rel }
    }
    $obsolete = @($oldFiles.Keys | Where-Object { -not $kitSet.ContainsKey($_) })

    Write-Output "[CHECK] 项目 kit：$($manifest['kitVersion'])；技能包 kit：$($policy['kitVersion'])"
    if ($manifest['kitVersion'] -ne $policy['kitVersion']) { Write-Output "  版本：需要升级 $($manifest['kitVersion']) → $($policy['kitVersion'])" }
    else { Write-Output '  版本：一致' }
    Write-Output "  一致 $ok 个；缺失 $($missing.Count) 个；可自动更新 $($willUpdate.Count) 个；本地已改（升级时将保留）$($conflict.Count) 个；活文档本地已改（不覆盖）$($livingModified.Count) 个；旧版本多余文件 $($obsolete.Count) 个"
    foreach ($x in $missing) { Write-Output "  [缺失] $x" }
    foreach ($x in $willUpdate) { Write-Output "  [待更新] $x" }
    foreach ($x in $conflict) { Write-Output "  [本地已改-保留] $x" }
    foreach ($x in $livingModified) { Write-Output "  [活文档-不覆盖] $x" }
    foreach ($x in $obsolete) { Write-Output "  [旧版本文件-不删除] $x" }
    exit 0
}

# ---------------- upgrade ----------------
$updated = @(); $added = @(); $unchanged = 0; $conflicts = @(); $livingKept = @()
foreach ($rel in $kitFiles) {
    $pol = Get-FilePolicy $rel
    $dst = Get-TargetPath $rel
    $src = Join-Path $KitRoot ($rel -replace '/', [System.IO.Path]::DirectorySeparatorChar)
    $kitHash = Get-Sha256 $src
    if (-not (Test-Path -LiteralPath $dst -PathType Leaf)) {
        Copy-KitFile $rel
        $added += $rel
        continue
    }
    $curHash = Get-Sha256 $dst
    if ($curHash -eq $kitHash) { $unchanged++; continue }

    if ($pol -eq 'replace') {
        Backup-TargetFile $rel
        Copy-KitFile $rel
        $updated += $rel
    }
    elseif ($pol -eq 'living') {
        $livingKept += $rel
    }
    else {
        if ($oldFiles.ContainsKey($rel) -and $oldFiles[$rel]['kitSha256'] -eq $curHash) {
            Backup-TargetFile $rel
            Copy-KitFile $rel
            $updated += $rel
        }
        else {
            $conflicts += $rel
        }
    }
}
$obsolete = @($oldFiles.Keys | Where-Object { -not $kitSet.ContainsKey($_) })

$newManifest = New-Manifest -Old $manifest
Write-Manifest $newManifest

Write-Output "[OK] 项目 kit 升级完成：$($manifest['kitVersion']) → $($policy['kitVersion'])"
Write-Output "  更新 $($updated.Count) 个，新增 $($added.Count) 个，未变 $unchanged 个，冲突保留 $($conflicts.Count) 个，活文档保留 $($livingKept.Count) 个"
foreach ($x in $updated) { Write-Output "  [已更新] $x" }
foreach ($x in $added) { Write-Output "  [已新增] $x" }
foreach ($x in $conflicts) { Write-Output "  [冲突-保留本地] $x（本地已修改，由 Agent 生成差异与建议合并稿，R10 确认签字后合并）" }
foreach ($x in $livingKept) { Write-Output "  [活文档-未覆盖] $x" }
foreach ($x in $obsolete) { Write-Output "  [旧版本文件-未删除] $x" }
Show-BackupNote
exit 0
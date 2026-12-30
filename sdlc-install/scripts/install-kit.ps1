#requires -Version 7.0
<#
.SYNOPSIS
项目文档 kit（v4.1.0）的初始化、一致性检查与最小升级。

.DESCRIPTION
策略（sdlc-install/assets/kit-policy.json）：
  replace  contracts/、templates/、scripts/、standards/：kit 托管文件，随 kit 覆盖（覆盖前备份）。
  managed  AGENTS.md：只替换 SDLC-KIT:MANAGED 托管块，保留 PROJECT:CUSTOM 与块外内容。
  living   traceability-matrix.md：只初始化，升级永不覆盖。
  seed     其他种子文件（README.md、docs/README.md、目录占位）：首次安装后归项目所有，升级不覆盖。

退出码：
  0  成功：init 完成；check 无漂移；upgrade 完成。
  1  check 发现 kit 托管文件或版本漂移。
  2  参数/环境错误：未初始化（check/upgrade 缺 manifest）、路径不存在、init 遇 replace 冲突且未加 -BackupConflicts。

.PARAMETER Action
init | check | upgrade（默认 check）。支持位置参数或 -Action。

.PARAMETER ProjectRoot
目标项目根目录，默认当前目录。

.PARAMETER BackupConflicts
仅 init：同名不同内容的 replace 文件先备份到 .sdlc-backup/<时间戳>/ 再覆盖；不加时零写入并 exit 2。

.PARAMETER Json
以纯 JSON 输出结构化结果（同时始终退出对应退出码）。
#>
[CmdletBinding()]
param(
    [Parameter(Position = 0)]
    [ValidateSet('init', 'upgrade', 'check')]
    [string]$Action = 'check',
    [string]$ProjectRoot = (Get-Location).Path,
    [switch]$BackupConflicts,
    [switch]$Json
)

$ErrorActionPreference = 'Stop'
try {
    [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
    $OutputEncoding = [System.Text.UTF8Encoding]::new($false)
} catch {}

$SkillRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$AssetsRoot = Join-Path $SkillRoot 'assets'
$KitRoot = Join-Path $AssetsRoot 'kit'
$PolicyPath = Join-Path $AssetsRoot 'kit-policy.json'
$ManifestRel = 'docs/00-governance/kit-manifest.json'
$ConstitutionRel = '.sdlc/constitution.yaml'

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

function Get-CanonicalBytes {
    param([byte[]]$Bytes)
    if ($null -eq $Bytes -or $Bytes.Length -eq 0) { return ,([byte[]]::new(0)) }
    if ([Array]::IndexOf($Bytes, [byte]0) -ge 0) { return ,$Bytes }
    if ([Array]::IndexOf($Bytes, [byte]13) -lt 0) { return ,$Bytes }
    # Latin1 字节到字符一一映射，仅规范化 CRLF->LF，无损保留其它字节
    $text = [System.Text.Encoding]::Latin1.GetString($Bytes).Replace("`r`n", "`n")
    return ,([System.Text.Encoding]::Latin1.GetBytes($text))
}

function Get-Sha256 {
    param([string]$Path)
    $canonical = Get-CanonicalBytes ([System.IO.File]::ReadAllBytes($Path))
    return (Get-Sha256Hex ([byte[]]$canonical))
}

function Get-TextSha256 {
    param([string]$Text)
    $norm = ($Text -replace [char]13, '').Trim() + [char]10
    return (Get-Sha256Hex ([System.Text.Encoding]::UTF8.GetBytes($norm)))
}

function Fail-Exit {
    param([string]$Message, [int]$Code = 2, [hashtable]$Extra = $null)
    if ($Json) {
        $obj = [ordered]@{ action = $Action; ok = $false; exitCode = $Code; error = $Message }
        if ($Extra) { foreach ($k in $Extra.Keys) { $obj[$k] = $Extra[$k] } }
        Write-Output ($obj | ConvertTo-Json -Depth 8)
    } else {
        Write-Output "[FAIL] $Message"
    }
    exit $Code
}

if (-not (Test-Path -LiteralPath $KitRoot -PathType Container)) { Fail-Exit "缺少 kit 快照：$KitRoot" }
if (-not (Test-Path -LiteralPath $PolicyPath -PathType Leaf)) { Fail-Exit "缺少 kit-policy.json：$PolicyPath" }
if (-not (Test-Path -LiteralPath $ProjectRoot -PathType Container)) { Fail-Exit "项目根目录不存在：$ProjectRoot" }

$ProjectRoot = (Resolve-Path -LiteralPath $ProjectRoot).Path
$policy = Get-Content -LiteralPath $PolicyPath -Raw -Encoding UTF8 | ConvertFrom-Json -AsHashtable
$manifestPath = Join-Path $ProjectRoot ($ManifestRel -replace '/', [System.IO.Path]::DirectorySeparatorChar)
$constitutionPath = Join-Path $ProjectRoot ($ConstitutionRel -replace '/', [System.IO.Path]::DirectorySeparatorChar)

function Get-ManagedBlockText {
    param([string]$Text)
    $pattern = '<!--\s*SDLC-KIT:MANAGED:BEGIN[^\n]*?-->[\s\S]*?<!--\s*SDLC-KIT:MANAGED:END\s*-->'
    $m = [regex]::Match(($Text -replace [char]13, ''), $pattern)
    if ($m.Success) { return $m.Value.Trim() }
    return $null
}

function Merge-ManagedBlockContent {
    param([string]$LocalText, [string]$KitText)
    $kitBlock = Get-ManagedBlockText $KitText
    if (-not $kitBlock) { return ($KitText -replace [char]13, '').Trim() + [char]10 }
    $pattern = '<!--\s*SDLC-KIT:MANAGED:BEGIN[^\n]*?-->[\s\S]*?<!--\s*SDLC-KIT:MANAGED:END\s*-->'
    $localNorm = ($LocalText -replace [char]13, '').Trim()
    if ($localNorm -match $pattern) {
        $merged = [regex]::Replace($localNorm, $pattern, { param($m) $kitBlock }, [System.Text.RegularExpressions.RegexOptions]::None, [System.TimeSpan]::FromSeconds(5))
    } else {
        $merged = $kitBlock + ([char]10 + [char]10) + $localNorm
    }
    if (($KitText -match 'PROJECT:CUSTOM:BEGIN') -and ($merged -notmatch 'PROJECT:CUSTOM:BEGIN')) {
        $merged = $merged.TrimEnd() + ([char]10 + [char]10) + '<!-- PROJECT:CUSTOM:BEGIN -->' + [char]10 + '项目自定义约定写在此处，升级 kit 永不触碰本区块。' + [char]10 + '<!-- PROJECT:CUSTOM:END -->'
    }
    return $merged.Trim() + [char]10
}

function Get-KitFiles {
    $prefixLen = $KitRoot.TrimEnd('\', '/').Length + 1
    return @(Get-ChildItem -LiteralPath $KitRoot -Recurse -File -Force | ForEach-Object {
        $_.FullName.Substring($prefixLen).Replace('\', '/')
    } | Sort-Object)
}

$managedFiles = @()
if ($policy.ContainsKey('managedBlockFiles') -and $policy['managedBlockFiles']) { $managedFiles = @($policy['managedBlockFiles']) }
$replacePrefixes = @($policy['replacePrefixes'])
$livingFiles = @()
if ($policy.ContainsKey('livingFiles') -and $policy['livingFiles']) { $livingFiles = @($policy['livingFiles']) }

function Get-FilePolicy {
    param([string]$Rel)
    if ($managedFiles -contains $Rel) { return 'managed' }
    foreach ($p in $replacePrefixes) {
        if ($Rel.StartsWith($p, [System.StringComparison]::OrdinalIgnoreCase)) { return 'replace' }
    }
    if ($livingFiles -contains $Rel) { return 'living' }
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
    # 文本统一写 LF（二进制原样），与 kitSha256 规范化哈希保持一致，避免跨机 CRLF 漂移
    $bytes = Get-CanonicalBytes ([System.IO.File]::ReadAllBytes($src))
    [System.IO.File]::WriteAllBytes($dst, [byte[]]$bytes)
}

$script:BackupDir = $null
function Backup-TargetFile {
    param([string]$Rel, [string]$SubDir = '')
    $src = Get-TargetPath $Rel
    if (-not (Test-Path -LiteralPath $src -PathType Leaf)) { return }
    if (-not $script:BackupDir) {
        $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
        $script:BackupDir = Join-Path $ProjectRoot (Join-Path '.sdlc-backup' $stamp)
    }
    $base = if ($SubDir) { Join-Path $script:BackupDir $SubDir } else { $script:BackupDir }
    $dst = Join-Path $base ($Rel -replace '/', [System.IO.Path]::DirectorySeparatorChar)
    $parent = Split-Path -Parent $dst
    if (-not (Test-Path -LiteralPath $parent)) { New-Item -ItemType Directory -Path $parent -Force | Out-Null }
    Copy-Item -LiteralPath $src -Destination $dst -Force
}

function Get-BackupRel {
    if ($script:BackupDir -and (Test-Path -LiteralPath $script:BackupDir)) {
        return $script:BackupDir.Substring($ProjectRoot.Length + 1).Replace('\', '/')
    }
    return $null
}

function Read-Manifest {
    if (-not (Test-Path -LiteralPath $manifestPath -PathType Leaf)) { return $null }
    try { return (Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json -AsHashtable) } catch { return $null }
}

function New-Manifest {
    param([hashtable]$Old)
    $files = [ordered]@{}
    foreach ($rel in (Get-KitFiles)) {
        $src = Join-Path $KitRoot ($rel -replace '/', [System.IO.Path]::DirectorySeparatorChar)
        $entry = [ordered]@{
            policy = (Get-FilePolicy $rel)
            kitSha256 = (Get-Sha256 $src)
        }
        if ($entry.policy -eq 'managed') {
            $mb = Get-ManagedBlockText ([System.IO.File]::ReadAllText($src))
            $entry['managedBlockSha256'] = if ($mb) { Get-TextSha256 $mb } else { $null }
        }
        $files[$rel] = $entry
    }
    $now = (Get-Date).ToString('yyyy-MM-ddTHH:mm:ssK')
    return [ordered]@{
        kitVersion = [string]$policy['kitVersion']
        packVersion = [string]$policy['packVersion']
        templateVersion = [string]$policy['templateVersion']
        installedAt = if ($Old -and $Old['installedAt']) { $Old['installedAt'] } else { $now }
        updatedAt = $now
        replacePrefixes = $replacePrefixes
        livingFiles = $livingFiles
        managedBlockFiles = $managedFiles
        files = $files
    }
}

function Write-ManifestFile {
    param($Manifest)
    Write-Utf8Lf -Path $manifestPath -Text ($Manifest | ConvertTo-Json -Depth 10)
}

function New-ConstitutionText {
    $name = (Split-Path -Leaf $ProjectRoot)
    if ([string]::IsNullOrWhiteSpace($name)) { $name = 'local-project' }
    if ($name -match '^(?:示例(?:项目|内容)?|样例|项目名|project|placeholder|待定|待填写|待填|占位|占位符)$') { $name = "$name-workspace" }
    $safeName = $name.Replace('\', '\\').Replace('"', '\"')
    $lines = @(
        '# 项目原则与安全红线（v4 基线；可按项目实际补充，禁止留空占位）',
        'schema_version: 1',
        "project: `"$safeName`"",
        'principles:',
        '  - 交付物必须与代码、测试证据和上游引用一致，禁止未验证通过或编造证据。',
        '  - 安全与数据保护优先：禁止明文凭据与敏感数据入库，涉及资金或状态变更必须可核对、可回滚。',
        '  - 门禁与独立 Critic 发现的阻断问题必须修复并复检通过后才能交付。'
    )
    return ($lines -join [char]10)
}

# ---------------- init ----------------
if ($Action -eq 'init') {
    if ($null -ne (Read-Manifest)) {
        Fail-Exit "项目已初始化（存在 $ManifestRel），请改用 -Action check 或 -Action upgrade。" 2
    }
    $kitFiles = Get-KitFiles
    $conflicts = @()
    foreach ($rel in $kitFiles) {
        $dst = Get-TargetPath $rel
        if (-not (Test-Path -LiteralPath $dst -PathType Leaf)) { continue }
        if ((Get-FilePolicy $rel) -ne 'replace') { continue }
        $src = Join-Path $KitRoot ($rel -replace '/', [System.IO.Path]::DirectorySeparatorChar)
        if ((Get-Sha256 $dst) -ne (Get-Sha256 $src)) { $conflicts += $rel }
    }
    if ($conflicts.Count -gt 0 -and -not $BackupConflicts) {
        Fail-Exit "目标项目存在内容不同的 kit replace 文件 $($conflicts.Count) 个，未做任何修改；确认后加 -BackupConflicts 重新执行（覆盖前备份到 .sdlc-backup/）。" 2 @{ conflicts = @($conflicts) }
    }

    $created = 0; $overwritten = 0; $merged = 0; $keptSame = 0; $keptLocal = 0
    try {
        foreach ($rel in $kitFiles) {
            $dst = Get-TargetPath $rel
            $src = Join-Path $KitRoot ($rel -replace '/', [System.IO.Path]::DirectorySeparatorChar)
            $pol = Get-FilePolicy $rel
            if (-not (Test-Path -LiteralPath $dst -PathType Leaf)) {
                Copy-KitFile $rel
                $created++
                continue
            }
            $sameHash = ((Get-Sha256 $dst) -eq (Get-Sha256 $src))
            if ($pol -eq 'managed') {
                $kitText = [System.IO.File]::ReadAllText($src)
                $localText = [System.IO.File]::ReadAllText($dst)
                $mergedText = Merge-ManagedBlockContent -LocalText $localText -KitText $kitText
                if ((($localText -replace [char]13, '').TrimEnd() + [char]10) -ne $mergedText) {
                    Backup-TargetFile $rel
                    Write-Utf8Lf -Path $dst -Text $mergedText
                    $merged++
                } else {
                    $keptSame++
                }
                continue
            }
            if ($sameHash) { $keptSame++; continue }
            if ($pol -eq 'replace') {
                Backup-TargetFile $rel
                Copy-KitFile $rel
                $overwritten++
                continue
            }
            # living / seed：保留本地内容
            $keptLocal++
        }
        Write-ManifestFile (New-Manifest -Old $null)
        $constitutionCreated = $false
        if (-not (Test-Path -LiteralPath $constitutionPath -PathType Leaf)) {
            Write-Utf8Lf -Path $constitutionPath -Text (New-ConstitutionText)
            $constitutionCreated = $true
        }
    } catch {
        Fail-Exit "init 写入失败：$($_.Exception.Message)" 2
    }

    $totalCreated = $created + $(if ($constitutionCreated) { 1 } else { 0 })
    $backupRel = Get-BackupRel
    if ($Json) {
        $summary = [ordered]@{
            action = 'init'; ok = $true; exitCode = 0
            kitVersion = [string]$policy['kitVersion']; packVersion = [string]$policy['packVersion']; templateVersion = [string]$policy['templateVersion']
            created = $created; totalCreated = $totalCreated; overwritten = $overwritten; merged = $merged
            keptSame = $keptSame; keptLocal = $keptLocal; constitutionCreated = $constitutionCreated
            manifest = $ManifestRel; constitution = $ConstitutionRel; backupDir = $backupRel
        }
        Write-Output ($summary | ConvertTo-Json -Depth 6)
    } else {
        Write-Output "[OK] 项目 kit 初始化完成（kit $($policy['kitVersion']) / 模板 $($policy['templateVersion'])）：新建 $created 个 kit 文件（另有 .sdlc/constitution.yaml 新建=$constitutionCreated，合计新增 $totalCreated），覆盖 replace $overwritten，托管块合并 $merged，一致保留 $keptSame，保留本地 seed/living $keptLocal"
        if ($backupRel) { Write-Output "[INFO] 覆盖前备份目录：$backupRel" }
        Write-Output '[NEXT] 触发 sdlc-install 完成 G0 核对；随后按交付主线触发 sdlc-to-requirements / sdlc-to-tech-design / sdlc-to-tasks / sdlc-implement 等技能，技能自动运行 lint / docpack / trace / stage-check 与独立 Critic。'
    }
    exit 0
}

# ---------------- check / upgrade 共用：读取 manifest ----------------
$manifest = Read-Manifest
if ($null -eq $manifest) {
    Fail-Exit "项目尚未初始化或 manifest 损坏（缺少/无法解析 $ManifestRel），请先执行 -Action init。" 2
}
$kitFiles = Get-KitFiles
$kitSet = @{}
foreach ($k in $kitFiles) { $kitSet[$k] = $true }

# ---------------- check ----------------
if ($Action -eq 'check') {
    $drift = @(); $ok = 0
    $versionMismatch = ([string]$manifest['kitVersion'] -ne [string]$policy['kitVersion'])
    foreach ($rel in $kitFiles) {
        $pol = Get-FilePolicy $rel
        if ($pol -ne 'replace' -and $pol -ne 'managed') { continue }
        $dst = Get-TargetPath $rel
        $src = Join-Path $KitRoot ($rel -replace '/', [System.IO.Path]::DirectorySeparatorChar)
        if (-not (Test-Path -LiteralPath $dst -PathType Leaf)) { $drift += "missing:$rel"; continue }
        if ($pol -eq 'managed') {
            $kitMb = Get-ManagedBlockText ([System.IO.File]::ReadAllText($src))
            $locMb = Get-ManagedBlockText ([System.IO.File]::ReadAllText($dst))
            if (-not $kitMb -or $kitMb -ne $locMb) { $drift += "managed-block-drift:$rel" } else { $ok++ }
            continue
        }
        if ((Get-Sha256 $dst) -eq (Get-Sha256 $src)) { $ok++ } else { $drift += "replace-drift:$rel" }
    }
    $exitCode = if ($versionMismatch -or $drift.Count -gt 0) { 1 } else { 0 }
    $rep = [ordered]@{
        action = 'check'; ok = ($exitCode -eq 0); exitCode = $exitCode
        installedKitVersion = [string]$manifest['kitVersion']; expectedKitVersion = [string]$policy['kitVersion']
        versionMismatch = $versionMismatch; consistentCount = $ok; drift = @($drift)
    }
    if ($Json) {
        Write-Output ($rep | ConvertTo-Json -Depth 6)
    } else {
        Write-Output "[CHECK] 项目 kit=$($manifest['kitVersion']) 期望=$($policy['kitVersion']) 一致托管文件=$ok 漂移=$($drift.Count)"
        if ($versionMismatch) { Write-Output "  版本：不一致（已安装 $($manifest['kitVersion'])，期望 $($policy['kitVersion'])）" } else { Write-Output '  版本：一致' }
        $drift | ForEach-Object { Write-Output "  [DRIFT] $_" }
    }
    exit $exitCode
}

# ---------------- upgrade ----------------
$oldFiles = @{}
if ($manifest.ContainsKey('files') -and $manifest['files']) { $oldFiles = $manifest['files'] }
$fromKitVersion = [string]$manifest['kitVersion']
$toKitVersion = [string]$policy['kitVersion']
$updated = 0; $added = 0; $merged = 0; $unchanged = 0; $keptLocal = 0
$removedObsolete = @(); $keptObsoleteModified = @()
try {
    foreach ($rel in $kitFiles) {
        $dst = Get-TargetPath $rel
        $src = Join-Path $KitRoot ($rel -replace '/', [System.IO.Path]::DirectorySeparatorChar)
        $pol = Get-FilePolicy $rel
        if (-not (Test-Path -LiteralPath $dst -PathType Leaf)) {
            Copy-KitFile $rel
            $added++
            continue
        }
        $sameHash = ((Get-Sha256 $dst) -eq (Get-Sha256 $src))
        if ($pol -eq 'managed') {
            $kitText = [System.IO.File]::ReadAllText($src)
            $localText = [System.IO.File]::ReadAllText($dst)
            $mergedText = Merge-ManagedBlockContent -LocalText $localText -KitText $kitText
            if ((($localText -replace [char]13, '').TrimEnd() + [char]10) -ne $mergedText) {
                Backup-TargetFile $rel
                Write-Utf8Lf -Path $dst -Text $mergedText
                $merged++
            } else {
                $unchanged++
            }
            continue
        }
        if ($pol -eq 'replace') {
            if ($sameHash) { $unchanged++; continue }
            Backup-TargetFile $rel
            Copy-KitFile $rel
            $updated++
            continue
        }
        # living / seed：永不覆盖
        if ($sameHash) { $unchanged++ } else { $keptLocal++ }
    }

    # 新版 kit 不再包含的旧托管文件：本地未改动的备份后移除；本地改过的保留
    foreach ($rel in @($oldFiles.Keys)) {
        if ($kitSet.ContainsKey($rel)) { continue }
        $oldPol = if ($oldFiles[$rel].ContainsKey('policy')) { [string]$oldFiles[$rel]['policy'] } else { 'replace' }
        if ($oldPol -eq 'living' -or $oldPol -eq 'seed') { continue }
        $dst = Get-TargetPath $rel
        if (-not (Test-Path -LiteralPath $dst -PathType Leaf)) { continue }
        $oldKitSha = [string]$oldFiles[$rel]['kitSha256']
        if ($oldKitSha -and (Get-Sha256 $dst) -eq $oldKitSha) {
            Backup-TargetFile $rel 'obsolete'
            Remove-Item -LiteralPath $dst -Force
            $removedObsolete += $rel
        } else {
            $keptObsoleteModified += $rel
        }
    }

    Write-ManifestFile (New-Manifest -Old $manifest)
    $constitutionCreated = $false
    if (-not (Test-Path -LiteralPath $constitutionPath -PathType Leaf)) {
        Write-Utf8Lf -Path $constitutionPath -Text (New-ConstitutionText)
        $constitutionCreated = $true
    }
} catch {
    Fail-Exit "upgrade 写入失败：$($_.Exception.Message)" 2
}

$backupRel = Get-BackupRel
if ($Json) {
    $summary = [ordered]@{
        action = 'upgrade'; ok = $true; exitCode = 0
        fromKitVersion = $fromKitVersion; toKitVersion = $toKitVersion
        templateVersion = [string]$policy['templateVersion']
        updated = $updated; added = $added; merged = $merged; unchanged = $unchanged; keptLocal = $keptLocal
        removedObsolete = @($removedObsolete); keptObsoleteModified = @($keptObsoleteModified)
        constitutionCreated = $constitutionCreated; backupDir = $backupRel
    }
    Write-Output ($summary | ConvertTo-Json -Depth 8)
} else {
    Write-Output "[OK] kit 升级完成：$fromKitVersion → $toKitVersion（模板 $($policy['templateVersion'])）：更新 $updated，新增 $added，托管块合并 $merged，未变 $unchanged，保留本地 seed/living $keptLocal，备份后移除旧托管文件 $($removedObsolete.Count)（本地已改保留 $($keptObsoleteModified.Count)）"
    if ($keptObsoleteModified.Count -gt 0) { $keptObsoleteModified | ForEach-Object { Write-Output "  [KEEP-LOCAL] $_" } }
    if ($backupRel) { Write-Output "[INFO] 覆盖前备份目录：$backupRel" }
    Write-Output '[NEXT] 运行 -Action check 确认零漂移；再触发对应业务技能运行 lint / docpack / trace / stage-check 与独立 Critic。'
}
exit 0

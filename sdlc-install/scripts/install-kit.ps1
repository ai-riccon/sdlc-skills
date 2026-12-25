#requires -Version 7.0
<#
.SYNOPSIS
项目文档 kit（v2.0.0）的初始化、一致性检查与受控升级。

.DESCRIPTION
策略（sdlc-install/assets/kit-policy.json）：
  replace  模板、脚本、规范库：升级时备份后覆盖。
  managed  AGENTS.md 等声明文件：只替换 SDLC-KIT:MANAGED 托管块（并确保 PROJECT:CUSTOM 块存在），完整保留用户在托管块之外的自定义规则与冲突配置。
  seed     其他种子文件：仅当本地哈希等于上次安装记录 kitSha256 时自动更新；本地改过则保留并报告冲突。
  living   traceability-matrix.md、design-decisions.md：只初始化，永不覆盖。

退出码（严格执行，供 CI 与 sdlc-install 技能判断）：
  0  成功：check 完全一致；init 完成；upgrade 完成且升级后 lint 无 error。
  1  check 发现版本或文件漂移（本地被改动的 replace 文件、托管块被手改、版本不一致）；或一般文件写入失败中止。
  2  环境/参数错误：未初始化（upgrade/check 缺 manifest）、路径不存在、init 未加 -BackupConflicts 遇到同名不同内容文件。
  3  需要后续动作（ACTION_REQUIRED）：
     - upgrade 检测到破坏性升级（主版本变化或 templateVersion 变化）且未加 -ApplyMigration：本脚本不写任何项目文件，仅输出预检影响与命令。
     - upgrade 已写盘（或已执行 -ApplyMigration 迁移），但迁移/升级后 sdlc-gate lint 仍存在 error（含迁移退回 in_review 后待重新评审签发的文档违规，或业务文档尚未符合 v2.0 契约）。
     重要：migrate 绝不伪造评审人或签字。被退回的 legacy effective 文档标 legacy_review.legacy_unverified=true，必须经 review-self -> review-prepare -> 独立 Critic -> review-submit -> review-card -> 真人 approve 重新生效（仅 16 类需签发文档）；DELIVERY/TC/BUG/CR 按各自非 approve 闭环处理（DELIVERY/TC/BUG/CR 须由非作者人类 review-card -> review-card-payload -> 离线签名 -> review-card-sign；TC/BUG 签后写 reviewed，DELIVERY/CR 不改 status；Agent 环境拒绝；G5 DELIVERY 在 strict 与 legacy 均强制校验该人类签名终审卡，legacy 仍需 actors.yaml 或 legacy owners.yaml 登记带非占位 public_key 的非作者 human；legacy 仅 G3/lint/docpack 对 TC/BUG 上游按历史状态兼容、不做机器验签）。

.PARAMETER Action
init | upgrade | check（默认 check）。支持位置参数或 -Action。

.PARAMETER ProjectRoot
目标项目根目录，默认当前目录。

.PARAMETER BackupConflicts
仅 init：同名不同内容文件先备份到 .sdlc-backup/<时间戳>/ 再覆盖。

.PARAMETER ApplyMigration
仅 upgrade：执行破坏性/契约升级迁移（调用 bundle migrate --write），覆盖前所有被改动文件自动备份到 .sdlc-backup/<时间戳>/。

.PARAMETER Json
以 JSON 输出结构化结果（同时始终退出对应退出码）。
#>
[CmdletBinding()]
param(
    [Parameter(Position = 0)]
    [ValidateSet('init', 'upgrade', 'check')]
    [string]$Action = 'check',
    [string]$ProjectRoot = (Get-Location).Path,
    [switch]$BackupConflicts,
    [switch]$ApplyMigration,
    [switch]$Json
)

$ErrorActionPreference = 'Stop'

$SkillRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$AssetsRoot = Join-Path $SkillRoot 'assets'
$KitRoot = Join-Path $AssetsRoot 'kit'
$PolicyPath = Join-Path $AssetsRoot 'kit-policy.json'
$ManifestRel = 'docs/00-governance/kit-manifest.json'
$BundleRel = 'docs/00-governance/scripts/sdlc-gate.cjs'

if (-not (Test-Path -LiteralPath $KitRoot -PathType Container)) { Write-Output "[FAIL] 缺少 kit 快照：$KitRoot"; exit 2 }
if (-not (Test-Path -LiteralPath $PolicyPath -PathType Leaf)) { Write-Output "[FAIL] 缺少 kit-policy.json：$PolicyPath"; exit 2 }
if (-not (Test-Path -LiteralPath $ProjectRoot -PathType Container)) { Write-Output "[FAIL] 项目根目录不存在：$ProjectRoot"; exit 2 }

$ProjectRoot = (Resolve-Path -LiteralPath $ProjectRoot).Path
$policy = Get-Content -LiteralPath $PolicyPath -Raw -Encoding UTF8 | ConvertFrom-Json -AsHashtable
$manifestPath = Join-Path $ProjectRoot ($ManifestRel -replace '/', [System.IO.Path]::DirectorySeparatorChar)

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

function Get-Sha256 {
    param([string]$Path)
    return (Get-Sha256Hex ([System.IO.File]::ReadAllBytes($Path)))
}

function Get-TextSha256 {
    param([string]$Text)
    $norm = ($Text -replace [char]13, '').Trim() + [char]10
    return (Get-Sha256Hex ([System.Text.Encoding]::UTF8.GetBytes($norm)))
}

function Get-ManagedBlockText {
    param([string]$Text)
    $pattern = '<!--\s*SDLC-KIT:MANAGED:BEGIN[^\n]*?-->[\s\S]*?<!--\s*SDLC-KIT:MANAGED:END\s*-->'
    $m = [regex]::Match($Text, $pattern)
    if ($m.Success) { return ($m.Value -replace [char]13, '').Trim() }
    return $null
}

function Merge-ManagedBlockContent {
    param([string]$LocalText, [string]$KitText)
    $kitBlock = Get-ManagedBlockText $KitText
    if (-not $kitBlock) { return $KitText }
    $pattern = '<!--\s*SDLC-KIT:MANAGED:BEGIN[^\n]*?-->[\s\S]*?<!--\s*SDLC-KIT:MANAGED:END\s*-->'
    $localNorm = ($LocalText -replace [char]13, '').Trim()
    if ($localNorm -match $pattern) {
        $merged = [regex]::Replace($localNorm, $pattern, { param($m) $kitBlock }, [System.Text.RegularExpressions.RegexOptions]::None, [System.TimeSpan]::FromSeconds(5))
    } else {
        # Local has no managed block yet: prepend kit managed block + preserve 100% of local content below
        $merged = $kitBlock + ([char]10 + [char]10) + $localNorm
    }
    # Ensure PROJECT:CUSTOM markers exist if kit template carries them and local lacks them (both branches)
    if (($KitText -match 'PROJECT:CUSTOM:BEGIN') -and ($merged -notmatch 'PROJECT:CUSTOM:BEGIN')) {
        $merged = $merged.TrimEnd() + ([char]10 + [char]10) + '<!-- PROJECT:CUSTOM:BEGIN -->' + [char]10 + '<!-- 项目自定义规则写在此处；升级永远不会改动本块 -->' + [char]10 + '<!-- PROJECT:CUSTOM:END -->'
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

function Get-FilePolicy {
    param([string]$Rel)
    if ($managedFiles -contains $Rel) { return 'managed' }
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

function Read-Manifest {
    if (-not (Test-Path -LiteralPath $manifestPath -PathType Leaf)) { return $null }
    try { return (Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json -AsHashtable) } catch { return $null }
}

function Write-Manifest {
    param([hashtable]$Manifest)
    Write-Utf8Lf -Path $manifestPath -Text ($Manifest | ConvertTo-Json -Depth 10)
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
    $m = [ordered]@{
        kitVersion = [string]$policy['kitVersion']
        packVersion = [string]$policy['packVersion']
        templateVersion = [string]$policy['templateVersion']
        installedAt = if ($Old -and $Old['installedAt']) { $Old['installedAt'] } else { $now }
        updatedAt = $now
        replacePrefixes = @($policy['replacePrefixes'])
        livingFiles = @($policy['livingFiles'])
        managedBlockFiles = $managedFiles
        files = $files
    }
    return $m
}

function Invoke-BundleGate {
    param([string[]]$GateArgs)
    $bundle = Join-Path $ProjectRoot ($BundleRel -replace '/', [System.IO.Path]::DirectorySeparatorChar)
    if (-not (Test-Path -LiteralPath $bundle -PathType Leaf)) {
        return [pscustomobject]@{ ok = $false; exitCode = 2; json = $null; stdout = ''; message = "缺少门禁 bundle：$bundle" }
    }
    $fullArgs = @($bundle) + $GateArgs + @('--repo-root', $ProjectRoot, '--json')
    $out = & node @fullArgs 2>&1 | Out-String
    $code = $LASTEXITCODE
    $parsed = $null
    try { $parsed = $out | ConvertFrom-Json -AsHashtable } catch {}
    return [pscustomobject]@{ ok = ($code -eq 0); exitCode = $code; json = $parsed; stdout = $out; message = '' }
}

function Show-BackupNote {
    if ($script:BackupDir -and (Test-Path -LiteralPath $script:BackupDir)) {
        Write-Output "[INFO] 覆盖前备份目录：$($script:BackupDir.Substring($ProjectRoot.Length + 1))"
    }
}

# ---------------- init ----------------
if ($Action -eq 'init') {
    if ($null -ne (Read-Manifest)) {
        Write-Output "[FAIL] 项目已初始化（存在 $ManifestRel），请改用 -Action check 或 -Action upgrade。"
        exit 2
    }
    $kitFiles = Get-KitFiles
    $conflicts = @()
    foreach ($rel in $kitFiles) {
        $dst = Get-TargetPath $rel
        if (Test-Path -LiteralPath $dst -PathType Leaf) {
            $src = Join-Path $KitRoot ($rel -replace '/', [System.IO.Path]::DirectorySeparatorChar)
            if ((Get-Sha256 $dst) -ne (Get-Sha256 $src)) {
                $pol = Get-FilePolicy $rel
                # Only kit-owned replace files require -BackupConflicts to overwrite.
                # managed files merge managed blocks; living/seed files preserve existing local content (including in init).
                if ($pol -eq 'replace') { $conflicts += $rel }
            }
        }
    }
    if ($conflicts.Count -gt 0 -and -not $BackupConflicts) {
        Write-Output "[BLOCKED] 目标项目存在内容不同的 kit 托管 replace 文件 $($conflicts.Count) 个，未做任何修改（退出码 2）："
        $conflicts | Select-Object -First 30 | ForEach-Object { Write-Output "  - $_" }
        Write-Output 'managed 文件会自动合并托管块并保留本地内容；living/seed 文件保留本地内容不覆盖。上述 replace 文件请确认后加 -BackupConflicts 重新执行（覆盖前会备份）。'
        exit 2
    }
    $created = 0; $keptSame = 0; $overwritten = 0; $mergedCount = 0; $keptLocal = 0; $seedLocal = 0
    foreach ($rel in $kitFiles) {
        $dst = Get-TargetPath $rel
        $pol = Get-FilePolicy $rel
        $src = Join-Path $KitRoot ($rel -replace '/', [System.IO.Path]::DirectorySeparatorChar)
        if (-not (Test-Path -LiteralPath $dst -PathType Leaf)) {
            Copy-KitFile $rel
            $created++
            continue
        }
        $sameHash = ((Get-Sha256 $dst) -eq (Get-Sha256 $src))
        if ($pol -eq 'managed') {
            $kitText = [System.IO.File]::ReadAllText($src)
            $localText = [System.IO.File]::ReadAllText($dst)
            $merged = Merge-ManagedBlockContent -LocalText $localText -KitText $kitText
            if (($localText -replace [char]13, '') -ne $merged) { Backup-TargetFile $rel; Write-Utf8Lf -Path $dst -Text $merged }
            $mergedCount++
            continue
        }
        if ($sameHash) { $keptSame++; continue }
        if ($pol -eq 'living') {
            # living files belong to the project: never overwritten on init, regardless of -BackupConflicts
            $keptLocal++
            continue
        }
        if ($pol -eq 'seed') {
            # seed files are local starting assets: preserve existing content even if -BackupConflicts is passed
            $seedLocal++
            $keptLocal++
            continue
        }
        # replace policy: precheck guarantees -BackupConflicts is present for differing files here
        if ($BackupConflicts) { Backup-TargetFile $rel }
        Copy-KitFile $rel
        $overwritten++
    }
    Write-Manifest (New-Manifest -Old $null)
    # D-1 默认 strict：新项目 init 即落地 .sdlc/config.yaml（strict: true）；已有配置不覆盖。
    # 需要 legacy 兼容的老项目必须显式写 strict: false + 非空 strict_reason（显式逃生口）。
    $cfgPath = Join-Path $ProjectRoot ('.sdlc' -replace '/', [System.IO.Path]::DirectorySeparatorChar) | Join-Path -ChildPath 'config.yaml'
    $configInitialized = $false
    if (-not (Test-Path -LiteralPath $cfgPath -PathType Leaf)) {
        $cfgText = @(
            '# 由 install-kit.ps1 init 生成：新项目默认严格研发模式（strict: true）。',
            '# legacy 逃生口：仅当 R10 书面确认并填写 strict_reason 时才可改为 strict: false（缺 reason 时仍按 strict 处理）。',
            'strict: true',
            'audit_anchor: external',
            'review:',
            '  mode: auto_if_verified',
            '  max_rounds: 3',
            '  human_final_approval: required',
            'high_risk:',
            '  human_independent_verification: true',
            '  second_review_or_dual_sign: false'
        ) -join [char]10
        Write-Utf8Lf -Path $cfgPath -Text $cfgText
        $configInitialized = $true
    }
    $summary = [ordered]@{ action = 'init'; ok = $true; exitCode = 0; kitVersion = $policy['kitVersion']; created = $created; overwritten = $overwritten; merged = $mergedCount; keptSame = $keptSame; keptLocal = $keptLocal; seedLocal = $seedLocal; configInitialized = $configInitialized }
    Write-Output "[OK] 项目 kit 初始化完成（kit $($policy['kitVersion'])）：新建 $created，覆盖 replace $overwritten，托管块合并 $mergedCount，一致保留 $keptSame，保留本地 living/seed $keptLocal（其中 seed 本地差异 $seedLocal）"
    Show-BackupNote
    if ($Json) { $summary | ConvertTo-Json -Depth 6 }
    exit 0
}

# ---------------- check / upgrade ----------------
$manifest = Read-Manifest
if ($null -eq $manifest) {
    Write-Output "[FAIL] 项目尚未初始化或 manifest 损坏（缺少/无法解析 $ManifestRel），请先执行 init。"
    exit 2
}

$kitFiles = Get-KitFiles
$kitSet = @{}
foreach ($k in $kitFiles) { $kitSet[$k] = $true }
$oldFiles = @{}
if ($manifest.ContainsKey('files') -and $manifest['files']) { $oldFiles = $manifest['files'] }

if ($Action -eq 'check') {
    $drift = @(); $ok = 0; $livingNote = @(); $seedLocal = @()
    $versionMismatch = ([string]$manifest['kitVersion'] -ne [string]$policy['kitVersion'])
    foreach ($rel in $kitFiles) {
        $pol = Get-FilePolicy $rel
        $dst = Get-TargetPath $rel
        $src = Join-Path $KitRoot ($rel -replace '/', [System.IO.Path]::DirectorySeparatorChar)
        if (-not (Test-Path -LiteralPath $dst -PathType Leaf)) {
            if ($pol -eq 'seed') { $seedLocal += "missing:$rel" } else { $drift += "missing:$rel" }
            continue
        }
        $kitHash = Get-Sha256 $src
        $curHash = Get-Sha256 $dst
        if ($pol -eq 'living') {
            if ($curHash -ne $kitHash) { $livingNote += $rel }
            $ok++
            continue
        }
        if ($pol -eq 'managed') {
            $kitMb = Get-ManagedBlockText ([System.IO.File]::ReadAllText($src))
            $locMb = Get-ManagedBlockText ([System.IO.File]::ReadAllText($dst))
            if (-not $kitMb -or $kitMb -ne $locMb) { $drift += "managed-block-drift:$rel" } else { $ok++ }
            continue
        }
        if ($curHash -eq $kitHash) { $ok++; continue }
        if ($pol -eq 'seed') { $seedLocal += $rel } else { $drift += "replace-drift:$rel" }
    }
    $exitCode = if ($versionMismatch -or $drift.Count -gt 0) { 1 } else { 0 }
    $rep = [ordered]@{
        action = 'check'; ok = ($exitCode -eq 0); exitCode = $exitCode
        installedKitVersion = $manifest['kitVersion']; expectedKitVersion = $policy['kitVersion']
        versionMismatch = $versionMismatch; consistentCount = $ok; drift = $drift; seedLocalModified = $seedLocal; livingModified = $livingNote
    }
    if ($Json) { Write-Output ($rep | ConvertTo-Json -Depth 6) }
    else {
        Write-Output "[CHECK] 项目 kit=$($manifest['kitVersion']) 期望=$($policy['kitVersion']) 一致文件=$ok 漂移=$($drift.Count)"
        if ($versionMismatch) {
            Write-Output "  版本：不一致（已安装 $($manifest['kitVersion'])，期望 $($policy['kitVersion'])）"
        } else {
            Write-Output '  版本：一致'
        }
        $drift | ForEach-Object { Write-Output "  [DRIFT] $_" }
    }
    exit $exitCode

}

# Action = upgrade
$oldKitVersion = [string]$manifest['kitVersion']
$newKitVersion = [string]$policy['kitVersion']
$oldTplVersion = if ($manifest.ContainsKey('templateVersion') -and $manifest['templateVersion']) { [string]$manifest['templateVersion'] } else { '' }
$newTplVersion = [string]$policy['templateVersion']
$oldMajor = ($oldKitVersion -split '\.')[0]
$newMajor = ($newKitVersion -split '\.')[0]
# strict 默认值变化（默认策略由 legacy 非严格改为 strict）也属于破坏性升级：
# 若老项目既无 .sdlc/actors.yaml，也没有显式有效 strict 配置（strict:true 或 strict:false+strict_reason），
# 升级会静默改变其授权行为，必须先走 exit 3 预检并显式 -ApplyMigration。
$strictDefaultChange = $false
$projActors = Join-Path $ProjectRoot ('.sdlc' -replace '/', [System.IO.Path]::DirectorySeparatorChar) | Join-Path -ChildPath 'actors.yaml'
$projConfig = Join-Path $ProjectRoot ('.sdlc' -replace '/', [System.IO.Path]::DirectorySeparatorChar) | Join-Path -ChildPath 'config.yaml'
if (-not (Test-Path -LiteralPath $projActors -PathType Leaf)) {
    $hasExplicitStrict = $false
    if (Test-Path -LiteralPath $projConfig -PathType Leaf) {
        $cfgText = [System.IO.File]::ReadAllText($projConfig)
        $hasExplicitStrict = $cfgText -match '(?m)^\s*strict\s*:\s*true\s*$'
        if (-not $hasExplicitStrict -and ($cfgText -match '(?m)^\s*strict\s*:\s*false\s*$') -and ($cfgText -match '(?m)^\s*strict_reason\s*:\s*\S')) {
            $hasExplicitStrict = $true
        }
    }
    if (-not $hasExplicitStrict) { $strictDefaultChange = $true }
}
$isBreaking = ($oldMajor -ne $newMajor) -or ($oldTplVersion -ne '' -and $oldTplVersion -ne $newTplVersion) -or $strictDefaultChange

# Pre-upgrade lint snapshot (using current project docs) with NEW kit bundle from assets (read-only execution against kit assets)
$kitAssetBundle = Join-Path $KitRoot ($BundleRel -replace '/', [System.IO.Path]::DirectorySeparatorChar)
$preLintCmd = @($kitAssetBundle, 'lint', '--repo-root', $ProjectRoot, '--json', '--skip-kit-lock')
$preRaw = & node @preLintCmd 2>&1 | Out-String
$preExit = $LASTEXITCODE
$preErrors = @()
try {
    $pj = $preRaw | ConvertFrom-Json -AsHashtable
    if ($pj -and $pj.ContainsKey('findings') -and $pj['findings']) {
        $preErrors = @($pj['findings'] | Where-Object { $_['severity'] -eq 'error' -and $_['rule_id'] -ne 'GATE-ENV-NO-DOCS' })
    }
} catch {}

if ($isBreaking -and -not $ApplyMigration) {
    $plan = [ordered]@{
        action = 'upgrade'; ok = $false; exitCode = 3; dryRun = $true
        reason = 'BREAKING_UPGRADE_REQUIRES_MIGRATION'
        fromKitVersion = $oldKitVersion; toKitVersion = $newKitVersion
        fromTemplateVersion = $oldTplVersion; toTemplateVersion = $newTplVersion
        strictDefaultChange = $strictDefaultChange
        currentLintErrorsUnderV2Rules = $preErrors.Count
        message = '检测到破坏性契约升级（kit 主版本、模板契约版本变化或默认 strict 授权策略变化）。本次未修改任何项目文件。确认备份后执行：install-kit.ps1 -Action upgrade -ProjectRoot <项目根> -ApplyMigration'
        sampleErrors = @($preErrors | Select-Object -First 20)
    }
    if ($Json) { Write-Output ($plan | ConvertTo-Json -Depth 8) }
    else {
        $oldTplLabel = if ($oldTplVersion) { $oldTplVersion } else { '(v1)' }
        Write-Output "[PREFLIGHT] 破坏性升级预检：$oldKitVersion -> $newKitVersion（模板 $oldTplLabel -> $newTplVersion）"
        Write-Output "  新门禁规则下当前文档已有 error 级问题 $($preErrors.Count) 条（预检不修改任何文件）。"
        Write-Output "  迁移机制说明：migrate 保留正文内容，将未经 v2 签发链验证的旧‘已生效/已签署’文档退回 in_review 并归档到 legacy_review(legacy_unverified=true)，绝不伪造评审人或签字。"
        $preErrors | Select-Object -First 15 | ForEach-Object { Write-Output ("  - " + $_['file'] + " [" + $_['rule_id'] + "] " + $_['message']) }
        Write-Output "  下一步：重新执行本命令并加 -ApplyMigration（所有改动自动备份到 .sdlc-backup/<时间戳>/），随后处理退回项：16 类需 approve 文档走 review-self -> review-prepare -> 独立 Critic -> review-submit -> review-card -> 真人 approve；DELIVERY 必须走编排评审 review-self -> review-prepare -> review-submit -> review-card -> review-card-payload -> 离线签名 -> review-card-sign 后随代码 MR 合入（不走 approve）；TC/BUG/CR 不走 approve（CR 按结论与提出方确认闭环），TC/BUG 须经 review-card -> review-card-payload -> 离线签名 -> review-card-sign 后锁定 reviewed（Agent 环境拒绝）；TC/BUG 以 lint/trace 0 error 与 MR 闭环；G5 DELIVERY 在 strict 与 legacy 均强制校验人类签名终审卡（legacy 仍需 actors.yaml 或 legacy owners.yaml 登记带非占位 public_key 的非作者 human），显式 legacy 仅 G3/lint/docpack 对 TC/BUG 上游按历史状态兼容、不做机器验签。"
    }
    exit 3
}

# Perform upgrade writes (with backups)
$updated = @(); $added = @(); $mergedList = @(); $unchanged = 0; $conflicts = @(); $livingKept = @()
foreach ($rel in $kitFiles) {
    $pol = Get-FilePolicy $rel
    $dst = Get-TargetPath $rel
    $src = Join-Path $KitRoot ($rel -replace '/', [System.IO.Path]::DirectorySeparatorChar)
    $kitHash = Get-Sha256 $src
    if (-not (Test-Path -LiteralPath $dst -PathType Leaf)) {
        if ($pol -eq 'living') { Copy-KitFile $rel } else { Copy-KitFile $rel }
        $added += $rel
        continue
    }
    $curHash = Get-Sha256 $dst
    if ($pol -eq 'managed') {
        $kitText = [System.IO.File]::ReadAllText($src)
        $localText = [System.IO.File]::ReadAllText($dst)
        $merged = Merge-ManagedBlockContent -LocalText $localText -KitText $kitText
        if (($localText -replace [char]13, '').Trim() -ne $merged.Trim()) {
            Backup-TargetFile $rel
            Write-Utf8Lf -Path $dst -Text $merged
            $mergedList += $rel
        } else { $unchanged++ }
        continue
    }
    if ($curHash -eq $kitHash) { $unchanged++; continue }
    if ($pol -eq 'replace') {
        Backup-TargetFile $rel
        Copy-KitFile $rel
        $updated += $rel
    } elseif ($pol -eq 'living') {
        $livingKept += $rel
    } else {
        if ($oldFiles.ContainsKey($rel) -and $oldFiles[$rel]['kitSha256'] -eq $curHash) {
            Backup-TargetFile $rel
            Copy-KitFile $rel
            $updated += $rel
        } else {
            $conflicts += $rel
        }
    }
}

# Obsolete kit-managed files: only auto-remove (move to backup/obsolete) when local file was NOT locally modified
$obsoleteRemoved = @(); $obsoleteKeptModified = @()
foreach ($rel in $oldFiles.Keys) {
    if ($kitSet.ContainsKey($rel)) { continue }
    # Never delete living docs even if removed from kit policy
    $oldPol = if ($oldFiles[$rel].ContainsKey('policy')) { [string]$oldFiles[$rel]['policy'] } else { 'replace' }
    if ($oldPol -eq 'living') { continue }
    $dst = Get-TargetPath $rel
    if (-not (Test-Path -LiteralPath $dst -PathType Leaf)) { continue }
    $oldKitSha = [string]$oldFiles[$rel]['kitSha256']
    if ($oldKitSha -and (Get-Sha256 $dst) -eq $oldKitSha) {
        Backup-TargetFile $rel 'obsolete'
        Remove-Item -LiteralPath $dst -Force
        $obsoleteRemoved += $rel
    } else {
        $obsoleteKeptModified += $rel
    }
}

# 升级落盘后确保 strict 默认策略显式化：缺失 config.yaml 则生成 strict:true；已有 strict:false 缺 reason 则补写 legacy_reason 保留原语义。
$configInitialized = $false
$configReasonAdded = $false
if (-not (Test-Path -LiteralPath $projConfig -PathType Leaf)) {
    $cfgText = @(
        '# 由 install-kit.ps1 upgrade 生成：默认严格研发模式（strict: true）；如需 legacy 兼容请显式写 strict: false + strict_reason。',
        'strict: true',
        'audit_anchor: external',
        'review:',
        '  mode: auto_if_verified',
        '  max_rounds: 3',
        '  human_final_approval: required'
    ) -join [char]10
    Write-Utf8Lf -Path $projConfig -Text $cfgText
    $configInitialized = $true
} else {
    $cfgRaw = [System.IO.File]::ReadAllText($projConfig)
    if (($cfgRaw -match '(?m)^\s*strict\s*:\s*false\s*$') -and -not ($cfgRaw -match '(?m)^\s*strict_reason\s*:\s*\S')) {
        Write-Utf8Lf -Path $projConfig -Text (($cfgRaw.TrimEnd() + [char]10 + 'strict_reason: "legacy opt-out preserved on upgrade; R10 复核后迁移到 strict: true"'))
        $configReasonAdded = $true
    }
}

Write-Manifest (New-Manifest -Old $manifest)

# Run migrate if -ApplyMigration (bundle is now installed in project scripts/)
$migrateResult = $null
if ($ApplyMigration) {
    $mg = Invoke-BundleGate -GateArgs @('migrate', '--write', '--skip-kit-lock')
    $migrateResult = [ordered]@{ exitCode = $mg.exitCode; ok = $mg.ok }
    if ($mg.json) {
        $migrateResult['changed'] = $mg.json['changed']
        $migrateResult['writtenCount'] = $mg.json['writtenCount']
        $migrateResult['warnings'] = @($mg.json['warnings'])
    } else {
        $migrateResult['rawOutput'] = $mg.stdout
    }
    # Keep manifest version metadata accurate even if migrate touched kit-manifest.json
    Write-Manifest (New-Manifest -Old $manifest)
}

# Post-upgrade lint verification using project-installed bundle (skip-kit-lock because migrated docs may still need human action)
$lintCheck = Invoke-BundleGate -GateArgs @('lint', '--skip-kit-lock')
$postErrors = @()
$postWarnings = @()
if ($lintCheck.json -and $lintCheck.json.ContainsKey('findings') -and $lintCheck.json['findings']) {
    $postErrors = @($lintCheck.json['findings'] | Where-Object { $_['severity'] -eq 'error' -and $_['rule_id'] -ne 'GATE-ENV-NO-DOCS' })
    $postWarnings = @($lintCheck.json['findings'] | Where-Object { $_['severity'] -eq 'warning' })
}

# Exit 3 when human/agent follow-up is required (breaking upgrade without migration was handled above; post-upgrade remaining errors require action)
$needAction = ($postErrors.Count -gt 0) -or ($migrateResult -ne $null -and $migrateResult['exitCode'] -ne 0) -or ($conflicts.Count -gt 0 -and $isBreaking)
$exitCode = if ($needAction) { 3 } else { 0 }

$summary = [ordered]@{
    action = 'upgrade'; ok = ($exitCode -eq 0); exitCode = $exitCode
    fromKitVersion = $oldKitVersion; toKitVersion = $newKitVersion
    isBreaking = $isBreaking; strictDefaultChange = $strictDefaultChange; applyMigration = [bool]$ApplyMigration
    configInitialized = $configInitialized; configReasonAdded = $configReasonAdded
    updatedCount = $updated.Count; addedCount = $added.Count; mergedCount = $mergedList.Count
    unchangedCount = $unchanged; seedConflicts = $conflicts; livingKept = $livingKept
    obsoleteRemovedToBackup = $obsoleteRemoved; obsoleteKeptLocalModified = $obsoleteKeptModified
    postLintErrorCount = $postErrors.Count; postLintWarningCount = $postWarnings.Count
    postLintErrors = @($postErrors | Select-Object -First 50)
    migrate = $migrateResult
    backupDir = if ($script:BackupDir) { $script:BackupDir.Substring($ProjectRoot.Length + 1) } else { $null }
}

if ($Json) {
    Write-Output ($summary | ConvertTo-Json -Depth 10)
} else {
    Write-Output "[UPGRADE] kit $($oldKitVersion) → $($newKitVersion)：更新 $($updated.Count)，新增 $($added.Count)，托管块合并 $($mergedList.Count)，未变 $unchanged，seed 冲突保留 $($conflicts.Count)，obsolete 移入备份 $($obsoleteRemoved.Count)（本地已改保留 $($obsoleteKeptModified.Count)）"
    $conflicts | ForEach-Object { Write-Output "  [seed 冲突-保留本地] $_" }
    if ($obsoleteRemoved.Count -gt 0) { $obsoleteRemoved | ForEach-Object { Write-Output "  [obsolete-已备份移除] $_" } }
    if ($migrateResult) { Write-Output "  migrate 执行 exit=$($migrateResult['exitCode'])" }
    Write-Output "  升级后 lint：error=$($postErrors.Count) warning=$($postWarnings.Count)（--skip-kit-lock）"
    $postErrors | Select-Object -First 20 | ForEach-Object { Write-Output ("  - " + $_['file'] + " [" + $_['rule_id'] + "] " + $_['message']) }
    if ($needAction) {
        Write-Output "  [ACTION REQUIRED, exit 3] kit 文件已就位，但上述文档违规或迁移后退回评审项需处理后重新评审；16 类需签发文档由真人 approve，其余类型按非 approve 闭环处理。"
        Write-Output "  签发流程（仅限 requiresApprovalSignature=true 的 16 类文档）：node docs/00-governance/scripts/sdlc-gate.cjs review-self --file <文档> --role <R#> --actor <作者> -> review-prepare --file <文档> --skill <技能名> --role <R#> --actor <作者> --run <Run Lease id> -> Critic 独立评审 -> review-submit --file <文档> --report <critic.json> --role <R#> --actor <评审派发人> -> review-card --file <文档> -> 真人 approval-payload 签名 -> approve --file <文档> --signer <actors.yaml 登记的非作者真人姓名> --role <R#> --date <YYYY-MM-DD> --signature <签名文件|base64>"
        Write-Output "  非签发类型：DELIVERY/TC/BUG/CR 走编排评审自检->review-prepare->独立评审->review-submit->review-card -> review-card-payload -> 非作者人类离线签名 -> review-card-sign 形成人类签名终审卡后随 MR 合入（不走 approve；TC/BUG 签后写 reviewed，DELIVERY/CR 不改 status；Agent 环境拒绝）；G5 DELIVERY 在 strict 与 legacy 均强制校验该人类签名终审卡（legacy 仍需 actors.yaml 或 legacy owners.yaml 登记带非占位 public_key 的非作者 human），显式 legacy 仅 G3/lint/docpack 对 TC/BUG 上游按历史状态兼容、不做机器验签；review-status accepted 未生成卡：签发型 human_final_review_and_approve / 非签发型 generate_review_card；重新生成 review-card 会改变 card_sha256 使旧人类签名失效；REVIEW 由 review-submit 自动生成。"
    } else {
        Write-Output '  [OK] 升级完成且 v2.0 门禁无 error（exit 0）。'
    }
    Show-BackupNote
}
exit $exitCode

#requires -Version 7.0
<#
.SYNOPSIS
  v4.0 kit 快照自检（只读，exit 0/1）。

.DESCRIPTION
  校验单一事实源与 kit 快照一致、无旧流程资产残留：
  1. 版本：contracts/meta.json = manifest.yaml = kit-policy.json = package.json = 4.1.0，templateVersion = v4.0
  2. 技能：manifest 列出 17 个 sdlc-* 技能，SKILL.md < 8192B，frontmatter name/description/version 正确
  3. kit 模板：22 份模板（原 21 类交付物不删减 + 新增 TASKLIST 活清单）+ README.md，模板 template_version = v4.0
  4. kit 规范：17 份规范 + AGENTS.md（共 18 个 .md）
  5. kit 脚本：仅 sdlc-gate.cjs（无旧 .ps1 包装/sdlc-context.cjs）
  6. 旧流程文件（governance-seeds/ownership-matrix/ssot-rules/error-codes/review-prompt 等）不存在
  7. kit/contracts 与仓库 contracts 镜像一致（sync-kit-contracts.mjs --check）
  8. Codegen 零漂移与 types/section-specs 逐节对应

.EXAMPLE
  pwsh -NoProfile -File scripts/verify-kit.ps1
#>
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
try {
    [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
    $OutputEncoding = [System.Text.UTF8Encoding]::new($false)
} catch { }

$PackRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$KitRoot = Join-Path $PackRoot 'sdlc-install/assets/kit'
$PolicyPath = Join-Path $PackRoot 'sdlc-install/assets/kit-policy.json'
$ManifestPath = Join-Path $PackRoot 'manifest.yaml'
$MetaPath = Join-Path $PackRoot 'contracts/meta.json'
$TypesPath = Join-Path $PackRoot 'contracts/docs/types.json'
$SpecsPath = Join-Path $PackRoot 'contracts/docs/section-specs.json'
$PkgPath = Join-Path $PackRoot 'tools/gate/package.json'

$fail = [System.Collections.Generic.List[string]]::new()
function Fail { param([string]$m) $fail.Add($m) | Out-Null; Write-Output "[FAIL] $m" }
function Pass { param([string]$m) Write-Output "[OK] $m" }
function Read-Json { param([string]$p) return (Get-Content -LiteralPath $p -Raw -Encoding UTF8 | ConvertFrom-Json -AsHashtable) }
function Get-Text { param([string]$p) return [System.IO.File]::ReadAllText($p, [System.Text.UTF8Encoding]::new($false)) }
function Rel-Kit { param([string]$p) return ($p.Substring($KitRoot.TrimEnd('\', '/').Length + 1) -replace '\\', '/') }

# ---------- 1. 版本一致性 ----------
$meta = Read-Json $MetaPath
$policy = Read-Json $PolicyPath
$pkg = Read-Json $PkgPath
$manifestText = Get-Text $ManifestPath
$mVer = if ($manifestText -match '(?m)^version:\s*"([^"]+)"') { $Matches[1] } else { '' }
$mKitVer = if ($manifestText -match '(?m)^kitVersion:\s*"([^"]+)"') { $Matches[1] } else { '' }
if ([string]$meta.packVersion -ne '4.1.0' -or [string]$meta.kitVersion -ne '4.1.0' -or [string]$meta.templateVersion -ne 'v4.0') {
    Fail "contracts/meta.json 版本异常：pack=$($meta.packVersion) kit=$($meta.kitVersion) template=$($meta.templateVersion)（期望 4.1.0 / 4.1.0 / v4.0）"
} else { Pass "contracts/meta.json 版本：pack 4.1.0 / kit 4.1.0 / template v4.0" }
if ($mVer -ne [string]$meta.packVersion -or $mKitVer -ne [string]$meta.kitVersion) {
    Fail "manifest.yaml 版本不一致：version=$mVer kitVersion=$mKitVer"
} else { Pass "manifest.yaml 版本与 meta.json 一致" }
if ([string]$policy.packVersion -ne [string]$meta.packVersion -or [string]$policy.kitVersion -ne [string]$meta.kitVersion -or [string]$policy.templateVersion -ne [string]$meta.templateVersion) {
    Fail "kit-policy.json 版本不一致：$($policy.packVersion)/$($policy.kitVersion)/$($policy.templateVersion)"
} else { Pass "kit-policy.json 版本与 meta.json 一致（templateVersion=$($policy.templateVersion)）" }
if ([string]$pkg.version -ne [string]$meta.packVersion) { Fail "tools/gate/package.json version=$($pkg.version) 与 packVersion 不一致" } else { Pass "tools/gate/package.json version 与 packVersion 一致" }

# ---------- 2. 17 个技能 ----------
$skillsBlock = [regex]::Match($manifestText, '(?ms)^skills:\s*\r?\n((?:\s*-\s*.+\r?\n?)+)').Groups[1].Value
$skills = @([regex]::Matches($skillsBlock, '(?m)^\s*-\s*([a-z0-9-]+)\s*$') | ForEach-Object { $_.Groups[1].Value } | Sort-Object -Unique)
if ($skills.Count -ne 17) { Fail "manifest.yaml 应声明 17 个技能，实际 $($skills.Count)" } else { Pass "manifest.yaml 声明 17 个技能（全部 sdlc- 前缀）" }
foreach ($s in $skills) {
    if ($s -notmatch '^sdlc-[a-z0-9-]+$') { Fail "技能名缺少 sdlc- 前缀：$s"; continue }
    $skillPath = Join-Path $PackRoot "$s/SKILL.md"
    if (-not (Test-Path -LiteralPath $skillPath -PathType Leaf)) { Fail "缺少技能文件：$s/SKILL.md"; continue }
    $bytes = (Get-Item -LiteralPath $skillPath).Length
    if ($bytes -ge 8192) { Fail "$s/SKILL.md 体积 $bytes 字节，必须 < 8192" }
    $txt = Get-Text $skillPath
    if (-not $txt.StartsWith('---')) { Fail "$s/SKILL.md frontmatter 首行必须为 ---"; continue }
    $end = $txt.IndexOf("`n---", 3)
    if ($end -lt 0) { Fail "$s/SKILL.md frontmatter 缺少结束 ---"; continue }
    $head = $txt.Substring(0, $end)
    if ($head -notmatch "(?m)^name:\s*$([regex]::Escape($s))\s*$") { Fail "$s/SKILL.md frontmatter name 与目录名不一致" }
    if ($head -notmatch '(?m)^description:\s*\S') { Fail "$s/SKILL.md frontmatter 缺少 description" }
    if ($head -notmatch "(?m)^version:\s*`"?$([regex]::Escape([string]$meta.packVersion))`"?\s*$") { Fail "$s/SKILL.md frontmatter version 必须为 $($meta.packVersion)" }
}
$actualSkillDirs = @(Get-ChildItem -LiteralPath $PackRoot -Directory | Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName 'SKILL.md') -PathType Leaf } | ForEach-Object { $_.Name } | Sort-Object -Unique)
$unregistered = @($actualSkillDirs | Where-Object { $skills -notcontains $_ })
$missingDirs = @($skills | Where-Object { $actualSkillDirs -notcontains $_ })
if ($unregistered.Count -gt 0) { Fail "存在未在 manifest 登记的 SKILL.md 目录：$($unregistered -join ', ')" }
if ($missingDirs.Count -gt 0) { Fail "manifest 技能目录缺失：$($missingDirs -join ', ')" }
if ($unregistered.Count -eq 0 -and $missingDirs.Count -eq 0 -and $skills.Count -eq 17) { Pass "技能目录与 manifest 一一对应（17 个），SKILL.md 均 < 8192B 且 frontmatter version=$($meta.packVersion)" }
foreach ($legacy in @('grilling', 'test-driven-development')) {
    if (Test-Path -LiteralPath (Join-Path $PackRoot $legacy)) { Fail "仓库根不应存在未加前缀的旧技能目录：$legacy" }
}

# ---------- 3. kit 模板 22 + README ----------
$types = Read-Json $TypesPath
$typeKeys = @($types.types.Keys)
if ($typeKeys.Count -ne 22) { Fail "contracts/docs/types.json 文档类型应为 22（原 21 类交付物不删减 + 新增 TASKLIST 活清单），实际 $($typeKeys.Count)" }
$expectedTemplates = @($typeKeys | ForEach-Object { [string]$types.types[$_].template } | Sort-Object -Unique)
$kitTplDir = Join-Path $KitRoot 'docs/00-governance/templates'
$actualTplMd = @(Get-ChildItem -LiteralPath $kitTplDir -File -Filter '*.md' -ErrorAction SilentlyContinue | ForEach-Object { $_.Name } | Sort-Object)
$expectedTplAll = @(($expectedTemplates + @('README.md')) | Sort-Object -Unique)
if ($expectedTemplates.Count -ne 22) { Fail "types.json 模板数应为 22，实际 $($expectedTemplates.Count)" }
$tplMissing = @($expectedTplAll | Where-Object { $actualTplMd -notcontains $_ })
$tplExtra = @($actualTplMd | Where-Object { $expectedTplAll -notcontains $_ })
if ($tplMissing.Count -gt 0) { Fail "kit 模板缺失：$($tplMissing -join ', ')" }
if ($tplExtra.Count -gt 0) { Fail "kit 模板目录存在多余 .md：$($tplExtra -join ', ')" }
if ($tplMissing.Count -eq 0 -and $tplExtra.Count -eq 0) { Pass "kit 模板 22 份（原 21 类交付物不删减 + 新增 TASKLIST 活清单）+ README.md（无多余/缺失）" }
$badVer = @()
foreach ($t in $expectedTemplates) {
    $tp = Join-Path $kitTplDir $t
    if (-not (Test-Path -LiteralPath $tp -PathType Leaf)) { continue }
    $raw = Get-Text $tp
    if ($raw -notmatch "(?m)^template_version:\s*$([regex]::Escape([string]$meta.templateVersion))\s*$") { $badVer += $t }
}
if ($badVer.Count -gt 0) { Fail "以下模板 template_version 不是 $($meta.templateVersion)：$($badVer -join ', ')" } else { Pass "22 份模板 template_version 均为 $($meta.templateVersion)" }

# ---------- 4. kit 规范 17 + AGENTS.md ----------
$stdDir = Join-Path $KitRoot 'docs/standards'
$stdFiles = @(Get-ChildItem -LiteralPath $stdDir -File -Filter '*.md' -ErrorAction SilentlyContinue | ForEach-Object { $_.Name } | Sort-Object)
if ($stdFiles.Count -ne 18) { Fail "kit 规范库 .md 应为 18（17 份规范 + AGENTS.md），实际 $($stdFiles.Count)" }
elseif ($stdFiles -notcontains 'AGENTS.md') { Fail 'kit 规范库缺少 AGENTS.md' }
else { Pass 'kit 规范库 18 个 .md（17 份规范 + AGENTS.md）' }

# ---------- 5. kit 脚本仅 sdlc-gate.cjs ----------
$scriptDir = Join-Path $KitRoot 'docs/00-governance/scripts'
$scriptFiles = @(Get-ChildItem -LiteralPath $scriptDir -File -Force -ErrorAction SilentlyContinue | ForEach-Object { $_.Name } | Sort-Object)
if (($scriptFiles -join ',') -ne 'sdlc-gate.cjs') { Fail "kit scripts 目录必须仅含 sdlc-gate.cjs，实际：$($scriptFiles -join ', ')" }
else { Pass 'kit scripts 仅含 sdlc-gate.cjs（无旧包装脚本/sdlc-context.cjs）' }

# ---------- 6. kit 核心文件与旧流程文件 ----------
$mustExist = @(
    '.gitattributes', 'AGENTS.md', 'README.md', 'docs/README.md', 'docs/00-governance/traceability-matrix.md',
    'docs/00-governance/templates/README.md', 'docs/00-governance/scripts/sdlc-gate.cjs'
)
foreach ($rel in $mustExist) {
    if (-not (Test-Path -LiteralPath (Join-Path $KitRoot ($rel -replace '/', [System.IO.Path]::DirectorySeparatorChar)) -PathType Leaf)) { Fail "kit 缺少核心文件：$rel" }
}
if ($fail.Count -eq 0) { Pass 'kit 核心文件齐全（AGENTS/README/docs README/矩阵/模板索引/门禁）' }
$legacyRel = @(
    'docs/00-governance/governance-seeds',
    'docs/00-governance/ownership-matrix.md',
    'docs/00-governance/ssot-rules.md',
    'docs/00-governance/design-decisions.md',
    'docs/00-governance/error-codes.yaml',
    'docs/00-governance/templates/review-prompt.md',
    'docs/00-governance/scripts/sdlc-context.cjs',
    'docs/00-governance/scripts/doc-lint.ps1',
    'docs/00-governance/scripts/doc-inventory.ps1',
    'docs/00-governance/scripts/check-traceability.ps1',
    'docs/00-governance/scripts/check-req-layering.ps1',
    'docs/00-governance/scripts/docpack.ps1',
    'docs/00-governance/scripts/build-dependency-index.ps1',
    'docs/00-governance/scripts/sync-standards.ps1',
    'docs/examples',
    'contracts/roles',
    'contracts/cards',
    'contracts/cards.generated.json',
    'contracts/context-baselines.json',
    'contracts/conventions/status-machines.json'
)
$legacyFound = @()
foreach ($rel in $legacyRel) {
    if (Test-Path -LiteralPath (Join-Path $KitRoot ($rel -replace '/', [System.IO.Path]::DirectorySeparatorChar))) { $legacyFound += $rel }
}
if ($legacyFound.Count -gt 0) { Fail "kit 残留旧流程文件：$($legacyFound -join ', ')" } else { Pass 'kit 无旧流程资产残留（governance-seeds/ownership-matrix/ssot-rules/error-codes/review-prompt/旧包装脚本等）' }

# ---------- 7. kit/contracts 镜像 ----------
$syncOut = (& node (Join-Path $PackRoot 'scripts/sync-kit-contracts.mjs') --check 2>&1 | Out-String)
if ($LASTEXITCODE -ne 0) { Fail "kit/contracts 与仓库 contracts 不一致：$($syncOut.Trim())" }
else { Pass "kit/contracts 与仓库 contracts 镜像一致（$((($syncOut -split "`n") | Select-Object -First 1).Trim())）" }

# ---------- 8. types / section-specs 对应 ----------
$specs = Read-Json $SpecsPath
$specKeys = @($specs.types.Keys)
$missingSpec = @($typeKeys | Where-Object { $specKeys -notcontains $_ })
$extraSpec = @($specKeys | Where-Object { $typeKeys -notcontains $_ })
if ($missingSpec.Count -gt 0 -or $extraSpec.Count -gt 0) { Fail "section-specs 与 types 类型集合不一致：缺少=$($missingSpec -join ',') 多余=$($extraSpec -join ',')" }
else {
    $secBad = @()
    foreach ($k in $typeKeys) {
        $spec = $specs.types[$k]
        if (-not $spec.ContainsKey('sections') -or $null -eq $spec.sections -or $spec.sections.Count -eq 0) { $secBad += $k; continue }
        foreach ($h2 in @($types.types[$k].h2)) {
            if (-not $spec.sections.ContainsKey($h2)) { $secBad += "$k#missing:$h2"; break }
        }
    }
    if ($secBad.Count -gt 0) { Fail "section-specs 章节不完整：$($secBad -join ', ')" }
    else { Pass 'types.json 22 类（原 21 类交付物不删减 + 新增 TASKLIST 活清单）与 section-specs.json 逐节规范一一对应' }
}

# ---------- 9. Codegen 零漂移 ----------
$genOut = (& node (Join-Path $PackRoot 'tools/codegen/generate.mjs') --check 2>&1 | Out-String)
if ($LASTEXITCODE -ne 0) { Fail "codegen --check 失败：$($genOut.Trim())" } else { Pass 'Codegen 生成物与 contracts 零漂移（模板/模板索引/SKILL/版本元数据）' }

# ---------- 10. kit 文本文件行尾统一 LF ----------
$badEol = @()
foreach ($f in @(Get-ChildItem -LiteralPath $KitRoot -Recurse -File -Force)) {
    $bytes = [System.IO.File]::ReadAllBytes($f.FullName)
    $hasNul = $false
    foreach ($b in $bytes) { if ($b -eq 0) { $hasNul = $true; break } }
    if ($hasNul) { continue }
    for ($i = 1; $i -lt $bytes.Length; $i++) {
        if ($bytes[$i] -eq 10 -and $bytes[$i - 1] -eq 13) { $badEol += (Rel-Kit $f.FullName); break }
    }
}
if ($badEol.Count -gt 0) { Fail "kit 资产文本存在 CRLF（须统一 LF）：$($badEol -join ', ')" }
else { Pass 'kit 文本资产行尾统一为 LF（跨机 kitSha256 稳定）' }

if ($fail.Count -gt 0) {
    Write-Output "校验失败：$($fail.Count) 项"
    exit 1
}
Write-Output '校验通过'
exit 0

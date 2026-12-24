#requires -Version 7.0
<#
.SYNOPSIS
技能包自检：kit 快照与本仓库 docs/ 是否一致、manifest 与目录/技能头是否一致。

.DESCRIPTION
开发期校验脚本，只读。检查：
  1. manifest.yaml 与 kit-policy.json 的版本一致
  2. manifest 列出的技能目录均存在且 SKILL.md 的 name 与目录名一致
  3. kit 快照中的 docs/** 与本仓库 docs/** 哈希一致（README.md 为 kit 种子豁免），并反向检查仓库受管文件均已同步进 kit
  4. kit 快照清单数量：规范库 .md 18 个（17 份规范 + AGENTS.md 索引）、模板 21 份、脚本 7 个

.EXAMPLE
pwsh sdlc-skills/scripts/verify-kit.ps1
#>
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$PackRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$RepoRoot = (Resolve-Path -LiteralPath (Join-Path $PackRoot '..')).Path
$KitRoot = Join-Path $PackRoot 'sdlc-install\assets\kit'
$PolicyPath = Join-Path $PackRoot 'sdlc-install\assets\kit-policy.json'
$ManifestPath = Join-Path $PackRoot 'manifest.yaml'

$fail = New-Object System.Collections.Generic.List[string]
function Fail { param([string]$m) $fail.Add($m); Write-Output "[FAIL] $m" }
function Pass { param([string]$m) Write-Output "[OK] $m" }

function Get-Sha256 {
    param([string]$Path)
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try { return (([System.BitConverter]::ToString($sha.ComputeHash([System.IO.File]::ReadAllBytes($Path))) -replace '-', '').ToLowerInvariant()) }
    finally { $sha.Dispose() }
}

# manifest
$manifestText = Get-Content -LiteralPath $ManifestPath -Raw -Encoding UTF8
$ver = if ($manifestText -match '(?m)^version:\s*"?([^"\r\n]+)"?') { $Matches[1].Trim() } else { '' }
$kitVer = if ($manifestText -match '(?m)^kitVersion:\s*"?([^"\r\n]+)"?') { $Matches[1].Trim() } else { '' }
$skillsBlock = [regex]::Match($manifestText, '(?ms)^skills:\s*\r?\n((?:\s*-\s*.+\r?\n?)+)').Groups[1].Value
$skills = @([regex]::Matches($skillsBlock, '(?m)^\s*-\s*([^\r\n#]+)') | ForEach-Object { $_.Groups[1].Value.Trim() })

$policy = Get-Content -LiteralPath $PolicyPath -Raw -Encoding UTF8 | ConvertFrom-Json -AsHashtable
if ($ver -ne [string]$policy['packVersion']) { Fail "manifest version=$ver 与 kit-policy packVersion=$($policy['packVersion']) 不一致" } else { Pass "版本一致：pack $ver" }
if ($kitVer -ne [string]$policy['kitVersion']) { Fail "manifest kitVersion=$kitVer 与 kit-policy kitVersion=$($policy['kitVersion']) 不一致" } else { Pass "kit 版本一致：$kitVer" }

# skills
if ($skills.Count -eq 0) { Fail 'manifest.yaml 未列出 skills' }
foreach ($s in $skills) {
    $dir = Join-Path $PackRoot $s
    $skillMd = Join-Path $dir 'SKILL.md'
    if (-not (Test-Path -LiteralPath $skillMd -PathType Leaf)) { Fail "技能缺少 SKILL.md：$s"; continue }
    $headLines = @(Get-Content -LiteralPath $skillMd -Encoding UTF8 -TotalCount 12)
    if ($headLines.Count -lt 4 -or $headLines[0].Trim() -ne '---') {
        Fail "技能 $s 的 SKILL.md frontmatter 格式不合法：首行必须为 ---"
        continue
    }
    $endIdx = -1
    for ($i = 1; $i -lt $headLines.Count; $i++) { if ($headLines[$i].Trim() -eq '---') { $endIdx = $i; break } }
    if ($endIdx -lt 0) { Fail "技能 $s 的 SKILL.md frontmatter 缺少结束分隔符 ---"; continue }
    $head = ($headLines[1..($endIdx - 1)]) -join "`n"
    if ($head -notmatch "(?m)^name:\s*$([regex]::Escape($s))\s*$") { Fail "技能 $s 的 frontmatter name 与目录名不一致" }
    if ($head -notmatch '(?m)^description:\s*\S') { Fail "技能 $s 缺少 frontmatter description" }
}
$actualSkillDirs = @(Get-ChildItem -LiteralPath $PackRoot -Directory | Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName 'SKILL.md') -PathType Leaf } | ForEach-Object { $_.Name })
foreach ($d in $actualSkillDirs) { if ($skills -notcontains $d) { Fail "技能目录未在 manifest.yaml 登记：$d" } }
foreach ($s in $skills) {
    if ($s -notmatch '^sdlc-[a-z0-9-]+$') { Fail "技能名必须带 sdlc- 前缀（防同名冲突）：$s" }
}
foreach ($req in @('sdlc-grilling', 'sdlc-test-driven-development')) {
    if ($skills -notcontains $req) { Fail "manifest 缺少内置技能：$req" }
}
if (-not (Test-Path -LiteralPath (Join-Path $PackRoot 'sdlc-test-driven-development\writing-good-tests.md') -PathType Leaf)) { Fail 'sdlc-test-driven-development 缺少 writing-good-tests.md' }
foreach ($legacyDir in @('grilling', 'test-driven-development')) {
    if (Test-Path -LiteralPath (Join-Path $PackRoot $legacyDir)) { Fail "仓库根目录不应再存在未加前缀的旧技能目录：$legacyDir" }
}
if ($skills.Count -gt 0) { Pass "技能目录与 manifest 对应：$($skills.Count) 个（全部 sdlc- 前缀，含内置 sdlc-grilling、sdlc-test-driven-development）" }

# kit counts
$stdCount = @(Get-ChildItem -LiteralPath (Join-Path $KitRoot 'docs\standards') -File -Filter '*.md' -ErrorAction SilentlyContinue).Count
$tplCount = @(Get-ChildItem -LiteralPath (Join-Path $KitRoot 'docs\00-governance\templates') -File -Filter '*template.md' -ErrorAction SilentlyContinue).Count
$scriptCount = @(Get-ChildItem -LiteralPath (Join-Path $KitRoot 'docs\00-governance\scripts') -File -Filter '*.ps1' -ErrorAction SilentlyContinue).Count
if ($stdCount -ne 18) { Fail "kit 规范库 .md 数量应为 18（17 份规范 + AGENTS.md 索引），实际 $stdCount" } else { Pass 'kit 规范库 .md 18 个（17 份规范 + AGENTS.md 索引）' }
if ($tplCount -ne 21) { Fail "kit 模板数量应为 21，实际 $tplCount" } else { Pass 'kit 模板 21 份' }
if ($scriptCount -ne 7) { Fail "kit 脚本数量应为 7，实际 $scriptCount" } else { Pass 'kit 脚本 7 个' }

# kit vs repo（开发仓库模式：kit 快照须与上级仓库 docs/ 及 AGENTS.md 镜像一致；独立仓库模式跳过）
$HasExternalRepo = (Test-Path -LiteralPath (Join-Path $RepoRoot 'AGENTS.md') -PathType Leaf) -and
    (Test-Path -LiteralPath (Join-Path $RepoRoot 'docs\00-governance\templates') -PathType Container)
$kitPrefixLen = $KitRoot.TrimEnd('\', '/').Length + 1
if ($HasExternalRepo) {
    $diff = 0; $checked = 0
    foreach ($f in Get-ChildItem -LiteralPath $KitRoot -Recurse -File -Force) {
        $rel = ($f.FullName.Substring($kitPrefixLen) -replace '\\', '/')
        if ($rel -eq 'README.md') { continue }  # kit 种子文件，允许与仓库根 README 不同
        $repoFile = Join-Path $RepoRoot ($rel -replace '/', [System.IO.Path]::DirectorySeparatorChar)
        if (-not (Test-Path -LiteralPath $repoFile -PathType Leaf)) { Fail "kit 文件在仓库中不存在：$rel"; $diff++; continue }
        $checked++
        if ((Get-Sha256 $f.FullName) -ne (Get-Sha256 $repoFile)) { Fail "kit 快照与仓库不一致：$rel"; $diff++ }
    }
    if ($diff -eq 0) { Pass "kit 快照与仓库 docs/ 及 AGENTS.md 一致（比对 $checked 个文件）" }

    # repo -> kit 反向覆盖检查：仓库受管文件不得遗漏同步
    $managedRepoFiles = [System.Collections.Generic.List[string]]::new()
    foreach ($rel in @('AGENTS.md', 'docs/README.md', 'docs/00-governance/design-decisions.md', 'docs/00-governance/ownership-matrix.md', 'docs/00-governance/ssot-rules.md', 'docs/00-governance/traceability-matrix.md')) {
        $full = Join-Path $RepoRoot ($rel -replace '/', [System.IO.Path]::DirectorySeparatorChar)
        if (Test-Path -LiteralPath $full -PathType Leaf) { $managedRepoFiles.Add($full) }
        else { Fail "仓库缺少受管文件：$rel" }
    }
    foreach ($relDir in @('docs/00-governance/templates', 'docs/00-governance/scripts', 'docs/standards', 'docs/examples')) {
        $dir = Join-Path $RepoRoot ($relDir -replace '/', [System.IO.Path]::DirectorySeparatorChar)
        if (Test-Path -LiteralPath $dir -PathType Container) {
            foreach ($f in Get-ChildItem -LiteralPath $dir -Recurse -File -Force) { $managedRepoFiles.Add($f.FullName) }
        }
        else { Fail "仓库缺少受管目录：$relDir" }
    }
    $reverseMissing = 0; $reverseChecked = 0
    foreach ($rf in $managedRepoFiles) {
        $rel = ([System.IO.Path]::GetRelativePath($RepoRoot, $rf) -replace '\\', '/')
        $kitFile = Join-Path $KitRoot ($rel -replace '/', [System.IO.Path]::DirectorySeparatorChar)
        $reverseChecked++
        if (-not (Test-Path -LiteralPath $kitFile -PathType Leaf)) {
            Fail "仓库受管文件未同步进 kit：$rel"
            $reverseMissing++
        }
    }
    if ($reverseMissing -eq 0) { Pass "仓库受管文件均已纳入 kit 反向校验（检查 $reverseChecked 个文件）" }
}
else {
    Pass '独立仓库模式：kit 快照即唯一事实源（跳过与外部开发仓库的镜像比对）'
}
if (-not (Test-Path -LiteralPath (Join-Path $KitRoot 'README.md') -PathType Leaf)) { Fail 'kit 缺少 README.md 种子' }
foreach ($rel in @('AGENTS.md', 'docs/README.md', 'docs/00-governance/ownership-matrix.md', 'docs/00-governance/ssot-rules.md', 'docs/00-governance/templates/README.md', 'docs/00-governance/scripts/doc-lint.ps1')) {
    if (-not (Test-Path -LiteralPath (Join-Path $KitRoot ($rel -replace '/', '\')) -PathType Leaf)) { Fail "kit 缺少核心文件：$rel" }
}

# policy coverage
foreach ($prefix in @('docs/00-governance/templates/', 'docs/00-governance/scripts/', 'docs/standards/')) {
    if (@($policy['replacePrefixes']) -notcontains $prefix) { Fail "kit-policy 缺少 replacePrefixes：$prefix" }
}
foreach ($lf in @($policy['livingFiles'])) {
    if (-not (Test-Path -LiteralPath (Join-Path $KitRoot ($lf -replace '/', '\')) -PathType Leaf)) { Fail "kit 缺少活文档种子：$lf" }
}

if ($fail.Count -gt 0) { Write-Output "校验失败：$($fail.Count) 项"; exit 1 }
Write-Output '校验通过'
exit 0
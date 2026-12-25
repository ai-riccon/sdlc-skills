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
$KitRoot = Join-Path $PackRoot 'sdlc-install/assets/kit'
$PolicyPath = Join-Path $PackRoot 'sdlc-install/assets/kit-policy.json'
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
if (-not (Test-Path -LiteralPath (Join-Path $PackRoot 'sdlc-test-driven-development/writing-good-tests.md') -PathType Leaf)) { Fail 'sdlc-test-driven-development 缺少 writing-good-tests.md' }
foreach ($legacyDir in @('grilling', 'test-driven-development')) {
    if (Test-Path -LiteralPath (Join-Path $PackRoot $legacyDir)) { Fail "仓库根目录不应再存在未加前缀的旧技能目录：$legacyDir" }
}
if ($skills.Count -gt 0) { Pass "技能目录与 manifest 对应：$($skills.Count) 个（全部 sdlc- 前缀，含内置 sdlc-grilling、sdlc-test-driven-development）" }

# kit counts
$stdCount = @(Get-ChildItem -LiteralPath (Join-Path $KitRoot 'docs/standards') -File -Filter '*.md' -ErrorAction SilentlyContinue).Count
$tplCount = @(Get-ChildItem -LiteralPath (Join-Path $KitRoot 'docs/00-governance/templates') -File -Filter '*template.md' -ErrorAction SilentlyContinue).Count
$scriptCount = @(Get-ChildItem -LiteralPath (Join-Path $KitRoot 'docs/00-governance/scripts') -File -Filter '*.ps1' -ErrorAction SilentlyContinue).Count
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
    if (-not (Test-Path -LiteralPath (Join-Path $KitRoot ($rel -replace '/', [System.IO.Path]::DirectorySeparatorChar)) -PathType Leaf)) { Fail "kit 缺少核心文件：$rel" }
}

# policy coverage
foreach ($prefix in @('contracts/', 'docs/00-governance/templates/', 'docs/00-governance/scripts/', 'docs/standards/')) {
    if (@($policy['replacePrefixes']) -notcontains $prefix) { Fail "kit-policy 缺少 replacePrefixes：$prefix" }
}
foreach ($lf in @($policy['livingFiles'])) {
    if (-not (Test-Path -LiteralPath (Join-Path $KitRoot ($lf -replace '/', [System.IO.Path]::DirectorySeparatorChar)) -PathType Leaf)) { Fail "kit 缺少活文档种子：$lf" }
}
# 只读契约副本随 kit 分发（policy_sha256 / 受保护路径 / 评审角色矩阵在安装项目内可执行）
$KitContracts = Join-Path $KitRoot 'contracts'
$RepoContracts = Join-Path $PackRoot 'contracts'
if (-not (Test-Path -LiteralPath $KitContracts -PathType Container)) { Fail 'kit 缺少 contracts/ 只读副本（kit-policy replacePrefixes 含 contracts/）' }
elseif (Test-Path -LiteralPath $RepoContracts -PathType Container) {
    $contractDiff = 0; $contractCount = 0
    $kitCPrefix = $KitContracts.TrimEnd('\', '/').Length + 1
    foreach ($f in Get-ChildItem -LiteralPath $KitContracts -Recurse -File -Force) {
        $rel = $f.FullName.Substring($kitCPrefix) -replace '\\', '/'
        $repoFile = Join-Path $RepoContracts ($rel -replace '/', [System.IO.Path]::DirectorySeparatorChar)
        $contractCount++
        if (-not (Test-Path -LiteralPath $repoFile -PathType Leaf)) { Fail "kit/contracts 文件在仓库 contracts/ 不存在：$rel"; $contractDiff++; continue }
        if ((Get-Sha256 $f.FullName) -ne (Get-Sha256 $repoFile)) { Fail "kit/contracts 与仓库 contracts 不一致：$rel"; $contractDiff++ }
    }
    foreach ($rf in Get-ChildItem -LiteralPath $RepoContracts -Recurse -File -Force) {
        $rel = [System.IO.Path]::GetRelativePath($RepoContracts, $rf.FullName) -replace '\\', '/'
        if (-not (Test-Path -LiteralPath (Join-Path $KitContracts ($rel -replace '/', [System.IO.Path]::DirectorySeparatorChar)) -PathType Leaf)) { Fail "仓库 contracts 文件未同步进 kit/contracts：$rel"; $contractDiff++ }
    }
    if ($contractDiff -eq 0) { Pass "kit/contracts 只读副本与仓库 contracts/ 完全一致（$contractCount 个文件）" }
}

# v2.1: dist↔src stamp、dist↔kit bundle、codegen 零漂移、模板 section-spec 完整性
$DistGate = Join-Path $PackRoot 'tools/gate/dist/sdlc-gate.cjs'
$DistCtx = Join-Path $PackRoot 'tools/gate/dist/sdlc-context.cjs'
$KitGate = Join-Path $KitRoot 'docs/00-governance/scripts/sdlc-gate.cjs'
$KitCtx = Join-Path $KitRoot 'docs/00-governance/scripts/sdlc-context.cjs'
foreach ($rel in @('tools/gate/dist/sdlc-gate.cjs', 'tools/gate/dist/sdlc-context.cjs', 'tools/gate/dist/src.sha256')) {
    if (-not (Test-Path -LiteralPath (Join-Path $PackRoot ($rel -replace '/', [System.IO.Path]::DirectorySeparatorChar)) -PathType Leaf)) { Fail "缺少构建产物：$rel（请运行 node tools/gate/scripts/build.mjs）" }
}
if ((Test-Path -LiteralPath $DistGate -PathType Leaf) -and (Test-Path -LiteralPath $KitGate -PathType Leaf)) {
    if ((Get-Sha256 $DistGate) -ne (Get-Sha256 $KitGate)) { Fail 'kit sdlc-gate.cjs 与 dist 不一致（dist↔kit 漂移，请重新 build）' }
    else { Pass 'kit sdlc-gate.cjs 与 dist 哈希一致' }
}
if ((Test-Path -LiteralPath $DistCtx -PathType Leaf) -and (Test-Path -LiteralPath $KitCtx -PathType Leaf)) {
    if ((Get-Sha256 $DistCtx) -ne (Get-Sha256 $KitCtx)) { Fail 'kit sdlc-context.cjs 与 dist 不一致（dist↔kit 漂移，请重新 build）' }
    else { Pass 'kit sdlc-context.cjs 与 dist 哈希一致' }
}
$srcStamp = Join-Path $PackRoot 'tools/gate/dist/src.sha256'
if (Test-Path -LiteralPath $srcStamp -PathType Leaf) {
    $stampOut = (& node (Join-Path $PackRoot 'scripts/verify-dist-src.mjs') 2>&1 | Out-String)
    if ($LASTEXITCODE -ne 0) { Fail "dist 与 src 不一致：$($stampOut.Trim())" }
    else { Pass 'dist 与 src 内容戳一致（src.sha256 匹配）' }
}
else { Fail '缺少 tools/gate/dist/src.sha256（请运行 node tools/gate/scripts/build.mjs）' }
$tplDir = Join-Path $KitRoot 'docs/00-governance/templates'
$tplFiles = @(Get-ChildItem -LiteralPath $tplDir -File -Filter '*template.md' -ErrorAction SilentlyContinue)
$badTplVer = @($tplFiles | Where-Object { (Get-Content -LiteralPath $_.FullName -Raw -Encoding UTF8) -notmatch '(?m)^template_version:\s*v2\.1\s*$' })
if ($badTplVer.Count -gt 0) { Fail "以下模板缺少 template_version: v2.1：$((@($badTplVer | ForEach-Object Name)) -join ', ')" } else { Pass "21 份模板均标注 template_version: v2.1" }
$specCheck = (& node -e "const fs=require('fs'),path=require('path');const root=process.argv[1];const t=JSON.parse(fs.readFileSync(path.join(root,'contracts/docs/types.json'),'utf8'));const s=JSON.parse(fs.readFileSync(path.join(root,'contracts/docs/section-specs.json'),'utf8'));const a=Object.keys(t.types).sort();const b=Object.keys(s.types).sort();const miss=a.filter(k=>!b.includes(k));const empty=a.filter(k=>!(s.types[k]&&s.types[k].sections&&Object.keys(s.types[k].sections).length));if(miss.length||empty.length||a.length!==21){console.error('types='+a.length+' missingSpec='+miss.join(',')+' emptySpec='+empty.join(','));process.exit(1)};process.stdout.write('ok');" $PackRoot 2>&1)
if ($LASTEXITCODE -ne 0) { Fail "section-specs 与 types 不完整：$specCheck" } else { Pass 'types.json 21 类文档与 section-specs.json 逐节规范一一对应' }
foreach ($rel in @('contracts/docs/types.json', 'contracts/conventions/status-machines.json')) {
    $j = Get-Content -LiteralPath (Join-Path $PackRoot ($rel -replace '/', [System.IO.Path]::DirectorySeparatorChar)) -Raw -Encoding UTF8 | ConvertFrom-Json -AsHashtable
    if ($rel -like '*types.json') {
        $missing = @($j['types'].Keys | Where-Object { -not $j['types'][$_].ContainsKey('authorRoles') -or -not $j['types'][$_].ContainsKey('signerRoles') -or -not $j['types'][$_].ContainsKey('requiredUpstream') -or -not $j['types'][$_].ContainsKey('requiredSections') -or -not $j['types'][$_].ContainsKey('readabilityRubric') -or -not $j['types'][$_].ContainsKey('allowSkipRule') })
        if ($missing.Count -gt 0) { Fail "types.json 缺少 v2.1 权限/上游/可读性字段：$($missing -join ', ')" } else { Pass 'types.json 21 类均含 authorRoles/signerRoles/requiredUpstream/requiredSections/readabilityRubric/allowSkipRule' }
    } else {
        $missing = @('tc', 'actor', 'runLease', 'handoff', 'exception', 'bugClosure' | Where-Object { -not $j.ContainsKey($_) })
        if ($missing.Count -gt 0) { Fail "status-machines.json 缺少 v2.1 状态：$($missing -join ', ')" } else { Pass 'status-machines.json 含 TC reviewed/actor/runLease/handoff/exception/bugClosure' }
    }
}
$genCheck = (& node (Join-Path $PackRoot 'tools/codegen/generate.mjs') --check 2>&1 | Select-Object -Last 1)
if ($LASTEXITCODE -ne 0) { Fail "codegen --check 失败：$genCheck" } else { Pass 'codegen 生成物与 contracts 零漂移' }
$consCheck = (& node (Join-Path $PackRoot 'tools/codegen/check-consistency.mjs') 2>&1 | Out-String)
if ($LASTEXITCODE -ne 0 -or $consCheck -notmatch '"ok":\s*true') { Fail 'check-consistency 未通过' } else { Pass '契约/模板/技能引用一致性通过（check-consistency ok=true）' }
$legacyPattern = 'doc-lint\.ps1|feature/TASK-|contracts/roles/roles\.json'
$legacyHits = @(Get-ChildItem -Path (Join-Path $PackRoot 'sdlc-*') -Recurse -File -Include '*.md' -ErrorAction SilentlyContinue | Select-String -Pattern $legacyPattern -List)
if ($legacyHits.Count -gt 0) { Fail "发现旧引用（$legacyPattern）：$((@($legacyHits | ForEach-Object Path) | Select-Object -First 5) -join ', ')" } else { Pass '技能与 references 未发现已废弃旧引用（doc-lint.ps1/feature\/TASK-/旧 roles.json）' }
if (-not (Test-Path -LiteralPath (Join-Path $tplDir 'review-prompt.md') -PathType Leaf)) { Fail '缺少独立评审固定模板 templates/review-prompt.md' } else { Pass '独立评审固定模板 templates/review-prompt.md 存在' }

if ($fail.Count -gt 0) { Write-Output "校验失败：$($fail.Count) 项"; exit 1 }
Write-Output '校验通过'
exit 0
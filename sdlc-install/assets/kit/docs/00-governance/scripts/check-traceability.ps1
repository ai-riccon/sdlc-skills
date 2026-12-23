#requires -Version 7.0
<#
.SYNOPSIS
双向追溯预检：检查受治理文档内部引用、追溯矩阵映射、迭代/验收状态与关键上下游链路。

.DESCRIPTION
只读脚本，不修改任何文件。扫描 docs/requirements、design、tasks、testing、project、operations，
并读取 docs/00-governance/traceability-matrix.md。无受治理文档时直接通过（示例矩阵不参与校验）。

检查内容：
1. 受治理文档中的 PRD/MOD/FEAT/TD/ADR/API/DB/UIUX/TASK/TP/TR/INC/SEC 引用必须有对应文档或已登记外部文档；
2. FR/BR/AC/TC/BUG 引用必须有定义（来自需求文档/测试用例/缺陷登记）；
3. 追溯矩阵主表：每条真实 FEAT 行状态合法且不重复；行内编号可解析；每个 FEAT 已入矩阵；
4. 自上而下覆盖：待测试/已验收/已上线 FEAT 必须有用例集并覆盖全部 AC；已验收/已上线必须有 TR；已上线必须有发布计划；
5. 自下而上覆盖：已生效任务包、测试报告、缺陷、故障复盘/安全事件必须在矩阵中有登记（草稿为警告）；
6. 关键头部/上游字段：MOD 所属总纲、FEAT 所属模块、UIUX 对应特性、TD 对应 MOD+FEAT、API/DB 所属技术方案、
   TASK 所属特性、TC 特性、TR 测试计划/用例集、发布计划测试报告。

.PARAMETER Strict
把草稿类警告也视为失败（用于迭代收尾/发布前的严格检查）。

.PARAMETER RequireComplete
要求追溯矩阵 §2“双向追溯与覆盖检查”的结论全部为“是/不适用”；存在部分、否或待填即失败（用于发布前完成度门禁）。

.EXAMPLE
pwsh docs/00-governance/scripts/check-traceability.ps1
pwsh docs/00-governance/scripts/check-traceability.ps1 -Strict
pwsh docs/00-governance/scripts/check-traceability.ps1 -RequireComplete
#>
[CmdletBinding()]
param(
    [switch]$Strict,
    [switch]$RequireComplete
)

$ErrorActionPreference = 'Stop'
$RepoRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..\..\..')).Path
$docsRoot = Join-Path $RepoRoot 'docs'

$errors = [System.Collections.Generic.List[string]]::new()
$warnings = [System.Collections.Generic.List[string]]::new()

function Add-Error([string]$msg) { $script:errors.Add($msg) | Out-Null }
function Add-Warn([string]$msg) { $script:warnings.Add($msg) | Out-Null }

function Get-RelPath {
    param([string]$Full)
    return ([System.IO.Path]::GetRelativePath($RepoRoot, $Full) -replace '\\', '/')
}

function Get-HeaderFields {
    param([string]$Full)
    $h = [ordered]@{}
    $lines = Get-Content -LiteralPath $Full -Encoding UTF8 -TotalCount 90
    foreach ($line in $lines) {
        if ($line -match '^\s*##\s') { break }
        foreach ($m in [regex]::Matches($line, '\*\*(.+?)\*\*\s*[：:]\s*([^\r\n]*)')) {
            $k = $m.Groups[1].Value.Trim()
            $v = ($m.Groups[2].Value -split '\*\*')[0].Trim().TrimEnd('　').Trim()
            if ($k -and -not $h.Contains($k)) { $h[$k] = $v }
        }
    }
    return $h
}

function Get-FirstValue {
    param($Header, [string[]]$Keys)
    foreach ($k in $Keys) {
        if ($Header.Contains($k) -and -not [string]::IsNullOrWhiteSpace([string]$Header[$k])) {
            return ([string]$Header[$k]).Trim()
        }
    }
    return ''
}

function Get-DocType {
    param([string]$Full, $Header)
    $rel = (Get-RelPath $Full).ToLowerInvariant()
    $name = [System.IO.Path]::GetFileName($Full).ToLowerInvariant()
    if ($rel -match '^docs/requirements/prd-\d{3}-.+\.md$') { return 'PRD' }
    if ($rel -match '^docs/requirements/[^/]+/[^/]+-mod\.md$') { return 'MOD' }
    if ($rel -match '^docs/requirements/[^/]+/[^/]+-feat-\d{2}-.+\.md$') { return 'FEAT' }
    if ($rel -match '^docs/design/[^/]+/') {
        if ($name -match '-td-\d{3}-') { return 'TD' }
        if ($name -match '-adr-\d{4}-') { return 'ADR' }
        if ($name -match '-api-\d{3}-') { return 'API' }
        if ($name -match '-db-\d{3}-') { return 'DB' }
        if ($name -match '-uiux-\d{3}-') { return 'UIUX' }
        return $null
    }
    if ($rel -match '^docs/tasks/[^/]+/[^/]+/') {
        if ($Header.Contains('任务包编号')) { return 'TASK' }
        if ($Header.Contains('任务包')) { return 'DELIVERY' }
        return $null
    }
    if ($rel -match '^docs/testing/[^/]+/') {
        if ($name -match '-tp-\d{3}-') { return 'TP' }
        if ($name -match '-test-cases\.md$') { return 'TC' }
        if ($name -match '-tr-') { return 'TR' }
        if ($name -match '-bugs\.md$') { return 'BUG' }
        return $null
    }
    if ($rel -match '^docs/project/') {
        if ($name -match '-iteration-plan\.md$') { return 'ITER' }
        if ($name -match '-release-plan\.md$') { return 'RELEASE' }
        return $null
    }
    if ($rel -match '^docs/operations/') {
        if ($name -eq 'ops-runbook.md') { return 'RUNBOOK' }
        if ($name -match '(^|-)inc-') { return 'INCIDENT' }
        if ($name -match '(^|-)sec-') { return 'SECURITY' }
        return $null
    }
    return $null
}

function Get-DocCode {
    param([string]$Type, [string]$Full, $Header)
    switch ($Type) {
        'ADR' {
            $first = Get-Content -LiteralPath $Full -Encoding UTF8 -TotalCount 1
            if ($first -match 'ADR-\d{4}') { return $Matches[0] }
            if ([System.IO.Path]::GetFileName($Full) -match 'ADR-\d{4}') { return $Matches[0] }
            return ''
        }
        'DELIVERY' { return (Get-FirstValue $Header @('任务包')) }
        'ITER' { return (Get-FirstValue $Header @('迭代编号')) }
        'RELEASE' { return (Get-FirstValue $Header @('版本号')) }
        'TC' { return '' }
        'BUG' { return '' }
        'RUNBOOK' { return '' }
        'TASK' {
            $raw = Get-FirstValue $Header @('任务包编号')
            if ($raw -match 'TASK-[A-Za-z][A-Za-z0-9]*-\d{2}-\d{2}') { return $Matches[0] }
            return $raw
        }
        'CR' { return (Get-FirstValue $Header @('请求编号')) }
        'TR' { return (Get-FirstValue $Header @('报告编号')) }
        'INCIDENT' { return (Get-FirstValue $Header @('故障编号')) }
        'SECURITY' { return (Get-FirstValue $Header @('事件编号')) }
        default { return (Get-FirstValue $Header @('编号', '特性编号')) }
    }
}

function Get-IdTokens {
    param([string]$Text, [string]$Pattern)
    $set = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
    if ([string]::IsNullOrWhiteSpace($Text)) { return @() }
    foreach ($m in [regex]::Matches($Text, $Pattern)) { [void]$set.Add($m.Value) }
    return @($set)
}

function Split-MdRow {
    param([string]$Line)
    $s = $Line.Trim()
    if ($s.StartsWith('|')) { $s = $s.Substring(1) }
    if ($s.EndsWith('|')) { $s = $s.Substring(0, $s.Length - 1) }
    return @($s -split '\|' | ForEach-Object { $_.Trim() })
}

function Test-MatrixHasId {
    param([string]$Text, [string]$Id)
    if ([string]::IsNullOrWhiteSpace($Text) -or [string]::IsNullOrWhiteSpace($Id)) { return $false }
    $exact = '(?<![A-Za-z0-9-])' + [regex]::Escape($Id) + '(?![A-Za-z0-9-])'
    if ($Text -match $exact) { return $true }
    # 支持矩阵中的区间/枚举简写：xxx-01~03、xxx-001/002
    if ($Id -match '^(?<prefix>.+-)(?<num>\d{2,3})$') {
        $prefix = $Matches['prefix']
        $num = [int]$Matches['num']
        $rangePattern = [regex]::Escape($prefix) + '(\d{2,3})\s*(?:[~～至到]|[-/])\s*(\d{2,3})'
        foreach ($m in [regex]::Matches($Text, $rangePattern)) {
            $a = [int]$m.Groups[1].Value
            $b = [int]$m.Groups[2].Value
            if ($num -ge [math]::Min($a, $b) -and $num -le [math]::Max($a, $b)) { return $true }
        }
    }
    return $false
}

$docIdPattern = '(?<![A-Za-z0-9-])(?:PRD-\d{3}|MOD-[A-Za-z][A-Za-z0-9]*|FEAT-[A-Za-z][A-Za-z0-9]*-\d{2}|TD-[A-Za-z][A-Za-z0-9]*-\d{3}|ADR-\d{4}|API-[A-Za-z][A-Za-z0-9]*-\d{3}|DB-[A-Za-z][A-Za-z0-9]*-\d{3}|UIUX-[A-Za-z][A-Za-z0-9]*-\d{3}|TASK-[A-Za-z][A-Za-z0-9]*-\d{2}-\d{2}|TP-[A-Za-z][A-Za-z0-9]*-\d{3}|TR-[A-Za-z][A-Za-z0-9]*-[A-Za-z0-9][A-Za-z0-9._-]*|INC-\d{8}-\d{2}|SEC-\d{8}-\d{2})(?![A-Za-z0-9-])'
$inlineIdPattern = '(?<![A-Za-z0-9-])(?:FR|BR|AC)-[A-Za-z][A-Za-z0-9]*-\d{2}-\d{2}(?![A-Za-z0-9-])|(?<![A-Za-z0-9-])TC-[A-Za-z][A-Za-z0-9]*-\d{2}-\d{3}(?![A-Za-z0-9-])|(?<![A-Za-z0-9-])BUG-[A-Za-z][A-Za-z0-9]*-\d{3}(?![A-Za-z0-9-])'
$acPattern = '(?<![A-Za-z0-9-])AC-[A-Za-z][A-Za-z0-9]*-\d{2}-\d{2}(?![A-Za-z0-9-])'
$featPattern = '(?<![A-Za-z0-9-])FEAT-[A-Za-z][A-Za-z0-9]*-\d{2}(?![A-Za-z0-9-])'
$modPattern = '(?<![A-Za-z0-9-])MOD-[A-Za-z][A-Za-z0-9]*(?![A-Za-z0-9-])'
$trPattern = '(?<![A-Za-z0-9-])TR-[A-Za-z][A-Za-z0-9]*-[A-Za-z0-9][A-Za-z0-9._-]*(?![A-Za-z0-9-])'
$tpPattern = '(?<![A-Za-z0-9-])TP-[A-Za-z][A-Za-z0-9]*-\d{3}(?![A-Za-z0-9-])'
$tcPattern = '(?<![A-Za-z0-9-])TC-[A-Za-z][A-Za-z0-9]*-\d{2}-\d{3}(?![A-Za-z0-9-])'
$taskPattern = '(?<![A-Za-z0-9-])TASK-[A-Za-z][A-Za-z0-9]*-\d{2}-\d{2}(?![A-Za-z0-9-])'

function Get-TrCoverageText {
    param([string]$Content)
    if ([string]::IsNullOrWhiteSpace($Content)) { return '' }
    $m = [regex]::Match($Content, '(?m)^\|\s*覆盖特性\s*\|\s*([^|\r\n]+)\|')
    if ($m.Success) { return $m.Groups[1].Value.Trim() }
    $m2 = [regex]::Match($Content, '\*\*覆盖特性\*\*\s*[：:]\s*([^\r\n]+)')
    if ($m2.Success) { return $m2.Groups[1].Value.Trim() }
    return $Content
}

function Get-TrCoveredFeatIds {
    param([string]$Content)
    $text = Get-TrCoverageText $Content
    if ([string]::IsNullOrWhiteSpace($text)) { return @() }
    $cleaned = [regex]::Replace($text, '(不覆盖|未覆盖|不含|不包括|不涉及)[^；;。\r\n|]*', '')
    return @(Get-IdTokens $cleaned $featPattern)
}

$docs = @()
$seen = @{}
$scanRoots = @()
foreach ($d in 'requirements', 'design', 'tasks', 'testing', 'project', 'operations') {
    $p = Join-Path $docsRoot $d
    if (Test-Path -LiteralPath $p) { $scanRoots += $p }
}
foreach ($root in $scanRoots) {
    foreach ($f in @(Get-ChildItem -LiteralPath $root -Recurse -File -Filter '*.md' -ErrorAction SilentlyContinue)) {
        $full = $f.FullName
        if ($full -match '\\(templates|standards|examples|reviews|changes|\.archive|\.mcp-cache)\\') { continue }
        if ($seen.ContainsKey($full)) { continue }
        $seen[$full] = $true
        $header = Get-HeaderFields $full
        $type = Get-DocType -Full $full -Header $header
        if (-not $type) { continue }
        $code = Get-DocCode -Type $type -Full $full -Header $header
        $content = Get-Content -LiteralPath $full -Raw -Encoding UTF8
        if ($null -eq $content) { $content = '' }
        $docs += [pscustomobject]@{
            Type = $type
            Code = $code
            Status = (Get-FirstValue $header @('状态', '文档状态'))
            Header = $header
            Content = $content
            Path = $full
            RelPath = (Get-RelPath $full)
        }
    }
}

if ($docs.Count -eq 0) {
    Write-Output '[OK] 未发现受治理文档，跳过追溯校验。'
    exit 0
}

$docCodes = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
$inlineIds = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
$allowedIds = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
$releaseVersions = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
$featDocs = @()
$featCodes = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
$trDocs = @()
$tcDocs = @()
$bugDocs = @()
$releaseDocs = @()
$taskDocs = @()
$eventDocs = @()

foreach ($d in $docs) {
    switch ($d.Type) {
        'PRD' { if ($d.Code) { [void]$docCodes.Add($d.Code) } }
        'MOD' { if ($d.Code) { [void]$docCodes.Add($d.Code) } }
        'FEAT' { if ($d.Code) { [void]$docCodes.Add($d.Code); [void]$featCodes.Add($d.Code); $featDocs += $d } }
        'TD' { if ($d.Code) { [void]$docCodes.Add($d.Code) } }
        'ADR' { if ($d.Code) { [void]$docCodes.Add($d.Code) } }
        'API' { if ($d.Code) { [void]$docCodes.Add($d.Code) } }
        'DB' { if ($d.Code) { [void]$docCodes.Add($d.Code) } }
        'UIUX' { if ($d.Code) { [void]$docCodes.Add($d.Code) } }
        'TASK' { if ($d.Code) { [void]$docCodes.Add($d.Code); $taskDocs += $d } }
        'TP' { if ($d.Code) { [void]$docCodes.Add($d.Code) } }
        'TR' { if ($d.Code) { [void]$docCodes.Add($d.Code); $trDocs += $d } }
        'RELEASE' { if ($d.Code) { [void]$releaseVersions.Add($d.Code); $releaseDocs += $d } }
        'INCIDENT' { if ($d.Code) { [void]$docCodes.Add($d.Code); $eventDocs += $d } }
        'SECURITY' { if ($d.Code) { [void]$docCodes.Add($d.Code); $eventDocs += $d } }
    }
}
foreach ($d in $docs) {
    if ($d.Type -in @('FEAT', 'MOD')) {
        foreach ($id in (Get-IdTokens $d.Content $inlineIdPattern)) {
            if ($id -match '^(FR|BR|AC)-') { [void]$inlineIds.Add($id) }
        }
    }
    if ($d.Type -eq 'TC') {
        $tcDocs += $d
        foreach ($id in (Get-IdTokens $d.Content $tcPattern)) { [void]$inlineIds.Add($id) }
    }
    if ($d.Type -eq 'BUG') {
        $bugDocs += $d
        foreach ($id in (Get-IdTokens $d.Content 'BUG-[A-Za-z][A-Za-z0-9]*-\d{3}')) { [void]$inlineIds.Add($id) }
    }
}
# 外部平台已登记文档编号视作合法引用（正文不在仓库）
$readmePath = Join-Path $docsRoot 'README.md'
if (Test-Path -LiteralPath $readmePath) {
    $readmeText = Get-Content -LiteralPath $readmePath -Raw -Encoding UTF8
    $inExt = $false
    $extText = ''
    foreach ($line in ($readmeText -split "`r?`n")) {
        if ($line -match '^##\s+3[\.、\s]') { $inExt = $true; continue }
        if ($inExt -and $line -match '^##\s+') { break }
        if ($inExt) { $extText += $line + "`n" }
    }
    foreach ($id in (Get-IdTokens $extText $docIdPattern)) { [void]$docCodes.Add($id) }
    foreach ($id in (Get-IdTokens $extText $inlineIdPattern)) { [void]$inlineIds.Add($id) }
}
foreach ($id in $docCodes) { [void]$allowedIds.Add($id) }
foreach ($id in $inlineIds) { [void]$allowedIds.Add($id) }

# 1. 文档内部引用检查
foreach ($d in $docs) {
    $effective = ($d.Status -eq '已生效')
    $sev = if ($effective) { 'error' } else { 'warn' }
    foreach ($id in (Get-IdTokens $d.Content $docIdPattern)) {
        if ($d.Code -and $id -ieq $d.Code) { continue }
        if (-not $allowedIds.Contains($id)) {
            $msg = "$($d.RelPath) 引用了不存在的编号 $id"
            if ($effective) { Add-Error $msg } else { Add-Warn $msg }
        }
    }
    foreach ($id in (Get-IdTokens $d.Content $inlineIdPattern)) {
        if (-not $allowedIds.Contains($id)) {
            $msg = "$($d.RelPath) 引用了不存在的需求/用例/缺陷编号 $id"
            if ($effective) { Add-Error $msg } else { Add-Warn $msg }
        }
    }
}

# 2. 关键头部/上游字段检查
function Test-RequiredHeaderToken {
    param($Doc, [string[]]$Keys, [string]$Pattern, [string]$Label)
    $val = Get-FirstValue $Doc.Header $Keys
    $ok = $false
    if ($val) {
        foreach ($m in [regex]::Matches($val, $Pattern)) { if ($allowedIds.Contains($m.Value)) { $ok = $true; break } }
    }
    if (-not $ok) {
        $msg = "$($Doc.RelPath) 头部缺少有效的 $Label"
        if ($Doc.Status -eq '已生效') { Add-Error $msg } else { Add-Warn $msg }
    }
}
foreach ($d in $docs) {
    switch ($d.Type) {
        'PRD' { }
        'MOD' { Test-RequiredHeaderToken $d @('所属总纲') '(?<![A-Za-z0-9-])PRD-\d{3}(?![A-Za-z0-9-])' '所属总纲 PRD 编号' }
        'FEAT' { Test-RequiredHeaderToken $d @('所属模块') $modPattern '所属模块 MOD 编号' }
        'UIUX' { Test-RequiredHeaderToken $d @('对应特性') $featPattern '对应特性 FEAT 编号' }
        'TD' {
            Test-RequiredHeaderToken $d @('对应需求') $modPattern '对应需求 MOD 编号'
            Test-RequiredHeaderToken $d @('对应需求') $featPattern '对应需求 FEAT 编号'
        }
        'API' { Test-RequiredHeaderToken $d @('所属技术方案') '(?<![A-Za-z0-9-])TD-[A-Za-z][A-Za-z0-9]*-\d{3}(?![A-Za-z0-9-])' '所属技术方案 TD 编号' }
        'DB' { Test-RequiredHeaderToken $d @('所属技术方案') '(?<![A-Za-z0-9-])TD-[A-Za-z][A-Za-z0-9]*-\d{3}(?![A-Za-z0-9-])' '所属技术方案 TD 编号' }
        'TASK' { Test-RequiredHeaderToken $d @('所属特性') $featPattern '所属特性 FEAT 编号' }
        'TC' { Test-RequiredHeaderToken $d @('特性') $featPattern '特性 FEAT 编号' }
        'TR' {
            $okTp = $d.Content -match $tpPattern
            $okTc = ($d.Content -match $tcPattern) -or ($d.Content -match 'test-cases')
            $okFeat = @(Get-TrCoveredFeatIds $d.Content).Count -gt 0
            if (-not ($okTp -and $okTc -and $okFeat)) {
                $msg = "$($d.RelPath) 测试报告 §1 缺少测试计划 TP / 测试用例集 TC / 覆盖特性 FEAT 引用"
                if ($d.Status -eq '已生效') { Add-Error $msg } else { Add-Warn $msg }
            }
        }
        'RELEASE' {
            if ($d.Status -eq '已生效' -and ($d.Content -notmatch $trPattern)) {
                Add-Error "$($d.RelPath) 已生效发布计划未引用测试报告 TR 编号"
            }
        }
    }
}

# 3. 追溯矩阵解析
$matrixPath = Join-Path $docsRoot '00-governance/traceability-matrix.md'
$coverageTotal = 0
$coveragePass = 0
$coveragePartial = 0
$coverageNo = 0
$coverageTodo = 0
if (-not (Test-Path -LiteralPath $matrixPath)) {
    Add-Error '缺少 docs/00-governance/traceability-matrix.md'
} else {
    $matrixContent = Get-Content -LiteralPath $matrixPath -Raw -Encoding UTF8
    # §2 覆盖完成度统计（与结构校验分开报告，避免“结构通过”被误读为“覆盖达标”）
    $sec2Lines = @()
    $inSec2 = $false
    foreach ($line in ($matrixContent -split "`r?`n")) {
        if ($line -match '^##\s+2[\.、\s]') { $inSec2 = $true; continue }
        if ($inSec2 -and $line -match '^##\s+') { break }
        if ($inSec2 -and $line.Trim().StartsWith('|')) { $sec2Lines += $line }
    }
    foreach ($line in $sec2Lines) {
        $cells = Split-MdRow $line
        if ($cells.Count -lt 3) { continue }
        if (($cells -join '') -match '^[:\-\s]+$') { continue }
        $conclusion = $cells[2].Trim()
        if ($conclusion -eq '结论' -or [string]::IsNullOrWhiteSpace($conclusion) -or $conclusion -eq '—') { continue }
        $coverageTotal++
        if ($conclusion -match '^(是|不适用)') { $coveragePass++ }
        elseif ($conclusion -match '^部分') { $coveragePartial++ }
        elseif ($conclusion -match '^否') { $coverageNo++ }
        else { $coverageTodo++ }
    }
    $mainLines = @()
    $inMain = $false
    foreach ($line in ($matrixContent -split "`r?`n")) {
        if ($line -match '^##\s+1[\.、\s]') { $inMain = $true; continue }
        if ($inMain -and $line -match '^##\s+') { break }
        if ($inMain -and $line.Trim().StartsWith('|')) { $mainLines += $line }
    }
    if ($mainLines.Count -lt 2) {
        Add-Error '追溯矩阵缺少 §1 主追溯表'
    } else {
        $headerCells = Split-MdRow $mainLines[0]
        $col = @{}
        for ($i = 0; $i -lt $headerCells.Count; $i++) {
            $h = $headerCells[$i]
            if ($h -match '^模块$') { $col['模块'] = $i }
            elseif ($h -match '^特性') { $col['特性'] = $i }
            elseif ($h -match '^功能需求') { $col['功能需求'] = $i }
            elseif ($h -match '^业务规则') { $col['业务规则'] = $i }
            elseif ($h -match '^验收标准') { $col['验收标准'] = $i }
            elseif ($h -match '^技术方案') { $col['技术方案'] = $i }
            elseif ($h -match '^接口') { $col['接口'] = $i }
            elseif ($h -match '^数据表') { $col['数据表'] = $i }
            elseif ($h -match '^任务包') { $col['任务包'] = $i }
            elseif ($h -match '^代码提交') { $col['代码提交'] = $i }
            elseif ($h -match '^用例') { $col['用例'] = $i }
            elseif ($h -match '^测试报告') { $col['测试报告'] = $i }
            elseif ($h -match '^缺陷') { $col['缺陷'] = $i }
            elseif ($h -match '^发布版本') { $col['发布版本'] = $i }
            elseif ($h -match '^状态') { $col['状态'] = $i }
        }
        foreach ($need in '模块', '特性', '功能需求', '业务规则', '验收标准', '技术方案', '接口', '数据表', '任务包', '代码提交', '用例', '测试报告', '缺陷', '发布版本', '状态') {
            if (-not $col.ContainsKey($need)) { Add-Error "追溯矩阵 §1 缺少列：$need" }
        }
        $allowedStatus = @('待评审', '待开发', '开发中', '待测试', '已验收', '已上线', '已废弃')
        $featureRow = @{}
        for ($i = 1; $i -lt $mainLines.Count; $i++) {
            $cells = Split-MdRow $mainLines[$i]
            if ($cells.Count -eq 0) { continue }
            if (($cells -join '') -match '^[:\-\s]+$') { continue }
            function Get-Cell([int]$Idx) {
                if ($Idx -ge 0 -and $Idx -lt $cells.Count) { return $cells[$Idx] } else { return '' }
            }
            $featCell = if ($col.ContainsKey('特性')) { Get-Cell $col['特性'] } else { '' }
            $featId = ''
            $fm = [regex]::Match($featCell, $featPattern)
            if ($fm.Success) { $featId = $fm.Value }
            if (-not $featId -or -not $featCodes.Contains($featId)) { continue } # 模板/示例行跳过
            if ($featureRow.ContainsKey($featId)) {
                Add-Error "追溯矩阵中特性 $featId 出现多行；同一特性多迭代应保持一行并在任务包列登记全部任务包"
                continue
            }
            $statusCell = if ($col.ContainsKey('状态')) { Get-Cell $col['状态'] } else { '' }
            if ([string]::IsNullOrWhiteSpace($statusCell) -or $statusCell -match '待填|<') {
                Add-Error "追溯矩阵中特性 $featId 缺少有效状态"
            } elseif ($allowedStatus -notcontains $statusCell.Trim()) {
                Add-Error "追溯矩阵中特性 $featId 状态非法：$statusCell"
            }
            $rowText = ($cells -join ' | ')
            foreach ($id in (Get-IdTokens $rowText $docIdPattern)) {
                if (-not $allowedIds.Contains($id)) { Add-Error "追溯矩阵特性 $featId 行引用了不存在的编号 $id" }
            }
            foreach ($id in (Get-IdTokens $rowText $inlineIdPattern)) {
                if (-not $allowedIds.Contains($id)) { Add-Error "追溯矩阵特性 $featId 行引用了不存在的需求/用例/缺陷编号 $id" }
            }
            $relCell = if ($col.ContainsKey('发布版本')) { Get-Cell $col['发布版本'] } else { '' }
            if ($relCell -and $relCell -notmatch '^[—\-–\s]*$') {
                $knownRel = $false
                foreach ($rv in $releaseVersions) { if ($relCell -match [regex]::Escape($rv)) { $knownRel = $true; break } }
                if (-not $knownRel -and $releaseVersions.Count -gt 0) { Add-Warn "追溯矩阵中特性 $featId 的发布版本 $relCell 未找到对应发布计划" }
            }
            $featureRow[$featId] = [pscustomobject]@{
                Feat = $featId
                Status = $statusCell.Trim()
                TestReportCell = if ($col.ContainsKey('测试报告')) { Get-Cell $col['测试报告'] } else { '' }
                TaskCell = if ($col.ContainsKey('任务包')) { Get-Cell $col['任务包'] } else { '' }
            }
        }
        foreach ($fd in $featDocs) {
            if (-not $fd.Code) { continue }
            if (-not $featureRow.ContainsKey($fd.Code)) {
                $msg = "特性 $($fd.Code) 未登记在追溯矩阵 §1 主表"
                if ($fd.Status -eq '已生效') { Add-Error $msg } else { Add-Warn $msg }
            }
        }
        # 特性覆盖检查
        foreach ($fd in $featDocs) {
            if (-not $fd.Code -or -not $featureRow.ContainsKey($fd.Code)) { continue }
            $st = $featureRow[$fd.Code].Status
            $featEsc = [regex]::Escape($fd.Code)
            $tcForFeat = @($tcDocs | Where-Object { $_.Content -match $featEsc })
            if ($st -in @('待测试', '已验收', '已上线')) {
                if ($tcForFeat.Count -eq 0) {
                    Add-Error "特性 $($fd.Code) 状态为 $st，但无用例集覆盖（缺少 TC 文档）"
                } else {
                    $acTokens = Get-IdTokens $fd.Content $acPattern
                    $tcText = ($tcForFeat | ForEach-Object { $_.Content }) -join "`n"
                    foreach ($ac in $acTokens) {
                        if ($tcText -notmatch ('(?<![A-Za-z0-9-])' + [regex]::Escape($ac) + '(?![A-Za-z0-9-])')) {
                            Add-Error "特性 $($fd.Code) 的验收标准 $ac 未被任何用例覆盖（状态 $st）"
                        }
                    }
                }
                if ($st -in @('已验收', '已上线')) {
                    $trForFeat = @($trDocs | Where-Object { @(Get-TrCoveredFeatIds $_.Content) -contains $fd.Code })
                    if ($trForFeat.Count -eq 0) { Add-Error "特性 $($fd.Code) 状态为 $st，但无测试报告 TR 覆盖" }
                }
                if ($st -eq '已上线') {
                    $relForFeat = @($releaseDocs | Where-Object { $_.Content -match $featEsc })
                    if ($relForFeat.Count -eq 0) { Add-Error "特性 $($fd.Code) 状态为已上线，但无发布计划覆盖" }
                }
            }
        }
        # 自下而上：任务包、测试报告、缺陷、发布、事件登记
        foreach ($tdoc in $taskDocs) {
            if (-not $tdoc.Code) { continue }
            if (-not (Test-MatrixHasId $matrixContent $tdoc.Code)) {
                $msg = "任务包 $($tdoc.Code) 未在追溯矩阵中登记"
                if ($tdoc.Status -eq '已生效') { Add-Error $msg } else { Add-Warn $msg }
            }
        }
        foreach ($tr in $trDocs) {
            if (-not $tr.Code) { continue }
            if (-not (Test-MatrixHasId $matrixContent $tr.Code)) {
                $msg = "测试报告 $($tr.Code) 未在追溯矩阵中登记"
                if ($tr.Status -eq '已生效') { Add-Error $msg } else { Add-Warn $msg }
            }
            foreach ($fid in (Get-TrCoveredFeatIds $tr.Content)) {
                if ($featureRow.ContainsKey($fid)) {
                    $cell = $featureRow[$fid].TestReportCell
                    if ($cell -notmatch [regex]::Escape($tr.Code)) {
                        $msg = "测试报告 $($tr.Code) 覆盖特性 $fid，但矩阵该特性行『测试报告』列未登记"
                        if ($tr.Status -eq '已生效') { Add-Error $msg } else { Add-Warn $msg }
                    }
                }
            }
        }
        foreach ($bdoc in $bugDocs) {
            foreach ($bugId in (Get-IdTokens $bdoc.Content 'BUG-[A-Za-z][A-Za-z0-9]*-\d{3}')) {
                if (-not (Test-MatrixHasId $matrixContent $bugId)) {
                    $msg = "缺陷 $bugId 未在追溯矩阵中登记"
                    if ($bdoc.Status -eq '已生效') { Add-Error $msg } else { Add-Warn $msg }
                }
            }
        }
        foreach ($rdoc in $releaseDocs) {
            if (-not $rdoc.Code) { continue }
            if ($matrixContent -notmatch [regex]::Escape($rdoc.Code)) {
                $msg = "发布计划 $($rdoc.Code) 未在追溯矩阵发布版本列登记"
                if ($rdoc.Status -eq '已生效') { Add-Warn $msg } else { Add-Warn $msg }
            }
        }
    }

    # §4 事件与改进项追溯
    $eventLines = @()
    $inEvent = $false
    foreach ($line in ($matrixContent -split "`r?`n")) {
        if ($line -match '^##\s+4[\.、\s]') { $inEvent = $true; continue }
        if ($inEvent -and $line -match '^##\s+') { break }
        if ($inEvent -and $line.Trim().StartsWith('|')) { $eventLines += $line }
    }
    $eventCodesInMatrix = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
    if ($eventLines.Count -ge 2) {
        $evHeader = Split-MdRow $eventLines[0]
        $evCol = @{}
        for ($i = 0; $i -lt $evHeader.Count; $i++) {
            if ($evHeader[$i] -match '^事件编号') { $evCol['事件编号'] = $i }
        }
        for ($i = 1; $i -lt $eventLines.Count; $i++) {
            $cells = Split-MdRow $eventLines[$i]
            if ($cells.Count -eq 0) { continue }
            if (($cells -join '') -match '^[:\-\s]+$') { continue }
            $rowText = ($cells -join ' | ')
            $evCell = if ($evCol.ContainsKey('事件编号') -and $evCol['事件编号'] -lt $cells.Count) { $cells[$evCol['事件编号']] } else { '' }
            $em = [regex]::Match($evCell, '(?:INC-\d{8}-\d{2}|SEC-\d{8}-\d{2})')
            if (-not $em.Success) { continue }
            $evId = $em.Value
            if (-not $docCodes.Contains($evId)) { continue }
            [void]$eventCodesInMatrix.Add($evId)
            foreach ($id in (Get-IdTokens $rowText $docIdPattern)) {
                if ($id -ieq $evId) { continue }
                if (-not $allowedIds.Contains($id)) { Add-Error "追溯矩阵 §4 事件 $evId 行引用了不存在的编号 $id" }
            }
            foreach ($id in (Get-IdTokens $rowText $inlineIdPattern)) {
                if (-not $allowedIds.Contains($id)) { Add-Error "追溯矩阵 §4 事件 $evId 行引用了不存在的需求/用例/缺陷编号 $id" }
            }
        }
    }
    foreach ($ev in $eventDocs) {
        if (-not $ev.Code) { continue }
        if (-not $eventCodesInMatrix.Contains($ev.Code)) {
            $msg = "运维事件 $($ev.Code) 未在追溯矩阵 §4 事件与改进项追溯登记"
            if ($ev.Status -eq '已生效') { Add-Error $msg } else { Add-Warn $msg }
        }
    }
}

foreach ($w in $warnings) { Write-Output "[WARN] $w" }
$coverageIncomplete = ($coveragePartial + $coverageNo + $coverageTodo) -gt 0
if ($coverageTotal -gt 0) {
    Write-Output ("[INFO] 追溯矩阵 §2 覆盖完成度：是/不适用 {0}，部分 {1}，否 {2}，待填 {3}（共 {4} 项）。" -f $coveragePass, $coveragePartial, $coverageNo, $coverageTodo, $coverageTotal)
    if ($coverageIncomplete) {
        Write-Output '[INFO] 覆盖完成度未全部达标，详见追溯矩阵 §2；结构校验通过不等于覆盖通过。'
    }
}
if ($RequireComplete -and $coverageTotal -eq 0) {
    Add-Error '追溯矩阵 §2 缺少可判定的覆盖检查项，无法确认覆盖完成度'
}
if ($RequireComplete -and $coverageIncomplete) {
    Add-Error ("追溯矩阵 §2 覆盖完成度未全部达标（部分 {0}、否 {1}、待填 {2}）" -f $coveragePartial, $coverageNo, $coverageTodo)
}
foreach ($e in $errors) { Write-Output "[FAIL] $e" }
Write-Output ''
Write-Output ("受治理文档 {0} 份（FEAT {1}、TASK {2}、TC {3}、TR {4}、BUG 登记 {5}、RELEASE {6}、事件 {7}）；错误 {8} 条，警告 {9} 条。" -f $docs.Count, $featDocs.Count, $taskDocs.Count, $tcDocs.Count, $trDocs.Count, $bugDocs.Count, $releaseDocs.Count, $eventDocs.Count, $errors.Count, $warnings.Count)

if ($errors.Count -gt 0 -or ($Strict -and $warnings.Count -gt 0)) {
    exit 1
}
if ($coverageIncomplete) {
    Write-Output '[OK] 双向追溯结构校验通过（覆盖完成度未全部达标，见上）。'
} else {
    Write-Output '[OK] 双向追溯检查通过。'
}
exit 0
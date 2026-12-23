#requires -Version 7.0
<#
.SYNOPSIS
文档模板自检：头部字段、状态取值、模板章节、占位符、编号重复与接口契约文件。

.DESCRIPTION
只读脚本，供角色技能在交接评审前执行。默认扫描 docs/ 下受治理文档（含 changes 中的 CR 与 reviews 中的评审报告），
不扫描 templates、standards、examples。
错误（[ERROR]）退出码为 1；警告（[WARN]）默认不影响退出码，-Strict 时同样按失败处理。

.PARAMETER Path
要检查的文件或目录；默认受治理文档目录。

.PARAMETER Strict
把警告也视为失败。

.EXAMPLE
pwsh docs/00-governance/scripts/doc-lint.ps1
pwsh docs/00-governance/scripts/doc-lint.ps1 -Path docs/requirements/card/card-feat-01-freeze.md -Strict
#>
[CmdletBinding()]
param(
    [string]$Path = '',
    [switch]$Strict
)

$ErrorActionPreference = 'Stop'
$RepoRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..\..\..')).Path
$TemplateDir = Join-Path $RepoRoot 'docs\00-governance\templates'

$TemplateMap = @{
    PRD      = 'requirement-outline-template.md'
    MOD      = 'module-requirement-template.md'
    FEAT     = 'feature-card-template.md'
    TD       = 'technical-design-template.md'
    ADR      = 'adr-template.md'
    API      = 'api-doc-template.md'
    DB       = 'db-design-template.md'
    UIUX     = 'uiux-spec-template.md'
    TASK     = 'task-pack-template.md'
    DELIVERY = 'delivery-note-template.md'
    TP       = 'test-plan-template.md'
    TC       = 'test-case-template.md'
    TR       = 'test-report-template.md'
    BUG      = 'bug-registry-template.md'
    ITER     = 'iteration-plan-template.md'
    RELEASE  = 'release-plan-template.md'
    RUNBOOK  = 'ops-runbook-template.md'
    INCIDENT = 'incident-review-template.md'
    SECURITY = 'security-incident-template.md'
    CR       = 'change-request-template.md'
    REVIEW   = 'review-report-template.md'
}

$scanRoots = @()
if ([string]::IsNullOrWhiteSpace($Path)) {
    foreach ($d in 'requirements', 'design', 'tasks', 'testing', 'project', 'operations', '00-governance/changes', '00-governance/reviews') {
        $p = Join-Path $RepoRoot (Join-Path 'docs' $d)
        if (Test-Path -LiteralPath $p) { $scanRoots += $p }
    }
}
elseif ([System.IO.Path]::IsPathRooted($Path)) {
    if (-not (Test-Path -LiteralPath $Path)) { Write-Host "[FAIL] 路径不存在：$Path"; exit 2 }
    $scanRoots = @($Path)
}
else {
    $cand = Join-Path (Get-Location).Path $Path
    if (-not (Test-Path -LiteralPath $cand)) { $cand = Join-Path $RepoRoot $Path }
    if (-not (Test-Path -LiteralPath $cand)) { Write-Host "[FAIL] 路径不存在：$Path"; exit 2 }
    $scanRoots = @($cand)
}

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
        if ($Header.Contains($k) -and -not [string]::IsNullOrWhiteSpace([string]$Header[$k])) { return ([string]$Header[$k]).Trim() }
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
    if ($rel -match '^docs/00-governance/changes/cr-\d{8}-\d+.*\.md$') { return 'CR' }
    if ($rel -match '^docs/00-governance/reviews/[^/]+\.md$') { return 'REVIEW' }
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
        'DELIVERY' {
            $raw = Get-FirstValue $Header @('任务包')
            if ($raw -match 'TASK-[A-Za-z][A-Za-z0-9]*-\d{2}-\d{2}') { return $Matches[0] }
            return $raw
        }
        'ITER' { return (Get-FirstValue $Header @('迭代编号')) }
        'RELEASE' { return (Get-FirstValue $Header @('版本号')) }
        'TASK' {
            $raw = Get-FirstValue $Header @('任务包编号')
            if ($raw -match 'TASK-[A-Za-z][A-Za-z0-9]*-\d{2}-\d{2}') { return $Matches[0] }
            return $raw
        }
        'CR' { return (Get-FirstValue $Header @('请求编号')) }
        'REVIEW' { return (Get-FirstValue $Header @('评审编号')) }
        'TR' { return (Get-FirstValue $Header @('报告编号')) }
        'INCIDENT' { return (Get-FirstValue $Header @('故障编号')) }
        'SECURITY' { return (Get-FirstValue $Header @('事件编号')) }
        'BUG' { return '' }
        'RUNBOOK' { return '' }
        'TC' { return '' }
        default { return (Get-FirstValue $Header @('编号', '特性编号')) }
    }
}

function Get-TemplateSections {
    param([string]$TemplateFile)
    $full = Join-Path $TemplateDir $TemplateFile
    if (-not (Test-Path -LiteralPath $full)) { return $null }
    $nums = @()
    foreach ($line in Get-Content -LiteralPath $full -Encoding UTF8) {
        if ($line -match '^##\s+(\d+)[\.、\s]') { $nums += [int]$Matches[1] }
    }
    return @($nums | Sort-Object -Unique)
}

function Get-DocSections {
    param([string]$Full)
    $nums = @()
    foreach ($line in Get-Content -LiteralPath $Full -Encoding UTF8) {
        if ($line -match '^##\s+(\d+)[\.、\s]') { $nums += [int]$Matches[1] }
    }
    return @($nums | Sort-Object -Unique)
}

function Get-SectionLines {
    param([string]$Full, [int]$Number)
    $out = New-Object System.Collections.Generic.List[string]
    $inSec = $false
    foreach ($line in Get-Content -LiteralPath $Full -Encoding UTF8) {
        if ($line -match '^##\s+(\d+)[\.、\s]') {
            if ($inSec) { break }
            if ([int]$Matches[1] -eq $Number) { $inSec = $true }
            continue
        }
        if ($inSec) { $out.Add($line) }
    }
    return $out
}

function Get-FirstTable {
    param($Lines)
    $headers = $null
    $rows = New-Object System.Collections.Generic.List[object]
    $inTable = $false
    foreach ($line in $Lines) {
        if ($line -match '^\s*\|') {
            $trim = $line.Trim()
            if ($trim.StartsWith('|')) { $trim = $trim.Substring(1) }
            if ($trim.EndsWith('|')) { $trim = $trim.Substring(0, $trim.Length - 1) }
            $cells = @($trim -split '\|' | ForEach-Object { $_.Trim() })
            if (-not $inTable) {
                $headers = $cells
                $inTable = $true
                continue
            }
            $isSep = $true
            foreach ($c in $cells) { if ($c -notmatch '^:?-{3,}:?$') { $isSep = $false; break } }
            if ($isSep) { continue }
            $rows.Add($cells)
        }
        elseif ($inTable) { break }
    }
    return [pscustomobject]@{ Headers = $headers; Rows = $rows }
}

function Get-ColIndex {
    param($Headers, [string]$Pattern)
    if ($null -eq $Headers) { return -1 }
    for ($i = 0; $i -lt $Headers.Count; $i++) {
        if ($Headers[$i] -match $Pattern) { return $i }
    }
    return -1
}

function Get-Cell {
    param($Row, [int]$Index)
    if ($Index -lt 0 -or $Index -ge $Row.Count) { return '' }
    return [string]$Row[$Index]
}

$seen = @{}
$files = @()
foreach ($root in $scanRoots) {
    $items = if (Test-Path -LiteralPath $root -PathType Leaf) { @(Get-Item -LiteralPath $root) }
             else { @(Get-ChildItem -LiteralPath $root -Recurse -File -Filter '*.md' -ErrorAction SilentlyContinue) }
    foreach ($f in $items) {
        $full = $f.FullName
        if ($full -match '\\(templates|standards|examples|\.archive|\.mcp-cache)\\') { continue }
        if ($seen.ContainsKey($full)) { continue }
        $seen[$full] = $true
        $files += $f
    }
}

$errors = New-Object System.Collections.Generic.List[string]
$warns = New-Object System.Collections.Generic.List[string]
$checked = 0
$codeMap = @{}

foreach ($f in ($files | Sort-Object FullName)) {
    $full = $f.FullName
    $rel = Get-RelPath $full
    $header = Get-HeaderFields $full
    $type = Get-DocType -Full $full -Header $header
    if (-not $type) {
        if ($scanRoots.Count -eq 1 -and (Test-Path -LiteralPath $scanRoots[0] -PathType Leaf)) {
            $warns.Add("$rel：未识别的文档类型，跳过模板检查")
        }
        continue
    }
    $checked++
    $status = Get-FirstValue $header @('状态', '文档状态')

    # 1. 状态（CR 与交付说明不设文档状态）
    if ($type -notin @('CR', 'DELIVERY')) {
        if (-not $status) {
            $errors.Add("$rel：缺少头部状态字段")
        }
        else {
            $allowed = switch ($type) {
                'ADR' { @('提议', '已采纳', '已废弃') }
                'TR' { @('草稿', '评审中', '已生效') }
                'INCIDENT' { @('草稿', '评审中', '已生效') }
                'SECURITY' { @('草稿', '评审中', '已生效') }
                default { @('草稿', '评审中', '已生效', '已废弃') }
            }
            if ($status -match '/') { $errors.Add("$rel：状态未填写（仍是枚举占位：$status）") }
            elseif ($allowed -notcontains $status) { $errors.Add("$rel：状态取值非法（$status），允许：$($allowed -join '、')") }
        }
    }

    # 2. 模板版本
    $tver = Get-FirstValue $header @('模板版本')
    if (-not $tver) { $errors.Add("$rel：缺少模板版本字段") }
    elseif ($tver -notmatch '^v\d+(\.\d+)+$') { $errors.Add("$rel：模板版本格式异常（$tver）") }

    # 3. 版本
    if ($type -notin @('TASK', 'DELIVERY', 'CR')) {
        $ver = Get-FirstValue $header @('版本（文档）', '版本')
        if (-not $ver) { $errors.Add("$rel：缺少版本字段") }
        elseif ($ver -notmatch '^v\d+(\.\d+)+$') { $errors.Add("$rel：版本格式异常（$ver）") }
    }

    # 4. 评审/确认、更新时间
    if ($type -eq 'CR') {
        # CR 不设评审/确认与更新时间必填要求
    }
    elseif ($type -eq 'REVIEW') {
        foreach ($k in @('评审日期', '评审范围', '评审人', '独立性声明')) {
            if (-not $header.Contains($k) -or [string]::IsNullOrWhiteSpace([string]$header[$k])) {
                $errors.Add("$rel：缺少 $k 字段")
            }
        }
        $rDate = Get-FirstValue $header @('评审日期')
        if ($rDate -and $rDate -notmatch '^\d{4}-\d{2}-\d{2}$') {
            $errors.Add("$rel：评审日期格式异常（$rDate），应为 YYYY-MM-DD")
        }
        $indep = Get-FirstValue $header @('独立性声明')
        if ($indep -and $indep -notmatch '独立评审|self-review') {
            $errors.Add("$rel：独立性声明须写明「独立评审」或「self-review（未独立评审）」")
        }
        if (-not $header.Contains('更新时间')) { $errors.Add("$rel：缺少更新时间字段") }
    }
    else {
        if (-not $header.Contains('评审/确认')) { $errors.Add("$rel：缺少评审/确认字段") }
        else {
            $reviewVal = Get-FirstValue $header @('评审/确认')
            if ([string]::IsNullOrWhiteSpace($reviewVal)) {
                $errors.Add("$rel：评审/确认为空")
            }
            elseif ($reviewVal -eq '待评审') {
                if ($status -in @('已生效', '已采纳')) {
                    $errors.Add("$rel：状态为 $status 时，评审/确认不得仍为「$reviewVal」")
                }
            }
            elseif ($reviewVal -match '^(.+)\s+(\d{4}-\d{2}-\d{2})\s+(有条件通过|不通过|通过)$') {
                $rvName = $Matches[1].Trim()
                $rvDate = $Matches[2]
                if ($rvName -match '[<>]') { $errors.Add("$rel：评审/确认仍含占位符") }
                $dt = [datetime]::MinValue
                $ok = [datetime]::TryParseExact($rvDate, 'yyyy-MM-dd', [System.Globalization.CultureInfo]::InvariantCulture, [System.Globalization.DateTimeStyles]::None, [ref]$dt)
                if (-not $ok) { $errors.Add("$rel：评审/确认日期无效（$rvDate）") }
            }
            else {
                $errors.Add("$rel：评审/确认格式无效（$reviewVal），应为「待评审」或「<姓名> <YYYY-MM-DD> <通过|有条件通过|不通过>」")
            }
        }
        if ($type -ne 'DELIVERY' -and -not $header.Contains('更新时间')) { $errors.Add("$rel：缺少更新时间字段") }
    }

    # 5. 编号（需要编号的文档；交付说明复用的任务包编号不参与唯一性冲突检查）
    $code = Get-DocCode -Type $type -Full $full -Header $header
    if ($type -eq 'DELIVERY') {
        if (-not $code) { $errors.Add("$rel：缺少关联任务包编号") }
        elseif ($code -match '[<>]') { $errors.Add("$rel：关联任务包编号仍为占位（$code）") }
    }
    elseif ($type -in @('PRD', 'MOD', 'FEAT', 'TD', 'ADR', 'API', 'DB', 'UIUX', 'TP', 'TR', 'TASK', 'ITER', 'RELEASE', 'INCIDENT', 'SECURITY', 'CR', 'REVIEW')) {
        if (-not $code) { $errors.Add("$rel：缺少编号（或仍为占位）") }
        elseif ($code -match '[<>]') { $errors.Add("$rel：编号仍为占位（$code）") }
        else {
            if ($codeMap.ContainsKey($code)) { $errors.Add("$rel：编号重复 $code（已见于 $($codeMap[$code])）") }
            else { $codeMap[$code] = $rel }
        }
    }

    # 6. 模板章节齐全
    $tplFile = $TemplateMap[$type]
    $tplNums = Get-TemplateSections $tplFile
    if ($null -eq $tplNums) {
        $errors.Add("$rel：找不到对应模板 $tplFile")
    }
    else {
        $docNums = Get-DocSections $full
        $missing = @($tplNums | Where-Object { $docNums -notcontains $_ })
        if ($missing.Count -gt 0) { $errors.Add("$rel：缺少模板章节 $($missing -join '、')（模板 $tplFile）") }
    }

    # 6.1 FEAT：FR↔AC 覆盖与验收标准可判定性
    if ($type -eq 'FEAT') {
        $frTable = Get-FirstTable (Get-SectionLines $full 4)
        $frIds = New-Object System.Collections.Generic.List[string]
        $frIdx = Get-ColIndex $frTable.Headers '^编号$'
        if ($null -eq $frTable.Headers -or $frIdx -lt 0) {
            $msg = "$rel：§4 未识别到功能需求表，跳过 FR↔AC 覆盖校验"
            if ($status -in @('已生效', '已采纳')) { $errors.Add($msg) } else { $warns.Add($msg) }
        }
        else {
            foreach ($row in $frTable.Rows) {
                $id = Get-Cell $row $frIdx
                if ($id -match '^FR-[A-Za-z][A-Za-z0-9]*-\d{2}-\d{2}$') { $frIds.Add($id) }
            }
            if ($frIds.Count -eq 0 -and $status -in @('已生效', '已采纳')) {
                $errors.Add("$rel：§4 功能需求表未识别到有效 FR 编号")
            }
        }
        $acTable = Get-FirstTable (Get-SectionLines $full 6)
        if ($null -eq $acTable.Headers) {
            $errors.Add("$rel：§6 验收标准缺少表格")
        }
        else {
            $acFrIdx = Get-ColIndex $acTable.Headers '^对应\s*FR$'
            $expIdx = Get-ColIndex $acTable.Headers '^预期结果$'
            if ($acFrIdx -lt 0) { $errors.Add("$rel：§6 验收标准表缺少「对应 FR」列") }
            if ($expIdx -lt 0) { $errors.Add("$rel：§6 验收标准表缺少「预期结果」列") }
            if ($acFrIdx -ge 0) {
                $covered = @{}
                $acCount = 0
                foreach ($row in $acTable.Rows) {
                    $acId = Get-Cell $row 0
                    if ($acId -notmatch '^AC-' -or $acId -match '[<>]') { continue }
                    $acCount++
                    $frCell = Get-Cell $row $acFrIdx
                    $ids = @([regex]::Matches($frCell, 'FR-[A-Za-z][A-Za-z0-9]*-\d{2}-\d{2}') | ForEach-Object { $_.Value } | Select-Object -Unique)
                    if ($ids.Count -eq 0) { $errors.Add("$rel：$acId 未填写对应 FR 编号") }
                    foreach ($id in $ids) {
                        if ($frIds.Count -gt 0 -and $frIds -notcontains $id) {
                            $errors.Add("$rel：$acId 指向的 $id 不在 §4 功能需求中")
                        }
                        else { $covered[$id] = $true }
                    }
                }
                if ($frIds.Count -gt 0) {
                    $missing = @($frIds | Where-Object { -not $covered.ContainsKey($_) })
                    if ($missing.Count -gt 0) {
                        $msg = "$rel：以下 FR 未被任何 AC 覆盖：$($missing -join '、')"
                        if ($status -in @('已生效', '已采纳')) { $errors.Add($msg) } else { $warns.Add($msg) }
                    }
                }
                if ($acCount -eq 0 -and $status -in @('已生效', '已采纳')) {
                    $errors.Add("$rel：§6 验收标准表未识别到有效 AC 编号")
                }
            }
            if ($expIdx -ge 0) {
                foreach ($row in $acTable.Rows) {
                    $acId = Get-Cell $row 0
                    if ($acId -notmatch '^AC-' -or $acId -match '[<>]') { continue }
                    $exp = Get-Cell $row $expIdx
                    if ($exp -and $exp -match '(正常|正确|符合预期)') {
                        $errors.Add("$rel：$acId 预期结果含模糊表述（正常/正确/符合预期），须改为可观察可判定的结果")
                    }
                }
            }
        }
    }

    # 6.1.1 FEAT：依赖关系只维护单边，禁止手工填写“被依赖特性”
    if ($type -eq 'FEAT') {
        $depTable = Get-FirstTable (Get-SectionLines $full 7)
        if ($null -ne $depTable.Headers) {
            if (@($depTable.Headers | Where-Object { $_ -match '被依赖特性' }).Count -gt 0) {
                $errors.Add("$rel：§7 依赖关系不得设置「被依赖特性」列，只维护单边依赖")
            }
            $depTypeIdx = Get-ColIndex $depTable.Headers '^类型$'
            if ($depTypeIdx -ge 0) {
                foreach ($row in $depTable.Rows) {
                    if ((Get-Cell $row $depTypeIdx) -match '^被依赖特性$') {
                        $errors.Add("$rel：§7 不得填写「被依赖特性」行，只写单边依赖特性（反向索引由脚本生成）")
                    }
                }
            }
        }
    }

    # 6.2 API：关联接口项与 §1 映射（表格须有 接口项编号 / operationId 列）
    if ($type -eq 'API') {
        $ifVal = Get-FirstValue $header @('关联接口项')
        $ifIds = @()
        if (-not $ifVal) {
            $errors.Add("$rel：缺少关联接口项字段（IF-<域>-<NN>）")
        }
        else {
            $ifIds = @([regex]::Matches($ifVal, 'IF-[A-Za-z][A-Za-z0-9]*-\d{2}') | ForEach-Object { $_.Value } | Select-Object -Unique)
            if ($ifIds.Count -eq 0) {
                $errors.Add("$rel：关联接口项缺少有效 IF 编号（$ifVal）")
            }
        }
        if ($ifIds.Count -gt 0 -or $ifVal) {
            $mapTable = Get-FirstTable (Get-SectionLines $full 1)
            if ($null -eq $mapTable.Headers) {
                $errors.Add("$rel：§1 缺少接口总览映射表")
            }
            else {
                $ifCol = Get-ColIndex $mapTable.Headers '^接口项编号$'
                $opCol = Get-ColIndex $mapTable.Headers '^operationId$'
                if ($ifCol -lt 0) { $errors.Add("$rel：§1 接口总览缺少「接口项编号」列") }
                if ($opCol -lt 0) { $errors.Add("$rel：§1 接口总览缺少「operationId」列") }
                if ($ifCol -ge 0) {
                    $mapped = @{}
                    foreach ($row in $mapTable.Rows) {
                        $rowIfCell = Get-Cell $row $ifCol
                        $rowOpCell = if ($opCol -ge 0) { (Get-Cell $row $opCol).Trim() } else { '' }
                        $rowIfIds = @([regex]::Matches($rowIfCell, 'IF-[A-Za-z][A-Za-z0-9]*-\d{2}') | ForEach-Object { $_.Value } | Select-Object -Unique)
                        if ($rowIfIds.Count -eq 0) { continue }
                        foreach ($rowIfId in $rowIfIds) {
                            $mapped[$rowIfId] = $true
                            if ($opCol -ge 0 -and ([string]::IsNullOrWhiteSpace($rowOpCell) -or $rowOpCell -match '[<>]')) {
                                $errors.Add("$rel：接口项 $rowIfId 在 §1 未填写有效 operationId")
                            }
                        }
                    }
                    foreach ($id in $ifIds) {
                        if (-not $mapped.ContainsKey($id)) {
                            $errors.Add("$rel：接口项 $id 未在 §1 接口总览中建立映射")
                        }
                    }
                }
            }
        }
    }

    # 7. 占位符（跳过代码块、行内代码与 HTML 注释）
    $inFence = $false
    $inComment = $false
    $lineNo = 0
    $hits = @()
    foreach ($line in Get-Content -LiteralPath $full -Encoding UTF8) {
        $lineNo++
        if ($line -match '^\s*```') { $inFence = -not $inFence; continue }
        if ($inFence) { continue }
        $scan = $line
        if ($inComment) {
            if ($scan -match '-->') { $scan = $scan -replace '(?s)^.*?-->', ''; $inComment = $false }
            else { continue }
        }
        $scan = $scan -replace '(?s)<!--.*?-->', ''
        if ($scan -match '<!--') { $scan = $scan -replace '(?s)<!--.*$', ''; $inComment = $true }
        $scan = $scan -replace '`[^`]*`', ''
        if ($scan -notmatch '由 Agent 生成' -and $scan -match '(?<![A-Za-z0-9_])_{2,}(?![A-Za-z0-9_])') {
            $um = [regex]::Match($scan, '(?<![A-Za-z0-9_])_{2,}(?![A-Za-z0-9_])')
            $hits += "第 $lineNo 行 $($um.Value)"
        }
        foreach ($m in [regex]::Matches($scan, '<([^<>\r\n]{1,40})>')) {
            $inner = $m.Groups[1].Value.Trim()
            if ($inner -match '^(?i)(br|sub|sup|a|span|div|p|strong|em|img|ul|li|table|tr|td|th|hr|code|pre|b|i|script|style)$') { continue }
            if ($inner -match '^[A-Za-z_][A-Za-z0-9_\.]*$' -and $inner.Length -le 2) { continue }
            $hits += "第 $lineNo 行 <$inner>"
        }
    }
    if ($hits.Count -gt 0) {
        $sample = ($hits | Select-Object -First 5) -join '；'
        $more = if ($hits.Count -gt 5) { " 等共 $($hits.Count) 处" } else { '' }
        $warns.Add("$rel：存在未替换占位符：$sample$more")
    }

    # 8. 接口文档配套契约文件
    if ($type -eq 'API') {
        $contract = [System.IO.Path]::ChangeExtension($full, '.openapi.yaml')
        if (-not (Test-Path -LiteralPath $contract)) { $warns.Add("$rel：缺少同名契约文件 $([System.IO.Path]::GetFileName($contract))") }
    }
}

foreach ($e in $errors) { Write-Output "[ERROR] $e" }
foreach ($w in $warns) { Write-Output "[WARN] $w" }
Write-Output ("共检查 {0} 份：错误 {1}，警告 {2}" -f $checked, $errors.Count, $warns.Count)

if ($errors.Count -gt 0 -or ($Strict -and $warns.Count -gt 0)) { exit 1 }
exit 0
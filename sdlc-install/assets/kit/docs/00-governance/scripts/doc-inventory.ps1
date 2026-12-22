#requires -Version 7.0
<#
.SYNOPSIS
文档盘点：扫描受治理文档的编号、版本、状态、评审/确认与模板版本。

.DESCRIPTION
只读脚本，供角色技能在状态判定阶段调用，不修改任何文件。
默认扫描 docs/requirements、design、tasks、testing、project、operations。

.PARAMETER Path
要扫描的文件或目录；默认六个受治理目录。相对路径依次按当前目录、仓库根解析。

.PARAMETER Id
只输出编号包含该值的文档（不区分大小写）。

.PARAMETER Json
以 JSON 输出。

.EXAMPLE
pwsh docs/00-governance/scripts/doc-inventory.ps1
pwsh docs/00-governance/scripts/doc-inventory.ps1 -Path docs/requirements -Json
#>
[CmdletBinding()]
param(
    [string]$Path = '',
    [string]$Id = '',
    [switch]$Json
)

$ErrorActionPreference = 'Stop'
$RepoRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..\..\..')).Path

$scanRoots = @()
if ([string]::IsNullOrWhiteSpace($Path)) {
    $docsRoot = Join-Path $RepoRoot 'docs'
    foreach ($d in 'requirements', 'design', 'tasks', 'testing', 'project', 'operations') {
        $p = Join-Path $docsRoot $d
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

$seen = @{}
$rows = @()
foreach ($root in $scanRoots) {
    $items = if (Test-Path -LiteralPath $root -PathType Leaf) { @(Get-Item -LiteralPath $root) }
             else { @(Get-ChildItem -LiteralPath $root -Recurse -File -Filter '*.md' -ErrorAction SilentlyContinue) }
    foreach ($f in $items) {
        $full = $f.FullName
        if ($full -match '\\(templates|standards|examples|reviews|changes|\.archive|\.mcp-cache)\\') { continue }
        if ($seen.ContainsKey($full)) { continue }
        $seen[$full] = $true
        $header = Get-HeaderFields $full
        $type = Get-DocType -Full $full -Header $header
        if (-not $type) { continue }
        $code = Get-DocCode -Type $type -Full $full -Header $header
        if ($Id -and ($code -notmatch [regex]::Escape($Id))) { continue }
        $rows += [pscustomobject][ordered]@{
            type     = $type
            code     = $code
            version  = (Get-FirstValue $header @('版本（文档）', '版本'))
            status   = (Get-FirstValue $header @('状态', '文档状态'))
            review   = (Get-FirstValue $header @('评审/确认'))
            template = (Get-FirstValue $header @('模板版本'))
            updated  = (Get-FirstValue $header @('更新时间'))
            path     = (Get-RelPath $full)
        }
    }
}
$rows = @($rows | Sort-Object type, code, path)

if ($Json) {
    ConvertTo-Json -InputObject @($rows) -Depth 4
    exit 0
}

if ($rows.Count -eq 0) {
    Write-Output '未发现已登记的受治理文档。'
    exit 0
}

Write-Output '| 类型 | 编号 | 版本 | 状态 | 评审/确认 | 模板版本 | 更新时间 | 路径 |'
Write-Output '|---|---|---|---|---|---|---|---|'
foreach ($r in $rows) {
    Write-Output ("| {0} | {1} | {2} | {3} | {4} | {5} | {6} | `{7}` |" -f $r.type, $r.code, $r.version, $r.status, $r.review, $r.template, $r.updated, $r.path)
}
Write-Output ''
$byStatus = $rows | Group-Object status | ForEach-Object { "{0}={1}" -f ($(if ([string]::IsNullOrWhiteSpace($_.Name)) { '（空）' } else { $_.Name }), $_.Count) }
Write-Output ("共 {0} 份；状态分布：{1}" -f $rows.Count, ($byStatus -join '，'))
exit 0
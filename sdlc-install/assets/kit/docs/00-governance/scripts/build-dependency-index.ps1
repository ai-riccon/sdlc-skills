#requires -Version 7.0
<#
.SYNOPSIS
从特性卡单边“依赖特性”生成被依赖特性反向索引。

.DESCRIPTION
只读扫描 docs/requirements 下的 FEAT 文档，读取 §7 依赖关系表中“类型=依赖特性”的行，
按“被依赖特性 → 依赖方特性”反向汇总并输出 Markdown。特性卡只维护单边依赖，不手工维护“被依赖特性”。

.PARAMETER OutputPath
可选输出文件路径（相对项目根或绝对路径）；省略时输出到标准输出。

.EXAMPLE
pwsh docs/00-governance/scripts/build-dependency-index.ps1
pwsh docs/00-governance/scripts/build-dependency-index.ps1 -OutputPath docs/00-governance/dependency-index.md
#>
[CmdletBinding()]
param(
    [string]$OutputPath = ''
)

$ErrorActionPreference = 'Stop'
$RepoRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..\..\..')).Path
$reqRoot = Join-Path $RepoRoot 'docs\requirements'

function Get-HeaderValue {
    param([string]$Full, [string]$Key)
    foreach ($line in (Get-Content -LiteralPath $Full -Encoding UTF8 -TotalCount 40)) {
        if ($line -match ('\*\*' + [regex]::Escape($Key) + '\*\*\s*[：:]\s*([^\r\n]*)')) {
            return ($Matches[1] -split '\*\*')[0].Trim()
        }
        if ($line -match '^\s*##\s') { break }
    }
    return ''
}

function Get-Section7Lines {
    param([string]$Full)
    $out = New-Object System.Collections.Generic.List[string]
    $inSec = $false
    foreach ($line in (Get-Content -LiteralPath $Full -Encoding UTF8)) {
        if ($line -match '^##\s+(\d+)[\.、\s]') {
            if ($inSec) { break }
            if ([int]$Matches[1] -eq 7) { $inSec = $true }
            continue
        }
        if ($inSec) { $out.Add($line) }
    }
    return $out
}

function Split-MdRow {
    param([string]$Line)
    $s = $Line.Trim()
    if ($s.StartsWith('|')) { $s = $s.Substring(1) }
    if ($s.EndsWith('|')) { $s = $s.Substring(0, $s.Length - 1) }
    return @($s -split '\|' | ForEach-Object { $_.Trim() })
}

$records = New-Object System.Collections.Generic.List[object]
if (Test-Path -LiteralPath $reqRoot) {
    $featFiles = @(Get-ChildItem -LiteralPath $reqRoot -Recurse -File -Filter '*-feat-*.md' -ErrorAction SilentlyContinue |
        Where-Object { $_.FullName -notmatch '\\(templates|standards|examples|\.archive)\\' })
    foreach ($file in ($featFiles | Sort-Object FullName)) {
        $featId = Get-HeaderValue $file.FullName '特性编号'
        if ($featId -notmatch '^FEAT-[A-Za-z][A-Za-z0-9]*-\d{2}$') { continue }
        $lines = Get-Section7Lines $file.FullName
        $headers = $null
        $inTable = $false
        foreach ($line in $lines) {
            if ($line -notmatch '^\s*\|') {
                if ($inTable) { $inTable = $false }
                continue
            }
            $cells = Split-MdRow $line
            if (-not $inTable) {
                $headers = $cells
                $inTable = $true
                continue
            }
            if (($cells -join '') -match '^[:\-\s]+$') { continue }
            if ($cells.Count -lt 2) { continue }
            $depType = $cells[0]
            if ($depType -notmatch '^依赖特性$') { continue }
            $depCell = $cells[1]
            foreach ($m in [regex]::Matches($depCell, 'FEAT-[A-Za-z][A-Za-z0-9]*-\d{2}')) {
                $depId = $m.Value
                if ($depId -ieq $featId) { continue }
                $impact = if ($cells.Count -ge 4) { $cells[3] } else { '' }
                $records.Add([pscustomobject]@{
                    Depended = $depId
                    Dependent = $featId
                    Impact = $impact
                    Source = ($file.FullName.Substring($RepoRoot.Length).TrimStart('\', '/') -replace '\\', '/')
                })
            }
        }
    }
}

$linesOut = New-Object System.Collections.Generic.List[string]
$linesOut.Add('# 特性依赖反向索引')
$linesOut.Add('')
$linesOut.Add('> 由 `docs/00-governance/scripts/build-dependency-index.ps1` 从特性卡 §7 单边“依赖特性”自动生成，勿手工维护。')
$linesOut.Add('')
$linesOut.Add('| 被依赖特性 | 依赖方特性 | 若变更的影响 | 来源 |')
$linesOut.Add('|---|---|---|---|')
foreach ($r in ($records | Sort-Object Depended, Dependent)) {
    $impact = ($r.Impact -replace '\|', '\|')
    $linesOut.Add("| $($r.Depended) | $($r.Dependent) | $impact | $($r.Source) |")
}
$outputText = ($linesOut -join "`n") + "`n"

if ([string]::IsNullOrWhiteSpace($OutputPath)) {
    Write-Output $outputText
    exit 0
}

$target = if ([System.IO.Path]::IsPathRooted($OutputPath)) { $OutputPath } else { Join-Path $RepoRoot $OutputPath }
$parent = Split-Path -Parent $target
if ($parent -and -not (Test-Path -LiteralPath $parent)) { New-Item -ItemType Directory -Path $parent -Force | Out-Null }
[System.IO.File]::WriteAllText($target, $outputText, [System.Text.UTF8Encoding]::new($false))
Write-Output ("[OK] 已生成反向依赖索引：{0}（{1} 条依赖关系）" -f $target, $records.Count)
exit 0
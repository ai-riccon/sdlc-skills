#requires -Version 7.0
<#
.SYNOPSIS
规范库同步与比对：docs/standards/ 与规范源目录（整体替换式升级）。

.DESCRIPTION
不带 -Apply 时只比对（新增 / 缺失 / 内容不同），有差异时非零退出。
带 -Apply 时以源目录整体覆盖 docs/standards/（仅管理 .md 文件，删除目标目录中多余的 .md；非 .md 文件保留）。

.PARAMETER Source
规范源目录，必填（例如团队维护的规范目录或另一项目的 docs/standards/）。

.PARAMETER Apply
执行整体覆盖。不加此开关只读比对。

.EXAMPLE
pwsh docs/00-governance/scripts/sync-standards.ps1 -Source <规范源目录>
pwsh docs/00-governance/scripts/sync-standards.ps1 -Source <规范源目录> -Apply
#>
[CmdletBinding()]
param(
    [string]$Source = '',
    [switch]$Apply,
    [string]$Target = ''
)

$ErrorActionPreference = 'Stop'
$RepoRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..\..\..')).Path
if ([string]::IsNullOrWhiteSpace($Target)) { $Target = Join-Path $RepoRoot 'docs\standards' }
if ([string]::IsNullOrWhiteSpace($Source)) {
    Write-Host "[FAIL] 请用 -Source 指定规范源目录（例如 <团队规范目录> 或 <基准项目>/docs/standards）" -ForegroundColor Red
    exit 2
}

if (-not (Test-Path -LiteralPath $Source -PathType Container)) {
    Write-Host "[FAIL] 规范源目录不存在：$Source" -ForegroundColor Red
    exit 2
}

$SourcePath = (Resolve-Path -LiteralPath $Source).Path
$TargetExists = Test-Path -LiteralPath $Target -PathType Container
if ($TargetExists) {
    $TargetPath = (Resolve-Path -LiteralPath $Target).Path
    if ($TargetPath -eq $SourcePath) {
        Write-Host "[FAIL] 源目录与目标目录相同，无需同步：$SourcePath" -ForegroundColor Red
        exit 2
    }
}
else {
    $TargetPath = $Target
}

function Get-Sha256([string]$Path) {
    return (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLower()
}

$srcFiles = @{}
Get-ChildItem -LiteralPath $SourcePath -File -Filter '*.md' | ForEach-Object { $srcFiles[$_.Name] = $_.FullName }
if ($srcFiles.Count -eq 0) {
    Write-Host "[FAIL] 规范源目录没有 .md 文件：$SourcePath" -ForegroundColor Red
    exit 2
}

$tgtFiles = @{}
if ($TargetExists) {
    Get-ChildItem -LiteralPath $TargetPath -File -Filter '*.md' | ForEach-Object { $tgtFiles[$_.Name] = $_.FullName }
}

$same = @()
$changed = @()
$onlySource = @()
$onlyTarget = @()

foreach ($name in ($srcFiles.Keys | Sort-Object)) {
    if (-not $tgtFiles.ContainsKey($name)) {
        $onlySource += $name
        continue
    }
    if ((Get-Sha256 $srcFiles[$name]) -eq (Get-Sha256 $tgtFiles[$name])) {
        $same += $name
    }
    else {
        $changed += $name
    }
}
foreach ($name in ($tgtFiles.Keys | Sort-Object)) {
    if (-not $srcFiles.ContainsKey($name)) { $onlyTarget += $name }
}

Write-Host "源：$SourcePath（$($srcFiles.Count) 个文件）"
Write-Host "目标：$TargetPath（$(if ($TargetExists) { $tgtFiles.Count } else { 0 }) 个文件）"
Write-Host "一致：$($same.Count)；内容不同：$($changed.Count)；仅源有：$($onlySource.Count)；仅目标有：$($onlyTarget.Count)"
foreach ($n in $changed) { Write-Host "  [变更] $n" -ForegroundColor Yellow }
foreach ($n in $onlySource) { Write-Host "  [缺失] $n" -ForegroundColor Yellow }
foreach ($n in $onlyTarget) { Write-Host "  [多余] $n" -ForegroundColor Yellow }

$diffCount = $changed.Count + $onlySource.Count + $onlyTarget.Count
if ($diffCount -eq 0) {
    Write-Host "[OK] 规范库与源目录一致" -ForegroundColor Green
    exit 0
}

if (-not $Apply) {
    Write-Host "[DIFF] 共 $diffCount 处差异；确认后加 -Apply 整体覆盖" -ForegroundColor Yellow
    exit 1
}

if (-not (Test-Path -LiteralPath $TargetPath -PathType Container)) {
    New-Item -ItemType Directory -Path $TargetPath -Force | Out-Null
}
foreach ($name in ($srcFiles.Keys)) {
    Copy-Item -LiteralPath $srcFiles[$name] -Destination (Join-Path $TargetPath $name) -Force
}
foreach ($name in $onlyTarget) {
    Remove-Item -LiteralPath $tgtFiles[$name] -Force
}
Write-Host "[OK] 已整体覆盖 $($srcFiles.Count) 个文件，删除多余 $($onlyTarget.Count) 个文件" -ForegroundColor Green
exit 0
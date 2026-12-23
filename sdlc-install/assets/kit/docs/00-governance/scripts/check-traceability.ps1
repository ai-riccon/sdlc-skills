#requires -Version 5.1
<#
.SYNOPSIS
追溯矩阵与覆盖一致性检查（v2.0 兼容薄包装：统一转发到自包含 sdlc-gate.cjs，避免双引擎口径分裂）。
.DESCRIPTION
所有检查逻辑唯一实现在 sdlc-gate.cjs。本脚本只做旧参数名到新命令参数的映射并透传退出码（0/1/2/3）。
#>
[CmdletBinding()]
param(
    [Parameter(ValueFromRemainingArguments = $true)]
    [string[]]$Rest
)

$ErrorActionPreference = 'Stop'
$bundle = Join-Path $PSScriptRoot 'sdlc-gate.cjs'
if (-not (Test-Path -LiteralPath $bundle -PathType Leaf)) {
    Write-Error "[FAIL] 缺少自包含门禁引擎：$bundle（请重新运行 install-kit.ps1 -Action upgrade）"
    exit 2
}
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Error '[FAIL] 未找到 node 命令（sdlc-gate v2.0 要求 Node.js >= 20）。'
    exit 2
}

$restCheck = @($Rest)
$scriptProjRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..\..\..')).Path
$hasRootFlag = $false
foreach ($t0 in $restCheck) { if ($t0 -match '^(--repo-root|--project-root|-ProjectRoot|-Root)(=|$)') { $hasRootFlag = $true } }
$forward = @('trace')
$extraArgs = New-Object System.Collections.Generic.List[string]
$skipNext = $false
$restArr = @($Rest)
for ($i = 0; $i -lt $restArr.Count; $i++) {
    if ($skipNext) { $skipNext = $false; continue }
    $tok = $restArr[$i]
    $next = if (($i + 1) -lt $restArr.Count) { $restArr[$i + 1] } else { $null }
    if ($tok -eq '-Strict') { $extraArgs.Add('--fail-on-warn') }
    elseif ($tok -eq '-Root' -or $tok -eq '-ProjectRoot') { $extraArgs.Add('--repo-root'); if ($next) { $extraArgs.Add($next); $skipNext = $true } }
    elseif ($tok -eq '-All') { $extraArgs.Add('--all') }
    else { $extraArgs.Add($tok) }
}
$forward += $extraArgs.ToArray()
if (-not $hasRootFlag) { $forward = $forward + @('--repo-root', $scriptProjRoot) }
& node $bundle @forward
exit $LASTEXITCODE

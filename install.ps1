#requires -Version 7.0
<#
.SYNOPSIS
把 sdlc-skills 技能包安装到 Agent 的 skills 目录。

.DESCRIPTION
复制包内全部技能（grilling 与 sdlc-*，每个技能一个目录）到目标目录。
默认目标为 ~/.agents/skills；可用 -Target 指定项目级 .agents/skills 或其他 Agent 的 skills 目录。

.PARAMETER Target
目标 skills 目录，默认 (Join-Path $HOME '.agents/skills')。

.PARAMETER Force
目标已存在且内容不一致时，备份旧目录到 <Target>/.sdlc-backup/<时间>/ 后覆盖。

.PARAMETER Check
只比对已安装内容与技能包是否一致，不写入。

.EXAMPLE
pwsh sdlc-skills/install.ps1
pwsh sdlc-skills/install.ps1 -Target .agents/skills
pwsh sdlc-skills/install.ps1 -Force
pwsh sdlc-skills/install.ps1 -Check
#>
[CmdletBinding()]
param(
    [string]$Target = (Join-Path $HOME '.agents/skills'),
    [switch]$Force,
    [switch]$Check
)

$ErrorActionPreference = 'Stop'
$SourceRoot = (Resolve-Path -LiteralPath $PSScriptRoot).Path
$Target = $PSCmdlet.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Target)

$skills = @(Get-ChildItem -LiteralPath $SourceRoot -Directory | Where-Object {
    Test-Path -LiteralPath (Join-Path $_.FullName 'SKILL.md') -PathType Leaf
} | Sort-Object { if ($_.Name -eq 'grilling') { '0' } else { '1-' + $_.Name } })

if ($skills.Count -eq 0) { Write-Host '[FAIL] 技能包内未找到含 SKILL.md 的技能目录'; exit 2 }

function Get-TreeHashes {
    param([string]$Root)
    $h = @{}
    foreach ($f in Get-ChildItem -LiteralPath $Root -Recurse -File -Force) {
        $rel = $f.FullName.Substring($Root.TrimEnd('\', '/').Length + 1) -replace '\\', '/'
        $sha = [System.Security.Cryptography.SHA256]::Create()
        try { $h[$rel] = ([System.BitConverter]::ToString($sha.ComputeHash([System.IO.File]::ReadAllBytes($f.FullName))) -replace '-', '').ToLowerInvariant() }
        finally { $sha.Dispose() }
    }
    return $h
}

function Compare-Skill {
    param([string]$Src, [string]$Dst)
    if (-not (Test-Path -LiteralPath $Dst -PathType Container)) { return 'missing' }
    $a = Get-TreeHashes $Src
    $b = Get-TreeHashes $Dst
    if ($a.Count -ne $b.Count) { return 'different' }
    foreach ($k in $a.Keys) { if (-not $b.ContainsKey($k) -or $b[$k] -ne $a[$k]) { return 'different' } }
    return 'same'
}

if ($Check) {
    $diff = 0
    foreach ($s in $skills) {
        $dst = Join-Path $Target $s.Name
        $state = Compare-Skill -Src $s.FullName -Dst $dst
        switch ($state) {
            'same' { Write-Output "[OK] $($s.Name)：一致" }
            'missing' { Write-Output "[MISSING] $($s.Name)：未安装"; $diff++ }
            default { Write-Output "[DIFF] $($s.Name)：内容不一致（需 -Force 更新）"; $diff++ }
        }
    }
    Write-Output "目标目录：$Target；共 $($skills.Count) 个技能，差异 $diff 个"
    if ($diff -gt 0) { exit 1 }
    exit 0
}

if (-not (Test-Path -LiteralPath $Target -PathType Container)) { New-Item -ItemType Directory -Path $Target -Force | Out-Null }

$installed = 0; $same = 0; $skipped = @()
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
foreach ($s in $skills) {
    $dst = Join-Path $Target $s.Name
    $state = Compare-Skill -Src $s.FullName -Dst $dst
    if ($state -eq 'same') { Write-Output "[SKIP] $($s.Name)：已是最新"; $same++; continue }
    if ($state -eq 'different' -and -not $Force) {
        Write-Output "[SKIP] $($s.Name)：目标已存在且不一致，未覆盖（使用 -Force 更新）"
        $skipped += $s.Name
        continue
    }
    if ($state -eq 'different') {
        $backup = Join-Path $Target (Join-Path '.sdlc-backup' (Join-Path $stamp $s.Name))
        New-Item -ItemType Directory -Path (Split-Path -Parent $backup) -Force | Out-Null
        Copy-Item -LiteralPath $dst -Destination $backup -Recurse -Force
        Remove-Item -LiteralPath $dst -Recurse -Force
        Write-Output "[BACKUP] $($s.Name)：旧版本已备份到 $backup"
    }
    Copy-Item -LiteralPath $s.FullName -Destination $dst -Recurse -Force
    Write-Output "[OK] $($s.Name)：已安装"
    $installed++
}
Write-Output "目标目录：$Target；新装/更新 $installed 个，已是最新 $same 个，跳过 $($skipped.Count) 个"
if ($skipped.Count -gt 0) { exit 1 }
exit 0
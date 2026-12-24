#requires -Version 7.0
<#
.SYNOPSIS
按角色最小权限生成/更新 sdlc-skills 技能包（读取 contracts/roles/permissions.json）。

.DESCRIPTION
只复制该角色 allowed_skills 对应的 skill 目录，并写入 role-bundle.json（权限摘要 + 文件 sha256 清单）。
不修改项目文档、不调用 Agent 工具、不写入仓库。幂等：重复运行仅更新内容变化的文件并清理已不在允许列表中的旧 skill 目录。

.EXAMPLE
pwsh -NoProfile -File scripts/install-role-bundle.ps1 -Role R6 -List
pwsh -NoProfile -File scripts/install-role-bundle.ps1 -Role R6 -TargetDir D:\tmp\sdlc-role-R6
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$Role,
    [string]$TargetDir = '',
    [switch]$DryRun,
    [switch]$List
)
$ErrorActionPreference = 'Stop'
$RepoRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$PermPath = Join-Path $RepoRoot 'contracts\roles\permissions.json'
if (-not (Test-Path -LiteralPath $PermPath -PathType Leaf)) { throw "找不到角色权限契约：$PermPath" }
$Perm = Get-Content -LiteralPath $PermPath -Raw -Encoding UTF8 | ConvertFrom-Json
$RoleId = $Role.Trim().ToUpperInvariant()
$RoleDef = $Perm.roles.PSObject.Properties[$RoleId]
if (-not $RoleDef) {
    $valid = @($Perm.roles.PSObject.Properties.Name) -join ', '
    throw "未知角色 '$Role'；合法角色：$valid"
}
$AllowedSkills = @($RoleDef.Value.allowed_skills | ForEach-Object { [string]$_ } | Select-Object -Unique)
# 双保险：skill 侧 allowed_start_roles 必须显式包含本角色（禁止通配符）
$SkillAllowMap = $Perm.skills
foreach ($s in $AllowedSkills) {
    $entry = $SkillAllowMap.PSObject.Properties[$s]
    if (-not $entry) { throw "角色 $RoleId 的 allowed_skills 引用了不存在的 skill：$s" }
    $starts = @($entry.Value.allowed_start_roles | ForEach-Object { [string]$_ })
    if ($starts -notcontains $RoleId) { throw "权限契约不一致：$s 的 allowed_start_roles 未包含 $RoleId" }
    if (@($starts | Where-Object { $_ -eq '*' }).Count -gt 0) { throw "禁止通配符授权：$s" }
    $skillDir = Join-Path $RepoRoot $s
    if (-not (Test-Path -LiteralPath $skillDir -PathType Container)) { throw "缺少 skill 目录：$skillDir" }
    if (-not (Test-Path -LiteralPath (Join-Path $skillDir 'SKILL.md') -PathType Leaf)) { throw "skill 缺少 SKILL.md：$skillDir" }
}

if ($List) {
    Write-Output "角色 $RoleId（$($RoleDef.Value.name)）允许启动的 skill（$($AllowedSkills.Count) 个）："
    $AllowedSkills | ForEach-Object { Write-Output "  - $_" }
    Write-Output "允许产出文档类型：$($RoleDef.Value.allowed_doc_types -join ', ')"
    Write-Output "可签发文档类型：$($RoleDef.Value.signer_for -join ', ')"
    Write-Output "可评审范围：$($RoleDef.Value.review_scope -join ', ')"
    Write-Output "禁止动作（Agent）：$($Perm.agentForbidden -join ', ')"
    exit 0
}

if ([string]::IsNullOrWhiteSpace($TargetDir)) { throw '必须提供 -TargetDir <目录>（或用 -List 查看权限）' }
$TargetAbs = [System.IO.Path]::GetFullPath($TargetDir)
if ($TargetAbs.StartsWith($RepoRoot, [System.StringComparison]::OrdinalIgnoreCase)) {
    throw "目标目录不得位于仓库内部：$TargetAbs（角色技能包必须安装在独立工作目录）"
}
$ManifestPath = Join-Path $TargetAbs 'role-bundle.json'
if ((Test-Path -LiteralPath $TargetAbs) -and (Get-ChildItem -LiteralPath $TargetAbs -Force | Where-Object { $_.Name -ne 'role-bundle.json' -and $_.Name -ne 'skills' })) {
    throw "目标目录非空且不是角色技能包目录（避免覆盖用户文件）：$TargetAbs"
}

function Get-Sha256([string]$Path) {
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try { return ([System.BitConverter]::ToString($sha.ComputeHash([System.IO.File]::ReadAllBytes($Path))) -replace '-', '').ToLowerInvariant() }
    finally { $sha.Dispose() }
}

$Plan = [System.Collections.Generic.List[object]]::new()
foreach ($s in $AllowedSkills) {
    $src = Join-Path $RepoRoot $s
    Get-ChildItem -LiteralPath $src -Recurse -File -Force | Sort-Object FullName | ForEach-Object {
        $relRaw = [System.IO.Path]::GetRelativePath($RepoRoot, $_.FullName) -replace '\\', '/'
        $rel = "skills/$relRaw"
        $Plan.Add([pscustomobject]@{ rel = $rel; abs = $_.FullName; skill = $s; sha256 = (Get-Sha256 $_.FullName) })
    }
}
$ExistingSkillDirs = if (Test-Path -LiteralPath (Join-Path $TargetAbs 'skills')) { @(Get-ChildItem -LiteralPath (Join-Path $TargetAbs 'skills') -Directory | ForEach-Object { $_.Name }) } else { @() }
$ToRemove = @($ExistingSkillDirs | Where-Object { $AllowedSkills -notcontains $_ })

if ($DryRun) {
    Write-Output "[DRY-RUN] 角色=$RoleId 目标=$TargetAbs 将复制 $($Plan.Count) 个文件，技能=$($AllowedSkills -join ',')"
    if ($ToRemove.Count) { Write-Output "[DRY-RUN] 将清理不在允许列表的旧 skill 目录：$($ToRemove -join ',')" }
    exit 0
}

$SkillsRoot = Join-Path $TargetAbs 'skills'
New-Item -ItemType Directory -Path $SkillsRoot -Force | Out-Null
foreach ($d in $ToRemove) {
    $p = Join-Path $SkillsRoot $d
    if (Test-Path -LiteralPath $p) { Remove-Item -LiteralPath $p -Recurse -Force }
}
$copied = 0; $unchanged = 0
foreach ($item in $Plan) {
    $dest = Join-Path $TargetAbs ($item.rel -replace '/', [System.IO.Path]::DirectorySeparatorChar)
    New-Item -ItemType Directory -Path (Split-Path -Parent $dest) -Force | Out-Null
    if (Test-Path -LiteralPath $dest -PathType Leaf) {
        if ((Get-Sha256 $dest) -eq $item.sha256) { $unchanged++; continue }
    }
    Copy-Item -LiteralPath $item.abs -Destination $dest -Force
    $copied++
}
$Manifest = [ordered]@{
    schema_version = 'role-bundle/v2.1'
    pack_version = [string]$Perm.packVersion
    role = $RoleId
    role_name = [string]$RoleDef.Value.name
    allowed_skills = $AllowedSkills
    allowed_doc_types = @($RoleDef.Value.allowed_doc_types)
    allowed_actions = @($RoleDef.Value.allowed_actions)
    signer_for = @($RoleDef.Value.signer_for)
    review_scope = @($RoleDef.Value.review_scope)
    permissions_sha256 = (Get-Sha256 $PermPath)
    skill_dirs = $AllowedSkills
    files = @($Plan | ForEach-Object { [ordered]@{ path = $_.rel; sha256 = $_.sha256 } })
    note = '本清单是安装快照，不是授权源；门禁始终校验受保护的角色权限契约。'
}
$ManifestText = ($Manifest | ConvertTo-Json -Depth 8) + "`n"
$existingManifest = if (Test-Path -LiteralPath $ManifestPath) { Get-Content -LiteralPath $ManifestPath -Raw -Encoding UTF8 } else { '' }
if ($existingManifest -ne $ManifestText) {
    [System.IO.File]::WriteAllText($ManifestPath, $ManifestText, [System.Text.UTF8Encoding]::new($false))
}
Write-Output "[OK] 角色技能包=$RoleId 目标=$TargetAbs 复制=$copied 未变=$unchanged 清理旧技能=$($ToRemove.Count) 清单=$ManifestPath"
#requires -Version 7.0
<#
.SYNOPSIS
任务包（L4）引用区校验与生成区构建脚本。

.DESCRIPTION
任务包三层结构：A 编写区（Agent 起草，R6 确认；§1、§4–§9）、B 引用区（§2）、C 生成区（§3）。
本脚本负责 B 的校验与 C 的生成，不修改 A。

  verify   开工前校验：引用状态、哈希/修订时间、生成区非空且与源文档抽取结果一致
  build    首次生成或强制重建生成区，并回填 §2 校验值
  refresh  上游变更后刷新生成区与 §2 校验值

仓库文档（默认）：定位为相对仓库根的路径，校验值 = 源文件 UTF-8 全文 sha256 前 12 位。
外部文档（MCP）：走 docs/00-governance/.mcp-cache/<编号>.md 与 <编号>.meta.json（含 token、rev），
校验值 = MCP 返回的最新修订时间；缓存不提交、不作为事实来源。

.EXAMPLE
pwsh docs/00-governance/scripts/docpack.ps1 verify docs/tasks/card/card-feat-01/card-feat-01-task-01-freeze-api.md
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory, Position = 0)]
    [ValidateSet('build', 'verify', 'refresh')]
    [string]$Command,

    [Parameter(Mandatory, Position = 1)]
    [string]$TaskPack
)

$ErrorActionPreference = 'Stop'

$RepoRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..\..\..')).Path

if (-not [System.IO.Path]::IsPathRooted($TaskPack)) {
    $candidates = @(
        (Join-Path (Get-Location).Path $TaskPack),
        (Join-Path $RepoRoot $TaskPack)
    )
    $found = $candidates | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1
    if (-not $found) {
        Write-Host "[FAIL] 找不到任务包：$TaskPack" -ForegroundColor Red
        exit 2
    }
    $TaskPack = $found
}
$TaskPackPath = (Resolve-Path -LiteralPath $TaskPack).Path

function Get-FileHash12 {
    param([string]$Path)
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try {
        $bytes = [System.IO.File]::ReadAllBytes($Path)
        return ([System.BitConverter]::ToString($sha.ComputeHash($bytes)) -replace '-', '').ToLower().Substring(0, 12)
    }
    finally { $sha.Dispose() }
}

function Get-NormalizedHash {
    param([string]$Cell)
    if ([string]::IsNullOrWhiteSpace($Cell)) { return '' }
    $v = $Cell.Trim().Trim('`')
    $v = $v -replace '^sha256\s*[:=]?\s*', ''
    return $v.Trim().Trim('`').ToLower()
}

function Get-NormalizedRev {
    param([string]$Cell)
    $v = $Cell.Trim().Trim('`')
    $v = $v -replace '^(修订|rev)\s*[:=]?\s*', ''
    return $v.Trim().Trim('`')
}

function Get-DocHeaderInfo {
    param([string]$Path)
    $status = $null; $ver = $null
    foreach ($line in [System.IO.File]::ReadAllLines($Path, [System.Text.Encoding]::UTF8)) {
        if ($line -match '^\s*##\s') { break }
        if (-not $status -and $line -match '^\s*\*\*(状态|文档状态)\*\*\s*[：:]\s*([^\s|（(]+)') { $status = $Matches[2].Trim() }
        if (-not $ver -and $line -match '^\s*\*\*(版本（文档）|版本)\*\*\s*[：:]\s*`?([^`\s|]+)`?') { $ver = $Matches[2].Trim() }
    }
    return @{ Status = $status; Ver = $ver }
}

function Test-RefSourceHeader {
    param($Ref, [string]$Path, $ErrorsList)
    $hdr = Get-DocHeaderInfo $Path
    $okStatus = if ($Ref.Id -match '^ADR-\d{4}$') { @('^已生效', '^已采纳') } else { @('^已生效') }
    if (-not $hdr.Status) { $ErrorsList.Add("[$($Ref.Id)] 源文档头部缺少状态字段") }
    else {
        $matched = $false
        foreach ($p in $okStatus) { if ($hdr.Status -match $p) { $matched = $true; break } }
        if (-not $matched) { $ErrorsList.Add("[$($Ref.Id)] 源文档头部状态为「$($hdr.Status)」，非已生效$($(if ($Ref.Id -match '^ADR-\d{4}$') { '（ADR 允许：已采纳）' } else { '' }))") }
    }
    if (-not $hdr.Ver) { $ErrorsList.Add("[$($Ref.Id)] 源文档头部缺少版本字段") }
    else {
        $srcVer = ($hdr.Ver -replace '^[vV]', '').Trim()
        $refVer = ($Ref.Ver -replace '^[vV]', '').Trim()
        if ($srcVer -ne $refVer) { $ErrorsList.Add("[$($Ref.Id)] 源文档头部版本 $($hdr.Ver) 与 §2 引用版本 $($Ref.Ver) 不一致") }
    }
}

function Get-HeadingInfo {
    param([string]$Line)
    if ($Line -match '^(#{2,6})\s+(.*)$') {
        $level = $Matches[1].Length
        $rest = $Matches[2].Trim()
        $num = $null
        if ($rest -match '^(\d+(?:\.\d+)*)[\.、]?\s+') { $num = $Matches[1] }
        elseif ($rest -match '^(\d+(?:\.\d+)*)[\.、]?$') { $num = $Matches[1] }
        return @{ Level = $level; Number = $num; Title = $rest }
    }
    return $null
}

function Get-SectionText {
    param([string[]]$AllLines, [string]$Section)
    $sec = $Section.TrimStart('§').Trim()
    if ($sec -match '^(全文|full|whole)$') {
        return (($AllLines -join "`n").Trim())
    }
    for ($i = 0; $i -lt $AllLines.Count; $i++) {
        $h = Get-HeadingInfo $AllLines[$i]
        if ($null -eq $h -or $null -eq $h.Number) { continue }
        if ($h.Number -ne $sec) { continue }
        $startLevel = $h.Level
        $out = [System.Collections.Generic.List[string]]::new()
        $out.Add($AllLines[$i])
        for ($j = $i + 1; $j -lt $AllLines.Count; $j++) {
            $h2 = Get-HeadingInfo $AllLines[$j]
            if ($null -ne $h2 -and $h2.Level -le $startLevel) { break }
            $out.Add($AllLines[$j])
        }
        return (($out -join "`n").TrimEnd())
    }
    return $null
}

$text = [System.IO.File]::ReadAllText($TaskPackPath, [System.Text.Encoding]::UTF8)
$newline = if ($text.Contains("`r`n")) { "`r`n" } else { "`n" }
$lines = $text -split "`r?`n"
$verifyMode = ($Command -eq 'verify')
$buildMode = ($Command -in @('build', 'refresh'))
$errors = [System.Collections.Generic.List[string]]::new()

# ---------- 1. 解析 §2 引用区 ----------
$refs = [ordered]@{}
$inRefs = $false
for ($li = 0; $li -lt $lines.Count; $li++) {
    $line = $lines[$li]
    if ($line -match '^##\s+2\.\s*引用区') { $inRefs = $true; continue }
    if ($inRefs -and $line -match '^##\s+') { break }
    if (-not $inRefs) { continue }
    if ($line -notmatch '^\s*\|') { continue }
    $cells = @($line.Trim().Trim('|').Split('|') | ForEach-Object { $_.Trim() })
    if ($cells.Count -lt 7) { continue }
    $id = $cells[0]
    if ($id -notmatch '^[A-Z][A-Z0-9]+-') { continue }
    $source = $cells[1]
    $locRaw = $cells[2]
    $loc = $locRaw.Trim('`')
    $ver = $cells[3]
    $status = $cells[4]
    $sections = $cells[5]
    $check = $cells[6]

    if ($source -match '^外部') {
        $token = $loc
        if ($loc -match 'token\s*[:：]?\s*`?([^`\s]+)`?') { $token = $Matches[1] }
        else { $token = $loc.Trim('`') }
        $refs[$id] = @{
            Id = $id; Kind = 'external'; Source = $source; Loc = $loc; Token = $token
            Ver = $ver; Status = $status; Sections = $sections; Check = $check
            CheckValue = (Get-NormalizedRev $check); Path = $null; Hash = $null
            Rev = $null; Platform = 'feishu'; LineIndex = $li
        }
    }
    else {
        $rel = $loc
        $path = if ([System.IO.Path]::IsPathRooted($rel)) { $rel } else { Join-Path $RepoRoot $rel }
        $hash = $null
        if (Test-Path -LiteralPath $path -PathType Leaf) { $hash = Get-FileHash12 $path }
        $refs[$id] = @{
            Id = $id; Kind = 'repo'; Source = $source; Loc = $loc; Token = $null
            Ver = $ver; Status = $status; Sections = $sections; Check = $check
            CheckValue = (Get-NormalizedHash $check); Path = $path; Hash = $hash
            Rev = $null; Platform = $null; LineIndex = $li
        }
    }
}

if ($refs.Count -eq 0) {
    $errors.Add('§2 引用区为空或无法解析（至少应有一行已登记的引用）')
}

# ---------- 2. 校验引用行 ----------
foreach ($r in $refs.Values) {
    if ($r.Status -notmatch '^已生效') {
        $errors.Add("[$($r.Id)] 文档状态为「$($r.Status)」，非已生效")
    }
    if ($r.Kind -eq 'repo') {
        if (-not $r.Path -or -not (Test-Path -LiteralPath $r.Path -PathType Leaf)) {
            $errors.Add("[$($r.Id)] 源文件不存在：$($r.Loc)")
            continue
        }
        Test-RefSourceHeader -Ref $r -Path $r.Path -ErrorsList $errors
        if ($verifyMode) {
            if ($r.CheckValue -notmatch '^[0-9a-f]{12,64}$') {
                $errors.Add("[$($r.Id)] 校验值格式无效：$($r.Check)")
            }
            elseif (-not $r.Hash.StartsWith($r.CheckValue)) {
                $errors.Add("[$($r.Id)] 哈希不一致：记录 $($r.CheckValue)，当前 $($r.Hash)（需 refresh）")
            }
        }
    }
    else {
        $cacheMd = Join-Path $RepoRoot "docs/00-governance/.mcp-cache/$($r.Id).md"
        $metaPath = Join-Path $RepoRoot "docs/00-governance/.mcp-cache/$($r.Id).meta.json"
        if (-not (Test-Path -LiteralPath $cacheMd)) {
            $errors.Add("[$($r.Id)] 外部文档缓存缺失：$cacheMd（先经 MCP 拉取并转 Markdown）")
            continue
        }
        if (-not (Test-Path -LiteralPath $metaPath)) {
            $errors.Add("[$($r.Id)] 缺少 $metaPath（含 token、rev）")
            continue
        }
        Test-RefSourceHeader -Ref $r -Path $cacheMd -ErrorsList $errors
        try {
            $meta = Get-Content -LiteralPath $metaPath -Raw -Encoding UTF8 | ConvertFrom-Json
        }
        catch {
            $errors.Add("[$($r.Id)] meta.json 解析失败：$($_.Exception.Message)")
            continue
        }
        $r.Rev = [string]$meta.rev
        if ($meta.PSObject.Properties.Name -contains 'platform' -and $meta.platform) { $r.Platform = [string]$meta.platform }
        if ($r.Token -and $meta.token -and ($r.Token -ne [string]$meta.token)) {
            $errors.Add("[$($r.Id)] token 不一致：引用区 $($r.Token)，MCP 缓存 $($meta.token)")
        }
        if ($verifyMode -and ($r.CheckValue -ne $r.Rev)) {
            $errors.Add("[$($r.Id)] 外部修订时间不一致：记录 $($r.CheckValue)，MCP 缓存 $($r.Rev)（需 refresh）")
        }
    }
}

# ---------- 3. 处理生成区 ctx 区块 ----------
$blockPattern = [regex]'(?s)<!--\s*ctx:begin\s+(?<attrs>[^>]*?)-->(?<body>.*?)<!--\s*ctx:end\s*-->'
$blocks = $blockPattern.Matches($text)
if ($blocks.Count -eq 0) {
    $errors.Add('§3 生成区没有任何 ctx 区块（<!-- ctx:begin ... --> ... <!-- ctx:end -->）')
}

$sb = [System.Text.StringBuilder]::new()
$last = 0
$blockIndex = 0
foreach ($b in $blocks) {
    $blockIndex++
    $tag = "ctx #$blockIndex"
    $attrs = $b.Groups['attrs'].Value.Trim()

    if ($attrs -notmatch 'source=(?<id>\S+)') {
        $errors.Add("[$tag] 缺少 source 属性")
        continue
    }
    $srcId = $Matches['id']
    if (-not $refs.Contains($srcId)) {
        $errors.Add("[$tag] source=$srcId 未在 §2 引用区登记")
        continue
    }
    $ref = $refs[$srcId]

    $sections = @()
    if ($attrs -match '§\s*(?<sec>[^\s]+)') {
        $sections = @(($Matches['sec'] -replace '§', '') -split '[,，、]' | ForEach-Object { $_.Trim() } | Where-Object { $_ })
    }
    if ($sections.Count -eq 0) {
        $errors.Add("[$tag source=$srcId] 缺少 § 章节属性")
        continue
    }

    if ($ref.Kind -eq 'repo') {
        if (-not $ref.Path -or -not (Test-Path -LiteralPath $ref.Path -PathType Leaf)) { continue }
        $srcLines = [System.IO.File]::ReadAllLines($ref.Path, [System.Text.Encoding]::UTF8)
    }
    else {
        $cacheMd = Join-Path $RepoRoot "docs/00-governance/.mcp-cache/$($ref.Id).md"
        if (-not (Test-Path -LiteralPath $cacheMd)) { continue }
        $srcLines = [System.IO.File]::ReadAllLines($cacheMd, [System.Text.Encoding]::UTF8)
    }

    $parts = [System.Collections.Generic.List[string]]::new()
    $missing = $false
    foreach ($s in $sections) {
        $t = Get-SectionText -AllLines $srcLines -Section $s
        if ($null -eq $t) {
            $errors.Add("[$tag source=$srcId] 源文档中找不到章节 §$s")
            $missing = $true
            continue
        }
        $parts.Add($t)
    }
    if ($missing) { continue }

    $body = (($parts -join "`n`n") -replace "`r`n", "`n").Trim()
    if ([string]::IsNullOrWhiteSpace($body)) {
        $errors.Add("[$tag source=$srcId] 抽取结果为空")
        continue
    }

    $ver = ($ref.Ver -replace '^v', '').Trim()
    $secDisplay = ($sections | ForEach-Object { "§$_" }) -join ','

    if ($verifyMode) {
        $recHash = if ($attrs -match 'sha256=(?<h>[0-9a-fA-F]+)') { $Matches['h'].ToLower() } else { $null }
        $recRev = if ($attrs -match 'rev=(?<r>\S+)') { $Matches['r'] } else { $null }
        if ($ref.Kind -eq 'repo') {
            if (-not $recHash) { $errors.Add("[$tag source=$srcId] ctx 标记缺少 sha256") }
            elseif ($ref.Hash -and $recHash -ne $ref.Hash) {
                $errors.Add("[$tag source=$srcId] 生成区哈希 $recHash 与源文档当前哈希 $($ref.Hash) 不一致（需 refresh）")
            }
        }
        else {
            if (-not $recRev) { $errors.Add("[$tag source=$srcId] ctx 标记缺少 rev") }
            elseif ($ref.Rev -and $recRev -ne $ref.Rev) {
                $errors.Add("[$tag source=$srcId] 生成区 rev $recRev 与 MCP 缓存 $($ref.Rev) 不一致（需 refresh）")
            }
        }
        $existing = ($b.Groups['body'].Value -replace "`r`n", "`n").Trim()
        if ($existing.Length -eq 0) {
            $errors.Add("[$tag source=$srcId] 生成区为空")
        }
        elseif ($existing -ne $body) {
            $errors.Add("[$tag source=$srcId] 生成区内容与源文档抽取结果不一致（被手改或源文档已变更，需 refresh）")
        }
    }
    else {
        if ($ref.Kind -eq 'repo') {
            $newAttr = "source=$srcId v=$ver $secDisplay sha256=$($ref.Hash)"
        }
        else {
            $newAttr = "source=$srcId v=$ver $secDisplay origin=external platform=$($ref.Platform) token=$($ref.Token) rev=$($ref.Rev)"
        }
        $bodyOut = $body -replace "`n", $newline
        [void]$sb.Append($text.Substring($last, $b.Index - $last))
        [void]$sb.Append("<!-- ctx:begin $newAttr -->$newline$bodyOut$newline<!-- ctx:end -->")
        $last = $b.Index + $b.Length
    }
}

# ---------- 4. 输出 ----------
if ($errors.Count -gt 0) {
    foreach ($e in $errors) { Write-Host "[FAIL] $e" -ForegroundColor Red }
    Write-Host "未通过：$($errors.Count) 项问题（任务包：$TaskPackPath）" -ForegroundColor Red
    exit 1
}

if ($buildMode) {
    [void]$sb.Append($text.Substring($last))
    $newText = $sb.ToString()

    # 回填 §2 校验值（仅限 §2 引用区，避免命中 §3 生成区中引用的源文档表格行）
    $sec3Match = [regex]::Match($newText, '(?m)^##\s+3\.')
    $headEnd = if ($sec3Match.Success) { $sec3Match.Index } else { $newText.Length }
    $headPart = $newText.Substring(0, $headEnd)
    $tailPart = $newText.Substring($headEnd)
    foreach ($r in $refs.Values) {
        $newCheck = if ($r.Kind -eq 'repo') { 'sha256 `' + $r.Hash + '`' } else { '修订 ' + $r.Rev }
        $pattern = '(?m)^\|\s*' + [regex]::Escape($r.Id) + '\s*\|[^\r\n]*\|[ \t]*\r?$'
        $headPart = [regex]::Replace($headPart, $pattern, {
                param($m)
                $cells = @($m.Value.Trim().Trim('|').Split('|') | ForEach-Object { $_.Trim() })
                if ($cells.Count -ge 7) { $cells[$cells.Count - 1] = $newCheck }
                return '| ' + ($cells -join ' | ') + ' |'
            })
    }
    $newText = $headPart + $tailPart

    [System.IO.File]::WriteAllText($TaskPackPath, $newText, [System.Text.UTF8Encoding]::new($false))
    $verb = if ($Command -eq 'build') { '已生成' } else { '已刷新' }
    Write-Host "[OK] $verb：$TaskPackPath（$($refs.Count) 条引用，$blockIndex 个上下文区块）" -ForegroundColor Green
    exit 0
}

Write-Host "[OK] 校验通过：$TaskPackPath（$($refs.Count) 条引用，$blockIndex 个上下文区块）" -ForegroundColor Green
exit 0
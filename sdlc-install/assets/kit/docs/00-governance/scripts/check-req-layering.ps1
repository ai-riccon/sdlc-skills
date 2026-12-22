#requires -Version 7.0
<#
.SYNOPSIS
需求侧零技术内容扫描（PRD / MOD / FEAT）。

.DESCRIPTION
扫描 docs/requirements 下的 Markdown 文档，命中接口路径、表名、字段类型、中间件、
服务架构等技术词汇时非零退出。用于提交前门禁（可接入 pre-commit / CI）。

.PARAMETER Path
要扫描的文件或目录，默认 docs/requirements。

.EXAMPLE
pwsh docs/00-governance/scripts/check-req-layering.ps1
#>
[CmdletBinding()]
param(
    [string]$Path = ''
)

$ErrorActionPreference = 'Stop'
$RepoRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..\..\..')).Path

if ([string]::IsNullOrWhiteSpace($Path)) {
    $Path = Join-Path $RepoRoot 'docs\requirements'
}
elseif (-not [System.IO.Path]::IsPathRooted($Path)) {
    $candidate = Join-Path (Get-Location).Path $Path
    if (-not (Test-Path -LiteralPath $candidate)) { $candidate = Join-Path $RepoRoot $Path }
    $Path = $candidate
}

$rules = @(
    @{ Name = 'HTTP 方法与路径'; Pattern = '(?i)(?<![A-Za-z0-9_])(GET|POST|PUT|DELETE|PATCH)\s+/'; Hint = '接口路径属接口文档，需求侧只写业务能力' }
    @{ Name = '接口路径'; Pattern = '(?i)/api/v\d|(?<![A-Za-z])/api/'; Hint = '接口路径属接口文档' }
    @{ Name = 'Java 注解或类'; Pattern = '@(RestController|Controller|Service|Autowired|RequestMapping|Transactional)(?![A-Za-z0-9_])'; Hint = '实现细节属技术方案与代码' }
    @{ Name = '表名'; Pattern = '(?<![A-Za-z0-9_])t_[a-z][a-z0-9_]*(?![A-Za-z0-9_])'; Hint = '表名属数据库设计文档' }
    @{ Name = '数据库字段类型'; Pattern = '(?i)(?<![A-Za-z0-9_])(varchar|bigint|datetime|decimal|tinyint|mediumtext|jsonb?)\s*\('; Hint = '字段名/类型属数据库设计文档' }
    @{ Name = '中间件与存储'; Pattern = '(?i)(?<![A-Za-z])(redis|kafka|rocketmq|rabbitmq|mongodb|elasticsearch|nginx|zookeeper|xxl-job|caffeine)(?![A-Za-z])'; Hint = '中间件/存储选型属技术方案' }
    @{ Name = '性能技术指标'; Pattern = '(?<![A-Za-z0-9_])(QPS|TPS|P99|P95)(?![A-Za-z0-9_])'; Hint = '需求侧写业务指标（如响应时长上限），技术指标放技术方案' }
    @{ Name = '协议或框架'; Pattern = '(?i)(?<![A-Za-z0-9_])(HTTP|HTTPS|RPC|Dubbo|Feign|gRPC|RESTful|GraphQL|WebSocket)(?![A-Za-z0-9_])'; Hint = '协议属接口文档' }
    @{ Name = 'SQL 语句'; Pattern = '(?i)(?<![A-Za-z0-9_])(CREATE\s+TABLE|ALTER\s+TABLE|SELECT\s+.+\s+FROM)(?![A-Za-z0-9_])'; Hint = 'SQL 属数据库设计文档' }
    @{ Name = '技术架构词'; Pattern = '微服务|分布式事务|分库分表|消息队列|缓存击穿'; Hint = '架构方案属技术方案与 ADR' }
    @{ Name = '代码或脚本文件'; Pattern = '(?<![A-Za-z0-9_])[A-Za-z0-9_]+\.(java|xml|sql|ts|tsx|vue)(?![A-Za-z0-9_])'; Hint = '需求侧不出现实现文件名' }
    @{ Name = '错误码'; Pattern = '(?i)(?<![A-Za-z0-9_])(error\s*code|errcode|err_code)(?![A-Za-z0-9_])|错误码'; Hint = '错误码属接口文档' }
    @{ Name = '技术对象缩写'; Pattern = '(?i)(?<![A-Za-z0-9_])(JSON|XML|DTO|VO|DAO|SDK)(?![A-Za-z0-9_])'; Hint = '数据结构与技术对象属技术文档' }
)

$files = @()
if (Test-Path -LiteralPath $Path -PathType Leaf) {
    $files = @(Get-Item -LiteralPath $Path)
}
elseif (Test-Path -LiteralPath $Path -PathType Container) {
    $files = @(Get-ChildItem -LiteralPath $Path -Recurse -File -Filter '*.md' | Sort-Object FullName)
}
else {
    Write-Host "[SKIP] 目录不存在：$Path"
    exit 0
}

if ($files.Count -eq 0) {
    Write-Host "[OK] 未发现需求侧文档：$Path"
    exit 0
}

$findings = [System.Collections.Generic.List[string]]::new()
foreach ($f in $files) {
    $rel = $f.FullName
    if ($rel.StartsWith($RepoRoot, [System.StringComparison]::OrdinalIgnoreCase)) {
        $rel = $rel.Substring($RepoRoot.Length).TrimStart('\', '/')
    }
    $lines = [System.IO.File]::ReadAllLines($f.FullName, [System.Text.Encoding]::UTF8)
    for ($i = 0; $i -lt $lines.Count; $i++) {
        $line = $lines[$i]
        if ([string]::IsNullOrWhiteSpace($line)) { continue }
        foreach ($rule in $rules) {
            if ($line -match $rule.Pattern) {
                $hit = $Matches[0]
                $findings.Add("${rel}:$($i + 1) [$($rule.Name)] 命中「$hit」→ $($rule.Hint)")
            }
        }
    }
}

if ($findings.Count -gt 0) {
    foreach ($x in $findings) { Write-Host "[FAIL] $x" -ForegroundColor Red }
    Write-Host "未通过：$($findings.Count) 处疑似技术内容（共扫描 $($files.Count) 个文件）" -ForegroundColor Red
    exit 1
}

Write-Host "[OK] 已扫描 $($files.Count) 个需求侧文档，未发现技术内容" -ForegroundColor Green
exit 0
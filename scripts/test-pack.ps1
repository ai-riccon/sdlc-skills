#requires -Version 7.0
<#
.SYNOPSIS
sdlc-skills 自动化回归与负向测试套件。

.DESCRIPTION
在临时目录中真实执行技能包安装、kit 初始化/升级、docpack 构建/校验/刷新、
doc-lint、doc-inventory，以及模板索引和占位符不变量检查；不修改仓库文件。
所有用例使用独立临时目录，结束后自动清理。

.EXAMPLE
pwsh sdlc-skills/scripts/test-pack.ps1
#>
[CmdletBinding()]
param(
    [switch]$KeepTemp
)

$ErrorActionPreference = 'Stop'
$PackRoot = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$KitRoot = Join-Path $PackRoot 'sdlc-install\assets\kit'
$TemplatesDir = Join-Path $KitRoot 'docs\00-governance\templates'
$InstallSkills = Join-Path $PackRoot 'install.ps1'
$InstallKit = Join-Path $PackRoot 'sdlc-install\scripts\install-kit.ps1'
$VerifyKit = Join-Path $PackRoot 'scripts\verify-kit.ps1'

$TempRoot = Join-Path ([System.IO.Path]::GetTempPath()) ('sdlc-pack-tests-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory -Path $TempRoot -Force | Out-Null

$script:Passed = 0
$script:Failed = 0
$script:Failures = [System.Collections.Generic.List[string]]::new()

function Assert-True {
    param([bool]$Condition, [string]$Message)
    if (-not $Condition) { throw $Message }
}

function Assert-Equal {
    param($Actual, $Expected, [string]$Message)
    if ("$Actual" -ne "$Expected") { throw "$Message（期望 $Expected，实际 $Actual）" }
}

function Assert-Contains {
    param([string]$Text, [string]$Needle, [string]$Message)
    if ($Text -notlike "*$Needle*") { throw "$Message（未找到：$Needle）" }
}

function Invoke-Script {
    param([string]$ScriptPath, [string[]]$ArgList = @())
    $output = (& pwsh -NoProfile -File $ScriptPath @ArgList 2>&1 | Out-String)
    return [pscustomobject]@{ Code = $LASTEXITCODE; Output = $output }
}

function Run-Test {
    param([string]$Name, [scriptblock]$Body)
    try {
        & $Body
        $script:Passed++
        Write-Output "[PASS] $Name"
    }
    catch {
        $script:Failed++
        $msg = $_.Exception.Message
        $script:Failures.Add("$Name：$msg")
        Write-Output "[FAIL] $Name：$msg"
    }
}

function Write-Utf8NoBom {
    param([string]$Path, [string]$Content)
    $dir = Split-Path -Parent $Path
    if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    [System.IO.File]::WriteAllText($Path, $Content, [System.Text.UTF8Encoding]::new($false))
}

try {
    # 1. 技能包自检
    Run-Test 'verify-kit 通过' {
        $r = Invoke-Script $VerifyKit
        Assert-Equal $r.Code 0 "verify-kit 退出码非 0`n$($r.Output)"
        Assert-Contains $r.Output '校验通过' 'verify-kit 缺少通过输出'
    }

    # 2. 所有 PowerShell 脚本语法可解析
    Run-Test '所有 .ps1 语法解析无错误' {
        $roots = @($PackRoot)
        $files = foreach ($root in $roots) { Get-ChildItem -LiteralPath $root -Recurse -File -Filter '*.ps1' -ErrorAction SilentlyContinue }
        Assert-True (@($files).Count -gt 0) '未找到任何 PowerShell 脚本'
        foreach ($f in $files) {
            $tokens = $null; $errors = $null
            [void][System.Management.Automation.Language.Parser]::ParseFile($f.FullName, [ref]$tokens, [ref]$errors)
            Assert-True ($errors.Count -eq 0) "$($f.FullName) 语法错误：$($errors[0].Message)"
        }
    }

    # 3. 模板版本索引与占位符不变量
    Run-Test '模板版本索引与模板正文一致，且无残留双下划线占位符' {
        $readme = Get-Content -LiteralPath (Join-Path $TemplatesDir 'README.md') -Raw -Encoding UTF8
        $templates = Get-ChildItem -LiteralPath $TemplatesDir -Filter '*template.md' | Sort-Object Name
        Assert-Equal $templates.Count 21 '模板数量应为 21'
        foreach ($tpl in $templates) {
            $head = Get-Content -LiteralPath $tpl.FullName -Encoding UTF8 -TotalCount 20 | Select-String -Pattern '\*\*模板版本\*\*：([^\r\n]+)' | Select-Object -First 1
            Assert-True ($null -ne $head) "$($tpl.Name) 缺少模板版本字段"
            $ver = $head.Matches.Groups[1].Value.Trim()
            $row = [regex]::Match($readme, '\|\s*`' + [regex]::Escape($tpl.Name) + '`\s*\|\s*([^|]+)\|')
            Assert-True $row.Success "$($tpl.Name) 未登记在 templates/README.md 索引"
            Assert-Equal $row.Groups[1].Value.Trim() $ver "$($tpl.Name) 索引版本与头部版本不一致"

            $ln = 0
            foreach ($line in Get-Content -LiteralPath $tpl.FullName -Encoding UTF8) {
                $ln++
                $scan = ($line -replace '`[^`]*`', '')
                Assert-True ($scan -notmatch '(?<![A-Za-z0-9_])__(?![A-Za-z0-9_])') "$($tpl.Name) 第 $ln 行存在双下划线占位符"
            }
        }
        $openapi = Get-Content -LiteralPath (Join-Path $TemplatesDir 'openapi-skeleton.yaml') -Raw -Encoding UTF8
        Assert-Contains $openapi '模板版本：v1.1' 'openapi-skeleton.yaml 缺少模板版本'

        $adrTpl = Get-Content -LiteralPath (Join-Path $TemplatesDir 'adr-template.md') -Raw -Encoding UTF8
        Assert-Contains $adrTpl '## 变更记录' 'ADR 模板缺少变更记录章节'
        $taskTpl = Get-Content -LiteralPath (Join-Path $TemplatesDir 'task-pack-template.md') -Raw -Encoding UTF8
        Assert-Contains $taskTpl '模块依赖规则自动化测试通过' '任务包模板缺少模块依赖自动化测试自检项'
        $tdTpl = Get-Content -LiteralPath (Join-Path $TemplatesDir 'technical-design-template.md') -Raw -Encoding UTF8
        Assert-Contains $tdTpl '自动化校验方式' 'TD 模板未要求模块依赖自动化校验'
        Assert-True ($tdTpl -notmatch '或评审清单') 'TD 模板不应允许仅用评审清单替代自动化校验'
    }

    # 3.1 21 份模板逐一实例化并通过 doc-lint -Strict
    Run-Test '21 份模板实例化后全部通过 doc-lint -Strict' {
        $projTpl = Join-Path $TempRoot 'project-template-lint'
        New-Item -ItemType Directory -Path $projTpl | Out-Null
        $r = Invoke-Script $InstallKit @('-Action', 'init', '-ProjectRoot', $projTpl)
        Assert-Equal $r.Code 0 "init 失败：$($r.Output)"
        $tplDir = Join-Path $projTpl 'docs\00-governance\templates'
        $lint = Join-Path $projTpl 'docs\00-governance\scripts\doc-lint.ps1'

        function Set-TplHeader {
            param([string]$Text, [string]$Key, [string]$Value)
            $pattern = '(?m)^\*\*' + [regex]::Escape($Key) + '\*\*：.*$'
            if ([regex]::IsMatch($Text, $pattern)) {
                return [regex]::Replace($Text, $pattern, "**$Key**：$Value")
            }
            return $Text
        }

        $defs = @(
            @{ Tpl='requirement-outline-template.md'; Rel='docs\requirements\prd-001-test.md'; Status='草稿'; Repls=@( @('PRD-<NNN>','PRD-001') ); Headers=@{ '编号'='PRD-001' } },
            @{ Tpl='module-requirement-template.md'; Rel='docs\requirements\test\test-mod.md'; Status='草稿'; Repls=@( @('MOD-<域>','MOD-TEST'), @('PRD-<NNN>','PRD-001') ); Headers=@{ '编号'='MOD-TEST'; '所属总纲'='PRD-001' } },
            @{ Tpl='feature-card-template.md'; Rel='docs\requirements\test\test-feat-01-test.md'; Status='草稿'; Repls=@( @('FEAT-<域>-<NN>','FEAT-TEST-01'), @('FR-<域>-<NN>-01','FR-TEST-01-01'), @('AC-<域>-<NN>-01','AC-TEST-01-01'), @('BR-<域>-<NN>-01','BR-TEST-01-01'), @('BR-<域>-00-<NN>','BR-TEST-00-01'), @('MOD-<域>','MOD-TEST') ); Headers=@{ '特性编号'='FEAT-TEST-01'; '所属模块'='MOD-TEST' } },
            @{ Tpl='technical-design-template.md'; Rel='docs\design\test\test-td-001-test.md'; Status='草稿'; Repls=@( @('TD-<域>-<NNN>','TD-TEST-001'), @('MOD-<域>','MOD-TEST'), @('FEAT-<域>-<NN>','FEAT-TEST-01'), @('IF-<域>-<NN>','IF-TEST-01') ); Headers=@{ '编号'='TD-TEST-001' } },
            @{ Tpl='adr-template.md'; Rel='docs\design\test\test-adr-0001-test.md'; Status='提议'; Title='# ADR-0001：测试决策'; Repls=@( @('ADR-<NNNN>','ADR-0001'), @('MOD-<域>','MOD-TEST'), @('TD-<域>-<NNN>','TD-TEST-001') ); Headers=@{ '所属模块'='MOD-TEST'; '关联技术方案'='TD-TEST-001'; '评审/确认'='待评审'; '更新时间'='2026-12-23' } },
            @{ Tpl='api-doc-template.md'; Rel='docs\design\test\test-api-001-test.md'; Status='草稿'; Repls=@( @('API-<域>-<NNN>-01','API-TEST-001-01'), @('API-<域>-<NNN>','API-TEST-001'), @('IF-<域>-<NN>','IF-TEST-01'), @('TD-<域>-<NNN>','TD-TEST-001') ); Headers=@{ '编号'='API-TEST-001'; '关联接口项'='IF-TEST-01'; '所属技术方案'='TD-TEST-001' }; ApiMap=$true },
            @{ Tpl='db-design-template.md'; Rel='docs\design\test\test-db-001-test.md'; Status='草稿'; Repls=@( @('DB-<域>-<NNN>','DB-TEST-001'), @('TD-<域>-<NNN>','TD-TEST-001') ); Headers=@{ '编号'='DB-TEST-001'; '所属技术方案'='TD-TEST-001' } },
            @{ Tpl='uiux-spec-template.md'; Rel='docs\design\test\test-uiux-001-test.md'; Status='草稿'; Repls=@( @('UIUX-<域>-<NNN>','UIUX-TEST-001'), @('MOD-<域>','MOD-TEST'), @('FEAT-<域>-<NN>','FEAT-TEST-01') ); Headers=@{ '编号'='UIUX-TEST-001'; '对应需求'='MOD-TEST'; '对应特性'='FEAT-TEST-01' } },
            @{ Tpl='task-pack-template.md'; Rel='docs\tasks\test\feat-01\test-feat-01-task-01-test.md'; Status='草稿'; Repls=@( @('TASK-<域>-<NN>-<NN>','TASK-TEST-01-01'), @('FEAT-<域>-<NN>','FEAT-TEST-01'), @('MOD-<域>','MOD-TEST'), @('PRD-<NNN>','PRD-001'), @('UIUX-<域>-<NNN>','UIUX-TEST-001'), @('TD-<域>-<NNN>','TD-TEST-001'), @('API-<域>-<NNN>','API-TEST-001'), @('DB-<域>-<NNN>','DB-TEST-001'), @('ADR-<NNNN>','ADR-0001') ); Headers=@{ '任务包编号'='TASK-TEST-01-01（L4）' } },
            @{ Tpl='delivery-note-template.md'; Rel='docs\tasks\test\feat-01\test-feat-01-task-01-delivery.md'; Status='草稿'; Repls=@( @('TASK-<域>-<NN>-<NN>','TASK-TEST-01-01') ); Headers=@{ '任务包'='TASK-TEST-01-01'; '评审/确认'='待评审' } },
            @{ Tpl='test-plan-template.md'; Rel='docs\testing\test\test-tp-001-test.md'; Status='草稿'; Repls=@( @('TP-<域>-<NNN>','TP-TEST-001'), @('MOD-<域>','MOD-TEST') ); Headers=@{ '编号'='TP-TEST-001' } },
            @{ Tpl='test-case-template.md'; Rel='docs\testing\test\test-test-cases.md'; Status='草稿'; Repls=@( @('FEAT-<域>-<NN>','FEAT-TEST-01'), @('TC-<域>-<NN>-001','TC-TEST-01-001') ); Headers=@{} },
            @{ Tpl='test-report-template.md'; Rel='docs\testing\test\test-tr-v1.0.md'; Status='草稿'; Repls=@( @('TR-<域>-<版本>','TR-TEST-v1.0') ); Headers=@{ '报告编号'='TR-TEST-v1.0' } },
            @{ Tpl='bug-registry-template.md'; Rel='docs\testing\test\test-bugs.md'; Status='草稿'; Repls=@( @('BUG-<域>-001','BUG-TEST-001'), @('MOD-<域>','MOD-TEST') ); Headers=@{} },
            @{ Tpl='iteration-plan-template.md'; Rel='docs\project\v1.0-iteration-plan.md'; Status='草稿'; Repls=@(); Headers=@{ '迭代编号'='ITER-001' } },
            @{ Tpl='release-plan-template.md'; Rel='docs\project\v1.0-release-plan.md'; Status='草稿'; Repls=@(); Headers=@{ '版本号'='v1.0' } },
            @{ Tpl='ops-runbook-template.md'; Rel='docs\operations\ops-runbook.md'; Status='草稿'; Repls=@(); Headers=@{} },
            @{ Tpl='incident-review-template.md'; Rel='docs\operations\inc-20261223-01-test.md'; Status='草稿'; Repls=@( @('INC-<YYYYMMDD>-<NN>','INC-20261223-01') ); Headers=@{ '故障编号'='INC-20261223-01' } },
            @{ Tpl='security-incident-template.md'; Rel='docs\operations\sec-20261223-01-test.md'; Status='草稿'; Repls=@( @('SEC-<YYYYMMDD>-<NN>','SEC-20261223-01') ); Headers=@{ '事件编号'='SEC-20261223-01' } },
            @{ Tpl='change-request-template.md'; Rel='docs\00-governance\changes\cr-20261223-1-test.md'; Status='草稿'; Repls=@( @('CR-<YYYYMMDD>-<序号>','CR-20261223-1') ); Headers=@{ '请求编号'='CR-20261223-1' } },
            @{ Tpl='review-report-template.md'; Rel='docs\00-governance\reviews\2026-12-23-test.md'; Status='草稿'; Repls=@( @('REVIEW-<域>-<NNN>','REVIEW-TEST-001') ); Headers=@{ '评审编号'='REVIEW-TEST-001'; '评审日期'='2026-12-23'; '评审范围'='全量'; '评审依据'='规范'; '评审人'='R10'; '独立性声明'='独立评审'; '更新时间'='2026-12-23' } }
        )
        Assert-Equal $defs.Count 21 '实例化模板定义数量应为 21'

        foreach ($def in $defs) {
            $tplPath = Join-Path $tplDir $def.Tpl
            Assert-True (Test-Path -LiteralPath $tplPath) "缺少模板：$($def.Tpl)"
            $text = Get-Content -LiteralPath $tplPath -Raw -Encoding UTF8
            if ($def.ContainsKey('Title')) { $text = [regex]::Replace($text, '(?m)^# .*$', $def.Title) }
            foreach ($pair in @($def.Repls)) { if ($pair.Count -eq 2) { $text = $text.Replace([string]$pair[0], [string]$pair[1]) } }
            $headers = @{ '状态' = $def.Status; '文档状态' = $def.Status; '评审/确认' = '待评审'; '更新时间' = '2026-12-23' }
            foreach ($k in $def.Headers.Keys) { $headers[$k] = $def.Headers[$k] }
            foreach ($k in $headers.Keys) { $text = Set-TplHeader -Text $text -Key $k -Value $headers[$k] }
            if ($def.ContainsKey('ApiMap') -and $def.ApiMap) {
                $text = [regex]::Replace($text, '(?m)^\| API-TEST-001-01 .*$', '| API-TEST-001-01 | IF-TEST-01 | POST | /v1/ | createTest | 测试用途 | 生效 |')
                Write-Utf8NoBom (Join-Path $projTpl 'docs\design\test\test-api-001-test.openapi.yaml') "openapi: 3.0.3`n"
            }
            $text = [regex]::Replace($text, '<[^<>\r\n]{1,40}>', 'X')
            $text = [regex]::Replace($text, '(?<![A-Za-z0-9_])_{2,}(?![A-Za-z0-9_])', 'X')
            Write-Utf8NoBom (Join-Path $projTpl $def.Rel) $text
        }

        $r = Invoke-Script $lint @('-Path', $projTpl, '-Strict')
        Assert-Equal $r.Code 0 "模板实例化后 doc-lint -Strict 失败`n$($r.Output)"

        # ADR 缺版本负向断言：删除实例化 ADR 的版本字段后必须被 doc-lint 拒绝
        $adrGen = Join-Path $projTpl 'docs\design\test\test-adr-0001-test.md'
        $adrOrig = Get-Content -LiteralPath $adrGen -Raw -Encoding UTF8
        $adrNoVer = [regex]::Replace($adrOrig, '(?m)^\*\*版本\*\*：.*\r?\n?', '')
        Write-Utf8NoBom $adrGen $adrNoVer
        $rBad = Invoke-Script $lint @('-Path', $adrGen, '-Strict')
        Assert-True ($rBad.Code -ne 0) 'ADR 缺版本字段时 doc-lint 应失败'
        Assert-Contains $rBad.Output '缺少版本字段' 'ADR 缺版本未报缺少版本字段'
        Write-Utf8NoBom $adrGen $adrOrig
    }

    # 4. 技能安装脚本：安装、校验、冲突保留、强制更新与备份
    Run-Test 'install.ps1 安装/检查/冲突保护/Force 备份' {
        $target = Join-Path $TempRoot 'skills-target'
        $r = Invoke-Script $InstallSkills @('-Target', $target)
        Assert-Equal $r.Code 0 "安装失败：$($r.Output)"
        $count = @(Get-ChildItem -LiteralPath $target -Directory | Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName 'SKILL.md') }).Count
        Assert-Equal $count 16 '应安装 16 个技能目录'

        $r = Invoke-Script $InstallSkills @('-Target', $target, '-Check')
        Assert-Equal $r.Code 0 "安装后 -Check 应通过：$($r.Output)"

        $grilling = Join-Path $target 'grilling\SKILL.md'
        Add-Content -LiteralPath $grilling -Value "`n# local-change" -Encoding UTF8
        $r = Invoke-Script $InstallSkills @('-Target', $target, '-Check')
        Assert-Equal $r.Code 1 '-Check 应检出本地改动'

        $r = Invoke-Script $InstallSkills @('-Target', $target)
        Assert-Equal $r.Code 1 '无 -Force 时应因冲突退出 1'
        Assert-Contains (Get-Content -LiteralPath $grilling -Raw -Encoding UTF8) '# local-change' '无 -Force 时不应覆盖本地改动'

        $r = Invoke-Script $InstallSkills @('-Target', $target, '-Force')
        Assert-Equal $r.Code 0 "-Force 更新失败：$($r.Output)"
        $r = Invoke-Script $InstallSkills @('-Target', $target, '-Check')
        Assert-Equal $r.Code 0 "-Force 后 -Check 应通过：$($r.Output)"
        $backups = @(Get-ChildItem -LiteralPath (Join-Path $target '.sdlc-backup') -Recurse -File -Filter 'SKILL.md' -ErrorAction SilentlyContinue)
        Assert-True ($backups.Count -ge 1) 'Force 更新未生成旧版本备份'
    }

    # 5. kit 初始化、重复初始化阻断、冲突阻断与备份覆盖
    $proj = Join-Path $TempRoot 'project-a'
    Run-Test 'install-kit init/check/重复 init 阻断' {
        New-Item -ItemType Directory -Path $proj | Out-Null
        $r = Invoke-Script $InstallKit @('-Action', 'init', '-ProjectRoot', $proj)
        Assert-Equal $r.Code 0 "init 失败：$($r.Output)"
        Assert-True (Test-Path -LiteralPath (Join-Path $proj 'docs\00-governance\kit-manifest.json') -PathType Leaf) '缺少 kit-manifest.json'
        Assert-True (Test-Path -LiteralPath (Join-Path $proj 'AGENTS.md') -PathType Leaf) '缺少 AGENTS.md'
        $r = Invoke-Script $InstallKit @('-Action', 'check', '-ProjectRoot', $proj)
        Assert-Equal $r.Code 0 "check 失败：$($r.Output)"
        Assert-Contains $r.Output '版本：一致' 'check 未报告版本一致'
        $r = Invoke-Script $InstallKit @('-Action', 'init', '-ProjectRoot', $proj)
        Assert-Equal $r.Code 2 '重复 init 应退出 2'
    }

    Run-Test 'install-kit init 冲突阻断与 -BackupConflicts 备份覆盖' {
        $p = Join-Path $TempRoot 'project-conflict'
        New-Item -ItemType Directory -Path $p | Out-Null
        Write-Utf8NoBom (Join-Path $p 'AGENTS.md') "local-agents`n"
        $r = Invoke-Script $InstallKit @('-Action', 'init', '-ProjectRoot', $p)
        Assert-Equal $r.Code 2 '存在冲突时 init 应退出 2'
        Assert-Equal (Get-Content -LiteralPath (Join-Path $p 'AGENTS.md') -Raw -Encoding UTF8).Trim() 'local-agents' '冲突阻断时不应改文件'
        $r = Invoke-Script $InstallKit @('-Action', 'init', '-ProjectRoot', $p, '-BackupConflicts')
        Assert-Equal $r.Code 0 "BackupConflicts init 失败：$($r.Output)"
        $after = Get-Content -LiteralPath (Join-Path $p 'AGENTS.md') -Raw -Encoding UTF8
        Assert-True ($after.Trim() -ne 'local-agents') 'BackupConflicts 后应写入 kit 模板'
        Assert-Contains $after 'Agent' 'BackupConflicts 后写入内容应为 kit AGENTS.md'
        $backupFiles = @(Get-ChildItem -LiteralPath (Join-Path $p '.sdlc-backup') -Recurse -File -ErrorAction SilentlyContinue)
        Assert-True ($backupFiles.Count -ge 1) 'BackupConflicts 未生成备份'
    }

    Run-Test 'install-kit upgrade 保留 seed/living 本地改动并覆盖 replace 文件' {
        $p = Join-Path $TempRoot 'project-upgrade'
        New-Item -ItemType Directory -Path $p | Out-Null
        $r = Invoke-Script $InstallKit @('-Action', 'init', '-ProjectRoot', $p)
        Assert-Equal $r.Code 0 "init 失败：$($r.Output)"
        $seedFile = Join-Path $p 'docs\README.md'
        Add-Content -LiteralPath $seedFile -Value "`nlocal-seed-note" -Encoding UTF8
        $livingFile = Join-Path $p 'docs\00-governance\traceability-matrix.md'
        Add-Content -LiteralPath $livingFile -Value "`nlocal-living-note" -Encoding UTF8
        $replaceFile = Join-Path $p 'docs\00-governance\templates\adr-template.md'
        Add-Content -LiteralPath $replaceFile -Value "`nlocal-replace-note" -Encoding UTF8
        $manifestPath = Join-Path $p 'docs\00-governance\kit-manifest.json'
        $m = Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
        $m.kitVersion = '0.0.0'
        $json = $m | ConvertTo-Json -Depth 8
        [System.IO.File]::WriteAllText($manifestPath, $json + "`n", [System.Text.UTF8Encoding]::new($false))

        $r = Invoke-Script $InstallKit @('-Action', 'upgrade', '-ProjectRoot', $p)
        Assert-Equal $r.Code 0 "upgrade 失败：$($r.Output)"
        Assert-Contains (Get-Content -LiteralPath $seedFile -Raw -Encoding UTF8) 'local-seed-note' 'upgrade 不应覆盖本地已改 seed'
        Assert-Contains (Get-Content -LiteralPath $livingFile -Raw -Encoding UTF8) 'local-living-note' 'upgrade 不应覆盖活文档'
        Assert-True ((Get-Content -LiteralPath $replaceFile -Raw -Encoding UTF8) -notlike '*local-replace-note*') 'upgrade 应覆盖 replace 文件'
        $backupDirs = @(Get-ChildItem -LiteralPath (Join-Path $p '.sdlc-backup') -Directory -ErrorAction SilentlyContinue)
        Assert-True ($backupDirs.Count -ge 1) 'upgrade 覆盖 replace 文件前未备份'
    }

    # 6. docpack：构建、校验、篡改检测、刷新、源状态/版本核验与 ADR 已采纳
    $projPack = Join-Path $TempRoot 'project-docpack'
    $prdPath = Join-Path $projPack 'docs\requirements\PRD-001-test.md'
    $adrPath = Join-Path $projPack 'docs\design\test\test-adr-0001-x.md'
    $taskPath = Join-Path $projPack 'docs\tasks\test\feat-01\test-feat-01-task-01-x.md'
    function New-PackFixture {
        $prd = @"
# PRD-001 测试
**状态**：已生效
**版本**：v1.0

## 5. 范围
测试范围。
## 6. 模块
测试模块。
"@
        Write-Utf8NoBom $prdPath $prd
        $adr = @"
# ADR-0001 测试
**状态**：已采纳
**版本**：v1.0

## 1. 背景
测试背景。
"@
        Write-Utf8NoBom $adrPath $adr
        $task = @"
# 测试任务包
## 2. 引用区
| 引用编号 | 来源 | 定位 | 版本 | 状态 | 需读章节 | 校验值 |
|---|---|---|---|---|---|---|
| PRD-001 | 仓库 | docs/requirements/PRD-001-test.md | v1.0 | 已生效 | 5 | |
| ADR-0001 | 仓库 | docs/design/test/test-adr-0001-x.md | v1.0 | 已生效 | 全文 | |

## 3. 生成区
<!-- ctx:begin source=PRD-001 v=1.0 §5 sha256=000000000000 -->
old
<!-- ctx:end -->
<!-- ctx:begin source=ADR-0001 v=1.0 §全文 sha256=000000000000 -->
old
<!-- ctx:end -->
"@
        Write-Utf8NoBom $taskPath ($task -replace '\r?\n', "`r`n")
    }

    Run-Test 'docpack build/verify 与生成区、哈希、刷新校验' {
        New-Item -ItemType Directory -Path $projPack | Out-Null
        $r = Invoke-Script $InstallKit @('-Action', 'init', '-ProjectRoot', $projPack)
        Assert-Equal $r.Code 0 "init 失败：$($r.Output)"
        New-PackFixture
        $docpack = Join-Path $projPack 'docs\00-governance\scripts\docpack.ps1'
        $r = Invoke-Script $docpack @('build', $taskPath)
        Assert-Equal $r.Code 0 "docpack build 失败：$($r.Output)"
        $r = Invoke-Script $docpack @('verify', $taskPath)
        Assert-Equal $r.Code 0 "docpack verify 失败：$($r.Output)"

        $txt = Get-Content -LiteralPath $taskPath -Raw -Encoding UTF8
        Write-Utf8NoBom $taskPath ($txt.Replace('测试范围。', '测试范围（被手改）。'))
        $r = Invoke-Script $docpack @('verify', $taskPath)
        Assert-Equal $r.Code 1 '手改生成区应被 verify 拒绝'
        $r = Invoke-Script $docpack @('refresh', $taskPath)
        Assert-Equal $r.Code 0 "refresh 失败：$($r.Output)"
        $r = Invoke-Script $docpack @('verify', $taskPath)
        Assert-Equal $r.Code 0 "refresh 后 verify 应通过：$($r.Output)"

        Add-Content -LiteralPath $prdPath -Value "`n新增内容" -Encoding UTF8
        $r = Invoke-Script $docpack @('verify', $taskPath)
        Assert-Equal $r.Code 1 '源文档变更后 verify 应拒绝'
        $r = Invoke-Script $docpack @('refresh', $taskPath)
        Assert-Equal $r.Code 0 "源变更后 refresh 失败：$($r.Output)"
        $r = Invoke-Script $docpack @('verify', $taskPath)
        Assert-Equal $r.Code 0 "源变更 refresh 后 verify 应通过：$($r.Output)"
    }

    Run-Test 'docpack 拒绝源文档草稿/版本不一致/未生效引用行/ADR 未采纳' {
        New-PackFixture
        $docpack = Join-Path $projPack 'docs\00-governance\scripts\docpack.ps1'
        $r = Invoke-Script $docpack @('build', $taskPath)
        Assert-Equal $r.Code 0 "reset build 失败：$($r.Output)"

        $origPrd = Get-Content -LiteralPath $prdPath -Raw -Encoding UTF8
        Write-Utf8NoBom $prdPath ($origPrd.Replace('**状态**：已生效', '**状态**：草稿'))
        $r = Invoke-Script $docpack @('verify', $taskPath)
        Assert-Equal $r.Code 1 '源文档为草稿时 verify 应拒绝'
        Assert-Contains $r.Output '非已生效' '草稿源文档应报告状态非已生效'

        Write-Utf8NoBom $prdPath ($origPrd.Replace('**版本**：v1.0', '**版本**：v1.1'))
        $r = Invoke-Script $docpack @('verify', $taskPath)
        Assert-Equal $r.Code 1 '源文档版本不一致时 verify 应拒绝'
        Assert-Contains $r.Output '版本' '版本不一致应报告版本问题'

        Write-Utf8NoBom $prdPath $origPrd
        $origAdr = Get-Content -LiteralPath $adrPath -Raw -Encoding UTF8
        Write-Utf8NoBom $adrPath ($origAdr.Replace('**状态**：已采纳', '**状态**：提议'))
        $r = Invoke-Script $docpack @('verify', $taskPath)
        Assert-Equal $r.Code 1 'ADR 提议状态时 verify 应拒绝'

        Write-Utf8NoBom $adrPath $origAdr
        $taskTxt = Get-Content -LiteralPath $taskPath -Raw -Encoding UTF8
        $taskTxt = $taskTxt.Replace('| PRD-001 | 仓库 | docs/requirements/PRD-001-test.md | v1.0 | 已生效 |', '| PRD-001 | 仓库 | docs/requirements/PRD-001-test.md | v1.0 | 草稿 |')
        Write-Utf8NoBom $taskPath $taskTxt
        $r = Invoke-Script $docpack @('verify', $taskPath)
        Assert-Equal $r.Code 1 '引用行状态非已生效时 verify 应拒绝'
    }

    # 7. doc-lint：有效值班手册、占位符、非法状态、缺章节；TASK（L4）后缀与交付说明去重
    Run-Test 'doc-lint 有效文档通过，注入占位符/非法状态/缺章节均失败' {
        $projLint = Join-Path $TempRoot 'project-lint'
        New-Item -ItemType Directory -Path $projLint | Out-Null
        $r = Invoke-Script $InstallKit @('-Action', 'init', '-ProjectRoot', $projLint)
        Assert-Equal $r.Code 0 "init 失败：$($r.Output)"
        $runbook = Join-Path $projLint 'docs\operations\ops-runbook.md'
        $content = @"
# 值班手册

**状态**：已生效
**版本**：v0.1
**运维人员**：R9
**评审/确认**：R9 2026-12-22 通过
**更新时间**：2026-12-22
**模板版本**：v1.0

## 1. 系统概览
无
## 2. 环境
无
## 3. 值班安排
无
## 4. 常用操作
无
## 5. 告警处置
无
## 6. 故障处理流程
无
## 7. 外部依赖与联系人
无
"@
        Write-Utf8NoBom $runbook $content
        $lint = Join-Path $projLint 'docs\00-governance\scripts\doc-lint.ps1'
        $r = Invoke-Script $lint @('-Path', $runbook, '-Strict')
        Assert-Equal $r.Code 0 "有效值班手册应通过：$($r.Output)"

        Write-Utf8NoBom $runbook ($content + "`n未替换占位 __ 测试`n")
        $r = Invoke-Script $lint @('-Path', $runbook, '-Strict')
        Assert-Equal $r.Code 1 '双下划线占位符应被拒绝'

        Write-Utf8NoBom $runbook ($content.Replace('**状态**：已生效', '**状态**：非法'))
        $r = Invoke-Script $lint @('-Path', $runbook, '-Strict')
        Assert-Equal $r.Code 1 '非法状态应被拒绝'

        Write-Utf8NoBom $runbook ($content.Replace('## 7. 外部依赖与联系人', '## 外部依赖与联系人'))
        $r = Invoke-Script $lint @('-Path', $runbook, '-Strict')
        Assert-Equal $r.Code 1 '缺少模板章节应被拒绝'
    }

    Run-Test 'doc-lint 识别 TASK（L4）后缀并正确区分交付说明' {
        $projTask = Join-Path $TempRoot 'project-task'
        New-Item -ItemType Directory -Path $projTask | Out-Null
        $r = Invoke-Script $InstallKit @('-Action', 'init', '-ProjectRoot', $projTask)
        Assert-Equal $r.Code 0 "init 失败：$($r.Output)"
        $dir = Join-Path $projTask 'docs\tasks\test\feat-01'
        New-Item -ItemType Directory -Path $dir -Force | Out-Null
        $sections = ((1..9 | ForEach-Object { "## $_" + ". 测试章节`n无`n" }) -join "`n")
        $task = @"
# 任务包

**任务包编号**：TASK-TEST-01-01（L4）
**所属特性**：FEAT-TEST-01（L3）
**所属模块**：MOD-TEST（L2）
**所属需求总纲**：PRD-001（L1）
**任务类型**：新功能
**对应服务**：demo
**优先级**：P1
**预估工时**：1h
**唯一写者（R6 开发负责人）**：R6
**复核人（R2/R3）**：R2
**迭代**：v1.0
**文档状态**：草稿
**评审/确认**：待评审
**更新时间**：2026-12-22
**起草**：Agent
**模板版本**：v1.3

$sections
"@
        $taskPath = Join-Path $dir 'test-feat-01-task-01-x.md'
        Write-Utf8NoBom $taskPath $task
        $delivery = @"
# 交付说明

**任务包**：TASK-TEST-01-01（L4）
**分支**：feat/test
**合并请求**：MR-1
**提交范围**：abc123
**交付人**：R6
**交付日期**：2026-12-22
**评审/确认**：待评审
**模板版本**：v1.2

## 1. 改动摘要
无
## 2. 实现说明
无
## 3. 自检记录
无
## 4. 例外与遗留
无
## 5. 回滚说明
无
## 6. 证据索引
无
"@
        Write-Utf8NoBom (Join-Path $dir 'test-feat-01-task-01-x-delivery.md') $delivery
        $lint = Join-Path $projTask 'docs\00-governance\scripts\doc-lint.ps1'
        $r = Invoke-Script $lint @('-Path', $taskPath, '-Strict')
        Assert-Equal $r.Code 0 "带（L4）后缀的任务包应通过：$($r.Output)"
        $r = Invoke-Script $lint @('-Path', $dir, '-Strict')
        Assert-Equal $r.Code 0 "任务包与交付说明共存不应误报编号重复：$($r.Output)"
        # 同编号第二份任务包应被识别为重复
        Write-Utf8NoBom (Join-Path $dir 'test-feat-01-task-02-dup.md') $task
        $r = Invoke-Script $lint @('-Path', $dir, '-Strict')
        Assert-Equal $r.Code 1 '同编号任务包应触发编号重复错误'
        Assert-Contains $r.Output '编号重复 TASK-TEST-01-01' '应报告规范化后的编号重复'
    }

    # 7.1 新契约：FEAT FR↔AC、单边依赖、评审/确认格式
    Run-Test 'doc-lint 新契约：FEAT FR↔AC 与评审/确认格式的负向用例' {
        $projFeat = Join-Path $TempRoot 'project-feat-contract'
        New-Item -ItemType Directory -Path $projFeat | Out-Null
        $r = Invoke-Script $InstallKit @('-Action', 'init', '-ProjectRoot', $projFeat)
        Assert-Equal $r.Code 0 "init 失败：$($r.Output)"
        $featPath = Join-Path $projFeat 'docs\requirements\card\card-feat-01-demo.md'
        $feat = @"
# 卡-特性-创建订单

**特性编号**：FEAT-CARD-01
**层级**：L3 特性
**所属模块**：MOD-CARD
**状态**：已生效
**版本**：v1.0
**需求负责人**：R1
**评审/确认**：R1 2026-12-23 通过
**更新时间**：2026-12-23
**模板版本**：v1.2

## 1. 业务概述
无。
## 2. 前置条件
无。
## 3. 范围
无。
## 4. 功能需求

| 编号 | 功能需求 | 优先级 |
|---|---|---|
| FR-CARD-01-01 | 创建订单 | P0 |

## 5. 业务规则
无。
## 6. 验收标准

| 编号 | 对应 FR | 前提 | 操作 | 预期结果 | 类型（正常/边界/失败/权限/并发） |
|---|---|---|---|---|---|
| AC-CARD-01-01 | FR-CARD-01-01 | 用户已登录 | 提交有效订单 | 用户看到订单创建成功提示且订单状态为待支付 | 正常 |

## 7. 依赖关系

| 类型 | 对象 | 说明 | 若变更的影响 |
|---|---|---|---|
| 依赖特性 | FEAT-CARD-00 | 依赖基础规则 | 需同步评估 |

## 8. 开放问题
无。
"@
        Write-Utf8NoBom $featPath $feat
        $lint = Join-Path $projFeat 'docs\00-governance\scripts\doc-lint.ps1'
        $r = Invoke-Script $lint @('-Path', $featPath, '-Strict')
        Assert-Equal $r.Code 0 "有效 FEAT 应通过：$($r.Output)"

        $bad = $feat.Replace('| 编号 | 对应 FR | 前提 |', '| 编号 | 前提 |').Replace('| AC-CARD-01-01 | FR-CARD-01-01 |', '| AC-CARD-01-01 |')
        Write-Utf8NoBom $featPath $bad
        $r = Invoke-Script $lint @('-Path', $featPath, '-Strict')
        Assert-Equal $r.Code 1 '缺少“对应 FR”列应被拒绝'
        Assert-Contains $r.Output '对应 FR' '应报告缺少对应 FR 列'

        $bad = $feat.Replace('| FR-CARD-01-01 | 创建订单 | P0 |', "| FR-CARD-01-01 | 创建订单 | P0 |`n| FR-CARD-01-02 | 查询订单 | P1 |")
        Write-Utf8NoBom $featPath $bad
        $r = Invoke-Script $lint @('-Path', $featPath, '-Strict')
        Assert-Equal $r.Code 1 '已生效 FEAT 存在 FR 未被 AC 覆盖应被拒绝'
        Assert-Contains $r.Output '未被任何 AC 覆盖' '应报告 FR 覆盖缺口'

        $bad = $feat.Replace('用户看到订单创建成功提示且订单状态为待支付', '页面正常显示')
        Write-Utf8NoBom $featPath $bad
        $r = Invoke-Script $lint @('-Path', $featPath, '-Strict')
        Assert-Equal $r.Code 1 'AC 预期结果含模糊表述应被拒绝'
        Assert-Contains $r.Output '模糊表述' '应报告 AC 模糊表述'

        $bad = $feat.Replace('**评审/确认**：R1 2026-12-23 通过', '**评审/确认**：R1 通过')
        Write-Utf8NoBom $featPath $bad
        $r = Invoke-Script $lint @('-Path', $featPath, '-Strict')
        Assert-Equal $r.Code 1 '评审/确认格式无效应被拒绝'

        $bad = $feat.Replace('**评审/确认**：R1 2026-12-23 通过', '**评审/确认**：待评审')
        Write-Utf8NoBom $featPath $bad
        $r = Invoke-Script $lint @('-Path', $featPath, '-Strict')
        Assert-Equal $r.Code 1 '已生效文档的评审/确认仍为待评审应被拒绝'

        $bad = $feat.Replace('| 依赖特性 | FEAT-CARD-00 | 依赖基础规则 | 需同步评估 |', "| 依赖特性 | FEAT-CARD-00 | 依赖基础规则 | 需同步评估 |`n| 被依赖特性 | FEAT-CARD-02 | 不得手工维护 | — |")
        Write-Utf8NoBom $featPath $bad
        $r = Invoke-Script $lint @('-Path', $featPath, '-Strict')
        Assert-Equal $r.Code 1 'FEAT §7 手工维护被依赖特性应被拒绝'
        Assert-Contains $r.Output '被依赖特性' '应报告被依赖特性违规'
    }

    # 7.2 新契约：API 关联接口项与 §1 映射
    Run-Test 'doc-lint 新契约：API 关联接口项与 §1 映射的负向用例' {
        $projApi = Join-Path $TempRoot 'project-api-contract'
        New-Item -ItemType Directory -Path $projApi | Out-Null
        $r = Invoke-Script $InstallKit @('-Action', 'init', '-ProjectRoot', $projApi)
        Assert-Equal $r.Code 0 "init 失败：$($r.Output)"
        $apiPath = Join-Path $projApi 'docs\design\card\card-api-001-demo.md'
        $api = @"
# 卡-接口文档-创建订单

**编号**：API-CARD-001
**关联接口项**：IF-CARD-01
**所属技术方案**：TD-CARD-001
**提供方服务**：card
**状态**：草稿
**版本**：v1.0
**接口提供方**：R3
**评审/确认**：待评审
**更新时间**：2026-12-23
**模板版本**：v1.1

## 1. 接口总览

| 接口编号 | 接口项编号 | 方法 | 路径 | operationId | 用途 | 状态 |
|---|---|---|---|---|---|---|
| API-CARD-001-01 | IF-CARD-01 | POST | /v1/orders | createOrder | 创建订单 | 生效 |

## 2. 接口详情
无。
## 3. 消息契约
无。
## 4. 契约文件
无。
"@
        Write-Utf8NoBom $apiPath $api
        Write-Utf8NoBom ([System.IO.Path]::ChangeExtension($apiPath, '.openapi.yaml')) "openapi: 3.1.0`n"
        $lint = Join-Path $projApi 'docs\00-governance\scripts\doc-lint.ps1'
        $r = Invoke-Script $lint @('-Path', $apiPath, '-Strict')
        Assert-Equal $r.Code 0 "有效 API 文档应通过：$($r.Output)"

        $bad = $api -replace '(?m)^\*\*关联接口项\*\*：.*\r?\n', ''
        Write-Utf8NoBom $apiPath $bad
        $r = Invoke-Script $lint @('-Path', $apiPath, '-Strict')
        Assert-Equal $r.Code 1 '缺少关联接口项应被拒绝'
        Assert-Contains $r.Output '缺少关联接口项' '应报告缺少关联接口项'

        $bad = $api.Replace('| API-CARD-001-01 | IF-CARD-01 | POST | /v1/orders | createOrder | 创建订单 | 生效 |', '| API-CARD-001-01 | IF-CARD-01 | POST | /v1/orders |  | 创建订单 | 生效 |')
        Write-Utf8NoBom $apiPath $bad
        $r = Invoke-Script $lint @('-Path', $apiPath, '-Strict')
        Assert-Equal $r.Code 1 '映射行缺少 operationId 应被拒绝'
        Assert-Contains $r.Output '未填写有效 operationId' '应报告 operationId 缺失'

        $bad = $api.Replace('| API-CARD-001-01 | IF-CARD-01 |', '| API-CARD-001-01 | IF-CARD-02 |')
        Write-Utf8NoBom $apiPath $bad
        $r = Invoke-Script $lint @('-Path', $apiPath, '-Strict')
        Assert-Equal $r.Code 1 '关联接口项未在 §1 映射应被拒绝'
        Assert-Contains $r.Output '未在 §1 接口总览中建立映射' '应报告 IF 映射缺失'
    }

    # 7.3 新契约：评审报告模板与 reviews 扫描
    Run-Test 'doc-lint 新契约：评审报告字段、独立性与 reviews 目录扫描' {
        $projRev = Join-Path $TempRoot 'project-review-contract'
        New-Item -ItemType Directory -Path $projRev | Out-Null
        $r = Invoke-Script $InstallKit @('-Action', 'init', '-ProjectRoot', $projRev)
        Assert-Equal $r.Code 0 "init 失败：$($r.Output)"
        $revDir = Join-Path $projRev 'docs\00-governance\reviews'
        New-Item -ItemType Directory -Path $revDir -Force | Out-Null
        $revPath = Join-Path $revDir '2026-12-23-test-review.md'
        $rev = @"
# 测试评审报告

**评审编号**：REVIEW-CARD-001
**评审日期**：2026-12-23
**评审类型**：验证评审
**评审范围**：本轮整改
**评审依据**：测试样本
**评审人**：R10
**独立性声明**：self-review（未独立评审）
**状态**：草稿
**版本**：v0.1
**更新时间**：2026-12-23
**模板版本**：v1.0

## 1. 评审结论
无。
## 2. 检查证据
无。
## 3. 发现与处置
无。
## 4. 未覆盖项与残余风险
无。
## 5. 完成门禁核对
无。
## 6. 待确认项
无。
"@
        Write-Utf8NoBom $revPath $rev
        $lint = Join-Path $projRev 'docs\00-governance\scripts\doc-lint.ps1'
        $r = Invoke-Script $lint @('-Path', $revPath, '-Strict')
        Assert-Equal $r.Code 0 "有效评审报告应通过：$($r.Output)"

        $bad = $rev -replace '(?m)^\*\*独立性声明\*\*：.*\r?\n', ''
        Write-Utf8NoBom $revPath $bad
        $r = Invoke-Script $lint @('-Path', $revPath, '-Strict')
        Assert-Equal $r.Code 1 '评审报告缺少独立性声明应被拒绝'

        $bad = $rev.Replace('**独立性声明**：self-review（未独立评审）', '**独立性声明**：未声明')
        Write-Utf8NoBom $revPath $bad
        $r = Invoke-Script $lint @('-Path', $revPath, '-Strict')
        Assert-Equal $r.Code 1 '评审报告独立性声明无效应被拒绝'
        Assert-Contains $r.Output '独立性声明' '应报告独立性声明无效'

        Write-Utf8NoBom $revPath $rev
        $r = Invoke-Script $lint @('-Strict')
        Assert-Equal $r.Code 0 "默认扫描应包含 reviews 目录并识别评审报告：$($r.Output)"
    }

    # 7.4 新契约：check-traceability -RequireComplete 与 §2 覆盖完成度
    Run-Test 'check-traceability 区分结构通过/覆盖未达标并支持 -RequireComplete' {
        $tmplMatrix = Get-Content -LiteralPath (Join-Path $KitRoot 'docs\00-governance\traceability-matrix.md') -Raw -Encoding UTF8
        $sec2Part = [regex]::Match($tmplMatrix, '(?ms)^## 2\..*?(?=^## 3\.)').Value
        $sec2Rows = @($sec2Part -split "`r?`n" | Where-Object { $_.Trim().StartsWith('|') })
        $badSec2Rows = @($sec2Rows | Where-Object { (@($_.Trim().Trim('|') -split '\|')).Count -ne 3 })
        Assert-Equal $badSec2Rows.Count 0 "追溯矩阵模板 §2 存在非 3 列表格行：$($badSec2Rows -join ' / ')"
        Assert-True ($sec2Rows.Count -ge 19) '追溯矩阵模板 §2 覆盖检查项数量不足'
        $projTr2 = Join-Path $TempRoot 'project-trace-complete'
        New-Item -ItemType Directory -Path $projTr2 | Out-Null
        $r = Invoke-Script $InstallKit @('-Action', 'init', '-ProjectRoot', $projTr2)
        Assert-Equal $r.Code 0 "init 失败：$($r.Output)"
        Write-Utf8NoBom (Join-Path $projTr2 'docs\requirements\PRD-001-demo.md') @"
# 需求总纲

**编号**：PRD-001
**状态**：已生效

## 1. 背景
无
"@
        Write-Utf8NoBom (Join-Path $projTr2 'docs\requirements\core\core-mod.md') @"
# 模块需求

**编号**：MOD-CORE
**所属总纲**：PRD-001
**状态**：已生效

## 1. 概述
无
"@
        Write-Utf8NoBom (Join-Path $projTr2 'docs\requirements\core\core-feat-01-demo.md') @"
# 特性

**特性编号**：FEAT-CORE-01
**所属模块**：MOD-CORE
**状态**：待评审

## 1. 功能需求
- **FR-CORE-01-01**：预约会议室
- **BR-CORE-01-01**：同一时段不可重复预约
- **AC-CORE-01-01**：预约成功后收到提醒
"@
        $matrixPath = Join-Path $projTr2 'docs\00-governance\traceability-matrix.md'
        $matrix = @"
# 追溯矩阵

## 1. 主追溯表

| 模块 | 特性 | 功能需求 | 业务规则 | 验收标准 | 技术方案 | 接口 | 数据表 | 任务包 | 代码提交 | 用例 | 测试报告 | 缺陷 | 发布版本 | 状态 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| MOD-CORE | FEAT-CORE-01 | FR-CORE-01-01 | BR-CORE-01-01 | AC-CORE-01-01 | — | — | — | — | — | — | — | — | — | 待评审 |

## 2. 双向追溯与覆盖检查

| 检查项 | 判定方式 | 结论 |
|---|---|---|
| 检查 A | 方法 | 是 |
| 检查 B | 方法 | 待填 |
"@
        Write-Utf8NoBom $matrixPath $matrix
        $trace = Join-Path $projTr2 'docs\00-governance\scripts\check-traceability.ps1'
        $r = Invoke-Script $trace @('-Strict')
        Assert-Equal $r.Code 0 "结构校验应通过：$($r.Output)"
        Assert-Contains $r.Output '结构校验通过（覆盖完成度未全部达标' '应明确标注覆盖完成度未达标'
        Assert-Contains $r.Output '部分 0，否 0，待填 1' '应统计 §2 待填项'
        $r = Invoke-Script $trace @('-Strict', '-RequireComplete')
        Assert-Equal $r.Code 1 '存在待填项时 -RequireComplete 应失败'
        Assert-Contains $r.Output '覆盖完成度未全部达标' '应报告覆盖完成度失败'

        $matrixDone = $matrix -replace '\| 检查 B \| 方法 \| 待填 \|', '| 检查 B | 方法 | 不适用（不涉及） |'
        Write-Utf8NoBom $matrixPath $matrixDone
        $r = Invoke-Script $trace @('-Strict', '-RequireComplete')
        Assert-Equal $r.Code 0 "全部达标时 -RequireComplete 应通过：$($r.Output)"
        Assert-Contains $r.Output '双向追溯检查通过' '达标时应输出通过'

        $matrixTodo = $matrix -replace '\| 检查 B \| 方法 \| 待填 \|', '| 检查 B | 方法 | 待确认 |'
        Write-Utf8NoBom $matrixPath $matrixTodo
        $r = Invoke-Script $trace @('-Strict', '-RequireComplete')
        Assert-Equal $r.Code 1 '非“是/不适用”结论（待确认）应视为未达标'

        $matrixNoSec2 = $matrix.Substring(0, $matrix.IndexOf('## 2.'))
        Write-Utf8NoBom $matrixPath $matrixNoSec2
        $r = Invoke-Script $trace @('-Strict', '-RequireComplete')
        Assert-Equal $r.Code 1 '缺少 §2 覆盖检查时 -RequireComplete 应失败'
        Assert-Contains $r.Output '§2 缺少可判定的覆盖检查项' '应报告 §2 缺少覆盖检查项'
    }

    # 7.5 新契约：特性反向依赖索引脚本
    Run-Test 'build-dependency-index 从 FEAT §7 单边依赖生成反向索引' {
        $projDep = Join-Path $TempRoot 'project-dependency-index'
        New-Item -ItemType Directory -Path $projDep | Out-Null
        $r = Invoke-Script $InstallKit @('-Action', 'init', '-ProjectRoot', $projDep)
        Assert-Equal $r.Code 0 "init 失败：$($r.Output)"
        $depDir = Join-Path $projDep 'docs\requirements\card'
        New-Item -ItemType Directory -Path $depDir -Force | Out-Null
        Write-Utf8NoBom (Join-Path $depDir 'card-feat-01-base.md') @"
# 基础特性

**特性编号**：FEAT-CARD-01

## 7. 依赖关系
| 类型 | 对象 | 说明 | 若变更的影响 |
|---|---|---|---|
| 依赖特性 | — | 无 | — |
"@
        Write-Utf8NoBom (Join-Path $depDir 'card-feat-02-order.md') @"
# 订单特性

**特性编号**：FEAT-CARD-02

## 7. 依赖关系
| 类型 | 对象 | 说明 | 若变更的影响 |
|---|---|---|---|
| 依赖特性 | FEAT-CARD-01 | 依赖卡状态规则 | 需回归下单校验 |
| 依赖的业务规则 | BR-CARD-00-01 | 全局规则 | 需评审 |
"@
        $depScript = Join-Path $projDep 'docs\00-governance\scripts\build-dependency-index.ps1'
        $r = Invoke-Script $depScript @()
        Assert-Equal $r.Code 0 "反向索引生成失败：$($r.Output)"
        Assert-Contains $r.Output '| 被依赖特性 | 依赖方特性 |' '缺少反向索引表头'
        Assert-Contains $r.Output '| FEAT-CARD-01 | FEAT-CARD-02 | 需回归下单校验 |' '反向索引未正确映射依赖方'
        $outPath = Join-Path $projDep 'docs\00-governance\dependency-index.md'
        $r = Invoke-Script $depScript @('-OutputPath', 'docs/00-governance/dependency-index.md')
        Assert-Equal $r.Code 0 "反向索引写文件失败：$($r.Output)"
        Assert-True (Test-Path -LiteralPath $outPath) '未生成反向索引文件'
        Assert-Contains (Get-Content -LiteralPath $outPath -Raw -Encoding UTF8) 'FEAT-CARD-01 | FEAT-CARD-02' '索引文件内容不正确'
    }

    # 8. doc-inventory
    Run-Test 'doc-inventory 识别治理文档清单' {
        $projInv = Join-Path $TempRoot 'project-inventory'
        New-Item -ItemType Directory -Path $projInv | Out-Null
        $r = Invoke-Script $InstallKit @('-Action', 'init', '-ProjectRoot', $projInv)
        Assert-Equal $r.Code 0 "init 失败：$($r.Output)"
        $runbook = Join-Path $projInv 'docs\operations\ops-runbook.md'
        Write-Utf8NoBom $runbook @"
# 值班手册

**状态**：已生效
**版本**：v0.1
**运维人员**：R9
**评审/确认**：R9 2026-12-22 通过
**更新时间**：2026-12-22
**模板版本**：v1.0

## 1. 系统概览
无
## 2. 环境
无
## 3. 值班安排
无
## 4. 常用操作
无
## 5. 告警处置
无
## 6. 故障处理流程
无
## 7. 外部依赖与联系人
无
"@
        $inv = Join-Path $projInv 'docs\00-governance\scripts\doc-inventory.ps1'
        $r = Invoke-Script $inv @('-Path', (Join-Path $projInv 'docs\operations'))
        Assert-Equal $r.Code 0 "doc-inventory 失败：$($r.Output)"
        Assert-Contains $r.Output 'RUNBOOK' 'doc-inventory 未识别 RUNBOOK'
        Assert-Contains $r.Output '共 1 份' 'doc-inventory 统计数量不正确'
    }

    # 9. check-req-layering
    Run-Test 'check-req-layering 检出中文相邻技术词且放行纯业务描述' {
        $layer = Join-Path $KitRoot 'docs\00-governance\scripts\check-req-layering.ps1'
        $bad = Join-Path $TempRoot 'req-layer-bad.md'
        Write-Utf8NoBom $bad "采用HTTP协议，响应P95不超过200ms，数据写入t_card表，缓存使用Redis。`n"
        $r = Invoke-Script $layer @('-Path', $bad)
        Assert-Equal $r.Code 1 "中文相邻技术词应被检出：$($r.Output)"
        foreach ($needle in 'HTTP', 'P95', 't_card', 'Redis') {
            Assert-Contains $r.Output $needle "需求分层扫描漏检技术词 $needle"
        }
        $good = Join-Path $TempRoot 'req-layer-good.md'
        Write-Utf8NoBom $good "用户可以在线预约会议室并收到提醒，页面三秒内打开。`n"
        $r = Invoke-Script $layer @('-Path', $good)
        Assert-Equal $r.Code 0 "纯业务描述不应误报：$($r.Output)"
    }

    # 10. check-traceability
    Run-Test 'check-traceability 正向覆盖通过并对缺用例的已验收特性阻断' {
        $projTr = Join-Path $TempRoot 'project-trace'
        New-Item -ItemType Directory -Path $projTr | Out-Null
        $r = Invoke-Script $InstallKit @('-Action', 'init', '-ProjectRoot', $projTr)
        Assert-Equal $r.Code 0 "init 失败：$($r.Output)"
        Write-Utf8NoBom (Join-Path $projTr 'docs\requirements\PRD-001-demo.md') @"
# 需求总纲

**编号**：PRD-001
**状态**：已生效

## 1. 背景
无
"@
        Write-Utf8NoBom (Join-Path $projTr 'docs\requirements\core\core-mod.md') @"
# 模块需求

**编号**：MOD-CORE
**所属总纲**：PRD-001
**状态**：已生效

## 1. 概述
无
"@
        Write-Utf8NoBom (Join-Path $projTr 'docs\requirements\core\core-feat-01-demo.md') @"
# 特性

**特性编号**：FEAT-CORE-01
**所属模块**：MOD-CORE
**状态**：已生效

## 1. 功能需求
- **FR-CORE-01-01**：预约会议室
- **BR-CORE-01-01**：同一时段不可重复预约
- **AC-CORE-01-01**：预约成功后收到提醒
"@
        $matrixPath = Join-Path $projTr 'docs\00-governance\traceability-matrix.md'
        $matrix = @"
# 追溯矩阵

## 1. 主追溯表

| 模块 | 特性 | 功能需求 | 业务规则 | 验收标准 | 技术方案 | 接口 | 数据表 | 任务包 | 代码提交 | 用例 | 测试报告 | 缺陷 | 发布版本 | 状态 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| MOD-CORE | FEAT-CORE-01 | FR-CORE-01-01 | BR-CORE-01-01 | AC-CORE-01-01 | — | — | — | — | — | — | — | — | — | 待评审 |
"@
        Write-Utf8NoBom $matrixPath $matrix
        $trace = Join-Path $projTr 'docs\00-governance\scripts\check-traceability.ps1'
        $r = Invoke-Script $trace @('-Strict')
        Assert-Equal $r.Code 0 "待评审特性应通过双向追溯检查：$($r.Output)"
        Assert-Contains $r.Output '错误 0 条，警告 0 条' '正向追溯应无错误无警告'
        Write-Utf8NoBom $matrixPath ($matrix -replace '\| 待评审 \|', '| 已验收 |')
        $r = Invoke-Script $trace @('-Strict')
        Assert-Equal $r.Code 1 '已验收但缺用例集与测试报告的特性应阻断'
        Assert-Contains $r.Output '无用例集覆盖' '应报告缺少用例集覆盖'
        Assert-Contains $r.Output '无测试报告 TR 覆盖' '应报告缺少测试报告覆盖'
    }

    # 11. sync-standards
    Run-Test 'sync-standards 仅管理 .md 文件、保留非规范文件并拒绝空源目录' {
        $sync = Join-Path $KitRoot 'docs\00-governance\scripts\sync-standards.ps1'
        $src = Join-Path $TempRoot 'sync-src'
        $tgt = Join-Path $TempRoot 'sync-tgt'
        New-Item -ItemType Directory -Path $src, $tgt -Force | Out-Null
        Write-Utf8NoBom (Join-Path $src 'a.md') "# A`n"
        Write-Utf8NoBom (Join-Path $tgt 'a.md') "# old`n"
        Write-Utf8NoBom (Join-Path $tgt 'obsolete.md') "# obsolete`n"
        Write-Utf8NoBom (Join-Path $tgt 'keep-me.txt') "keep`n"
        $r = Invoke-Script $sync @('-Source', $src, '-Target', $tgt)
        Assert-Equal $r.Code 1 "存在差异且未 -Apply 应退出 1：$($r.Output)"
        $r = Invoke-Script $sync @('-Source', $src, '-Target', $tgt, '-Apply')
        Assert-Equal $r.Code 0 "同步失败：$($r.Output)"
        Assert-Equal (Get-Content -LiteralPath (Join-Path $tgt 'a.md') -Raw).Trim() '# A' 'a.md 应被覆盖'
        Assert-True (-not (Test-Path -LiteralPath (Join-Path $tgt 'obsolete.md'))) '多余 .md 应被删除'
        Assert-True (Test-Path -LiteralPath (Join-Path $tgt 'keep-me.txt')) '非 .md 文件不应被删除'
        $empty = Join-Path $TempRoot 'sync-empty'
        New-Item -ItemType Directory -Path $empty -Force | Out-Null
        $r = Invoke-Script $sync @('-Source', $empty, '-Target', $tgt, '-Apply')
        Assert-Equal $r.Code 2 "空源目录应拒绝执行：$($r.Output)"
        $r = Invoke-Script $sync @('-Target', $tgt)
        Assert-Equal $r.Code 2 "未提供 -Source 应拒绝执行：$($r.Output)"
        Assert-Contains $r.Output '请用 -Source 指定规范源目录' '应提示必须显式提供规范源目录'
    }

    # 12. 技能契约与参考文件自洽
    Run-Test '14 个 sdlc 技能具备统一门禁/交接契约、规范读取、规范符合性 review 与改动清单/漂移检查，设计类加载 grilling，实现类加载 TDD，参考文件均存在' {
        $skillDirs = @(Get-ChildItem -LiteralPath $PackRoot -Directory | Where-Object { $_.Name -like 'sdlc-*' -and (Test-Path -LiteralPath (Join-Path $_.FullName 'SKILL.md') -PathType Leaf) })
        Assert-Equal $skillDirs.Count 14 'sdlc 技能数量应为 14'
        $designSkills = @('sdlc-to-requirements', 'sdlc-to-tech-design', 'sdlc-to-api', 'sdlc-to-database', 'sdlc-to-uiux', 'sdlc-to-tasks', 'sdlc-to-testing')
        $agentGuide = Get-Content -LiteralPath (Join-Path $KitRoot 'docs\standards\agent-collaboration-guideline.md') -Raw -Encoding UTF8
        foreach ($needle in @('### 5.5 改动清单与漂移检查', '新增、修改、删除的文件', 'Git 工作区、提交与远端追踪状态', '未列出新增、修改、删除文件或未完成落实与漂移检查即声称任务完成', '### 5.6 上下游单向变更', '### 5.7 验证证据与完成门禁', 'self-review（未独立评审）')) {
            Assert-Contains $agentGuide $needle "《Agent 协作与使用规约》缺少约定条款：$needle"
        }
        $kitAgents = Get-Content -LiteralPath (Join-Path $KitRoot 'AGENTS.md') -Raw -Encoding UTF8
        foreach ($needle in @('改动已落实到位、无任何漂移', '变更流只能自上而下', '证据等级（实测/推断/猜测）')) {
            Assert-Contains $kitAgents $needle "kit AGENTS.md 缺少约定：$needle"
        }
        $standardsAgents = Get-Content -LiteralPath (Join-Path $KitRoot 'docs\standards\AGENTS.md') -Raw -Encoding UTF8
        foreach ($needle in @('《Agent 协作与使用规约》5.5', '按 5.6 核对', '按 5.7 附实际执行证据')) {
            Assert-Contains $standardsAgents $needle "docs/standards/AGENTS.md 缺少固定规则引用：$needle"
        }
        foreach ($sd in $skillDirs) {
            $text = [System.IO.File]::ReadAllText((Join-Path $sd.FullName 'SKILL.md'), [System.Text.Encoding]::UTF8)
            foreach ($kw in @('执行前门禁', '输出与交接', '意图', '上下文', '停止')) {
                Assert-Contains $text $kw "$($sd.Name) 缺少统一契约要素：$kw"
            }
            Assert-Contains $text 'docs/standards/AGENTS.md' "$($sd.Name) 执行前门禁未要求按规范入口读取规范"
            Assert-Contains $text 'agent-collaboration-guideline.md' "$($sd.Name) 执行前门禁未要求读取《Agent 协作与使用规约》"
            Assert-Contains $text '规范符合性 review（必须执行）' "$($sd.Name) 缺少执行后按规范逐项 review 要求"
            Assert-Contains $text '证据等级：实测/推断/猜测' "$($sd.Name) 规范 review 未要求证据等级"
            Assert-Contains $text '改动清单与漂移检查（必须执行）' "$($sd.Name) 缺少改动清单与漂移检查要求"
            Assert-Contains $text '新增/修改/删除文件清单' "$($sd.Name) 输出与交接未要求列出新增/修改/删除文件清单"
            if ($designSkills -contains $sd.Name) { Assert-Contains $text 'grilling' "$($sd.Name) 未声明加载 grilling" }
            if ($sd.Name -eq 'sdlc-to-uiux') {
                Assert-Contains $text 'design-guidance.md' 'sdlc-to-uiux 未声明加载内置设计指南'
                Assert-Contains $text 'ui-ux-pro-max' 'sdlc-to-uiux 未声明可选 ui-ux-pro-max 设计基线输入'
                Assert-True (Test-Path -LiteralPath (Join-Path $sd.FullName 'references\design-guidance.md') -PathType Leaf) 'sdlc-to-uiux 缺少 references/design-guidance.md'
            }
            if ($sd.Name -eq 'sdlc-implement') { Assert-Contains $text 'test-driven-development' 'sdlc-implement 未声明加载 test-driven-development' }
            foreach ($m in [regex]::Matches($text, 'references/[A-Za-z0-9._/-]+\.md')) {
                $ref = Join-Path $sd.FullName ($m.Value -replace '/', '\')
                Assert-True (Test-Path -LiteralPath $ref -PathType Leaf) "$($sd.Name) 引用了不存在的参考文件：$($m.Value)"
            }
        }
    }
}
finally {
    if ($KeepTemp) {
        Write-Output "临时目录保留：$TempRoot"
    }
    else {
        try { Remove-Item -LiteralPath $TempRoot -Recurse -Force -ErrorAction SilentlyContinue } catch { }
    }
}

Write-Output ''
Write-Output ("测试完成：通过 {0}，失败 {1}" -f $script:Passed, $script:Failed)
if ($script:Failed -gt 0) {
    foreach ($f in $script:Failures) { Write-Output "  - $f" }
    exit 1
}
Write-Output '[OK] 全部测试通过'
exit 0
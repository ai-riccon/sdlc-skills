# R6 开发实现负责人角色手册

## 可启动 skill
`sdlc-to-tasks`、`sdlc-implement`、`sdlc-test-driven-development`、`sdlc-grilling`、`sdlc-change-request`。

## 可起草/签发
TASK、DELIVERY、CR；签发 TASK；评审范围 TD/ADR/API/DB/UIUX/TASK/DELIVERY/TP/TC/TR/BUG。

## 实现前门禁

```powershell
# TASK 起草与评审使用 sdlc-to-tasks 租约；实现使用 sdlc-implement 租约（输出 DELIVERY），二者不可混用
# 新建 TASK 时 context build 用 --feature（或省略），不要传仓库尚无的 --task；先起草保存 TASK 文件再 docpack build/verify
# 示例路径须符合 TASK 文件名契约（如 docs/tasks/auth-task-02-01-freeze.md，code: TASK-AUTH-02-01）
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-to-tasks --role R6 --actor <actor> --output task --feature <FEAT编号>
node docs/00-governance/scripts/sdlc-gate.cjs docpack build --path docs/tasks/auth-task-02-01-freeze.md
node docs/00-governance/scripts/sdlc-gate.cjs docpack verify --path docs/tasks/auth-task-02-01-freeze.md
# 非外部引用统一权威解析：引用的文档（路径型/code型）/定位/link 须指向同一 ctx.docs 受治理文档（不匹配/非受治理/伪造/未 reviewed TC fail-closed，切片只来自真实受治理文档）
# 上游状态：一般 effective；TC reviewed/locked（严格模式人类签名链、永不 effective）；仅精确匹配例外补偿 TASK 对 target 豁免 effective；BUG 等非签发按契约状态
# TC 编号空/— 定位按编号回退（真实 TC 编号须在 raw 词边界包含，显式定位不匹配仍拒）
node docs/00-governance/scripts/sdlc-gate.cjs review-self --file docs/tasks/auth-task-02-01-freeze.md --role R6 --actor <actor>
node docs/00-governance/scripts/sdlc-gate.cjs review-prepare --file docs/tasks/auth-task-02-01-freeze.md --skill sdlc-to-tasks --role R6 --actor <actor> --run <TASK_RUN_ID>
# TASK 生效后切分支并开工（--task 用 TASK 编号）
node docs/00-governance/scripts/sdlc-gate.cjs context build --skill sdlc-implement --role R6 --actor <actor> --task TASK-AUTH-02-01 --output delivery
node docs/00-governance/scripts/sdlc-gate.cjs exec preflight --task TASK-AUTH-02-01 --run <IMPL_RUN_ID> --role R6 --actor <actor> --branch feat/auth/TASK-AUTH-02-01
```

## 完成后

```powershell
node docs/00-governance/scripts/sdlc-gate.cjs converge --file docs/tasks/auth-task-02-01-freeze.md
# 按缺口修复并复跑至 CONVERGE-CLEAN；checkbox 不是完成证据
# JUnit 必须归档到 .sdlc/evidence/*.xml（stage-check G5/G6 只扫描该目录；缺文件/失败/跳过/缺 commit 或 ci=true provenance 均阻断；先做原始 XML 词法/良构扫描（不先全局删标签再拼接）：注释/CDATA/PI/DOCTYPE 仅合法位置跳过（标签内/属性内插入即拒，split-tag/非良构 fail-closed；DOCTYPE 仅 prolog 根前一次且支持 [ ... ] 内部子集），PI 伪 testcase 不计有效、CDATA/注释/PI 文本 <failure> 不误报；证据须良构 XML 且实际解析出 testcase，注释/CDATA/PI/属性伪 testcase 或空 suite 不算有效；failure/error/skipped 按 local-name 识别，任意数量/前导冒号 QName 前缀如 <a:b:failure>/<:skipped> 同样拒绝；属性值内合法 >/< 不误拒；provenance 仍仅 XML 自报）
node docs/00-governance/scripts/sdlc-gate.cjs lint --path docs/tasks/<DELIVERY>.md --junit .sdlc/evidence/junit.xml --commit <sha> --require-provenance --require-ci
node docs/00-governance/scripts/sdlc-gate.cjs trace --junit .sdlc/evidence/junit.xml --commit <sha> --require-provenance --require-ci
# DELIVERY 非签发类型：必须走编排评审链形成人类终审卡并由非作者人类完成离线签名（review-card → review-card-payload → 离线签名 → review-card-sign），随代码 MR + CI 人工评审合入；不走 approve（review-pack/approve 被工具拒绝）
node docs/00-governance/scripts/sdlc-gate.cjs review-self --file docs/tasks/<DELIVERY>.md --role R6 --actor <actor>
node docs/00-governance/scripts/sdlc-gate.cjs review-prepare --file docs/tasks/<DELIVERY>.md --skill sdlc-implement --role R6 --actor <actor> --run <IMPL_RUN_ID>
node docs/00-governance/scripts/sdlc-gate.cjs review-submit --file docs/tasks/<DELIVERY>.md --report critic-result.json --role <评审角色> --actor <评审派发人>
node docs/00-governance/scripts/sdlc-gate.cjs review-card --file docs/tasks/<DELIVERY>.md
# 以下两条由非作者人类在可信终端执行（Agent 环境拒绝；--date 两处一致；签名失败零写盘）
node docs/00-governance/scripts/sdlc-gate.cjs review-card-payload --file docs/tasks/<DELIVERY>.md --signer <非作者人类 id/姓名> --role <R#> --date <YYYY-MM-DD> > card-payload.txt
ssh-keygen -Y sign -f <private-key> -n sdlc-approval card-payload.txt
node docs/00-governance/scripts/sdlc-gate.cjs review-card-sign --file docs/tasks/<DELIVERY>.md --signer <同一非作者人类 id/姓名> --role <R#> --date <YYYY-MM-DD> --signature card-payload.txt.sig
# 交付后结束实现租约；stage-check G5（strict 与 legacy 均强制）会校验 DELIVERY 评审链 + 人类签名终审卡（state/result/request/prompt/card/签名与当前目标哈希绑定，并验签 state.human_signature；legacy 仍需 actors.yaml 或 legacy owners.yaml 登记带非占位公钥的非作者 human）、已完成 R6 租约与 .sdlc/evidence/*.xml JUnit
node docs/00-governance/scripts/sdlc-gate.cjs context complete --run <IMPL_RUN_ID> --artifact .sdlc/evidence/junit.xml
node docs/00-governance/scripts/sdlc-gate.cjs stage-check --phase G5 --task TASK-AUTH-02-01
```

- 连续 3 次同 TASK/rule 失败触发 `EXEC-RETRY-LIMIT`，停止重试并由 R2/R6/R10 决策新 TASK/CR 后 `retry resolve`。
- 只修改 TASK `write_scope` 内文件；受保护路径（`.sdlc/*.yaml`、`contracts/**`、治理脚本、standards/templates、`docs/00-governance/exceptions.md`）禁止修改；`exec scope` 路径保留 Git `-z` 原始字节（不 trim 首尾空白/不去引号），CLI `--files`/`--path`/`--paths` 仅按逗号拆分不 trim，不能通过首尾空白/控制字符或大小写变体绕过受保护/写域检查；路径匹配大小写不敏感，解析 rename 双侧路径并合并未跟踪/工作区改动的完整变更集；`converge` 同样保留真实路径与原始 `--files` 空白；`exec --base` 必须先解析为合法 commit（拒绝以 `-` 开头的选项注入/非法值，失败 fail-closed，仅解析后的 hash 传给 git diff），再按 `--name-status` 状态码处理 A/R/C/M/D（新提交的合法工具产物不误报、已跟踪修改/删除/rename 源仍拦截）；`check-diff --base` 即使配 `--files` 也校验，`check-diff` 用 `-z` 支持非 ASCII/空白 docs 路径；`--files` 不能遮蔽其他越界或受保护改动；非 git/无法读取 git status 即使传 `--files`/`--base` 也 fail-closed 拒绝。
- 需签发文档（如 TASK）独立评审通过后仍需非作者人类 `approve` 生效；Agent 不得自行签批。非签发类型（DELIVERY/TC/BUG/CR）不走 `approve`，人类终审卡签名流程见上。

import fs from 'node:fs';
import path from 'node:path';

// Cross-artifact consistency verifier: prevents prose/templates/SKILL.md from contradicting contracts/.
// Scans the FINAL content of generated artifacts (artifactsMap) and non-generated standards on disk.

export function listStandardsFiles(rootDir) {
  const stdDir = path.join(rootDir, 'sdlc-install', 'assets', 'kit', 'docs', 'standards');
  if (!fs.existsSync(stdDir)) return [];
  return fs.readdirSync(stdDir).filter(f => f.endsWith('.md')).map(f => path.join(stdDir, f)).sort();
}

// Each rule: { id, applies: (rel, text) => bool, test: (line) => bool (true = violation), message }
function buildConsistencyChecks(contracts) {
  const { api, db, uiux } = contracts;
  const checks = [];

  if (api.namingConvention === 'camelCase') {
    checks.push({
      id: 'NAMING-SNAKE-PROSE',
      appliesTo: (rel) => !rel.endsWith('mysql-database-design-standard.md'),
      test: (line) => /字段名(?:称)?(?:统一)?(?:使用|采用|为)\s*(?:小写下划线|下划线命名)|字段命名[^\n]{0,10}使用小写下划线|查询参数[^\n]{0,12}使用小写下划线|统一转换为小驼峰|由请求模块统一转换|后端使用下划线命名的字段|接口字段使用下划线命名/.test(line)
        && !/禁止|严禁|不得|错误示例|反例|不再使用/.test(line),
      message: 'camelCase 契约下不得宣称 API 字段或查询参数使用小写下划线或由前端做命名转换',
    });
    checks.push({
      id: 'PAGINATION-SNAKE',
      test: (line) => /page_size|pageNum\s*和\s*page_size|参数名固定为\s*page\s*和/.test(line) && !/禁止|不得|废弃|禁用|已取消|不再使用/.test(line),
      message: `分页参数必须使用契约 ${api.pagination?.pageParam}/${api.pagination?.sizeParam}，不得写 page_size`,
    });
  }

  if (api.envelope?.traceField === 'traceId') {
    checks.push({
      id: 'ENVELOPE-TRACE-FIELD',
      test: (line) => /null\s*[；;]\s*trace_id|响应字段.*trace_id(?![^\n]*(禁止|禁用|别名|严禁))/.test(line) && !/禁止|禁用|严禁|别名/.test(line),
      message: 'API 响应外层追踪字段必须为 traceId（trace_id 为禁用别名）',
    });
  }

  checks.push({
    id: 'ENVELOPE-CODE-STRING',
    test: (line) => /"code"\s*:\s*"(0|\d{6})"/.test(line) && !/错误|反例|禁止|不得|示例反/.test(line),
    message: '响应 code 必须为 JSON integer，不得给出 "code": "0" 字符串示例（除非明确标注为反例）',
  });
  checks.push({
    id: 'ERROR-CODE-LEADING-ZERO',
    test: (line) => /000000\s*表示成功|000001\s*至|成功.*"000000"(?!.*(禁止|严禁))/.test(line) && !/禁止|严禁|不得/.test(line),
    message: `业务错误码成功值为整数 0（正则 ${api.errorCode?.pattern}），禁止 000000 字符串式说法`,
  });
  checks.push({
    id: 'IDEMPOTENT-REPLAY-409',
    test: (line) => /409.*(幂等|重放).*(成功)|(幂等重放|重复请求成功).*返回.*409/.test(line) && !/禁止|严禁|不得|绝不|只用于/.test(line),
    message: 'HTTP 409 仅表示冲突，禁止表示成功幂等重放',
  });
  checks.push({
    id: 'DB-PREFIX-EXEMPT',
    appliesTo: (rel) => rel.endsWith('mysql-database-design-standard.md'),
    test: (line) => /表名[^\n]{0,30}按\s*1\.1\s*沿用/.test(line) && !/t_、tb_|t_\/tb_/.test(line),
    message: '表名前缀不得豁免 1.1 中关于 t_/tb_ 禁前缀的红线（须显式排除 t_/tb_）',
  });

  if (uiux.states?.length === 10) {
    checks.push({
      id: 'UIUX-STATE-COUNT',
      test: (line) => /(?:8|9|12)\s*(?:种|个)界面状态|状态列共\s*(?:8|9|12)\s*列/.test(line) && !/至少|不得少于/.test(line),
      message: `UIUX 状态数固定为 ${uiux.states.length} 个，不得在正文中写成 8/9/12 个`,
    });
  }

  // v2.1 legacy-reference drift guards: migration history may mention old wording only when explicitly marked forbidden/historical.
  const neg = /禁止|严禁|不得|不使用|已移除|已废弃|旧格式|旧枚举|迁移|不要使用|不再/;
  checks.push({ id: 'LEGACY-CR-ENUM', test: (line) => /(?:结论|状态)[^\n]{0,20}(?:接受|部分接受|不接受)|(?:接受|部分接受|不接受)[^\n]{0,10}(?:变更|结论)/.test(line) && !neg.test(line), message: 'CR 现状结论枚举已统一为契约枚举（待评估/已批准/已实施/已关闭/已拒绝），旧“接受/部分接受/不接受”仅可出现在迁移说明中' });
  // doc-lint.ps1 在 kit 中保留为 7 个兼容薄包装之一（转发 sdlc-gate lint），唯一入口仍是 sdlc-gate.cjs；
  // 仅拦截把它写成主入口/唯一入口或误称已移除的表述。
  const docLintCompat = /兼容|薄包装|转发|旧称|历史|迁移|保留/;
  checks.push({
    id: 'LEGACY-DOC-LINT',
    test: (line) => /doc-lint\.ps1/.test(line) && (
      (/唯一入口|主入口|直接入口/.test(line) && !/sdlc-gate/.test(line))
      || /已移除|已删除|不再保留/.test(line)
      || (!docLintCompat.test(line) && !neg.test(line))
    ),
    message: 'doc-lint.ps1 是兼容薄包装（转发 sdlc-gate lint），唯一入口为 sdlc-gate.cjs lint/check；不得写成主入口或已移除',
  });
  checks.push({ id: 'LEGACY-FEATURE-BRANCH', test: (line) => /feature\/TASK-/.test(line) && !neg.test(line), message: '分支命名唯一契约是 feat/<域>/TASK-...，不得再使用 feature/TASK-' });
  checks.push({ id: 'LEGACY-ADR-ENUM', test: (line) => /(?:状态|结论)[^\n]{0,12}(?:提议|已采纳|已废弃)\b/.test(line) && !neg.test(line), message: 'ADR 状态使用契约枚举（草稿/已接受/已拒绝/已取代/已废弃），旧“提议/已采纳”须改写' });
  checks.push({ id: 'LEGACY-TC-EFFECTIVE', test: (line) => /(?:TP|TC)[^\n]{0,25}(?:均已生效|都需要生效|必须生效)|要求\s*TP\/TC\s*已生效/.test(line) && !neg.test(line), message: 'TC 只 reviewed 锁定、永不生效；仅 TP/TR 需签发生效' });
  checks.push({ id: 'LEGACY-CACHE-PATH', test: (line) => /\.sdlc\/mcp-cache\b|\.mcp-cache\b/.test(line) && !neg.test(line), message: '外部 MCP 缓存统一位于 .sdlc/cache/mcp/，不得再引用 .mcp-cache/.sdlc/mcp-cache' });
  // 任务包引用区 校验值 = 所选切片 slice_sha256 排序拼接后的整串 SHA-256 前 12 位 hex（合法特例）；
  // 文档/签名/评审证据哈希仍须完整 64 位。仅在任务包校验值/切片组语境放行 12 位。
  const hash12Allowed = (line) => /(?:校验值|切片|slice_sha256|docpack|任务包|TASK)/.test(line) && !/(?:全文哈希|签名|审批|评审|approval|review|证据哈希|文档哈希)[^\n]{0,12}(?:前\s*12\s*位|12\s*位)/.test(line);
  checks.push({ id: 'LEGACY-HASH-12', test: (line) => /(?:SHA-?256|内容哈希)[^\n]{0,18}(?:取)?前?\s*12\s*位/.test(line) && !neg.test(line) && !hash12Allowed(line), message: '文档/签名/评审证据哈希绑定使用完整 64 位 SHA-256；任务包引用区 校验值 按 A3 口径使用切片组哈希前 12 位 hex（非全文哈希）' });
  checks.push({ id: 'LEGACY-T-PREFIX', test: (line) => /(?:表前缀|表名)[^\n]{0,18}`?t_`?(?!\/tb_)/.test(line) && !neg.test(line), message: '表名禁止 t_/tb_ 前缀，不得在任何参考文档中建议使用' });
  checks.push({ id: 'LEGACY-DB-MONEY', test: (line) => /(?:金额|货币)[^\n]{0,20}DECIMAL|DECIMAL[^\n]{0,20}(?:金额|货币)/.test(line) && !/禁止|不得|反例|仅在理由|例外/.test(line), message: '金额/货币最小单位契约：默认 BIGINT 最小货币单位；使用 DECIMAL 必须在 ADR 记录理由并获 R2/R4 批准' });
  checks.push({ id: 'LEGACY-SCOPED-REFERENCES', appliesTo: (rel) => rel.includes('/references/') || rel.endsWith('SKILL.md'), test: (line) => /可写\s*`?effective`?|直接标为\s*`?effective`?/.test(line) && !neg.test(line), message: 'Agent 不得手写 effective；只有人类 approve/review-submit 状态机可写入生效态' });

  return checks;
}

export function collectContractConsistencyViolations(rootDir, contracts, artifactsMap) {
  const violations = [];
  const checks = buildConsistencyChecks(contracts);
  const norm = (p) => path.resolve(p).replace(/\\/g, '/').toLowerCase();
  const outByNorm = new Map([...artifactsMap.entries()].map(([k, v]) => [norm(path.isAbsolute(k) ? k : path.resolve(rootDir, k)), v]));

  const targets = [];
  for (const p of listStandardsFiles(rootDir)) targets.push(p);
  const tplDir = path.join(rootDir, 'sdlc-install', 'assets', 'kit', 'docs', '00-governance', 'templates');
  if (fs.existsSync(tplDir)) {
    for (const f of fs.readdirSync(tplDir).filter(f => f.endsWith('.md'))) targets.push(path.join(tplDir, f));
  }
  for (const sk of fs.readdirSync(rootDir).filter(d => fs.existsSync(path.join(rootDir, d, 'SKILL.md')))) {
    targets.push(path.join(rootDir, sk, 'SKILL.md'));
    const refDir = path.join(rootDir, sk, 'references');
    if (fs.existsSync(refDir)) {
      for (const f of fs.readdirSync(refDir).filter(f => f.endsWith('.md')).sort()) targets.push(path.join(refDir, f));
    }
  }
  // Templates and skill references are checked for generic filler fingerprints.
  const filler = contracts.readability?.genericFillerFingerprints || [];
  for (const abs of [...new Set(targets)]) {
    const rel = path.relative(rootDir, abs).replace(/\\/g, '/');
    if (!(rel.includes('/templates/') || rel.includes('/references/'))) continue;
    const key = norm(abs);
    const content = outByNorm.has(key) ? outByNorm.get(key) : fs.readFileSync(abs, 'utf8');
    for (const fp of filler) {
      if (content.includes(fp)) violations.push({ file: rel, line: 1, rule: 'DOC-GENERIC-FILLER', message: '检测到通用模板填充句，必须改为本类型/本章节具体指引', text: fp.slice(0, 120) });
    }
  }

  // Permission/role/doc-type structural invariants
  const perms = contracts.permissions;
  if (perms) {
    const roleIds = new Set(Object.keys(perms.roles || {}));
    for (const [skill, sp] of Object.entries(perms.skills || {})) {
      for (const r of sp.allowed_start_roles || []) if (!roleIds.has(r)) violations.push({ file: 'contracts/roles/permissions.json', line: 1, rule: 'ROLE-POLICY-STRUCTURE', message: `技能 ${skill} 引用了不存在的研发角色 ${r}`, text: r });
      for (const r of sp.review_roles || []) if (!roleIds.has(r)) violations.push({ file: 'contracts/roles/permissions.json', line: 1, rule: 'ROLE-POLICY-STRUCTURE', message: `技能 ${skill} 评审角色 ${r} 不存在`, text: r });
    }
    for (const [type, dp] of Object.entries(perms.docTypes || {})) {
      for (const r of [...(dp.authorRoles || []), ...(dp.signerRoles || [])]) if (!roleIds.has(r)) violations.push({ file: 'contracts/roles/permissions.json', line: 1, rule: 'ROLE-POLICY-STRUCTURE', message: `文档类型 ${type} 引用了不存在的研发角色 ${r}`, text: r });
      if ((dp.signerRoles || []).length && !(dp.authorRoles || []).length) violations.push({ file: 'contracts/roles/permissions.json', line: 1, rule: 'ROLE-POLICY-STRUCTURE', message: `文档类型 ${type} 有签发角色但无起草角色`, text: type });
    }
    if (perms.roles?.R10?.allowed_skills?.includes('sdlc-to-requirements')) violations.push({ file: 'contracts/roles/permissions.json', line: 1, rule: 'ROLE-BOUNDARY-DRIFT', message: 'R10 不得启动业务需求起草技能（不得兼任业务规格 owner）', text: 'sdlc-to-requirements' });
    for (const [skill, sp] of Object.entries(perms.skills || {})) {
      if ((sp.allowed_start_roles || []).length === 0) violations.push({ file: 'contracts/roles/permissions.json', line: 1, rule: 'ROLE-POLICY-STRUCTURE', message: `技能 ${skill} 没有启动角色（零授权即不可用）`, text: skill });
      if ((sp.allowed_start_roles || []).includes('*')) violations.push({ file: 'contracts/roles/permissions.json', line: 1, rule: 'ROLE-BOUNDARY-DRIFT', message: `技能 ${skill} 不得使用通配符授权`, text: '*' });
    }
  }
  for (const abs of targets) {
    const key = norm(abs);
    const content = outByNorm.has(key) ? outByNorm.get(key) : fs.readFileSync(abs, 'utf8');
    const rel = path.relative(rootDir, abs).replace(/\\/g, '/');
    const normContent = content.replace(/\r\n/g, '\n');
    // File-level structural integrity: single H1 title line, exact H1 title uniqueness (catch $` splice corruption), paired codegen blocks
    if (rel.startsWith('sdlc-install/assets/kit/docs/standards/')) {
      const h1Lines = normContent.split('\n').filter(l => /^#\s+\S/.test(l));
      if (h1Lines.length !== 1) {
        violations.push({ file: rel, line: 1, rule: 'STANDARD-H1-COUNT', message: `规范正文 H1 标题行必须恰好 1 个，实际 ${h1Lines.length} 个`, text: h1Lines.join(' | ').slice(0, 120) });
      }
      if (h1Lines[0]) {
        const h1Text = h1Lines[0].replace(/^#\s+/, '').trim();
        const occurrences = normContent.split(h1Text).length - 1;
        if (occurrences > 1) {
          violations.push({ file: rel, line: 1, rule: 'STANDARD-H1-DUPLICATE-TEXT', message: `规范 H1 标题文本「${h1Text}」出现 ${occurrences} 次，疑似字符串拼接损坏`, text: h1Text });
        }
      }
      const bCount = (normContent.match(/<!--\s*codegen:begin\b/g) || []).length;
      const eCount = (normContent.match(/<!--\s*codegen:end\s*-->/g) || []).length;
      if (bCount !== eCount || bCount > 1) {
        violations.push({ file: rel, line: 1, rule: 'CODEGEN-BLOCK-PAIR', message: `每份规范的 codegen:begin/end 标记必须成对且至多一组，实际 begin=${bCount} end=${eCount}`, text: `begin=${bCount}, end=${eCount}` });
      }
    }
    const lines = normContent.split('\n');
    let inFence = false;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (/^\s*(`{3,}|~{3,})/.test(line)) inFence = !inFence;
      // Only run ENVELOPE-CODE-STRING inside/outside fences; other checks apply everywhere except fenced negative examples
      for (const chk of checks) {
        if (chk.appliesTo && !chk.appliesTo(rel)) continue;
        if (inFence && chk.id !== 'ENVELOPE-CODE-STRING') continue;
        if (chk.test(line)) {
          violations.push({ file: rel, line: i + 1, rule: chk.id, message: chk.message, text: line.trim().slice(0, 120) });
        }
      }
    }
  }
  return violations;
}

export function assertContractConsistency(rootDir, contracts, artifactsMap) {
  const v = collectContractConsistencyViolations(rootDir, contracts, artifactsMap);
  if (v.length) {
    const msg = v.map(x => `  [${x.rule}] ${x.file}:${x.line} ${x.message}\n     → ${x.text}`).join('\n');
    throw new Error(`[codegen] 契约一致性校验失败（发现 ${v.length} 处规范/模板/SKILL 与契约冲突）：\n${msg}`);
  }
  return 0;
}

export function renderApiBoundaryTemplate(contracts) {
  const { api, meta } = contracts;
  const env = api.envelope;
  const traceName = env.traceField;
  const stdCases = api.errorCode.standardCodes
    .map(c => `  [${c.code}]: { symbol: '${c.symbol}', httpStatus: ${c.httpStatus}, message: ${JSON.stringify(c.message)} },`)
    .join('\n');
  const errPat = api.errorCode.pattern;
  return `/**
 * API 边界 Schema 模板（由 Codegen 从 contracts/api/contract.json 生成，版本 ${meta.packVersion}）
 *
 * 设计铁律：
 *  1. 类型从 OpenAPI 用 \`npx openapi-typescript <api.openapi.yaml> -o src/api/__types__/<域>.ts\` 生成（纯类型零运行时）。
 *  2. 运行时边界校验使用 zod（npm install zod）：本文件提供统一包络 Schema 生成器与业务异常封装。
 *  3. 字段名遵循契约命名 ${api.namingConvention}，**禁止**做全局 snake_case↔camelCase Map 转换。
 *  4. 生成的具体 Schema 必须通过 \`api-boundary-schema.template.ts\` 同款规则与 \`sdlc-gate lint\` 对齐：
 *     - \`code\`：z.number().int()，值域正则 ${errPat}（0 为成功，其余为六位正整数）；
 *     - \`message\`：z.string()；
 *     - \`data\`：payloadSchema 可空（\`z.union([payloadSchema, z.null()])\`），禁止 string 充当 data；
 *     - \`${traceName}\`：z.string().min(1)（禁止命名为 ${api.envelope.forbiddenAliases.join('/')}）。
 *
 * 具体接口使用示例（复制到业务请求模块后改两处 Schema 与类型即可）：
 *
 *   import type { operations } from '../__types__/auth';
 *   type FreezeRespData = NonNullable<operations['freezeCard']['responses']['200']['content']['application/json']['data']>;
 *   const freezeDataSchema: z.ZodType<FreezeRespData> = z.object({
 *     cardNo: z.string(),
 *     status: z.enum(['NORMAL', 'FROZEN']),
 *   });
 *   export const freezeCardEnvelope = createEnvelopeSchema(freezeDataSchema);
 *   export type FreezeCardEnvelope = z.infer<typeof freezeCardEnvelope>;
 */
import { z } from 'zod';

/** 契约标准错误码表（与 contracts/api/contract.json errorCode.standardCodes 一致） */
export const SDLC_STANDARD_CODES = {
${stdCases}
} as const;

export class SdlcApiError<TCode extends number = number> extends Error {
  readonly code: TCode;
  readonly httpStatus: number;
  readonly traceId: string;
  readonly causePayload?: unknown;

  constructor(params: { code: TCode; message: string; httpStatus: number; traceId: string; causePayload?: unknown }) {
    super(params.message);
    this.name = 'SdlcApiError';
    this.code = params.code;
    this.httpStatus = params.httpStatus;
    this.traceId = params.traceId;
    this.causePayload = params.causePayload;
  }
}

/** 外层包络字段名常量（与契约一一对应） */
export const ENVELOPE_FIELDS = {
  code: ${JSON.stringify(env.fields.find(f => f.name === 'code')?.name || 'code')},
  message: ${JSON.stringify(env.fields.find(f => f.name === 'message')?.name || 'message')},
  data: ${JSON.stringify(env.fields.find(f => f.name === 'data')?.name || 'data')},
  trace: ${JSON.stringify(traceName)},
} as const;

/**
 * 为某个接口的 data 载荷创建外层包络 Zod Schema。
 * @param payloadSchema 业务 data Schema（非空对象结构；无数据接口可传 z.record(z.string(), z.unknown()) 或 z.object({})）
 */
export function createEnvelopeSchema<T extends z.ZodTypeAny>(payloadSchema: T) {
  return z.object({
    code: z.number().int().refine(n => n === 0 || /^[1-9]\\d{5}$/.test(String(n)), {
      message: 'code 必须为 0 或六位正整数（无前导零、非字符串）',
    }),
    message: z.string(),
    data: z.union([payloadSchema, z.null()]),
    traceId: z.string().min(1),
  });
}

/**
 * 请求模块响应解包唯一入口：校验包络 → 若 code !== 0 抛 SdlcApiError → 返回严格类型 data。
 * 采用 schema.parse 返回类型结构推断（R['data']），与 Zod 版本解耦且类型与运行时完全一致。
 * 不做任何字段重命名或大小写转换。
 */
export function unwrapEnvelope<R extends { code: number; message: string; data: unknown; traceId: string }>(
  schema: { parse(input: unknown): R },
  raw: unknown,
  httpStatus?: number,
): R['data'] {
  const parsed = schema.parse(raw);
  if (parsed.code !== 0) {
    const stdEntry = SDLC_STANDARD_CODES[parsed.code as keyof typeof SDLC_STANDARD_CODES];
    throw new SdlcApiError({
      code: parsed.code,
      message: parsed.message || '业务请求失败',
      httpStatus: httpStatus ?? (stdEntry ? stdEntry.httpStatus : 500),
      traceId: parsed.traceId,
      causePayload: parsed.data,
    });
  }
  return parsed.data;
}
`;
}

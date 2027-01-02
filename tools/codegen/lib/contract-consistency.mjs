import fs from 'node:fs';
import path from 'node:path';

// Minimal v4 contract consistency verifier: checks contracts/, generated templates, templates README
// and generated SKILL.md files against the single source of truth. It intentionally does NOT scan
// kit standards/docs (verified by scripts/verify-kit.ps1) and does NOT reference deleted contracts.

function normPath(p) {
  return path.resolve(p).replace(/\\/g, '/').toLowerCase();
}

function makeReader(rootDir, artifactsMap) {
  const map = new Map();
  for (const [k, v] of artifactsMap.entries()) {
    map.set(normPath(path.isAbsolute(k) ? k : path.resolve(rootDir, k)), String(v).replace(/\r\n/g, '\n'));
  }
  return (abs) => {
    const key = normPath(abs);
    if (map.has(key)) return map.get(key);
    if (fs.existsSync(abs)) return fs.readFileSync(abs, 'utf8').replace(/\r\n/g, '\n');
    return null;
  };
}

function parseFrontmatter(text) {
  const m = text.match(/^---\n([\s\S]*?)\n---\n/);
  if (!m) return { ok: false, keys: [], raw: '' };
  const keys = [];
  for (const line of m[1].split('\n')) {
    const km = line.match(/^([^\s#][^:]*):/);
    if (km) keys.push(km[1].trim());
  }
  return { ok: true, keys, raw: m[1] };
}

function extractH2(text) {
  const out = [];
  let inFence = false;
  for (const line of text.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
    if (inFence) continue;
    const m = line.match(/^##\s+(.+?)\s*$/);
    if (m) out.push(m[1]);
  }
  return out;
}

const FORBIDDEN_TYPE_KEYS = [
  'requiresApprovalSignature', 'authorRoles', 'signerRoles', 'signerMustBeNonAuthor',
  'review_roles', 'riskTier', 'statusLabel', 'versionLabel', 'hasReview', 'isReviewType',
  'requiresEffectiveVersion', 'readabilityRubric', 'allowSkipRule', 'escapeAttribution',
];

const FORBIDDEN_SECTION_FIELDS = ['例外编号', '需谁决策', '批准人', '确认人', '责任人', '负责人'];

const FORBIDDEN_TEMPLATE_PATTERNS = [
  { id: 'TPL-RESIDUE-FLOW-EN', re: /\b(?:approval|approve|signer|signature|review_mode|review_decision|reviewer_kind|review_round|review-card|handoff|lease|actors\.yaml|owners\.yaml|permissions\.json)\b/i, msg: '模板残留流程/签批/角色配置字段或术语' },
  { id: 'TPL-RESIDUE-FLOW-ZH', re: /(?:签发|签批|审批|批准人|例外登记|例外编号|评审模式|评审\/确认|待评审|评审结论|评审人|评审日期|评审范围|评审依据|提出方|期望处置期限|需求负责人|技术负责人|发布负责人|运维人员|复盘负责人|安全负责人)/, msg: '模板残留流程/评审/人员责任字段' },
  { id: 'TPL-RESIDUE-FRONTMATTER', re: /^(?:status|author|owner|review|approval|review_mode|review_decision|reviewer_kind|review_round)\s*:/m, msg: '模板 frontmatter 残留流程字段' },
  { id: 'TPL-RESIDUE-ROLE-ID', re: /(?:^|[^A-Za-z0-9])R(?:[1-9]|10)(?![0-9A-Za-z])/, msg: '模板残留研发角色编号' },
];

const FORBIDDEN_SKILL_PATTERNS = [
  { id: 'SKILL-RESIDUE-EN', re: /\b(?:approval|approve|review-card|handoff|review-submit|review-prepare|review-pack|run\s+lease|lease|actors\.yaml|owners\.yaml|roles\.yaml|permissions\.json|metrics)\b/i, msg: 'SKILL 残留流程/角色/度量术语' },
  { id: 'SKILL-RESIDUE-ROLE', re: /(?:^|[^A-Za-z0-9])R(?:[1-9]|10)(?![0-9A-Za-z])/, msg: 'SKILL 残留研发角色编号' },
  { id: 'SKILL-RESIDUE-ZH', re: /(?:负责人|例外|审批|签批|角色授权|上下文装配|访问控制列表)/, msg: 'SKILL 残留流程/角色术语' },
  { id: 'SKILL-RESIDUE-OPT', re: /--role\b|--actor\b|context\s+build/, msg: 'SKILL 残留旧流程命令参数' },
];

export function collectContractConsistencyViolations(rootDir, contracts, artifactsMap = new Map()) {
  const violations = [];
  const push = (file, rule, message, line = 1) => violations.push({ file: file.replace(/\\/g, '/'), line, rule, message });
  const read = makeReader(rootDir, artifactsMap);
  const relOf = (abs) => path.relative(rootDir, abs).replace(/\\/g, '/');

  const { meta, typesDoc, types, idp, api, db, uiux, phases, sectionSpecs } = contracts;

  // 1) Version single-source checks
  const manifestPath = path.join(rootDir, 'manifest.yaml');
  const policyPath = path.join(rootDir, 'sdlc-install', 'assets', 'kit-policy.json');
  const pkgPath = path.join(rootDir, 'tools', 'gate', 'package.json');
  const manifestText = read(manifestPath) || '';
  const policy = read(policyPath) ? JSON.parse(read(policyPath)) : {};
  const pkg = read(pkgPath) ? JSON.parse(read(pkgPath)) : {};
  if (!manifestText.includes(`version: "${meta.packVersion}"`)) push('manifest.yaml', 'VERSION-MANIFEST', `manifest.yaml version 必须等于 contracts/meta.json packVersion=${meta.packVersion}`);
  if (!manifestText.includes(`kitVersion: "${meta.kitVersion}"`)) push('manifest.yaml', 'VERSION-MANIFEST', `manifest.yaml kitVersion 必须等于 contracts/meta.json kitVersion=${meta.kitVersion}`);
  if (policy.kitVersion !== meta.kitVersion || policy.packVersion !== meta.packVersion || policy.templateVersion !== meta.templateVersion) {
    push('sdlc-install/assets/kit-policy.json', 'VERSION-KIT-POLICY', `kit-policy 版本必须与 contracts/meta.json 一致（kit=${meta.kitVersion}, pack=${meta.packVersion}, template=${meta.templateVersion}）`);
  }
  if (String(pkg.version) !== String(meta.packVersion)) push('tools/gate/package.json', 'VERSION-PACKAGE', `tools/gate/package.json version=${pkg.version} 必须等于 meta.packVersion=${meta.packVersion}`);
  if (typesDoc.version !== meta.templateVersion) push('contracts/docs/types.json', 'VERSION-TYPES', `types.json version=${typesDoc.version} 必须等于 meta.templateVersion=${meta.templateVersion}`);
  if (contracts.sectionSpecs?.version !== meta.packVersion) push('contracts/docs/section-specs.json', 'VERSION-SECTION-SPECS', `section-specs.json version=${contracts.sectionSpecs?.version} 必须等于 packVersion=${meta.packVersion}`);
  if (phases?.version !== meta.packVersion) push('contracts/workflow/phases.json', 'VERSION-PHASES', `phases.json version=${phases?.version} 必须等于 packVersion=${meta.packVersion}`);

  // 2) Contract structural checks
  if (!Array.isArray(typesDoc.fuzzyWords) || !typesDoc.fuzzyWords.length) push('contracts/docs/types.json', 'CONTRACT-FUZZY-WORDS', 'fuzzyWords 必须为非空数组');
  if (!Array.isArray(typesDoc.htmlTagAllowlist) || !typesDoc.htmlTagAllowlist.length) push('contracts/docs/types.json', 'CONTRACT-HTML-TAGS', 'htmlTagAllowlist 必须为非空数组');
  if (typesDoc.escapeAttribution !== undefined) push('contracts/docs/types.json', 'CONTRACT-FLOW-FIELD', 'types.json 不得保留 escapeAttribution');

  const typeKeys = Object.keys(types || {});
  if (typeKeys.length !== 22) push('contracts/docs/types.json', 'CONTRACT-TYPE-COUNT', `文档类型必须为 22 个（原 21 类交付物不删减 + 新增 TASKLIST 活清单），实际 ${typeKeys.length}`);
  const specKeys = Object.keys(sectionSpecs?.types || {});
  if (specKeys.length !== typeKeys.length || typeKeys.some(k => !specKeys.includes(k))) {
    push('contracts/docs/section-specs.json', 'CONTRACT-SPEC-TYPES', `section-specs 类型必须与 types.json 一一对应（missing=${typeKeys.filter(k => !specKeys.includes(k)).join(',')}）`);
  }

  const templateFiles = new Set();
  const kitTplDir = path.join(rootDir, 'sdlc-install', 'assets', 'kit', 'docs', '00-governance', 'templates');
  for (const [typeKey, spec] of Object.entries(types || {})) {
    for (const fk of FORBIDDEN_TYPE_KEYS) {
      if (Object.prototype.hasOwnProperty.call(spec, fk)) push('contracts/docs/types.json', 'CONTRACT-FLOW-FIELD', `${typeKey} 不得保留流程字段 ${fk}`);
    }
    if (!spec.template || !spec.filePattern || !Array.isArray(spec.roots) || !Array.isArray(spec.h2) || !Array.isArray(spec.tables)) {
      push('contracts/docs/types.json', 'CONTRACT-TYPE-SHAPE', `${typeKey} 缺少 template/filePattern/roots/h2/tables 字段`);
      continue;
    }
    templateFiles.add(spec.template);
    if (Array.isArray(spec.requiredSections) && spec.requiredSections.join('||') !== spec.h2.join('||')) {
      push('contracts/docs/types.json', 'CONTRACT-REQUIRED-SECTIONS', `${typeKey} requiredSections 必须与 h2 完全一致`);
    }
    if (!Array.isArray(spec.requiredSections)) push('contracts/docs/types.json', 'CONTRACT-REQUIRED-SECTIONS', `${typeKey} 缺少 requiredSections`);
    for (const sec of spec.h2) {
      if (/例外登记|需求负责人/.test(sec)) push('contracts/docs/types.json', 'CONTRACT-FLOW-SECTION', `${typeKey} 不得保留流程章节：${sec}`);
    }
    for (const t of spec.tables) {
      if (!spec.h2.includes(t.section)) push('contracts/docs/types.json', 'CONTRACT-TABLE-SECTION', `${typeKey} 表格锚点 ${t.anchor} 的 section 不在 h2 中：${t.section}`);
      for (const col of t.columns || []) {
        if (FORBIDDEN_SECTION_FIELDS.includes(col)) push('contracts/docs/types.json', 'CONTRACT-FLOW-COLUMN', `${typeKey}.${t.anchor} 不得保留流程列：${col}`);
      }
    }
    if (spec.codePatternKey && !idp[spec.codePatternKey]) {
      push('contracts/docs/types.json', 'CONTRACT-ID-PATTERN', `${typeKey} codePatternKey=${spec.codePatternKey} 在 contracts/conventions/id-patterns.json 中不存在`);
    }
    for (const fk of Object.keys(spec.requiredFields || {})) {
      if (FORBIDDEN_SECTION_FIELDS.includes(fk) || /负责人|分支|评审|批准|确认人/.test(fk)) {
        push('contracts/docs/types.json', 'CONTRACT-FLOW-REQUIRED-FIELD', `${typeKey} requiredFields 不得保留流程/人员字段：${fk}`);
      }
    }

    const subSpec = sectionSpecs?.types?.[typeKey];
    if (!subSpec) {
      push('contracts/docs/section-specs.json', 'CONTRACT-SPEC-MISSING', `缺少 ${typeKey} 的章节规范`);
    } else {
      const secKeys = Object.keys(subSpec.sections || {});
      if (secKeys.join('||') !== spec.h2.join('||')) {
        push('contracts/docs/section-specs.json', 'CONTRACT-SPEC-SECTIONS', `${typeKey} section-specs 章节必须与 types.json h2 顺序一致`);
      }
      for (const [sec, sv] of Object.entries(subSpec.sections || {})) {
        if (!sv.purpose || !Array.isArray(sv.required_fields) || !Array.isArray(sv.must_include) || !Array.isArray(sv.validation_rules)) {
          push('contracts/docs/section-specs.json', 'CONTRACT-SPEC-SHAPE', `${typeKey}/${sec} 章节规范缺少 purpose/required_fields/must_include/validation_rules`);
        }
        for (const rf of sv.required_fields || []) {
          if (FORBIDDEN_SECTION_FIELDS.includes(rf) || /负责人|批准|确认人/.test(rf)) {
            push('contracts/docs/section-specs.json', 'CONTRACT-FLOW-SPEC-FIELD', `${typeKey}/${sec} required_fields 不得保留流程/人员字段：${rf}`);
          }
        }
        if ((sv.validation_rules || []).includes('DOC-READABILITY')) {
          push('contracts/docs/section-specs.json', 'CONTRACT-READABILITY-PILOT', `${typeKey}/${sec} 不得保留 DOC-READABILITY 可读性试点规则`);
        }
      }
    }

    // 3) Generated template checks
    const tplAbs = path.join(kitTplDir, spec.template);
    const tpl = read(tplAbs);
    if (tpl == null) {
      push(relOf(tplAbs), 'TEMPLATE-MISSING', `模板文件缺失：${spec.template}`);
      continue;
    }
    const tplRel = relOf(tplAbs);
    const fm = parseFrontmatter(tpl);
    if (!fm.ok) push(tplRel, 'TEMPLATE-FRONTMATTER', '模板缺少合法 YAML frontmatter');
    if (!fm.raw.includes(`template_version: ${meta.templateVersion}`)) push(tplRel, 'TEMPLATE-VERSION', `模板 template_version 必须为 ${meta.templateVersion}`);
    for (const k of Object.keys(spec.requiredFields || {})) {
      if (!fm.keys.includes(k)) push(tplRel, 'TEMPLATE-REQUIRED-FIELD', `模板 frontmatter 缺少必填字段：${k}`);
    }
    for (const fk of ['status', 'author', 'owner', 'review', 'approval']) {
      if (fm.keys.includes(fk)) push(tplRel, 'TEMPLATE-FLOW-FRONTMATTER', `模板 frontmatter 不得包含流程字段：${fk}`);
    }
    if (!spec.noCode && spec.codePatternKey && fm.keys.includes('code')) {
      const codeLine = fm.raw.match(/^code:\s*(.+)$/m);
      const codeVal = codeLine ? String(codeLine[1]).trim().replace(/^"(.*)"$/, '$1').replace(/^'(.*)'$/, '$1') : '';
      if (!new RegExp(`^(?:${idp[spec.codePatternKey]})$`).test(codeVal)) {
        push(tplRel, 'TEMPLATE-CODE-PATTERN', `模板 code=${codeVal} 不符合 ${spec.codePatternKey} 正则 ${idp[spec.codePatternKey]}`);
      }
    }
    const h2 = extractH2(tpl);
    if (h2.join('||') !== spec.h2.join('||')) {
      push(tplRel, 'TEMPLATE-H2-MISMATCH', `模板 H2 必须与 types.json h2 完全一致且顺序相同（实际 ${h2.length} 节 / 期望 ${spec.h2.length} 节）`);
    }
    tpl.split('\n').forEach((line, idx) => {
      for (const fp of FORBIDDEN_TEMPLATE_PATTERNS) {
        if (fp.re.test(line)) push(tplRel, fp.id, `${fp.msg}：${line.trim().slice(0, 100)}`, idx + 1);
      }
    });
    if (/<[A-Za-z\u4e00-\u9fa5][^>\n]*>/.test(tpl.replace(/```[\s\S]*?```/g, ''))) {
      push(tplRel, 'TEMPLATE-PLACEHOLDER', '模板不得包含尖括号占位符');
    }
    if (typeKey === 'UIUX') {
      for (const st of uiux.states || []) {
        if (!tpl.includes(st)) push(tplRel, 'TEMPLATE-UIUX-STATES', `UIUX 模板状态表缺少状态列：${st}`);
      }
    }
    if (typeKey === 'DB') {
      for (const token of [db.logicalDelete.flagField, db.logicalDelete.tokenField]) {
        if (!tpl.includes(token)) push(tplRel, 'TEMPLATE-DB-LOGICAL-DELETE', `DB 模板缺少逻辑删除字段：${token}`);
      }
    }
  }

  // 4) Templates README
  const readmeAbs = path.join(kitTplDir, 'README.md');
  const readme = read(readmeAbs);
  if (readme == null) {
    push(relOf(readmeAbs), 'TEMPLATE-README-MISSING', '模板目录 README.md 缺失');
  } else {
    if (!readme.includes(meta.templateVersion)) push(relOf(readmeAbs), 'TEMPLATE-README-VERSION', `模板 README 必须包含模板版本 ${meta.templateVersion}`);
    for (const f of templateFiles) {
      if (!readme.includes(f)) push(relOf(readmeAbs), 'TEMPLATE-README-INDEX', `模板 README 索引缺少模板文件：${f}`);
    }
    for (const fp of FORBIDDEN_TEMPLATE_PATTERNS) {
      readme.split('\n').forEach((line, idx) => {
        if (fp.re.test(line)) push(relOf(readmeAbs), fp.id, `${fp.msg}：${line.trim().slice(0, 100)}`, idx + 1);
      });
    }
  }

  // 5) API/DB/UIUX domain constants consistency across templates/README/skills
  const artifacts = [
    ...templateFiles,
    'README.md',
  ].map(f => ({ rel: relOf(path.join(kitTplDir, f)), text: read(path.join(kitTplDir, f)) || '' }));
  for (const skillName of parseManifestSkills(manifestText)) {
    const abs = path.join(rootDir, skillName, 'SKILL.md');
    artifacts.push({ rel: relOf(abs), text: read(abs) || '' });
  }
  const domainChecks = [
    {
      id: 'CONSISTENCY-API-NAMING',
      msg: `camelCase 契约下不得宣称 API 字段使用小写下划线或由前端转换（契约 ${api.namingConvention}）`,
      re: /字段名(?:称)?(?:统一)?(?:使用|采用|为)\s*(?:小写下划线|下划线命名)|查询参数[^\n]{0,12}使用小写下划线|统一转换为小驼峰|后端使用下划线命名的字段/,
      allow: /禁止|严禁|不得|错误示例|反例|不用/,
    },
    {
      id: 'CONSISTENCY-PAGINATION-SNAKE',
      msg: `分页参数必须使用 ${api.pagination?.pageParam}/${api.pagination?.sizeParam}，不得写 page_size`,
      re: /page_size|参数名固定为\s*page\s*和/,
      allow: /禁止|不得|废弃|禁用|不用/,
    },
    {
      id: 'CONSISTENCY-TRACE-FIELD',
      msg: 'API 响应外层追踪字段必须为 traceId（trace_id 为禁用别名）',
      re: /trace_id\s*[；;]|响应字段[^\n]{0,12}trace_id/,
      allow: /禁止|禁用|严禁|别名/,
    },
    {
      id: 'CONSISTENCY-CODE-STRING',
      msg: '响应 code 必须为整型，不得给出字符串错误码示例',
      re: /"code"\s*:\s*"(0|\d{6})"/,
      allow: /错误|反例|禁止|不得/,
    },
    {
      id: 'CONSISTENCY-UIUX-STATES',
      msg: `UIUX 状态数固定为 ${(uiux.states || []).length} 个`,
      re: /(?:8|9|12)\s*(?:种|个)界面状态|状态列共\s*(?:8|9|12)\s*列/,
      allow: /至少|不得少于/,
    },
    {
      id: 'CONSISTENCY-DB-PREFIX',
      msg: '表名禁止 t_/tb_ 前缀',
      re: /(?:表前缀|表名)[^\n]{0,18}`?t_`?(?!\/tb_)/,
      allow: /禁止|不得|不要使用/,
    },
  ];
  for (const { rel, text } of artifacts) {
    if (!text) continue;
    let inFence = false;
    text.split('\n').forEach((line, idx) => {
      if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
      for (const chk of domainChecks) {
        if (chk.re.test(line) && !(chk.allow && chk.allow.test(line))) {
          push(rel, chk.id, `${chk.msg}：${line.trim().slice(0, 100)}`, idx + 1);
        }
      }
    });
    void inFence;
  }

  // 6) Generated SKILL.md checks
  const manifestSkills = parseManifestSkills(manifestText);
  if (manifestSkills.length !== 17) push('manifest.yaml', 'SKILL-COUNT', `manifest.yaml 必须声明 17 个技能，实际 ${manifestSkills.length}`);
  for (const skillName of manifestSkills) {
    const abs = path.join(rootDir, skillName, 'SKILL.md');
    const rel = relOf(abs);
    const text = read(abs);
    if (text == null) { push(rel, 'SKILL-MISSING', `技能文件缺失：${skillName}/SKILL.md`); continue; }
    if (Buffer.byteLength(text, 'utf8') >= 8192) push(rel, 'SKILL-TOO-LARGE', `SKILL.md 字节数 ${Buffer.byteLength(text, 'utf8')} 必须 < 8192`);
    const fm = parseFrontmatter(text);
    if (!fm.ok) {
      push(rel, 'SKILL-FRONTMATTER', 'SKILL.md 缺少合法 YAML frontmatter');
    } else {
      if (!new RegExp(`^name:\\s*${skillName}\\s*$`, 'm').test(fm.raw)) push(rel, 'SKILL-NAME', `frontmatter name 必须等于目录名 ${skillName}`);
      if (!/^description:\s*\S/m.test(fm.raw)) push(rel, 'SKILL-DESCRIPTION', 'frontmatter 缺少 description');
      if (!new RegExp(`^version:\\s*"?${meta.packVersion.replace(/\./g, '\\.')}"?\\s*$`, 'm').test(fm.raw)) push(rel, 'SKILL-VERSION', `frontmatter version 必须等于 packVersion ${meta.packVersion}`);
    }
    for (const heading of ['## 1. 触发与不触发边界', '## 2. 输入、交付物与模板入口', '## 3. 工作方式', '## 4. 交付与自检']) {
      if (!text.includes(heading)) push(rel, 'SKILL-SECTION', `SKILL.md 缺少必需章节：${heading}`);
    }
    text.split('\n').forEach((line, idx) => {
      for (const fp of FORBIDDEN_SKILL_PATTERNS) {
        if (fp.re.test(line)) push(rel, fp.id, `${fp.msg}：${line.trim().slice(0, 100)}`, idx + 1);
      }
    });
    for (const m of text.matchAll(/`(docs\/00-governance\/templates\/([^`\s)]+))`/g)) {
      const tplRef = m[2];
      if (!templateFiles.has(tplRef)) push(rel, 'SKILL-TEMPLATE-REF', `引用未知模板：${m[1]}`);
    }
    for (const m of text.matchAll(/`(contracts\/[A-Za-z0-9_./-]+)`/g)) {
      const target = m[1];
      if (!fs.existsSync(path.join(rootDir, target))) push(rel, 'SKILL-CONTRACT-REF', `引用不存在的契约文件：${target}`);
    }
  }

  return violations;
}

function parseManifestSkills(manifestText) {
  const block = (manifestText.match(/skills:\s*\n([\s\S]*?)(?=\n\S|$)/)?.[1] || '');
  const matches = [...block.matchAll(/^\s*-\s+([a-z0-9-]+)\s*$/gm)].map(m => m[1]);
  return [...new Set(matches)];
}

export function assertContractConsistency(rootDir, contracts, artifactsMap) {
  const v = collectContractConsistencyViolations(rootDir, contracts, artifactsMap);
  if (v.length) {
    const msg = v.map(x => `  [${x.rule}] ${x.file}:${x.line} ${x.message}`).join('\n');
    throw new Error(`[codegen] 契约一致性校验失败（发现 ${v.length} 处契约/模板/SKILL 冲突）：\n${msg}`);
  }
  return 0;
}

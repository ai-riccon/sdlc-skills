import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { API_CONTRACT, colIndex, HTTP_METHODS, matchesIdKind } from '../contracts';
import { Doc, RepoContext } from '../doc-model';
import { validateOpenApi31, collectOpenApiOperations, resolveRef, resolvePointer } from '../openapi';
import { finding } from '../finding';
import type { Finding } from '../types';
import { isPlaceholderText, nonAllDashRows } from '../rule-utils';

function isPlainObj(v: any): boolean {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function mergeAllOf(schema: any, root: any): any {
  if (!isPlainObj(schema)) return schema;
  let s = resolveRef(schema, root);
  if (!isPlainObj(s)) return s;
  if (!Array.isArray(s.allOf)) return s;
  const merged: any = { ...s, properties: { ...(s.properties || {}) }, required: [...(s.required || [])] };
  delete merged.allOf;
  for (const subRaw of s.allOf) {
    const sub = mergeAllOf(subRaw, root);
    if (isPlainObj(sub)) {
      if (sub.properties) Object.assign(merged.properties, sub.properties);
      if (Array.isArray(sub.required)) merged.required = Array.from(new Set([...merged.required, ...sub.required]));
      if (!merged.type && sub.type) merged.type = sub.type;
    }
  }
  return merged;
}

function schemaTypeIs(schema: any, root: any, expected: string): boolean {
  if (!isPlainObj(schema)) return false;
  const s = mergeAllOf(schema, root);
  if (typeof s.$ref === 'string') return schemaTypeIs(resolveRef(s, root), root, expected);
  if (Array.isArray(s.type)) return s.type.includes(expected) || (expected === 'object' && s.type.some((t: string) => t === 'null'));
  if (s.type === expected) return true;
  if (expected === 'object' && (isPlainObj(s.properties) || s.type === 'object')) return true;
  if (Array.isArray(s.oneOf) || Array.isArray(s.anyOf)) {
    const arr = s.oneOf || s.anyOf;
    return arr.some((sub: any) => schemaTypeIs(sub, root, expected));
  }
  return false;
}

export function findOpenApiFiles(ctx: RepoContext, opts: { openapi?: string; explicitPaths?: string[]; includeSkeleton?: boolean } = {}): string[] {
  const set = new Set<string>();
  const roots = [path.join(ctx.repoRoot, 'docs/design')];
  for (const r of roots) {
    walkOpenApi(r, set);
  }
  for (const d of ctx.docs) {
    if (d.type !== 'API') continue;
    for (const t of d.tables) {
      const fi = colIndex(t.headers, '文件');
      if (fi < 0) continue;
      for (const r of nonAllDashRows(t)) {
        const val = (r.cells[fi] || '').replace(/`/g, '').trim();
        if (!val || val === '—' || !/\.(yaml|yml)$/i.test(val)) continue;
        const cand1 = path.resolve(path.dirname(d.absPath), val);
        const cand2 = path.resolve(ctx.repoRoot, val);
        if (fs.existsSync(cand1)) set.add(cand1);
        else if (fs.existsSync(cand2)) set.add(cand2);
      }
    }
  }
  if (opts.openapi) {
    const abs = path.isAbsolute(opts.openapi) ? opts.openapi : path.resolve(ctx.repoRoot, opts.openapi);
    if (fs.existsSync(abs) && fs.statSync(abs).isDirectory()) walkOpenApi(abs, set);
    else set.add(abs);
  }
  for (const p of opts.explicitPaths || []) {
    const abs = path.isAbsolute(p) ? p : path.resolve(ctx.cwd || ctx.repoRoot, p);
    if (abs.toLowerCase().endsWith('.yaml') || abs.toLowerCase().endsWith('.yml')) set.add(abs);
  }
  if (opts.includeSkeleton) {
    const sk = path.join(ctx.repoRoot, 'docs/00-governance/templates/openapi-skeleton.yaml');
    if (fs.existsSync(sk)) set.add(sk);
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b, 'en'));
}

function walkOpenApi(dir: string, out: Set<string>) {
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'templates' || e.name === 'standards' || e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walkOpenApi(full, out);
    else if (/\.(openapi\.)?(yaml|yml)$/i.test(e.name) && /\.openapi\.(yaml|yml)$/i.test(e.name)) out.add(path.resolve(full));
  }
}

function docDisplayForFile(absPath: string, ctx: RepoContext, fallbackVersion?: string): { relPath: string; version?: string } {
  const rel = path.relative(ctx.repoRoot, absPath).replace(/\\/g, '/');
  const matchDoc = ctx.docs.find(d => d.relPath.toLowerCase() === rel.toLowerCase());
  return { relPath: rel, version: matchDoc?.version || fallbackVersion };
}

export function runApiRules(ctx: RepoContext, opts: { openapi?: string; explicitPaths?: string[] } = {}): Finding[] {
  const out: Finding[] = [];
  const files = findOpenApiFiles(ctx, opts);
  const parsedMap = new Map<string, any>();

  for (const f of files) {
    const raw = ctx.readFile(f) ?? (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null);
    const disp = docDisplayForFile(f, ctx);
    if (raw == null) {
      out.push(finding('API-OPENAPI-PARSE', disp.relPath, 1, `OpenAPI 文件不存在或不可读：${f}`));
      continue;
    }
    let docObj: any = null;
    try {
      docObj = YAML.parse(raw, { uniqueKeys: true });
    } catch (e: any) {
      const line = Array.isArray(e.linePos) && e.linePos[0]?.line ? e.linePos[0].line : 1;
      out.push(finding('API-OPENAPI-PARSE', disp.relPath, line, `OpenAPI YAML 语法解析失败（YAML 解析错误属规格错误，不予豁免）：${e.message.split('\n')[0]}`));
      continue;
    }
    parsedMap.set(path.resolve(f), docObj);
    const errs = validateOpenApi31(docObj);
    if (errs.length === 0 && docObj.openapi !== API_CONTRACT.openApiVersion) {
      errs.push(`openapi 版本须与契约一致为 ${API_CONTRACT.openApiVersion}，实际为 ${docObj.openapi}`);
    }
    for (const err of errs) {
      out.push(finding('API-OPENAPI-PARSE', disp.relPath, findOpenApiErrorLine(raw, err), `OpenAPI 3.1 规范结构校验失败：${err}`));
    }
  }

  // API-CONTRACT-MATCH on parsed specs
  for (const [absF, spec] of parsedMap.entries()) {
    if (!isPlainObj(spec) || !isPlainObj(spec.paths)) continue;
    const disp = docDisplayForFile(absF, ctx);
    const pushApi = (line: number, msg: string, extra: any = {}) => out.push(finding('API-CONTRACT-MATCH', disp.relPath, line, msg, extra));

    const ops = collectOpenApiOperations(spec);
    for (const { method, path: p, op, pathItem, key } of ops) {
      // 1. Path pattern contract
      const pathRe = new RegExp(API_CONTRACT.pathPattern);
      if (!pathRe.test(p) || p.startsWith('/api/')) {
        pushApi(1, `${key} 路径不符合对外路径契约（${API_CONTRACT.pathRule}）：实际=${p}`, { expected: API_CONTRACT.pathPattern, actual: p });
      }

      // 2. Parameters placement rules (forbid idempotency keys in query/body, forbid trace_id header)
      const params: any[] = [];
      if (Array.isArray(pathItem.parameters)) params.push(...pathItem.parameters.map((x: any) => resolveRef(x, spec)));
      if (Array.isArray(op.parameters)) params.push(...op.parameters.map((x: any) => resolveRef(x, spec)));
      for (const prm of params) {
        if (!isPlainObj(prm) || typeof prm.name !== 'string') continue;
        if (API_CONTRACT.idempotency.forbidNonHeaderParamNames.includes(prm.name) && prm.in !== 'header') {
          pushApi(1, `${key} 幂等键【${prm.name}】位置非法（in=${prm.in}）：只允许放在请求头 Idempotency-Key，禁止放 query/body`, { expected: 'in: header, name: Idempotency-Key', actual: `in: ${prm.in}` });
        }
        if (prm.name === 'trace_id' || prm.name === 'x-request-id') {
          pushApi(1, `${key} 禁止定义字段/参数别名 ${prm.name}（链路追踪统一使用 traceId / X-Trace-Id）`);
        }
      }
      if (op.requestBody !== undefined) {
        const rb = resolveRef(op.requestBody, spec);
        const bodyProps = collectSchemaProperties(rb, spec);
        for (const bp of Object.keys(bodyProps)) {
          if (API_CONTRACT.idempotency.forbidNonHeaderParamNames.includes(bp) || bp === 'request_id') {
            pushApi(1, `${key} 请求体包含禁用的幂等/追踪别名字段【${bp}】（幂等键必须在请求头 Idempotency-Key）`);
          }
        }
      }

      // 3. Idempotency on non-exempt POST/PUT/PATCH/DELETE
      const exemptKeywords: string[] = API_CONTRACT.idempotency.exemptPathKeywords || [];
      const pathExempt = exemptKeywords.some((kw: string) => p.toLowerCase().includes(kw.toLowerCase()));
      const explicitOptOut = op['x-idempotent'] === false;
      if ((API_CONTRACT.idempotency.appliesToMethods as string[]).includes(method) && !pathExempt && !explicitOptOut) {
        const idemHeader = params.find(x => isPlainObj(x) && x.in === 'header' && x.name === API_CONTRACT.idempotency.headerName);
        if (!idemHeader) {
          pushApi(1, `${key} 缺少请求头幂等参数 ${API_CONTRACT.idempotency.headerName}（in: header, required: true）`, { expected: 'Idempotency-Key in header', actual: '未定义' });
        } else if (idemHeader.required !== true && API_CONTRACT.idempotency.requireHeaderRequiredFlag) {
          pushApi(1, `${key} 请求头 ${API_CONTRACT.idempotency.headerName} 必须声明 required: true`);
        }
        // Replay response header documentation: check 2xx responses headers for Idempotent-Replay
        const respCodes = Object.keys(op.responses || {}).filter(k => /^2\d\d$/.test(k));
        let hasReplayHeader = false;
        for (const rc of respCodes) {
          const r = resolveRef(op.responses[rc], spec);
          if (isPlainObj(r?.headers)) {
            const hk = Object.keys(r.headers).find(h => h.toLowerCase() === String(API_CONTRACT.idempotency.replayHeader).toLowerCase());
            if (hk) hasReplayHeader = true;
          }
        }
        if (!hasReplayHeader) {
          pushApi(1, `${key} 幂等接口的 2xx 响应未声明响应头 ${API_CONTRACT.idempotency.replayHeader}: true（重放契约缺失）`);
        }
      }

      // 4. HTTP 409 description must never mean successful idempotent replay
      if (isPlainObj(op.responses) && op.responses['409']) {
        const r409 = resolveRef(op.responses['409'], spec);
        const desc = String(r409?.description || '');
        if (/幂等.*(成功|重放)|(重放|重复请求).*(成功)/.test(desc) && !/不得|禁止|不返回/.test(desc)) {
          pushApi(1, `${key} 的 HTTP 409 描述将 409 用于幂等重放语义（409 只用于状态冲突或同键不同体冲突）：${desc}`);
        }
      }

      // 5. Response envelope 4 required fields with exact types
      for (const [rc, respRaw] of Object.entries(op.responses || {}) as Array<[string, any]>) {
        if (rc.startsWith('x-')) continue;
        const resp = resolveRef(respRaw, spec);
        if (!isPlainObj(resp?.content)) continue;
        for (const [mt, media] of Object.entries(resp.content) as Array<[string, any]>) {
          if (!isPlainObj(media) || media.schema === undefined) continue;
          if (!/json/i.test(mt) && rc.startsWith('2')) continue; // non-json only skip on 2xx
          const sch = mergeAllOf(media.schema, spec);
          const props = isPlainObj(sch.properties) ? sch.properties : {};
          const required = Array.isArray(sch.required) ? sch.required : [];
          const label = `${key} responses.${rc}`;

          for (const envField of API_CONTRACT.envelope.fields) {
            const fname = envField.name;
            if (!props[fname]) {
              pushApi(1, `${label} 响应外层缺少固定字段 ${fname}（禁止返回裸业务对象）`, { expected: 'code/message/data/traceId', actual: Object.keys(props).join(',') });
            } else {
              if (!required.includes(fname)) {
                pushApi(1, `${label} 响应外层字段 ${fname} 未列入 required`);
              }
              if (fname !== 'data') {
                const expectedType = (envField as any).type as string;
                if (!schemaTypeIs(props[fname], spec, expectedType)) {
                  pushApi(1, `${label} 响应字段 ${fname} 类型必须为 ${expectedType}`, { expected: expectedType, actual: JSON.stringify((resolveRef(props[fname], spec) as any).type || props[fname]) });
                }
              } else {
                if (!schemaTypeIs(props[fname], spec, 'object')) {
                  pushApi(1, `${label} 响应 data 字段类型必须为 object|null（不得为 string/数组顶层裸返回）`, { expected: 'object|null', actual: JSON.stringify(resolveRef(props[fname], spec).type || '') });
                }
              }
            }
          }

          // Forbidden aliases at top level
          for (const alias of API_CONTRACT.envelope.forbiddenAliases) {
            if (props[alias]) pushApi(1, `${label} 响应外层包含禁用别名 ${alias}（链路追踪字段固定为 traceId）`);
          }

          // Error code integer & business pattern checks
          const codeProp = props.code ? resolveRef(props.code, spec) : null;
          if (isPlainObj(codeProp) && rc !== 'default' && Number(rc) >= 400) {
            if (Array.isArray(codeProp.enum)) {
              for (const cv of codeProp.enum) {
                if (typeof cv !== 'number' || !new RegExp(API_CONTRACT.errorCode.businessErrorPattern).test(String(cv))) {
                  pushApi(1, `${label} 错误码枚举值必须为六位正整数（MMNNNN，无前导零字符串）：实际=${JSON.stringify(cv)}`, { expected: API_CONTRACT.errorCode.businessErrorPattern, actual: String(cv) });
                } else if (!ctx.errorCodes.has(cv)) {
                  pushApi(1, `${label} 业务错误码 ${cv} 未在契约标准码或项目 docs/00-governance/error-codes.yaml 中注册`);
                }
              }
            }
          }
        }
      }

      // x-error-codes extension support
      if (Array.isArray(op['x-error-codes'])) {
        for (const cv of op['x-error-codes']) {
          if (typeof cv !== 'number' || !new RegExp(API_CONTRACT.errorCode.businessErrorPattern).test(String(cv))) {
            pushApi(1, `${key} x-error-codes 含非法业务错误码 ${JSON.stringify(cv)}（要求六位正整数，禁字符串）`);
          } else if (!ctx.errorCodes.has(cv)) {
            pushApi(1, `${key} x-error-codes 业务错误码 ${cv} 未在 error-codes.yaml 中注册`);
          }
        }
      }
    }
  }

  // API-CONTRACT-MATCH on API Markdown docs: error-code tables + consistency with OpenAPI (method/path/operationId)
  for (const d of ctx.docs) {
    if (d.type !== 'API') continue;
    // Error code tables anywhere in API doc
    for (const t of d.tables) {
      const ci = colIndex(t.headers, '错误码');
      if (ci < 0) continue;
      for (const r of nonAllDashRows(t)) {
        const cell = (r.cells[ci] || '').trim();
        if (!cell || cell === '—' || isPlaceholderText(cell)) continue;
        const parts = cell.split(/[\s、，,;；/]+/).filter(Boolean);
        for (const p of parts) {
          if (!/^(0|[1-9]\d{5})$/.test(p)) {
            out.push(finding('API-CONTRACT-MATCH', d, r.line, `API 文档错误码【${p}】非法：必须为整数 0 或六位正整数 MMNNNN（禁止前导零字符串或五位码）`, { expected: API_CONTRACT.errorCode.pattern, actual: p }));
          } else if (!ctx.errorCodes.has(Number(p))) {
            out.push(finding('API-CONTRACT-MATCH', d, r.line, `API 文档引用的错误码【${p}】未在契约标准码或项目 error-codes.yaml 中注册`));
          }
        }
      }
    }

    // Compare with linked OpenAPI
    for (const t of d.tables) {
      if (colIndex(t.headers, '接口项编号') < 0 || colIndex(t.headers, '方法') < 0 || colIndex(t.headers, '路径') < 0) continue;
      // Collect linked spec files
      const linked: any[] = [];
      for (const t4 of d.tables) {
        const fi = colIndex(t4.headers, '文件');
        if (fi < 0) continue;
        for (const r4 of nonAllDashRows(t4)) {
          const v = (r4.cells[fi] || '').replace(/`/g, '').trim();
          const c1 = path.resolve(path.dirname(d.absPath), v);
          const c2 = path.resolve(ctx.repoRoot, v);
          const target = fs.existsSync(c1) ? c1 : (fs.existsSync(c2) ? c2 : '');
          if (target && parsedMap.has(path.resolve(target))) linked.push(parsedMap.get(path.resolve(target)));
          else if (v.endsWith('.yaml') || v.endsWith('.yml')) {
            for (const [k, obj] of parsedMap.entries()) if (path.basename(k) === path.basename(v)) linked.push(obj);
          }
        }
      }
      for (const r of nonAllDashRows(t)) {
        const mi = colIndex(t.headers, '方法');
        const pi = colIndex(t.headers, '路径');
        const oi = colIndex(t.headers, 'operationId');
        const method = (r.cells[mi] || '').trim().toUpperCase();
        const pPath = (r.cells[pi] || '').trim().replace(/`/g, '');
        const opId = oi >= 0 ? (r.cells[oi] || '').trim() : '';
        if (!pPath.startsWith('/') || !method) continue;
        if (!new RegExp(API_CONTRACT.pathPattern).test(pPath)) {
          out.push(finding('API-CONTRACT-MATCH', d, r.line, `API 文档“路径”列不符合路径契约：${pPath}`));
        }
        if (linked.length > 0) {
          let foundOp: any = null;
          for (const spec of linked) {
            for (const o of collectOpenApiOperations(spec)) {
              if (o.method === method && o.path === pPath) { foundOp = o.op; break; }
            }
          }
          if (!foundOp) {
            out.push(finding('API-CONTRACT-MATCH', d, r.line, `API 文档接口总览中的 ${method} ${pPath} 未出现在绑定的 OpenAPI 契约文件中（文档与契约漂移）`));
          } else if (opId && foundOp.operationId !== opId) {
            out.push(finding('API-CONTRACT-MATCH', d, r.line, `API 文档 operationId=${opId} 与 OpenAPI ${foundOp.operationId} 不一致`));
          }
        }
      }
    }
  }

  // ---- API-IF-IN-TD: associated interface items must be registered in TD if-registry table rows ----
  for (const d of ctx.docs) {
    if (d.type !== 'API') continue;
    const declaredIfs = new Set<string>();
    const assocRaw = d.fields['关联接口项'];
    const assocStr = Array.isArray(assocRaw) ? assocRaw.join(' ') : String(assocRaw || '');
    for (const m of assocStr.matchAll(/IF-[A-Za-z0-9-]+/g)) {
      const tok = m[0];
      if (matchesIdKind(tok, 'IF')) declaredIfs.add(tok);
      const okInTd = (ctx.rowDefs.get(tok) || []).some(o => o.kind === 'IF' && o.doc.type === 'TD');
      if (!okInTd) {
        out.push(finding('API-IF-IN-TD', d, d.lineOfKey('关联接口项'), `API 关联接口项【${tok}】未在所属 TD 的接口清单表（if-registry）中登记为行定义（正文提及不算）`));
      }
    }
    for (const t of d.tables) {
      const ii = colIndex(t.headers, '接口项编号');
      if (ii < 0 || colIndex(t.headers, '方法') < 0) continue;
      for (const r of nonAllDashRows(t)) {
        const cell = (r.cells[ii] || '').trim();
        const ifTokens = (cell.match(/IF-[A-Za-z0-9-]+/g) || []);
        for (const tok of ifTokens) {
          if (matchesIdKind(tok, 'IF') && !declaredIfs.has(tok)) {
            out.push(finding('API-IF-IN-TD', d, r.line, `API 总览行“接口项编号”=${tok} 未列入文档头部/frontmatter 的“关联接口项”字段`));
          }
          const okInTd = (ctx.rowDefs.get(tok) || []).some(o => o.kind === 'IF' && o.doc.type === 'TD');
          if (matchesIdKind(tok, 'IF') && !okInTd) {
            out.push(finding('API-IF-IN-TD', d, r.line, `API 接口项【${tok}】未在 TD 接口清单表行中定义`));
          }
        }
      }
    }
  }

  return out;
}

function collectSchemaProperties(schema: any, root: any): Record<string, any> {
  const s = mergeAllOf(schema, root);
  if (!isPlainObj(s)) return {};
  return isPlainObj(s.properties) ? s.properties : {};
}

function findOpenApiErrorLine(raw: string, errMsg: string): number {
  const m = errMsg.match(/paths\.([^.\s]+)\.([a-z]+)/i);
  if (m) {
    const lines = raw.split(/\r?\n/);
    const pIdx = lines.findIndex(l => l.includes(`${m[1]}:`));
    if (pIdx >= 0) {
      for (let i = pIdx + 1; i < Math.min(lines.length, pIdx + 30); i++) {
        if (lines[i].includes(`${m[2]}:`)) return i + 1;
        if (/^\s{0,2}\S/.test(lines[i])) break;
      }
      return pIdx + 1;
    }
  }
  return 1;
}

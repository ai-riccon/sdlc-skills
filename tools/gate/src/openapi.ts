import { HTTP_METHODS } from './contracts';

const SCHEMA_TYPES = new Set(['string', 'number', 'integer', 'boolean', 'array', 'object', 'null']);
const PARAM_IN = new Set(['query', 'header', 'path', 'cookie']);

function isPlainObj(v: any): boolean {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

export function resolveRef<T = any>(node: T, root: any, maxDepth = 12): T {
  let cur: any = node;
  const seen = new Set<string>();
  let depth = 0;
  while (cur && typeof cur === 'object' && typeof cur.$ref === 'string' && cur.$ref.startsWith('#/') && depth < maxDepth) {
    const ref = cur.$ref;
    if (seen.has(ref)) break;
    seen.add(ref);
    depth++;
    const target = resolvePointer(root, ref);
    if (target === undefined) return cur;
    cur = target;
  }
  return cur as T;
}

export function resolvePointer(root: any, pointer: string): any {
  if (!pointer.startsWith('#/')) return undefined;
  const parts = pointer.slice(2).split('/').map(p => p.replace(/~1/g, '/').replace(/~0/g, '~'));
  let cur = root;
  for (const p of parts) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return undefined;
    if (!(p in cur)) return undefined;
    cur = cur[p];
  }
  return cur;
}

function checkSchemaNode(schema: any, pathLabel: string, errs: string[], root: any, visited: Set<string>): void {
  if (!isPlainObj(schema)) {
    errs.push(`${pathLabel}: schema 必须为对象`);
    return;
  }
  if (typeof schema.$ref === 'string') {
    if (schema.$ref.startsWith('#/')) {
      if (visited.has(schema.$ref)) return;
      visited.add(schema.$ref);
      const target = resolvePointer(root, schema.$ref);
      if (target === undefined) {
        errs.push(`${pathLabel}: 悬空 $ref ${schema.$ref}`);
        return;
      }
      checkSchemaNode(target, `${pathLabel} -> ${schema.$ref}`, errs, root, visited);
    }
    return;
  }
  if (schema.type !== undefined) {
    if (typeof schema.type === 'string') {
      if (!SCHEMA_TYPES.has(schema.type)) errs.push(`${pathLabel}: 非法 schema.type=${schema.type}`);
    } else if (Array.isArray(schema.type)) {
      if (schema.type.length === 0 || schema.type.some((t: unknown) => typeof t !== 'string' || !SCHEMA_TYPES.has(t))) {
        errs.push(`${pathLabel}: 非法 schema.type 数组`);
      }
    } else {
      errs.push(`${pathLabel}: schema.type 必须为字符串或字符串数组`);
    }
  }
  const typeList = Array.isArray(schema.type) ? schema.type : (schema.type ? [schema.type] : []);
  if (typeList.includes('array') && schema.items !== undefined) {
    checkSchemaNode(schema.items, `${pathLabel}.items`, errs, root, new Set(visited));
  }
  if (schema.properties !== undefined) {
    if (!isPlainObj(schema.properties)) errs.push(`${pathLabel}.properties 必须为对象`);
    else {
      for (const [k, sub] of Object.entries(schema.properties)) {
        checkSchemaNode(sub, `${pathLabel}.properties.${k}`, errs, root, new Set(visited));
      }
    }
  }
  if (schema.required !== undefined) {
    if (!Array.isArray(schema.required) || schema.required.some((r: any) => typeof r !== 'string')) {
      errs.push(`${pathLabel}.required 必须为字符串数组`);
    }
  }
  for (const comb of ['allOf', 'anyOf', 'oneOf']) {
    if (schema[comb] !== undefined) {
      if (!Array.isArray(schema[comb]) || schema[comb].length === 0) errs.push(`${pathLabel}.${comb} 必须为非空数组`);
      else schema[comb].forEach((sub: any, i: number) => checkSchemaNode(sub, `${pathLabel}.${comb}[${i}]`, errs, root, new Set(visited)));
    }
  }
}

export function validateOpenApi31(doc: any): string[] {
  const errs: string[] = [];
  if (!isPlainObj(doc)) return ['OpenAPI 根节点不是对象'];

  if (typeof doc.openapi !== 'string' || !/^3\.1\.\d+/.test(doc.openapi)) {
    errs.push(`openapi 版本字段必须为 3.1.x，实际为 ${JSON.stringify(doc.openapi)}`);
  }

  if (!isPlainObj(doc.info)) {
    errs.push('缺少必需的 info 对象');
  } else {
    if (typeof doc.info.title !== 'string' || !doc.info.title.trim()) errs.push('info.title 必须为非空字符串');
    if (typeof doc.info.version !== 'string' || !doc.info.version.trim()) errs.push('info.version 必须为非空字符串');
  }

  if (!isPlainObj(doc.paths)) {
    errs.push('缺少必需的 paths 对象');
  } else {
    const pathKeys = Object.keys(doc.paths).filter(k => !k.startsWith('x-'));
    if (pathKeys.length === 0) errs.push('paths 不能为空（至少需要 1 个接口路径）');
    const seenOpIds = new Map<string, string>();
    let opCount = 0;
    for (const p of pathKeys) {
      if (!p.startsWith('/')) {
        errs.push(`paths 键 ${p} 必须以 / 开头`);
        continue;
      }
      const pi = doc.paths[p];
      if (!isPlainObj(pi)) {
        errs.push(`paths.${p} 必须为对象`);
        continue;
      }
      const piParams = pi.parameters;
      if (piParams !== undefined) validateParams(piParams, `paths.${p}.parameters`, errs, doc);
      for (const m of Object.keys(pi)) {
        const ml = m.toLowerCase();
        if (m.startsWith('x-')) continue;
        if (!HTTP_METHODS.includes(ml)) continue;
        const op = pi[m];
        if (!isPlainObj(op)) {
          errs.push(`paths.${p}.${ml} 必须为操作对象`);
          continue;
        }
        opCount++;
        if (typeof op.operationId !== 'string' || !/^[A-Za-z][A-Za-z0-9]{0,127}$/.test(op.operationId)) {
          errs.push(`paths.${p}.${ml} 缺少合法 operationId（字母开头驼峰标识）`);
        } else if (seenOpIds.has(op.operationId)) {
          errs.push(`operationId=${op.operationId} 重复定义于 ${seenOpIds.get(op.operationId)} 与 ${ml} ${p}`);
        } else {
          seenOpIds.set(op.operationId, `${ml.toUpperCase()} ${p}`);
        }
        if (op.parameters !== undefined) validateParams(op.parameters, `paths.${p}.${ml}.parameters`, errs, doc);
        if (op.requestBody !== undefined) {
          const rb = resolveRef(op.requestBody, doc);
          if (!isPlainObj(rb) || !isPlainObj(rb.content) || Object.keys(rb.content).length === 0) {
            errs.push(`paths.${p}.${ml}.requestBody 必须包含非空 content`);
          }
        }
        if (!isPlainObj(op.responses) || Object.keys(op.responses).filter(k => !k.startsWith('x-')).length === 0) {
          errs.push(`paths.${p}.${ml} 缺少非空 responses 对象`);
        } else {
          for (const [statusCode, resp] of Object.entries(op.responses) as Array<[string, any]>) {
            if (statusCode.startsWith('x-')) continue;
            if (!/^([1-5][0-9]{2}|default)$/.test(statusCode)) {
              errs.push(`paths.${p}.${ml}.responses 非法状态码键 ${statusCode}`);
            }
            const r = resolveRef(resp, doc);
            if (!isPlainObj(r) || typeof r.description !== 'string' || !r.description.trim()) {
              errs.push(`paths.${p}.${ml}.responses.${statusCode} 缺少非空 description`);
            } else if (isPlainObj(r.content)) {
              for (const [mt, media] of Object.entries(r.content) as Array<[string, any]>) {
                if (isPlainObj(media) && media.schema !== undefined) {
                  checkSchemaNode(media.schema, `responses.${statusCode}.content.${mt}.schema`, errs, doc, new Set());
                }
              }
            }
          }
        }
      }
    }
    if (opCount === 0) errs.push('paths 中没有任何 HTTP 方法操作（operation）');
  }

  // Global dangling $ref scan
  function walkRefs(n: any, loc: string) {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) {
      n.forEach((v, i) => walkRefs(v, `${loc}[${i}]`));
      return;
    }
    for (const [k, v] of Object.entries(n)) {
      if (k === '$ref' && typeof v === 'string' && v.startsWith('#/')) {
        if (resolvePointer(doc, v) === undefined) errs.push(`${loc}: 悬空 $ref ${v}`);
      } else {
        walkRefs(v, `${loc}.${k}`);
      }
    }
  }
  walkRefs(doc, '$');

  if (doc.components !== undefined && isPlainObj(doc.components)) {
    const schemas = doc.components.schemas;
    if (schemas !== undefined) {
      if (!isPlainObj(schemas)) errs.push('components.schemas 必须为对象');
      else for (const [name, sch] of Object.entries(schemas)) checkSchemaNode(sch, `components.schemas.${name}`, errs, doc, new Set());
    }
  }

  return errs;
}

function validateParams(params: any, label: string, errs: string[], root: any) {
  if (!Array.isArray(params)) {
    errs.push(`${label} 必须为数组`);
    return;
  }
  for (let i = 0; i < params.length; i++) {
    const p = resolveRef(params[i], root);
    if (!isPlainObj(p)) {
      errs.push(`${label}[${i}] 必须为参数对象`);
      continue;
    }
    if (typeof p.name !== 'string' || !p.name) errs.push(`${label}[${i}] 缺少参数 name`);
    if (!PARAM_IN.has(p.in)) errs.push(`${label}[${i}] 参数 in 非法：${p.in}`);
    if (p.in === 'path' && p.required !== true) errs.push(`${label}[${i}] path 参数 ${p.name} 必须 required: true`);
    if (p.schema !== undefined) checkSchemaNode(p.schema, `${label}[${i}].schema`, errs, root, new Set());
  }
}

export function collectOpenApiOperations(doc: any): Array<{ method: string; path: string; op: any; pathItem: any; key: string }> {
  const out: Array<{ method: string; path: string; op: any; pathItem: any; key: string }> = [];
  if (!isPlainObj(doc?.paths)) return out;
  for (const [p, piRaw] of Object.entries(doc.paths) as Array<[string, any]>) {
    if (p.startsWith('x-') || !isPlainObj(piRaw)) continue;
    for (const m of Object.keys(piRaw)) {
      const ml = m.toLowerCase();
      if (m.startsWith('x-') || !HTTP_METHODS.includes(ml)) continue;
      const op = resolveRef(piRaw[m], doc);
      if (isPlainObj(op)) out.push({ method: ml.toUpperCase(), path: p, op, pathItem: piRaw, key: `${ml.toUpperCase()} ${p}` });
    }
  }
  return out;
}

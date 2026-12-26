import fs from 'node:fs';
import path from 'node:path';
import { colIndex, DB_CONTRACT } from '../contracts';
import { Doc, RepoContext } from '../doc-model';
import { finding } from '../finding';
import type { Finding } from '../types';
import { colAny, nonAllDashRows } from '../rule-utils';

interface ColumnDef { name: string; raw: string; typeText: string; defaultVal: string | null; }
interface IndexDef { unique: boolean; cols: string[]; raw: string; }
interface CreateTableBlock { name: string; body: string; startLine: number; columns: Map<string, ColumnDef>; indexes: IndexDef[]; }

export function splitSqlTopLevel(body: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  let quote: string | null = null;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (quote) {
      cur += ch;
      if (ch === quote && body[i - 1] !== '\\') quote = null;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') { quote = ch; cur += ch; continue; }
    if (ch === '(') depth++;
    if (ch === ')') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

export function extractCreateTables(sql: string, baseLineOffset = 1): CreateTableBlock[] {
  // Strip line comments (--) outside quotes roughly: remove lines starting with --
  const cleanLines = sql.split(/\r?\n/).map(l => l.replace(/^\s*--.*$/, ''));
  const clean = cleanLines.join('\n');
  const blocks: CreateTableBlock[] = [];
  const re = /\bCREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([`"a-zA-Z0-9_.]+)\s*\(/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(clean)) !== null) {
    const rawName = m[1].replace(/[`"]/g, '');
    const tableName = rawName.includes('.') ? rawName.split('.').pop()! : rawName;
    const openParenIdx = m.index + m[0].length - 1;
    let depth = 0;
    let endIdx = openParenIdx;
    let inStr: string | null = null;
    for (let i = openParenIdx; i < clean.length; i++) {
      const ch = clean[i];
      if (inStr) {
        if (ch === inStr) inStr = null;
        continue;
      }
      if (ch === "'" || ch === '"' || ch === '`') { inStr = ch; continue; }
      if (ch === '(') depth++;
      else if (ch === ')') {
        depth--;
        if (depth === 0) { endIdx = i; break; }
      }
    }
    const body = clean.slice(openParenIdx + 1, endIdx);
    const preLineCount = clean.slice(0, m.index).split('\n').length - 1;
    const startLine = baseLineOffset + preLineCount;

    const parts = splitSqlTopLevel(body);
    const columns = new Map<string, ColumnDef>();
    const indexes: IndexDef[] = [];

    for (const part of parts) {
      const p = part.trim();
      if (!p) continue;
      const isConstraint = /^(CONSTRAINT|PRIMARY\s+KEY|UNIQUE\b|UNIQUE\s+KEY|UNIQUE\s+INDEX|KEY\b|INDEX\b|FOREIGN\s+KEY|CHECK\b)/i.test(p);
      if (isConstraint) {
        const isUnique = /^UNIQUE\b|^UNIQUE\s+KEY|^UNIQUE\s+INDEX/i.test(p) || /^CONSTRAINT\b/i.test(p) && /\bUNIQUE\b/i.test(p);
        const parenOpen = p.indexOf('(');
        const parenClose = p.lastIndexOf(')');
        if (parenOpen >= 0 && parenClose > parenOpen) {
          const colsRaw = p.slice(parenOpen + 1, parenClose);
          const cols = colsRaw.split(',').map(c => c.trim().replace(/[`"]/g, '').replace(/\(\d+\)$/, '')).filter(Boolean);
          indexes.push({ unique: isUnique, cols, raw: p });
        }
        continue;
      }
      // Column definition: starts with identifier
      const cm = p.match(/^([`"]?[A-Za-z_][A-Za-z0-9_$]*[`"]?)\s+([\s\S]+)$/);
      if (cm) {
        const colName = cm[1].replace(/[`"]/g, '');
        const rest = cm[2].trim();
        const kwMatch = rest.match(/\b(NOT\s+NULL|NULL|DEFAULT|PRIMARY\s+KEY|UNIQUE\b|AUTO_INCREMENT|COMMENT|REFERENCES|CHECK\s*\()\b/i);
        const typeText = (kwMatch ? rest.slice(0, kwMatch.index) : rest).trim();
        const defMatch = rest.match(/\bDEFAULT\s+('[^']*'|[-]?\d+(?:\.\d+)?|NULL\b|[A-Za-z0-9_]+\([^)]*\))/i);
        columns.set(colName, {
          name: colName,
          raw: p,
          typeText: typeText.toLowerCase().replace(/\s+/g, ' '),
          defaultVal: defMatch ? defMatch[1].replace(/'/g, '') : null
        });
        if (/\bUNIQUE\b/i.test(rest) && !/^PRIMARY\s+KEY/i.test(rest)) {
          indexes.push({ unique: true, cols: [colName], raw: p });
        }
      }
    }
    blocks.push({ name: tableName, body, startLine, columns, indexes });
    re.lastIndex = endIdx + 1;
  }
  return blocks;
}

export function runDbRules(ctx: RepoContext, opts: { explicitPaths?: string[]; docs?: Doc[]; scanSqlDirs?: boolean } = {}): Finding[] {
  const out: Finding[] = [];
  const push = (target: Doc | string, line: number, msg: string, extra: any = {}) => {
    out.push(finding('DB-LOGIC-DELETE', target, line, msg, extra));
  };

  const checkTableBlock = (tb: CreateTableBlock, target: Doc | string) => {
    const forbiddenPrefixes: string[] = DB_CONTRACT.forbiddenTablePrefixes;
    for (const fp of forbiddenPrefixes) {
      if (tb.name.toLowerCase().startsWith(fp)) {
        push(target, tb.startLine, `表名【${tb.name}】使用了禁用前缀 ${fp}（禁止 t_/tb_ 前缀）`, { expected: DB_CONTRACT.tableNamePattern, actual: tb.name });
      }
    }
    if (!new RegExp(DB_CONTRACT.tableNamePattern).test(tb.name)) {
      push(target, tb.startLine, `表名【${tb.name}】不符合蛇形小写命名规则 ${DB_CONTRACT.tableNamePattern}`);
    }

    const ld = DB_CONTRACT.logicalDelete;
    const hasFlag = tb.columns.has(ld.flagField);
    const hasToken = tb.columns.has(ld.tokenField);
    const uniqueTouchesFlag = tb.indexes.some(ix => ix.unique && ix.cols.includes(ld.flagField));

    if (!hasFlag && !hasToken && !uniqueTouchesFlag) return; // non-logical-delete table (physical delete): only prefix/name rules apply

    if (!hasFlag || !hasToken) {
      push(target, tb.startLine, `逻辑删除表【${tb.name}】必须同时包含 ${ld.flagField} 与 ${ld.tokenField} 两个字段（方案 A，不能只写一个）`);
    }

    if (hasFlag) {
      const flag = tb.columns.get(ld.flagField)!;
      if (!new RegExp(ld.flagTypePattern, 'i').test(flag.typeText)) {
        push(target, tb.startLine, `表【${tb.name}】${ld.flagField} 类型必须为 tinyint（如 tinyint unsigned），实际=${flag.typeText}`);
      }
      if (flag.defaultVal !== ld.flagDefault) {
        push(target, tb.startLine, `表【${tb.name}】${ld.flagField} 默认值必须为 0，实际=${flag.defaultVal ?? '未声明 DEFAULT'}`);
      }
    }
    if (hasToken) {
      const tok = tb.columns.get(ld.tokenField)!;
      if (!new RegExp(ld.tokenTypePattern, 'i').test(tok.typeText)) {
        push(target, tb.startLine, `表【${tb.name}】${ld.tokenField} 类型必须为 bigint（如 bigint unsigned），实际=${tok.typeText}`);
      }
      if (tok.defaultVal !== ld.tokenDefault) {
        push(target, tb.startLine, `表【${tb.name}】${ld.tokenField} 默认值必须为 0，实际=${tok.defaultVal ?? '未声明 DEFAULT'}`);
      }
    }

    for (const ix of tb.indexes) {
      if (!ix.unique) continue;
      if (ix.cols.length === 1 && ix.cols[0].toLowerCase() === 'id') continue; // PK on id allowed
      if (ix.cols.includes(ld.flagField)) {
        push(target, tb.startLine, `表【${tb.name}】唯一索引【${ix.raw}】禁止直接使用 ${ld.flagField}（同值删除一次后无法再次插入同名业务键；必须用 delete_token）`);
      } else if (hasFlag && !ix.cols.includes(ld.tokenField)) {
        // Other unique indexes on a logically-deleted table must include delete_token so soft-deleted history rows don't collide
        if (!ix.cols.includes('id')) {
          push(target, tb.startLine, `逻辑删除表【${tb.name}】业务唯一索引必须包含 ${ld.tokenField}（当前=${ix.cols.join(',')}），否则删除后无法重建同名业务键`);
        }
      }
    }
  };

  const scanSqlText = (sql: string, target: Doc | string, offsetLine: number) => {
    for (const tb of extractCreateTables(sql, offsetLine)) checkTableBlock(tb, target);
  };

  // 1. Scan DB docs: fenced sql blocks + §3 字段定义 tables + §4 索引设计 tables + §2 表清单
  for (const d of (opts.docs || ctx.docs)) {
    if (d.type !== 'DB') continue;
    const rawLines = d.raw.split('\n');
    let inSqlFence = false;
    let fenceStart = 1;
    let buf: string[] = [];
    for (let i = 0; i < rawLines.length; i++) {
      const l = rawLines[i];
      if (!inSqlFence && /^```\s*(sql|mysql|ddl)\b/i.test(l)) {
        inSqlFence = true; fenceStart = i + 2; buf = [];
      } else if (inSqlFence && /^```\s*$/.test(l.trim())) {
        scanSqlText(buf.join('\n'), d, fenceStart);
        inSqlFence = false; buf = [];
      } else if (inSqlFence) {
        buf.push(l);
      }
    }
    if (inSqlFence && buf.length) scanSqlText(buf.join('\n'), d, fenceStart);

    // Inline / prose forbidden prefixes & t_ table tokens in 表名 columns
    for (const t of d.tables) {
      const ti = colIndex(t.headers, '表名');
      if (ti >= 0) {
        for (const r of nonAllDashRows(t)) {
          const rawTbl = (r.cells[ti] || '').trim().replace(/`/g, '');
          const tbl = rawTbl.split('（')[0].split(' ')[0].trim();
          for (const fp of DB_CONTRACT.forbiddenTablePrefixes) {
            if (tbl.toLowerCase().startsWith(fp) && tbl.length > fp.length) {
              push(d, r.line, `表清单/表名使用了禁用前缀 ${fp}：${tbl}`);
            }
          }
          if (tbl && /^[a-z][a-z0-9_]*$/.test(tbl) && !new RegExp(DB_CONTRACT.tableNamePattern).test(tbl)) {
            push(d, r.line, `表名【${tbl}】不符合命名规则 ${DB_CONTRACT.tableNamePattern}`);
          }
        }
      }
    }

    // §3 field tables & §4 index tables cross-check (logical delete 方案 A in MD tables too)
    // Group field declarations by table (explicit 表/表名 column when present, else one logical table per field table)
    // instead of pooling all field names across tables (prevents cross-table false positives / false negatives).
    const fieldTables = d.tables.filter(t => colIndex(t.headers, '字段') >= 0 && colIndex(t.headers, '类型') >= 0 && colIndex(t.headers, '索引名') < 0);
    const indexTables = d.tables.filter(t => colIndex(t.headers, '索引名') >= 0 || (colIndex(t.headers, '字段') >= 0 && colIndex(t.headers, '类型') >= 0 && colIndex(t.headers, '表') >= 0));
    interface FieldGroup { tableName: string; fields: Set<string>; line: number; }
    const fieldGroups: FieldGroup[] = [];
    for (const t of fieldTables) {
      const fi = colIndex(t.headers, '字段');
      const ti = colAny(t.headers, ['类型']);
      const tbi = colAny(t.headers, ['表', '表名', '所属表']);
      const rows = nonAllDashRows(t);
      const groupMap = new Map<string, FieldGroup>();
      for (const r of rows) {
        const fn = (r.cells[fi] || '').trim().replace(/`/g, '');
        if (!fn) continue;
        const tblName = tbi >= 0 ? (r.cells[tbi] || '').trim().replace(/`/g, '').split(/[（\s]/)[0] : '';
        const key = tblName || '__single__';
        if (!groupMap.has(key)) groupMap.set(key, { tableName: tblName || '', fields: new Set<string>(), line: r.line || t.startLine || 1 });
        const g = groupMap.get(key)!;
        g.fields.add(fn);
        if (fn === DB_CONTRACT.logicalDelete.flagField) {
          const tp = ti >= 0 ? (r.cells[ti] || '').trim().toLowerCase() : '';
          if (!new RegExp(DB_CONTRACT.logicalDelete.flagTypePattern).test(tp)) {
            push(d, r.line, `字段表【is_deleted】类型应为 tinyint，实际=${tp}`);
          }
        }
      }
      if (groupMap.size === 0) continue;
      // Tables without explicit 表 column: each field table is treated as one table; with explicit 表 column, merge rows by table across all field tables.
      for (const [key, g] of groupMap) {
        if (key === '__single__') {
          fieldGroups.push(g);
        } else {
          const existing = fieldGroups.find(x => x.tableName && x.tableName.toLowerCase() === g.tableName.toLowerCase());
          if (existing) { for (const f of g.fields) existing.fields.add(f); }
          else fieldGroups.push(g);
        }
      }
    }
    for (const g of fieldGroups) {
      const hasFlag = g.fields.has(DB_CONTRACT.logicalDelete.flagField);
      const hasToken = g.fields.has(DB_CONTRACT.logicalDelete.tokenField);
      const label = g.tableName ? `表【${g.tableName}】字段表` : 'DB 字段表';
      if (hasFlag && !hasToken) {
        push(d, g.line, `${label}声明了 ${DB_CONTRACT.logicalDelete.flagField} 但未声明配套的 ${DB_CONTRACT.logicalDelete.tokenField}`);
      } else if (hasToken && !hasFlag) {
        push(d, g.line, `${label}声明了 ${DB_CONTRACT.logicalDelete.tokenField} 但未声明配套的 ${DB_CONTRACT.logicalDelete.flagField}`);
      }
    }
    const anyGroupHasFlag = fieldGroups.some(g => g.fields.has(DB_CONTRACT.logicalDelete.flagField));
    const unboundGroups = fieldGroups.filter(g => !g.tableName);
    const fieldsForIndexTable = (tblCell: string): Set<string> | null => {
      const name = String(tblCell || '').trim().replace(/`/g, '').split(/[（\s]/)[0];
      if (name) {
        const named = fieldGroups.find(g => g.tableName && g.tableName.toLowerCase() === name.toLowerCase());
        if (named) return named.fields;
      }
      if (fieldGroups.length === 1) return fieldGroups[0].fields;
      if (unboundGroups.length === 1) return unboundGroups[0].fields;
      if (!name && unboundGroups.length > 0) {
        const merged = new Set<string>();
        for (const g of unboundGroups) for (const f of g.fields) merged.add(f);
        return merged;
      }
      return null;
    };
    for (const t of indexTables) {
      const fi = colIndex(t.headers, '字段');
      const tyi = colIndex(t.headers, '类型');
      const tbi = colAny(t.headers, ['表', '表名', '所属表']);
      if (fi < 0 || tyi < 0) continue;
      for (const r of nonAllDashRows(t)) {
        const fcell = (r.cells[fi] || '').trim().replace(/`/g, '');
        const tcell = (r.cells[tyi] || '').trim();
        if (!/唯一|unique/i.test(tcell)) continue;
        const cols = fcell.split(/[,，、+]/).map(s => s.trim()).filter(Boolean);
        if (cols.includes(DB_CONTRACT.logicalDelete.flagField)) {
          push(d, r.line, `索引表唯一索引字段包含 ${DB_CONTRACT.logicalDelete.flagField}（${fcell}）——必须改为使用 delete_token`);
          continue;
        }
        const tblCell = tbi >= 0 ? (r.cells[tbi] || '').trim() : '';
        const groupFields = fieldsForIndexTable(tblCell);
        const tableHasFlag = groupFields ? groupFields.has(DB_CONTRACT.logicalDelete.flagField) : anyGroupHasFlag;
        if (tableHasFlag && !cols.includes(DB_CONTRACT.logicalDelete.tokenField)) {
          push(d, r.line, `逻辑删除表的唯一索引（${fcell}）未包含 delete_token，删除旧行后将阻塞同名新记录`);
        }
      }
    }
  }

  // 2. Scan .sql migration files. With explicit --path, limit SQL scanning to explicitly provided .sql files/dirs;
  // without --path, scan conventional migration directories.
  let explicitSqlScanned = false;
  for (const p of opts.explicitPaths || []) {
    const abs = path.isAbsolute(p) ? p : path.resolve(ctx.repoRoot, p);
    if (!fs.existsSync(abs)) continue;
    const st = fs.statSync(abs);
    if (st.isDirectory()) {
      explicitSqlScanned = true;
      scanSqlDir(abs, ctx, push);
    } else if (abs.toLowerCase().endsWith('.sql')) {
      explicitSqlScanned = true;
      scanSqlText(fs.readFileSync(abs, 'utf8'), path.relative(ctx.repoRoot, abs).replace(/\\/g, '/'), 1);
    }
  }
  if (!explicitSqlScanned) {
    if (opts.scanSqlDirs ?? ((opts.explicitPaths || []).length === 0)) {
      if (opts.scanSqlDirs !== false) {
        for (const dirRel of ['db', 'sql', 'migrations', 'src/main/resources/db']) {
          scanSqlDir(path.join(ctx.repoRoot, dirRel), ctx, push);
        }
      }
    }
  }

  return out;
}

function scanSqlDir(dir: string, ctx: RepoContext, push: (t: string, l: number, m: string) => void) {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) scanSqlDir(full, ctx, push);
    else if (e.name.toLowerCase().endsWith('.sql')) {
      scanSqlTextFiles(full, ctx, push);
    }
  }
}

function scanSqlTextFiles(absPath: string, ctx: RepoContext, push: (t: string, l: number, m: string) => void) {
  const rel = path.relative(ctx.repoRoot, absPath).replace(/\\/g, '/');
  const raw = fs.readFileSync(absPath, 'utf8');
  for (const tb of extractCreateTables(raw, 1)) {
    // Reuse logic by creating a synthetic check call via minimal wrapper: call exported helper logic below
    checkStandaloneBlock(tb, rel, push);
  }
}

function checkStandaloneBlock(tb: CreateTableBlock, rel: string, push: (t: string, l: number, m: string) => void) {
  const ld = DB_CONTRACT.logicalDelete;
  for (const fp of DB_CONTRACT.forbiddenTablePrefixes) {
    if (tb.name.toLowerCase().startsWith(fp)) push(rel, tb.startLine, `迁移 SQL 表名【${tb.name}】使用禁用前缀 ${fp}`);
  }
  const hasFlag = tb.columns.has(ld.flagField);
  const hasToken = tb.columns.has(ld.tokenField);
  if (hasFlag !== hasToken) push(rel, tb.startLine, `迁移表【${tb.name}】is_deleted 与 delete_token 未成对出现`);
  if (hasFlag) {
    const flag = tb.columns.get(ld.flagField)!;
    const tok = tb.columns.get(ld.tokenField)!;
    if (!new RegExp(ld.flagTypePattern).test(flag.typeText) || flag.defaultVal !== '0') push(rel, tb.startLine, `表 ${tb.name} is_deleted 类型/默认值不符方案 A`);
    if (!new RegExp(ld.tokenTypePattern).test(tok.typeText) || tok.defaultVal !== '0') push(rel, tb.startLine, `表 ${tb.name} delete_token 类型/默认值不符方案 A`);
  }
  for (const ix of tb.indexes) {
    if (ix.unique && !(ix.cols.length === 1 && ix.cols[0] === 'id')) {
      if (ix.cols.includes('is_deleted')) push(rel, tb.startLine, `迁移 SQL 唯一索引含 is_deleted（${ix.raw}）`);
      else if (hasFlag && !ix.cols.includes('delete_token') && !ix.cols.includes('id')) push(rel, tb.startLine, `迁移 SQL 唯一索引未含 delete_token（${ix.raw}）`);
    }
  }
}

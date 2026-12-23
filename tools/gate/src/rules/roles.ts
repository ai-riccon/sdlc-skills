import { colAny } from '../rule-utils';
import { RepoContext } from '../doc-model';
import { finding } from '../finding';
import type { Finding } from '../types';
import { nonAllDashRows } from '../rule-utils';

export function runRoleRegistryRules(ctx: RepoContext): Finding[] {
  const out: Finding[] = [];
  // Refresh roles set including full raw strings from MOD 角色 columns (already loaded in context)
  for (const d of ctx.docs) {
    if (d.type !== 'FEAT' || d.status === 'deprecated') continue;
    for (const t of d.tables) {
      const acIdCol = t.headers.findIndex(h => h === '编号' || h.startsWith('编号（'));
      if (acIdCol < 0) continue;
      const colsToScan: number[] = [];
      for (const n of ['前提', '前置条件', '操作', '预期结果']) {
        const i = t.headers.findIndex(h => h === n || h.startsWith(n + '（'));
        if (i >= 0) colsToScan.push(i);
      }
      if (colsToScan.length === 0) continue;

      for (const r of nonAllDashRows(t)) {
        const acId = (r.cells[acIdCol] || '').trim() || '(AC)';
        const foundRoles = new Set<string>();
        for (const ci of colsToScan) {
          const txt = String(r.cells[ci] || '');
          // 仅安全管理员与超级管理员可操作 / 仅限 A 或 B 可操作
          for (const m of txt.matchAll(/仅(?:限)?([^，。；：:，\n]{2,40}?)可操作/g)) {
            splitRoleNames(m[1]).forEach(x => foundRoles.add(x));
          }
          // 角色为「安全管理员」 / 角色是"审计员"
          for (const m of txt.matchAll(/角色(?:为|是)?[「『“"']([^」』”"']{1,40})[」』”"']/g)) {
            splitRoleNames(m[1]).forEach(x => foundRoles.add(x));
          }
        }
        for (const role of foundRoles) {
          if (role.length < 2) continue;
          if (role === '无角色' || role === '任何人' || role === '公开用户') {
            if (!ctx.roles.has(role)) {
              out.push(finding('SEM-ROLE-REGISTRY', d, r.line, `AC【${acId}】引用了未登记角色【${role}】（需在 MOD 权限矩阵角色列或 .sdlc/roles.yaml 显式登记，避免权限主体语义漂移）`));
            }
            continue;
          }
          if (!ctx.roles.has(role)) {
            out.push(finding('SEM-ROLE-REGISTRY', d, r.line, `AC【${acId}】引用了未注册的角色名称【${role}】：必须出现在 MOD 权限矩阵的“角色”列或项目 .sdlc/roles.yaml 角色词典中`, { expected: Array.from(ctx.roles).slice(0, 12).join(' / ') || '.sdlc/roles.yaml 中的角色', actual: role }));
          }
        }
      }
    }
  }
  return out;
}

function splitRoleNames(s: string): string[] {
  return s.split(/与|、|和|,|，|或|及|\s+/)
    .map(x => x.trim().replace(/^['「『“"]+|['」』”"]+$/g, ''))
    .filter(Boolean);
}

import { RULE_MAP } from './contracts';
import type { Finding } from './types';
import type { Doc } from './doc-model';

export function finding(
  ruleId: string,
  target: Doc | { relPath: string } | string,
  line: number,
  message: string,
  extra: Partial<Finding> = {}
): Finding {
  const meta = RULE_MAP.get(ruleId) || { severity: 'error' };
  const relPath = typeof target === 'string' ? target : target.relPath;
  return {
    rule_id: ruleId,
    severity: (extra.severity || meta.severity || 'error') as 'error' | 'warning',
    file: relPath,
    line: Math.max(1, Math.floor(line || 1)),
    column: extra.column || 1,
    message,
    ...(extra.expected !== undefined ? { expected: String(extra.expected) } : {}),
    ...(extra.actual !== undefined ? { actual: String(extra.actual) } : {}),
    ...(extra.fix !== undefined ? { fix: extra.fix } : {})
  };
}

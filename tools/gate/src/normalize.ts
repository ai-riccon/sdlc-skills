import crypto from 'node:crypto';
import YAML from 'yaml';

export function normalizeText(input: string): string {
  const s = String(input ?? '').replace(/\r\n?/g, '\n').normalize('NFC');
  const lines = s.split('\n').map(l => l.replace(/[ \t]+$/g, ''));
  let out = lines.join('\n');
  out = out.replace(/\n*$/g, '') + '\n';
  return out;
}

export function normalizeLfOnly(input: string): string {
  return String(input ?? '').replace(/\r\n?/g, '\n').normalize('NFC');
}

export function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

export function sha256Normalized(input: string): string {
  return 'sha256:' + sha256Hex(normalizeText(input));
}

export function hash12Normalized(input: string): string {
  return sha256Hex(normalizeText(input)).slice(0, 12);
}

export function stripHashPrefix(h: string | undefined | null): string {
  return String(h || '').replace(/^sha256:/i, '').trim().toLowerCase();
}

export function isoNowPlus8(): string {
  // Format current instant in Asia/Shanghai (+08:00 fixed offset for China standard time)
  const now = new Date(Date.now() + 8 * 3600 * 1000);
  const iso = now.toISOString().replace('Z', '+08:00');
  return iso.replace(/\.\d{3}/, '');
}

const RESERVED_ORDER = [
  'schema_version', 'doc_type', 'code', 'template_version', 'status', 'version', 'author', 'updated_at',
  'review_mode', 'review_decision', 'review', 'target_code', 'reviewed_target_sha256', 'exception_ids',
  'write_scope', 'doc_scope', 'allowed_commands', 'denied_actions', 'environment', 'skill_run_id', 'upstream', 'legacy_review', 'approval'
];

export function orderedFrontmatter(obj: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {};
  for (const k of RESERVED_ORDER) {
    if (Object.prototype.hasOwnProperty.call(obj, k) && obj[k] !== undefined) {
      out[k] = obj[k];
    }
  }
  const restKeys = Object.keys(obj).filter(k => !RESERVED_ORDER.includes(k)).sort();
  for (const k of restKeys) {
    if (obj[k] !== undefined) out[k] = obj[k];
  }
  return out;
}

export function stringifyFrontmatter(obj: Record<string, any>): string {
  const ordered = orderedFrontmatter(obj);
  return YAML.stringify(ordered, { lineWidth: 0, defaultStringType: 'PLAIN', defaultKeyType: 'PLAIN' });
}

export interface SplitDoc {
  hasFrontmatter: boolean;
  frontmatter: Record<string, any>;
  body: string;
  bodyOffsetLine: number; // number of lines before body (0-based count to add to body 1-based line)
  yamlText: string;
}

export function splitFrontmatter(raw: string): SplitDoc {
  const text = normalizeLfOnly(raw);
  const lines = text.split('\n');
  if (lines.length > 0 && lines[0].trim() === '---') {
    for (let i = 1; i < Math.min(lines.length, 400); i++) {
      if (lines[i].trim() === '---') {
        const yamlText = lines.slice(1, i).join('\n');
        let fm: Record<string, any> = {};
        try {
          const parsed = YAML.parse(yamlText);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) fm = parsed;
        } catch {
          fm = {};
        }
        const afterClose = lines.slice(i + 1).join('\n');
        const body = afterClose.replace(/^\n+/, '');
        const nlOnlyLines = (afterClose.match(/^\n*/)?.[0].length || 0);
        const bodyOffset = (i + 1) + nlOnlyLines;
        return { hasFrontmatter: true, frontmatter: fm, body, bodyOffsetLine: bodyOffset, yamlText };
      }
    }
  }
  return { hasFrontmatter: false, frontmatter: {}, body: text, bodyOffsetLine: 0, yamlText: '' };
}

// Keys excluded from canonical content hash so review/approve state transitions don't invalidate reviewed hash:
// - status (draft -> effective transition by approve)
// - approval (written by approve itself)
// - review.decision, review.report, review.report_sha256 (written by review-submit / approve linkage)
// - review_decision on REVIEW linkage summary lines (mirror lines excluded separately)
export function canonicalHashPayload(raw: string): string {
  const sp = splitFrontmatter(raw);
  let fmYaml = '';
  if (sp.hasFrontmatter || Object.keys(sp.frontmatter).length > 0) {
    const clone: Record<string, any> = JSON.parse(JSON.stringify(sp.frontmatter || {}));
    clone.approval = null;
    delete clone.status;
    // Gate-injected provenance, not agent-authored content: never allowed to invalidate review hash.
    delete clone.skill_run_id;
    // Derived upstream snapshot hashes are checked explicitly (approve step4 / UPSTREAM-STALE),
    // never folded into own content hash (avoids mutual-upstream hash feedback cycles).
    delete clone.upstream;
    if (clone.review && typeof clone.review === 'object') {
      const r: Record<string, any> = { ...clone.review };
      delete r.decision;
      delete r.report;
      delete r.report_sha256;
      clone.review = r;
    }
    fmYaml = stringifyFrontmatter(clone);
  }
  // Body: drop summary status/decision lines which are derived from frontmatter status/approval
  const bodyLines = sp.body.split('\n').filter(line => {
    return !/^\*\*(状态|文档状态|评审\/确认|评审结论)\*\*\s*[：:]/.test(line);
  });
  const canonical = (fmYaml ? `---\n${fmYaml}---\n\n` : '') + bodyLines.join('\n');
  return normalizeText(canonical);
}

export function computeContentHash(raw: string): string {
  return sha256Normalized(canonicalHashPayload(raw));
}

export function computeFileBytesHash(raw: string): string {
  return sha256Normalized(raw);
}

export function writeYamlFrontmatterBlock(fm: Record<string, any>, bodyWithSummary: string): string {
  const cleanBody = normalizeLfOnly(bodyWithSummary).replace(/^\n+/, '');
  return normalizeText(`---\n${stringifyFrontmatter(fm)}---\n\n${cleanBody}`);
}

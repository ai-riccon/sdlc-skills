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

export function computeContentHash(raw: string): string {
  return sha256Normalized(raw);
}

export function stripHashPrefix(h: string | undefined | null): string {
  return String(h || '').replace(/^sha256:/i, '').trim().toLowerCase();
}

export interface SplitDoc {
  hasFrontmatter: boolean;
  frontmatter: Record<string, any>;
  body: string;
  bodyOffsetLine: number;
  yamlText: string;
  parseError: string | null;
}

export function splitFrontmatter(raw: string): SplitDoc {
  const text = normalizeLfOnly(raw);
  const lines = text.split('\n');
  if (lines.length > 0 && lines[0].trim() === '---') {
    for (let i = 1; i < Math.min(lines.length, 400); i++) {
      if (lines[i].trim() === '---') {
        const yamlText = lines.slice(1, i).join('\n');
        let fm: Record<string, any> = {};
        let parseError: string | null = null;
        try {
          const parsed = YAML.parse(yamlText);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) fm = parsed;
          else if (parsed !== null && parsed !== undefined) parseError = 'frontmatter YAML 顶层必须为对象';
        } catch (e: any) {
          parseError = String(e && e.message ? e.message : e);
          fm = {};
        }
        const afterClose = lines.slice(i + 1).join('\n');
        const body = afterClose.replace(/^\n+/, '');
        const nlOnlyLines = (afterClose.match(/^\n*/)?.[0].length || 0);
        const bodyOffset = (i + 1) + nlOnlyLines;
        return { hasFrontmatter: true, frontmatter: fm, body, bodyOffsetLine: bodyOffset, yamlText, parseError };
      }
    }
  }
  return { hasFrontmatter: false, frontmatter: {}, body: text, bodyOffsetLine: 0, yamlText: '', parseError: null };
}

export function normalizeDocText(text: string): string {
  const s = normalizeLfOnly(text);
  return s.split('\n').map(l => l.replace(/[ \t]+$/g, '')).join('\n').replace(/\n*$/g, '') + '\n';
}

export function serializeFrontmatter(fm: Record<string, any>): string {
  return YAML.stringify(fm, { lineWidth: 0 });
}

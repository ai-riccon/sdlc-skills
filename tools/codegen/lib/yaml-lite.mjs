// Minimal deterministic YAML serializer for JSON-compatible values (objects, arrays, strings, numbers, booleans, null).
// Produces block-style YAML accepted by YAML 1.2 parsers (including the `yaml` package used by sdlc-gate).

const PLAIN_SAFE = /^[A-Za-z_\u4e00-\u9fa5][A-Za-z0-9_\-\u4e00-\u9fa5\/\. ]*$/;
const RESERVED_WORDS = new Set(['true', 'false', 'null', 'yes', 'no', 'on', 'off', '~', 'nan', 'inf']);

function isPlainObj(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

export function formatScalar(v) {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : JSON.stringify(String(v));
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  const s = String(v);
  if (s === '' || s !== s.trim()) return JSON.stringify(s);
  const low = s.toLowerCase();
  if (RESERVED_WORDS.has(low)) return JSON.stringify(s);
  if (PLAIN_SAFE.test(s) && !s.includes(': ') && !s.includes(' #') && !s.endsWith(':')) return s;
  return JSON.stringify(s);
}

function isScalar(v) {
  return v === null || typeof v !== 'object';
}

function emitObjectLines(obj, indent) {
  const pad = ' '.repeat(indent);
  const lines = [];
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue;
    const key = PLAIN_SAFE.test(k) && !k.includes(' ') ? k : JSON.stringify(k);
    if (isScalar(v)) {
      lines.push(`${pad}${key}: ${formatScalar(v)}`);
    } else if (Array.isArray(v) && v.length === 0) {
      lines.push(`${pad}${key}: []`);
    } else if (isPlainObj(v) && Object.keys(v).length === 0) {
      lines.push(`${pad}${key}: {}`);
    } else {
      lines.push(`${pad}${key}:`);
      lines.push(...emitValueLines(v, indent + 2));
    }
  }
  return lines;
}

function emitValueLines(v, indent) {
  const pad = ' '.repeat(indent);
  if (isScalar(v)) return [`${pad}${formatScalar(v)}`];
  if (Array.isArray(v)) {
    const lines = [];
    for (const item of v) {
      if (isScalar(item)) {
        lines.push(`${pad}- ${formatScalar(item)}`);
      } else if (isPlainObj(item)) {
        const entries = Object.entries(item).filter(([, val]) => val !== undefined);
        if (entries.length === 0) {
          lines.push(`${pad}- {}`);
          continue;
        }
        // Emit first key inline after '- ', remaining keys aligned under it
        const first = emitObjectLines(item, indent + 2);
        const firstLine = first[0].slice(indent + 2);
        lines.push(`${pad}- ${firstLine}`);
        for (const rest of first.slice(1)) {
          // Keep multi-line values of first key at their original deeper indentation
          if (rest.startsWith(' '.repeat(indent + 2))) lines.push(rest);
          else lines.push(rest);
        }
      } else {
        lines.push(`${pad}-`);
        lines.push(...emitValueLines(item, indent + 2));
      }
    }
    return lines;
  }
  return emitObjectLines(v, indent);
}

export function toYaml(obj) {
  return emitObjectLines(obj, 0).join('\n') + '\n';
}

export interface Finding {
  rule_id: string;
  severity: 'error' | 'warning';
  file: string;
  line: number;
  column: number;
  message: string;
  expected?: string;
  actual?: string;
  doc_version?: string;
  fix?: string;
}

export interface GateResult {
  ok: boolean;
  exitCode: number;
  command: string;
  checkedCount: number;
  files: string[];
  findings: Finding[];
  durationMs?: number;
  extra?: Record<string, unknown>;
}

export interface CheckOptions {
  repoRoot: string;
  paths?: string[];
  junit?: string;
  requireComplete?: boolean;
  failOnWarn?: boolean;
  task?: string;
  base?: string;
  branch?: string;
  all?: boolean;
  callerPackVersion?: string;
  requireKitManifest?: boolean;
  allowEmpty?: boolean;
  filesOverride?: Map<string, string>; // absPath -> content ('' means deleted in virtual check)
  includeTraceInLint?: boolean;
}

export interface TableRow {
  cells: string[];
  line: number;
  raw: string;
}

export interface DocTable {
  headers: string[];
  rows: TableRow[];
  section: string; // exact H2 title text (without leading '## ') or '' if before first H2
  subSection: string; // nearest preceding heading text (any level <=4) within section
  anchor: string | null; // value from <!-- table:anchor --> without 'table:' prefix
  startLine: number; // 1-based absolute file line
  startOffset: number; // offset in body markdown
  endOffset: number;
  raw: string;
}

export interface SectionNode {
  title: string; // text without leading ##
  rawTitle: string; // original markdown line
  level: number;
  startLine: number;
  startOffset: number; // start of heading node in body
  bodyStartOffset: number; // right after heading line
  endOffset: number; // start of next heading with level <= this.level (or end of body)
  inner: string; // body slice excluding heading line
}

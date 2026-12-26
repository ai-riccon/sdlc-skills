export interface Finding {
  rule_id: string;
  severity: 'error' | 'warning';
  file: string;
  line: number;
  column: number;
  message: string;
  expected?: string;
  actual?: string;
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

export interface TableRow {
  cells: string[];
  line: number;
  raw: string;
}

export interface DocTable {
  headers: string[];
  rows: TableRow[];
  section: string;
  anchor: string | null;
  startLine: number;
  startOffset: number;
  endOffset: number;
  raw: string;
}

export interface SectionNode {
  title: string;
  rawTitle: string;
  level: number;
  startLine: number;
  startOffset: number;
  bodyStartOffset: number;
  endOffset: number;
  inner: string;
}

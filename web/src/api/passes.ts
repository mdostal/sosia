// Types for automatic acceptance (story rt-27b, PANT-4792): GET /api/auto and POST /api/auto/*.
export type AutoLevel = "careful" | "wide";

export interface AutoSettings {
  enabled: boolean;
  level: AutoLevel;
}

export interface AutoLook extends AutoSettings {
  open: boolean;
  /** Lines: what a pass would take; what needs the owner; one source so far; undone by the owner; everything else. `openDates`: of those it would take, how many leave a date open. */
  counts: {
    take: number;
    conflicts: number;
    oneSource: number;
    undone: number;
    other: number;
    openDates: number;
  };
  examples: Array<{
    kind: string;
    name: string;
    employer: string;
    sources: number;
    from: string | null;
    to: string | null;
  }>;
}

export interface AutoPass {
  pass: number;
  level: AutoLevel;
  taken: number;
  stopped: boolean;
}

/** Which lines of the log: one, those at an employer on file, those of one pass, or all. */
export type AutoWhich = { line: number } | { job: number } | { pass: number } | { all: true };

export interface LeftLine {
  id: number;
  name: string | null;
  reason: string;
}

export type LeftOutWhy = "held" | "forgotten" | "refused" | "one source";

export interface LeftOut {
  name: string | null;
  why: LeftOutWhy;
}

export interface UndoProgress {
  done: number;
  total: number;
  undone: number;
  kept: number;
  left: number;
}

export interface AutoUndo {
  undone: number[];
  press: string;
  kept: LeftLine[];
  left: number;
  stopped: boolean;
}

export interface AutoAgain {
  taken: number;
  leftOut: LeftOut[];
  left: LeftLine[];
  stopped: boolean;
}

export interface AutoLogPass {
  id: number;
  startedAt: string;
  finishedAt: string | null;
  level: AutoLevel;
  ruleVersion: string;
  accepted: number;
  inUse: number;
  status: "running" | "done" | "stopped";
}

export interface AutoLogLine {
  id: number;
  pass: number;
  kind: string;
  state: "active" | "undone";
  link: string | null;
  name: string | null;
  employer: string | null;
  sources: number;
  openDates: string[];
  at: string;
}

export interface AutoLog extends AutoSettings {
  /** Whether passes may run in this release. */
  open: boolean;
  passes: AutoLogPass[];
  lines: AutoLogLine[];
  /** Give it back as `before` for the next page. */
  next: number | null;
}

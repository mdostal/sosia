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
  /** Of the lines a pass would take, how many of each kind (role, project, skill, tie, ...). */
  countsByKind: Record<string, number>;
  /** How many more lines "wide" would take in compared with "careful". */
  wideWouldAdd: number;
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

export interface AutoSetResult extends AutoSettings {
  /** Present when turning the switch on ran a pass. */
  pass?: AutoPass;
  /** Present when the setting was persisted, the pass failed, and the setting could not be reverted. */
  runError?: string;
}

export interface AutoNoticeInfo {
  /** First pass that took lines in. */
  pass: number;
  /** Number of lines taken in during that pass. */
  taken: number;
}

/** Which lines of the log: one, those at an employer on file (optionally within one pass), those of one pass, or all. */
export type AutoWhich = { line: number } | { job: number; pass?: number } | { pass: number } | { all: true };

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

export interface AutoLogSource {
  link: string;
  title: string;
  place: string | null;
  passage: string;
}

export interface AutoLogJob {
  /** Stable key for selecting this job within its pass. */
  key: string;
  pass: number;
  /** Employer career_node id when on file, else null. */
  jobId: number | null;
  /** Live employer name, or "No employer named". */
  name: string;
  count: number;
  inUse: number;
  minSources: number;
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
  jobs: AutoLogJob[];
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
  /** Present on undone lines so the screen can ask to take it in again. */
  press: string | null;
  /** True when an active line's sources collapsed into one family since it was taken in. */
  oneSourceNow: boolean;
  /** Date range read live, or null (always null when held). */
  when: string | null;
  /** Employer career_node id when on file and unheld, else null. */
  jobId: number | null;
  /** Matches AutoLogJob.key for this line's pass. */
  jobKey: string;
  /** Unheld sources for this line, opening in SourcePanel (always empty when held). */
  sourcesList: AutoLogSource[];
}

export interface AutoLog extends AutoSettings {
  /** Whether passes may run in this release. */
  open: boolean;
  passes: AutoLogPass[];
  lines: AutoLogLine[];
  /** Give it back as `before` for the next page. */
  next: number | null;
  /** Waiting lines left for the owner because sources disagree. */
  disputedCount: number;
  /** Total lines across all passes. */
  totalLines: number;
  /** Total active lines across all passes. */
  totalInUse: number;
  /** Total passes in the log. */
  totalPasses: number;
  /** ISO timestamp when automatic acceptance was turned off, or null. */
  offSince: string | null;
  /** First-time Home notice for the first pass that took lines in, or null once answered (or on a copy). */
  notice: AutoNoticeInfo | null;
}

/** What the owner says of a line taken in automatically (rt-86). "Later" is no rating. */
export const AUTO_RATINGS = ["right", "wrong", "not_sure"] as const;
export type AutoRating = (typeof AUTO_RATINGS)[number];
/** Why a line was wrong; only with "wrong", and never needed. */
export const AUTO_REASONS = ["wrong_date", "wrong_employer", "not_me", "doubled", "says_too_much", "other"] as const;
export type AutoReason = (typeof AUTO_REASONS)[number];

/** One card of a hand to judge: an active, unheld, undisputed line that has no rating yet. */
export interface JudgeLine {
  id: number;
  pass: number;
  kind: string;
  link: string | null;
  name: string;
  employer: string | null;
  /** The job the line is filed under (or the words for no employer). */
  job: string;
  when: string | null;
  sources: number;
  sourcesList: AutoLogSource[];
  at: string;
  level: AutoLevel;
}

export interface JudgeHand {
  /** Up to 20 lines, newest pass first, kinds mixed; empty when fewer than 5 are open. */
  lines: JudgeLine[];
  /** Ratings given so far, of lines still on file. */
  rated: number;
  right: number;
  /** Lines open to judge now. */
  open: number;
  /** Past 20 ratings of the level in use and under 9 in 10 right, the tally suggests careful. The owner chooses. */
  suggest: AutoLevel | null;
}

export interface AutoRated {
  rating: AutoRating;
  reason: AutoReason | null;
  /** Why "wrong" kept the line as it stands: the owner worked on it since. Nothing on the fact changed. */
  kept?: string;
}

export interface AutoRatingBack {
  /** The line is in use again, as before the rating. */
  back: boolean;
  /** Why the line could not be taken in again, when it could not. */
  left?: LeftLine;
}

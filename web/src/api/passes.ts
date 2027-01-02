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
  /** How many of them went in with an answer of the owner's. */
  answered: number;
}

/** Which lines of the log: one, those at an employer on file (optionally within one pass), those of one pass, or all. */
export type AutoWhich = { line: number } | { job: number; pass?: number } | { pass: number } | { all: true };

export interface LeftLine {
  id: number;
  name: string | null;
  reason: string;
}

export type LeftOutWhy = "held" | "forgotten" | "refused" | "employer refused" | "one source";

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
  /** The other places of the same source that say it. */
  more?: AutoLogSource[];
}

export type AutoRating = "right" | "wrong" | "not_sure";
export type AutoReason = "wrong_date" | "wrong_employer" | "not_me" | "doubled" | "says_too_much" | "other";

/** One line of a hand (rt-86): what was taken in, for which job, and its papers. Never a held or a disputed one. */
export interface JudgeLine {
  id: number;
  pass: number;
  level: AutoLevel;
  kind: string;
  name: string;
  employer: string | null;
  when: string | null;
  link: string;
  /** False when the fact was on file before and the pass only added papers: "wrong" takes those out, and the fact stays. */
  made: boolean;
  /** How many things that came in with it rest only on it, and go with it when it is wrong. */
  under: number;
  /** Why "wrong" would not take it out now, or null. */
  keeps: string | null;
  /** The two ends of a tie. */
  ends: { from: string; to: string; fromKind: string; toKind: string; relation: string } | null;
  sourcesList: AutoLogSource[];
}

export interface JudgeHand {
  /** Up to 20, or empty when fewer than five are open. */
  lines: JudgeLine[];
  rated: number;
  right: number;
  /** How many could be judged now. */
  open: number;
  /** Enough lines taken in at wide were judged, and too few of them were right. */
  careful: boolean;
}

/** A card that is left of a hand, as it stands after an answer: what "wrong" would do to it now. */
export type JudgeRest = Pick<JudgeLine, "id" | "under" | "keeps">;

/** POST /api/auto/rate. `also`: the other lines that went out with a wrong one, `under` how many things they say. `kept`: why it stays. `stays`: it was on file before, so only what was added is out. */
export interface AutoRated {
  rating: AutoRating;
  also?: number[];
  under?: number;
  /** The cards asked about that can still be judged. Absent when nothing was asked, or it could not be read. */
  rest?: JudgeRest[];
  kept?: string;
  stays?: true;
}

/** POST /api/auto/rate/back. `left`: how many lines that rested on it did not come back, and `out` which. */
export interface AutoRatedBack {
  left: number;
  out?: number[];
  rest?: JudgeRest[];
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
  /** What the owner said of it, or null (always null when held). */
  rating: AutoRating | null;
  /** Whether the owner's yes is on file for it now. */
  yes: boolean;
  /** They judged it right, and that yes went with a paper that was forgotten. */
  yesWent: boolean;
  /** Why a line they judged wrong is still in use, or null. */
  kept: string | null;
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

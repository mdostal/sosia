// What the /api/spans routes answer (src/app/routes/spans.ts). src/spans.ts says what each field means.
/** One skill at one work. A `skill` or `work` below zero is not on file, or not certain: minus the oldest suggestion that names it. */
export interface Span {
  skill: number;
  from: string | null;
  to: string | null;
  /** "unknown": the end is not on file. Draw the start period only, never to today. */
  end: "known" | "ongoing" | "unknown";
  /** `outline_some`: some time in these years, which are the employer's. */
  draw: "filled" | "outline" | "outline_some" | "none";
  work: number;
  /** The link of the work. `sosia:suggestion/<id>` when it is not on file: nothing opens there. */
  via: string;
  viaName: string;
  state: "yes" | "taken_in" | "waits" | "denied" | "held";
  fromGigradar: boolean;
  /** Sources name different years for the work. */
  conflict: boolean;
  edge: number | null;
  suggestion: number | null;
  /** Distinct sources, without those that are held. */
  sources: number;
  /** Where it is written: a paper at its line, or the evidence. */
  paper: string | null;
  /** A date of the work is on file and not shown: a paper of it is held. */
  datesHeld?: true;
}

/** One row in a timeline tray (src/untied.ts). */
export interface TrayRow {
  link: string;
  kind: string;
  name: string;
  why: string;
  alsoInYears?: true;
  who?: string;
  dates?: string;
  waiting?: true;
}

/** Everything that does not stand cleanly in the years (src/untied.ts). */
export interface TraysAnswer {
  undated: TrayRow[];
  untied: TrayRow[];
  projectsFromRepositories: TrayRow[];
}

/** One skill and every bar it has, the earliest first. */
export interface SpanRow { skill: number; name: string; spans: Span[] }

/** GET /api/spans. `held`: ties left out because their sources are held. `undrawn`: ties to work whose years are not on file. */
export interface SpansAnswer { rows: SpanRow[]; held: number; undrawn: number; trays: TraysAnswer }

/** GET /api/spans/undrawn?after=, ten a page. Send `next` back as `after`. */
export interface UndrawnAnswer {
  items: Array<{ skill: number; name: string; work: number; workName: string; paper: string | null }>;
  next: string | null;
}

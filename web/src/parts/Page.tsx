// Reusable page-with-margin (rt-18, rt-79, Brief E: .pHive/design/career-page).
// Left: what is claimed; right: where it is written, separated by one straight edge.
// Shared by JobCard (ticks + inline questions via slots) and opened pages on Timeline & Record.
import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type Ref,
} from "react";

import type { PieceState, Place, Question } from "../api.ts";
import { openOnTimelineHref } from "../route.ts";
import {
  CARD_WORDS,
  closeVersionsWords,
  heldSourcesCount,
  linesHereWords,
  sourceSays,
} from "./card-words.ts";
import {
  dotAfter,
  explainWords,
  type Differ,
  type Explained,
  type Part,
  type Piece,
  type PieceKind,
} from "./explain-words.ts";
import { formatDates } from "./dates.ts";
import { SureMark, ToldMark } from "./Marks.tsx";
import { SURE, type SureState, tieWords } from "./states.ts";

// Structurally identical to rt-78's `web/src/api/opened.ts` so opened pages drop in directly.
export type CareerNodeKind =
  | "project"
  | "employer"
  | "role"
  | "client"
  | "skill"
  | "domain"
  | "deployment"
  | "outcome"
  | "education"
  | "coursework"
  | "concept"
  | "methodology"
  | "certification"
  | "milestone";

export type GroupKind =
  | "roles"
  | "projects"
  | "technologies"
  | "clients"
  | "certificates"
  | "results"
  | "employers"
  | "talks";

export interface OpenedLine {
  name: string | null;
  link: string;
  suggestion?: string;
  state: PieceState;
  takenIn: boolean;
  from: string | null;
  to: string | null;
  sources: number[];
  conflict?: Question;
  under?: OpenedGroup[];
  /** Tied to more than one of the role's employers: all of them, by name. */
  ats?: string[];
  /** Another line in the same list has this name. */
  sameName?: string;
}

export interface OpenedGroup {
  kind: GroupKind;
  /** On a role's page: tied to this employer and to no role. */
  at?: string;
  atId?: number;
  lines: OpenedLine[];
}

export type OpenedSource = Place & { n: number; also: Place[] };

export interface OpenedFact {
  id: number;
  link: string;
  kind: CareerNodeKind;
  name: string;
  from: string | null;
  to: string | null;
  state: PieceState;
  takenIn: boolean;
  conflict?: Question;
}

export interface Opened {
  fact: OpenedFact;
  groups: OpenedGroup[];
  numbered: OpenedSource[];
  held: number;
}

export interface PageSource {
  /** 1-based number shown in the margin and on claim references. */
  n: number;
  link: string;
  name: string | null;
  passage: string;
  against?: boolean;
  /** Close versions folded into this source family (rt-78). */
  also?: Place[];
}

export interface PageLine {
  key: string;
  kind: string;
  name: string;
  /** Fact link (`sosia:fact/N`) that opens another page when clicked. */
  link?: string;
  /** Waiting tie suggestion id (e.g. "s41"): has no fact of its own. */
  suggestion?: string;
  dates?: string | null;
  note?: string | null;
  /** Quiet words that tell this line apart: its kind, or the employers it belongs to. */
  aside?: string;
  /** How-sure state rendered on opened-page lines. */
  sureState?: SureState | null;
  /** What the mark is about, where that is not the line itself. */
  markSays?: string;
  /** 1-based source numbers backing this line. */
  refs: number[];
  /** Key of the parent line this line stands under (JobCard flat nesting). */
  under?: string;
  /** Nested sub-groups under a project (technologies, clients, results). */
  nested?: PageSubGroup[];
  /** Optional 4-digit year for grouping when a card section has > 20 items. */
  year?: string | null;
  /** True when the line is disputed (e.g., carries an inline question). */
  disputed?: boolean;
  /** True when left out (e.g., unticked parent or child). */
  dimmed?: boolean;
  /** Optional highlight hint for changed card lines. */
  changed?: boolean;
}

export interface PageSubGroup {
  id: string;
  kind: GroupKind;
  label: string;
  lines: PageLine[];
}

export interface PageGroup {
  id: string;
  kind?: GroupKind;
  /** These are tied to this employer and to no role: one part of the page, under one heading. */
  at?: string;
  atId?: number;
  label: string;
  lines: PageLine[];
}

export type PageLoadState = "opening" | "ready" | "failed";

export interface PageProps {
  id?: string;
  /** Opened tree from `/api/opened/<id>` (rt-78 / rt-79). */
  opened?: Opened | null;
  /** Loading / ready / error state when displaying an `Opened` page. */
  state?: PageLoadState;
  /** Navigate to a linked piece (`sosia:fact/N`) inside the same frame. */
  onOpen?: (link: string, opener?: HTMLElement) => void;
  /** Return to the previous page, or null when opened directly. */
  onBack?: (() => void) | null;
  /** Label for Back (e.g., "Back to Larkspur Maps"); defaults to "Back". */
  backLabel?: string;
  /** Close the whole opened page. */
  onClose?: () => void;
  /** Retry after `state="failed"`. */
  onRetry?: () => void;
  /** Force single-column layout (e.g., 320 px Record side piece on a wide window). */
  narrow?: boolean;
  /** Optional footer slot (preferred prop name from rt-79; `footer` alias kept for JobCard). */
  foot?: ReactNode;
  /** False when the twin is a read-only copy or nobody can answer here. */
  canAnswer?: boolean;
  /** True on a copy of GigRadar: reads cleanly and explains why nothing can be changed. */
  mirror?: boolean;
  /** Plain error message shown when `state="failed"`. */
  errorMessage?: string;
  /** Fallback heading shown while `state="opening"` or `state="failed"` before `opened` arrives. */
  headTitle?: string;
  /** Fact link to restore focus to when returning via Back (e.g., "sosia:fact/42"). */
  focusLink?: string | null;
  /** Address builder for linked piece names; defaults to `openOnTimelineHref`. */
  linkHref?: (link: string) => string;
  // ---- Card / generic props (used by JobCard & existing tests) ----
  title?: string;
  headingLevel?: 2 | 3 | 4;
  headingRef?: Ref<HTMLHeadingElement>;
  badge?: ReactNode;
  subtitle?: ReactNode;
  groups?: PageGroup[];
  sources?: PageSource[];
  renderPrefix?: (line: PageLine) => ReactNode;
  renderAfterLine?: (line: PageLine) => ReactNode;
  footer?: ReactNode;
  onOpenSource?: (link: string, opener: HTMLElement) => void;
  className?: string;
  /** Show in-page jump buttons when total lines >= this threshold (Brief E: 25). */
  jumpThreshold?: number;
}

const LASTING = new Set<GroupKind>(["roles", "employers", "projects", "clients"]);
const ELSEWHERE_HEADINGS: Partial<Record<GroupKind, string>> = { projects: "Projects", technologies: "Technologies", clients: "For whom" };
const SOURCE_COLLAPSE_AT = 6;
const SOURCE_SHOWN_FIRST = 5;
const PROJECT_COLLAPSE_AT = 6;
const PROJECT_SHOWN_FIRST = 5;
const REFS_SHOWN_FIRST = 3;
const YEAR_GROUP_THRESHOLD = 20;
const TWO_COL_REM = 47;
const WIDE_VIEWPORT_PX = 1100;

const MONTH_PREFIXES = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

function normalizeDateToken(raw: string, allowGoing = false): string | null {
  const t = raw.trim();
  if (!t) return null;
  if (/^(?:going|still\s+going|present|now|ongoing|current)$/i.test(t)) {
    return allowGoing ? "going" : null;
  }
  if (/^\d{4}$/.test(t)) return t;
  const iso = /^(\d{4})-(0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?$/.exec(t);
  if (iso) return `${iso[1]}-${iso[2]}`;
  const named = /^([A-Za-z]{3,9})\s+(\d{4})$/.exec(t);
  if (named) {
    const idx = MONTH_PREFIXES.indexOf(named[1]!.slice(0, 3).toLowerCase());
    if (idx >= 0) return `${named[2]}-${String(idx + 1).padStart(2, "0")}`;
  }
  return null;
}

type ParsedDateChoice =
  | { kind: "single"; token: string }
  | { kind: "range"; from: string | null; to: string | null };

const DATE_RANGE_CHOICE_RE =
  /^(\d{4}(?:-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?)?|[A-Za-z]{3,9}\s+\d{4}|\?)\s*(?:–|—|-|\bto\b)\s*(\d{4}(?:-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?)?|[A-Za-z]{3,9}\s+\d{4}|going|still\s+going|present|now|ongoing|current|\?)$/i;

function parseDateChoiceLabel(raw: string): ParsedDateChoice | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const single = normalizeDateToken(trimmed, true);
  if (single) return { kind: "single", token: single };

  const sinceMatch = /^since\s+(.+)$/i.exec(trimmed);
  if (sinceMatch) {
    const from = normalizeDateToken(sinceMatch[1]!, false);
    return from ? { kind: "range", from, to: "going" } : null;
  }
  const fromMatch = /^from\s+(.+)$/i.exec(trimmed);
  if (fromMatch) {
    const from = normalizeDateToken(fromMatch[1]!, false);
    return from ? { kind: "range", from, to: null } : null;
  }
  const untilMatch = /^(?:until|to)\s+(.+)$/i.exec(trimmed);
  if (untilMatch) {
    const to = normalizeDateToken(untilMatch[1]!, true);
    return to ? { kind: "range", from: null, to } : null;
  }

  const range = DATE_RANGE_CHOICE_RE.exec(trimmed);
  if (!range) return null;
  const leftRaw = range[1]!.trim();
  const rightRaw = range[2]!.trim();
  const from = leftRaw === "?" ? null : normalizeDateToken(leftRaw, false);
  const to = rightRaw === "?" ? null : normalizeDateToken(rightRaw, true);
  if ((leftRaw !== "?" && !from) || (rightRaw !== "?" && !to)) return null;
  if (!from && !to) return null;
  return { kind: "range", from, to };
}

function mapNodeKind(kind: CareerNodeKind): PieceKind {
  switch (kind) {
    case "employer":
      return "job";
    case "role":
      return "role";
    case "project":
      return "project";
    case "client":
      return "client";
    case "outcome":
      return "result";
    case "skill":
    case "concept":
    case "methodology":
      return "technology";
    case "certification":
      return "certificate";
    case "education":
    case "coursework":
      return "school";
    default:
      return "project";
  }
}

interface DifferContext {
  kind: PieceKind;
  from: string | null;
  to: string | null;
}

function questionToDiffer(q: Question | undefined, ctx: DifferContext): Differ | undefined {
  if (!q || q.choices.length === 0) return undefined;
  if (q.kind === "source_no") {
    const yesChoice = q.choices.find((c) => c.choice === "stays") ?? q.choices[0];
    const noChoice = q.choices.find((c) => c.choice === "goes") ?? q.choices[1];
    return {
      what: "use",
      yes: Math.max(1, yesChoice?.sources.length ?? 1),
      no: Math.max(1, noChoice?.sources.length ?? 1),
    };
  }
  if (q.kind === "employer_spelling" || q.kind === "version") {
    const real = q.choices.filter((c) => c.choice !== "other");
    if (real.length === 0) return undefined;
    return {
      what: "name",
      values: real.map((c) => ({ value: c.label, sources: Math.max(1, c.sources.length) })),
    };
  }
  if (q.kind === "dates") {
    const real = q.choices.filter((c) => c.choice !== "other");
    if (real.length < 2) return undefined;
    const parsed = real.map((c) => parseDateChoiceLabel(c.label));
    if (parsed.some((p) => p === null)) return undefined;
    const isAtKind = ctx.kind === "certificate" || ctx.kind === "school" || ctx.kind === "talk";

    if (parsed.every((p) => p!.kind === "single")) {
      const tokens = parsed.map((p) => (p as Extract<ParsedDateChoice, { kind: "single" }>).token);
      let what: "from" | "to" | "at";
      if (isAtKind) {
        if (tokens.includes("going")) return undefined;
        what = "at";
      } else if (tokens.includes("going")) {
        what = "to";
      } else {
        const normFrom = ctx.from ? normalizeDateToken(ctx.from, false) : null;
        const normTo = ctx.to ? normalizeDateToken(ctx.to, true) : null;
        const matchesFrom =
          normFrom !== null && tokens.some((t) => t === normFrom || t.slice(0, 4) === normFrom.slice(0, 4));
        const matchesTo =
          normTo !== null &&
          normTo !== "going" &&
          tokens.some((t) => t === normTo || t.slice(0, 4) === normTo.slice(0, 4));
        if (matchesTo && !matchesFrom) what = "to";
        else if (matchesFrom && !matchesTo) what = "from";
        else if (!normFrom && normTo) what = "to";
        else if (normFrom && !normTo) what = "from";
        else if (normFrom && normTo && normTo !== "going" && tokens.every((t) => t.slice(0, 4) > normFrom.slice(0, 4))) {
          what = "to";
        } else {
          what = "from";
        }
      }
      if (what !== "to" && tokens.includes("going")) return undefined;
      return {
        what,
        values: real.map((c, i) => ({ value: tokens[i]!, sources: Math.max(1, c.sources.length) })),
      };
    }

    if (parsed.every((p) => p!.kind === "range")) {
      const ranges = parsed as Array<Extract<ParsedDateChoice, { kind: "range" }>>;
      const froms = ranges.map((r) => r.from);
      const tos = ranges.map((r) => r.to);
      const allHaveFrom = froms.every((f): f is string => f !== null && f !== "going");
      const allHaveTo = tos.every((t): t is string => t !== null);
      const distinctFroms = new Set(froms.filter((f): f is string => f !== null));
      const distinctTos = new Set(tos.filter((t): t is string => t !== null));

      if (allHaveFrom && distinctFroms.size >= 2 && distinctTos.size <= 1) {
        return {
          what: isAtKind ? "at" : "from",
          values: real.map((c, i) => ({ value: froms[i]!, sources: Math.max(1, c.sources.length) })),
        };
      }
      if (!isAtKind && allHaveTo && distinctTos.size >= 2 && distinctFroms.size <= 1) {
        return {
          what: "to",
          values: real.map((c, i) => ({ value: tos[i]!, sources: Math.max(1, c.sources.length) })),
        };
      }
    }
    return undefined;
  }
  // which_stay, one_or_two, and any other conflict kind: do NOT overwrite page title via what:"name".
  return undefined;
}

function conflictHeadDetail(q: Question): string {
  if (q.kind === "one_or_two") return "one job or two";
  if (q.kind === "which_stay") return "fits more than one stay";
  const backed = q.choices.filter((c) => c.choice !== "other" && c.sources.length > 0);
  if (backed.length > 0) {
    return backed
      .map((c, i) => {
        const n = c.sources.length;
        const prefix = i === 0 ? `${n} ${n === 1 ? "source" : "sources"}` : `${n}`;
        return `${prefix} ${n === 1 ? "says" : "say"} “${c.label}”`;
      })
      .join(", ");
  }
  return q.kind === "dates" ? "sources name different years" : "sources differ";
}

function mapSureState(
  state: PieceState,
  takenIn: boolean,
  conflict: Question | undefined,
  sourceCount: number,
): SureState {
  // What only came from GigRadar has not had the owner's yes: it waits, or stands as taken in (as on the Timeline).
  if (state === "gigradar") return mapSureState(takenIn ? "taken_in" : "waits", takenIn, conflict, sourceCount);
  if (state === "held") return "held";
  if (state === "denied") return "youno";
  if (conflict && state !== "yes") {
    return conflict.kind === "source_no" ? "disagree" : "conflict";
  }
  if (state === "taken_in" || (takenIn && state !== "yes")) return "auto";
  if (state === "yes") return "yes";
  if (state === "waits") return "waiting";
  return sourceCount === 1 ? "one" : "waiting";
}

function flattenOpenedLines(groups: OpenedGroup[]): OpenedLine[] {
  const out: OpenedLine[] = [];
  for (const g of groups) {
    for (const line of g.lines) {
      out.push(line);
      if (line.under) {
        for (const sub of line.under) out.push(...sub.lines);
      }
    }
  }
  return out;
}

function openedLineToPart(line: OpenedLine, groupKind: GroupKind): Part {
  const kind: PieceKind =
    groupKind === "roles"
      ? "role"
      : groupKind === "projects"
        ? "project"
        : groupKind === "clients"
          ? "client"
          : groupKind === "certificates"
            ? "certificate"
            : groupKind === "results"
              ? "result"
              : groupKind === "employers"
                ? "job"
                : groupKind === "talks"
                  ? "talk"
                  : "technology";
  return {
    kind,
    name: line.name ?? CARD_WORDS.heldPieceTitle,
    from: line.from ? normalizeDateToken(line.from, false) : null,
    to: line.to ? normalizeDateToken(line.to, true) : null,
    sources: line.sources.length,
    state: mapSureState(line.state, line.takenIn, line.conflict, line.sources.length),
    differ: questionToDiffer(line.conflict, { kind, from: line.from, to: line.to }),
  };
}

function openedToPiece(opened: Opened): Piece {
  const { fact, groups, numbered } = opened;
  const kind = mapNodeKind(fact.kind);
  // A kind may stand twice: once for the role, once for what is tied only to its employer.
  const byKind = new Map<GroupKind, OpenedLine[]>();
  for (const g of groups) byKind.set(g.kind, [...(byKind.get(g.kind) ?? []), ...g.lines]);
  const firstEmployer = byKind.get("employers")?.[0]?.name ?? null;
  const firstClient = byKind.get("clients")?.[0]?.name ?? null;
  const firstProject = byKind.get("projects")?.[0]?.name ?? null;
  const talks = byKind.get("talks")?.length ?? 0;
  const state = mapSureState(fact.state, fact.takenIn, fact.conflict, numbered.length);
  const normFrom = fact.from ? normalizeDateToken(fact.from, false) : null;
  const normTo = fact.to ? normalizeDateToken(fact.to, true) : null;
  const differ = questionToDiffer(fact.conflict, { kind, from: normFrom, to: normTo });
  const held = opened.held || undefined;

  if (kind === "job") {
    const lineParts: Part[] = [];
    for (const g of groups) {
      for (const line of g.lines) {
        lineParts.push(openedLineToPart(line, g.kind));
        if (line.under) {
          for (const sub of line.under) {
            for (const subLine of sub.lines) lineParts.push(openedLineToPart(subLine, sub.kind));
          }
        }
      }
    }
    return {
      kind: "job",
      name: fact.name,
      from: normFrom,
      to: normTo,
      state,
      differ,
      sources: numbered.length,
      held,
      roles: byKind.get("roles")?.length || undefined,
      projects: byKind.get("projects")?.length || undefined,
      clients: byKind.get("clients")?.length || undefined,
      lines: lineParts,
    };
  }

  if (kind === "technology") {
    const empLines = byKind.get("employers") ?? [];
    const projLines = byKind.get("projects") ?? [];
    if (empLines.length > 1 || projLines.length > 1) {
      const uses: Part[] = (empLines.length > 0 ? empLines : projLines).map((l) => ({
        kind: "technology",
        job: l.name,
        from: l.from ? normalizeDateToken(l.from, false) : null,
        to: l.to ? normalizeDateToken(l.to, true) : null,
        sources: l.sources.length,
        state: mapSureState(l.state, l.takenIn, l.conflict, l.sources.length),
        differ: questionToDiffer(l.conflict, { kind: "technology", from: l.from, to: l.to }),
      }));
      return {
        kind: "skill",
        name: fact.name,
        state,
        differ,
        sources: numbered.length,
        held,
        uses,
        talks: talks || undefined,
      };
    }
    return {
      kind: "technology",
      name: fact.name,
      from: normFrom,
      to: normTo,
      job: firstEmployer,
      project: firstProject,
      state,
      differ,
      sources: numbered.length,
      held,
      talks: talks || undefined,
    };
  }

  if (kind === "certificate") {
    return {
      kind: "certificate",
      name: fact.name,
      at: normFrom,
      past: normTo && normTo !== "going" ? normTo : null,
      who: firstEmployer,
      state,
      differ,
      sources: numbered.length,
      held,
    };
  }

  if (kind === "role") {
    return {
      kind: "role",
      name: fact.name,
      from: normFrom,
      to: normTo,
      who: firstEmployer,
      state,
      differ,
      sources: numbered.length,
      held,
    };
  }

  if (kind === "project") {
    return {
      kind: "project",
      name: fact.name,
      from: normFrom,
      to: normTo,
      job: firstEmployer,
      forWhom: firstClient,
      state,
      differ,
      sources: numbered.length,
      held,
    };
  }

  if (kind === "client") {
    return {
      kind: "client",
      name: fact.name,
      from: normFrom,
      to: normTo,
      job: firstEmployer,
      state,
      differ,
      sources: numbered.length,
      held,
    };
  }

  return {
    kind,
    name: fact.name,
    from: normFrom,
    to: normTo,
    at: normFrom,
    who: firstEmployer,
    job: firstEmployer,
    project: firstProject,
    state,
    differ,
    sources: numbered.length,
    held,
  };
}

function groupHeading(factKind: CareerNodeKind, groupKind: GroupKind): string {
  switch (groupKind) {
    case "roles":
      return "Roles";
    case "projects":
      return factKind === "client" ? "What you did for them" : "Projects";
    case "technologies":
      if (factKind === "project") return "What you used";
      if (factKind === "certification") return "What it shows that you know";
      return "Used there, project not named";
    case "clients":
      return "For whom";
    case "certificates":
      return factKind === "skill" || factKind === "concept" || factKind === "methodology"
        ? "Certificates that show it"
        : "Certificates";
    case "results":
      return "What came of it";
    case "employers":
      if (factKind === "skill" || factKind === "concept" || factKind === "methodology") return "Where you used it";
      if (factKind === "role") return "The job";
      if (factKind === "client") return "Where";
      if (factKind === "certification") return "Given by";
      return "Where it belongs";
    case "talks":
      return "Also came up in talks";
  }
}

function subGroupLabel(kind: GroupKind): string {
  if (kind === "technologies") return "used";
  if (kind === "clients") return "for";
  if (kind === "results") return "result";
  if (kind === "certificates") return "certificate";
  if (kind === "roles") return "role";
  return kind;
}

function SureParts({ parts }: { parts: Explained["parts"] }) {
  if (parts.length === 0) return null;
  const groups: Array<Explained["parts"]> = [];
  parts.forEach((part, i) => (i && !dotAfter(parts[i - 1]!) ? groups.at(-1)!.push(part) : groups.push([part])));
  return (
    <span className="ex-parts">
      {groups.map((group, i) => (
        <span className="ex-part" key={i}>
          {i > 0 && <span className="ex-dot"> · </span>}
          {group.map((part, j) => {
            const first = i === 0 && j === 0;
            const text = (first ? part.text.charAt(0).toUpperCase() + part.text.slice(1) : part.text).replace(
              /\d+ says? no$/,
              (said) => said.replaceAll(" ", "\u00a0"),
            );
            return (
              <Fragment key={j}>
                {j > 0 && " "}
                {part.state && SURE[part.state].shape ? (
                  <span className="ex-state">
                    <SureMark state={part.state} alone quiet /> {text}
                  </span>
                ) : (
                  text
                )}
              </Fragment>
            );
          })}
        </span>
      ))}
    </span>
  );
}

function SaysNoPill({ id }: { id?: string }) {
  return (
    <span id={id} className="pg-src-no">
      <svg className="pg-src-no-x" viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" focusable="false">
        <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" fill="none" stroke="currentColor" strokeWidth="2.25" />
      </svg>
      <span>{SURE.saysno.word}</span>
    </span>
  );
}

interface SavedPageUiState {
  expandedGroups: ReadonlySet<string>;
  expandedRefs: ReadonlySet<string>;
  showAllSources: boolean;
}

const EMPTY_UI_STATE: SavedPageUiState = {
  expandedGroups: new Set<string>(),
  expandedRefs: new Set<string>(),
  showAllSources: false,
};

interface OpenSourceState {
  n: number;
  via: "margin" | "line";
  lineKey?: string;
  opener?: HTMLElement | null;
  factLink: string | null;
}

/** Measures whether the page is currently wide enough for two columns (`>= 1100px` viewport and `>= 47rem` container). */
function useTwoColumns(viewRef: React.RefObject<HTMLDivElement | null>, narrow: boolean): boolean {
  const compute = useCallback((): boolean => {
    if (narrow) return false;
    if (typeof window === "undefined") return true;
    const el = viewRef.current;
    const width = el?.clientWidth ?? 0;
    if (width === 0) {
      // Non-layout test DOM (happy-dom): default innerWidth is 1024 -> two columns unless explicitly narrowed.
      return window.innerWidth === 1024 ? true : window.innerWidth >= WIDE_VIEWPORT_PX;
    }
    if (window.innerWidth < WIDE_VIEWPORT_PX) return false;
    const rootFont = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    return width >= TWO_COL_REM * rootFont;
  }, [narrow, viewRef]);

  const [twoCols, setTwoCols] = useState<boolean>(compute);

  useLayoutEffect(() => {
    const update = () => {
      // Do not flip layout while SourcePanel temporarily squeezes main:has(.source) beside the page;
      // keeping the current column mode preserves the "Open the paper" opener node for Escape focus restoration.
      if (typeof document !== "undefined" && document.querySelector(".source")) return;
      setTwoCols(compute());
    };
    update();
    window.addEventListener("resize", update);
    const el = viewRef.current;
    const ro = typeof ResizeObserver !== "undefined" && el ? new ResizeObserver(update) : null;
    if (ro && el) ro.observe(el);
    return () => {
      window.removeEventListener("resize", update);
      ro?.disconnect();
    };
  }, [compute, viewRef]);

  return twoCols;
}

export function Page({
  id,
  opened,
  state,
  onOpen,
  onBack = null,
  backLabel,
  onClose,
  onRetry,
  narrow = false,
  foot,
  canAnswer = true,
  mirror = false,
  errorMessage,
  headTitle,
  focusLink = null,
  linkHref = openOnTimelineHref,
  title,
  headingLevel = 2,
  headingRef,
  badge,
  subtitle,
  groups: propGroups,
  sources: propSources,
  renderPrefix,
  renderAfterLine,
  footer,
  onOpenSource,
  className = "",
  jumpThreshold = 25,
}: PageProps) {
  const uid = useId();
  const isOpenedMode = opened !== undefined || state !== undefined;
  const pageState: PageLoadState = state ?? "ready";
  const effectiveCanAnswer = canAnswer && !mirror;
  const effectiveFoot = foot ?? footer;

  const rootRef = useRef<HTMLElement | null>(null);
  const viewRef = useRef<HTMLDivElement | null>(null);
  const edgeRef = useRef<HTMLDivElement | null>(null);
  const tieRef = useRef<HTMLDivElement | null>(null);
  const localHeadingRef = useRef<HTMLHeadingElement | null>(null);

  const assignHeadingRef = useCallback(
    (el: HTMLHeadingElement | null) => {
      localHeadingRef.current = el;
      if (typeof headingRef === "function") headingRef(el);
      else if (headingRef && "current" in headingRef) {
        (headingRef as { current: HTMLHeadingElement | null }).current = el;
      }
    },
    [headingRef],
  );

  const twoCols = useTwoColumns(viewRef, narrow);

  const [linkedLine, setLinkedLine] = useState<string | null>(null);
  const [linkedRef, setLinkedRef] = useState<number | null>(null);
  const [linkedSource, setLinkedSource] = useState<number | null>(null);
  const [openSource, setOpenSource] = useState<OpenSourceState | null>(null);

  const [pendingFocusSource, setPendingFocusSource] = useState<number | null>(null);
  const [pendingFocusLineKey, setPendingFocusLineKey] = useState<string | null>(null);
  const [pendingFocusRefId, setPendingFocusRefId] = useState<string | null>(null);

  // Key per-page expansion state by activeFactLink synchronously during render so Back / browser Back
  // renders already expanded ("All 14", "+4", "All 11") on the very first commit before scroll & focus restore.
  const activeFactLink = opened?.fact.link ?? null;
  const uiKey = isOpenedMode ? (activeFactLink ?? "__none__") : "__card__";
  const [uiByKey, setUiByKey] = useState<ReadonlyMap<string, SavedPageUiState>>(() => new Map());
  const currentUi = uiByKey.get(uiKey) ?? EMPTY_UI_STATE;
  const { expandedGroups, expandedRefs, showAllSources } = currentUi;

  const updateCurrentUi = useCallback(
    (updater: (prev: SavedPageUiState) => SavedPageUiState) => {
      setUiByKey((prevMap) => {
        const prev = prevMap.get(uiKey) ?? EMPTY_UI_STATE;
        const next = updater(prev);
        if (next === prev) return prevMap;
        const copy = new Map(prevMap);
        copy.set(uiKey, next);
        return copy;
      });
    },
    [uiKey],
  );

  // Ignore any open source belonging to a previous opened page synchronously on the first commit.
  const activeOpenSource =
    openSource !== null && (!isOpenedMode || openSource.factLink === activeFactLink) ? openSource : null;

  // Derive effective placement ("margin" vs "inline") from current `twoCols` so resizing across
  // 1100px / 47rem immediately reconciles placement and keeps `aria-controls` pointing at the live container.
  const effectiveWhere: "margin" | "inline" | null =
    activeOpenSource === null
      ? null
      : activeOpenSource.via === "margin"
        ? "margin"
        : twoCols
          ? "margin"
          : "inline";

  const prevFactLink = useRef<string | null>(activeFactLink);
  const prevPageState = useRef<PageLoadState>(pageState);

  useEffect(() => {
    if (!isOpenedMode) return;
    if (prevFactLink.current !== activeFactLink) {
      setOpenSource(null);
      setLinkedLine(null);
      setLinkedRef(null);
      setLinkedSource(null);
      prevFactLink.current = activeFactLink;
    }
  }, [activeFactLink, isOpenedMode]);

  // Focus heading on page follow/ready, or restore focus to the link left by on Back.
  const focusedForKey = useRef<string | null>(null);
  useEffect(() => {
    if (!isOpenedMode) return;
    const key = `${activeFactLink ?? ""}|${pageState}|${focusLink ?? ""}`;
    if (focusedForKey.current === key) return;
    const transitionedToReady = prevPageState.current !== "ready" && pageState === "ready";
    const navigated = focusedForKey.current !== null;
    prevPageState.current = pageState;
    focusedForKey.current = key;
    if (!navigated && !transitionedToReady && !focusLink) return;

    if (pageState === "ready" && focusLink && rootRef.current) {
      const target = rootRef.current.querySelector<HTMLElement>(`[data-link="${CSS.escape(focusLink)}"]`);
      if (target) {
        target.focus({ preventScroll: true });
        return;
      }
    }
    localHeadingRef.current?.focus({ preventScroll: true });
  }, [activeFactLink, focusLink, isOpenedMode, pageState]);

  useEffect(() => {
    if (pendingFocusSource === null) return;
    const el = document.getElementById(`${uid}-src-${pendingFocusSource}`);
    el?.scrollIntoView?.({ block: "nearest" });
    el?.focus?.();
    setPendingFocusSource(null);
  }, [pendingFocusSource, uid]);

  useEffect(() => {
    if (pendingFocusLineKey === null) return;
    const el = rootRef.current?.querySelector<HTMLElement>(`[data-line-focus="${CSS.escape(pendingFocusLineKey)}"]`);
    el?.scrollIntoView?.({ block: "nearest" });
    el?.focus?.();
    setPendingFocusLineKey(null);
  }, [pendingFocusLineKey]);

  useEffect(() => {
    if (pendingFocusRefId === null) return;
    const el = document.getElementById(pendingFocusRefId);
    el?.scrollIntoView?.({ block: "nearest" });
    el?.focus?.();
    setPendingFocusRefId(null);
  }, [pendingFocusRefId]);

  // Derive normalized sources, groups, line counts, and head words.
  const { sources, groups, sourceLineCounts, explained, explainedParts, heldCount, displayTitle, topConflict } = useMemo(() => {
    if (!isOpenedMode) {
      const srcs = propSources ?? [];
      const grps = propGroups ?? [];
      return {
        sources: srcs,
        groups: grps,
        sourceLineCounts: new Map<number, number>(),
        explained: null as Explained | null,
        explainedParts: [] as Explained["parts"],
        heldCount: 0,
        displayTitle: title ?? "",
        topConflict: undefined as Question | undefined,
      };
    }

    if (!opened) {
      return {
        sources: [] as PageSource[],
        groups: [] as PageGroup[],
        sourceLineCounts: new Map<number, number>(),
        explained: null as Explained | null,
        explainedParts: [] as Explained["parts"],
        heldCount: 0,
        displayTitle: headTitle ?? (pageState === "failed" ? "Could not open this page" : "Opening"),
        topConflict: undefined as Question | undefined,
      };
    }

    const piece = openedToPiece(opened);
    const ex = explainWords(piece, { on: "page", canAnswer: effectiveCanAnswer });
    const conflictOnTop =
      opened.fact.conflict &&
      opened.fact.state !== "yes" &&
      opened.fact.state !== "held" &&
      opened.fact.state !== "denied"
        ? opened.fact.conflict
        : undefined;

    let parts = ex.parts;
    if (parts.length === 0 && piece.kind === "job") {
      // Empty job with no lines under it still reports how sure the job itself is via explainWords.
      parts = explainWords({ ...piece, kind: "project" }, { on: "page", canAnswer: effectiveCanAnswer }).parts;
    }
    if (conflictOnTop && !piece.differ) {
      const detail = conflictHeadDetail(conflictOnTop);
      if (parts[0]?.state === "conflict") {
        parts = [parts[0], { text: detail }, ...parts.slice(2)];
      } else {
        parts = [{ text: "which one?", state: "conflict", heard: "which one?" }, { text: detail }, ...parts];
      }
    }

    const srcs: PageSource[] = opened.numbered.map((s) => ({
      n: s.n,
      link: s.link,
      name: s.name,
      passage: s.passage,
      against: s.against,
      also: s.also,
    }));

    const counts = new Map<number, number>();
    for (const l of flattenOpenedLines(opened.groups)) {
      for (const n of new Set(l.sources)) counts.set(n, (counts.get(n) ?? 0) + 1);
    }

    const convertLine = (line: OpenedLine, keyPrefix: string, idx: number, kind: GroupKind): PageLine => {
      const sureState = mapSureState(line.state, line.takenIn, line.conflict, line.sources.length);
      const nested: PageSubGroup[] | undefined =
        line.under && line.under.length > 0
          ? line.under
              .filter((sub) => sub.lines.length > 0)
              .map((sub) => ({
                id: `${keyPrefix}-${idx}-${sub.kind}`,
                kind: sub.kind,
                label: subGroupLabel(sub.kind),
                lines: sub.lines.map((subLine, sIdx) => convertLine(subLine, `${keyPrefix}-${idx}-${sub.kind}`, sIdx, sub.kind)),
              }))
          : undefined;
      return {
        key: `${keyPrefix}:${idx}:${line.link}`,
        kind: keyPrefix,
        name: line.name ?? CARD_WORDS.heldPieceTitle,
        link: line.link,
        suggestion: line.suggestion,
        dates: formatDates(line.from, line.to, LASTING.has(kind)),
        ...(line.sameName || line.ats ? { aside: [line.sameName, line.ats && `At ${line.ats.join(" and ")}`].filter(Boolean).join(" · ") } : {}),
        sureState,
        ...(sureState === "waiting" && keyPrefix === "projects" && (opened.fact.kind === "role" || opened.fact.kind === "employer")
          ? { markSays: tieWords(effectiveCanAnswer) }
          : {}),
        refs: line.sources,
        nested,
        disputed: Boolean(line.conflict && line.state !== "yes"),
      };
    };

    const grps: PageGroup[] = opened.groups
      .filter((g) => g.lines.length > 0)
      .map((g) => ({
        id: g.at === undefined ? g.kind : `at-${g.kind}-${g.atId}`,
        kind: g.kind,
        ...(g.at === undefined ? {} : { at: g.at, atId: g.atId }),
        label: g.at === undefined ? groupHeading(opened.fact.kind, g.kind) : (ELSEWHERE_HEADINGS[g.kind] ?? groupHeading(opened.fact.kind, g.kind)),
        lines: g.lines.map((line, idx) => convertLine(line, g.kind, idx, g.kind)),
      }));

    return {
      sources: srcs,
      groups: grps,
      sourceLineCounts: counts,
      explained: ex,
      explainedParts: parts,
      heldCount: opened.held,
      displayTitle: ex.name,
      topConflict: conflictOnTop,
    };
  }, [effectiveCanAnswer, headTitle, isOpenedMode, opened, pageState, propGroups, propSources, title]);

  const Heading = headingLevel === 2 ? "h2" : headingLevel === 3 ? "h3" : "h4";
  const SectionHeading = headingLevel === 2 ? "h3" : headingLevel === 3 ? "h4" : "h5";
  const YearHeading = headingLevel === 2 ? "h4" : headingLevel === 3 ? "h5" : "h6";

  const sourceByN = useMemo(() => new Map(sources.map((s) => [s.n, s])), [sources]);

  const lineByKey = useMemo(() => {
    const map = new Map<string, PageLine>();
    const visit = (lines: PageLine[]) => {
      for (const l of lines) {
        map.set(l.key, l);
        if (l.nested) for (const sub of l.nested) visit(sub.lines);
      }
    };
    for (const g of groups) visit(g.lines);
    return map;
  }, [groups]);

  const totalLines = useMemo(() => groups.reduce((sum, g) => sum + g.lines.length, 0), [groups]);
  const showJumps = pageState === "ready" && totalLines >= jumpThreshold && groups.length > 0;

  const activeSourceRefs = useMemo(() => {
    const set = new Set<number>();
    if (linkedRef !== null) {
      set.add(linkedRef);
      return set;
    }
    if (linkedSource !== null) set.add(linkedSource);
    if (linkedLine !== null) {
      const l = lineByKey.get(linkedLine);
      if (l) for (const r of l.refs) set.add(r);
    }
    if (set.size === 0 && activeOpenSource !== null) set.add(activeOpenSource.n);
    return set;
  }, [activeOpenSource, linkedLine, linkedRef, linkedSource, lineByKey]);

  const isLineLinked = (line: PageLine): boolean => {
    if (linkedLine !== null) return linkedLine === line.key;
    if (linkedSource !== null) return line.refs.includes(linkedSource);
    if (activeOpenSource !== null) {
      if (activeOpenSource.via === "line") return activeOpenSource.lineKey === line.key;
      return line.refs.includes(activeOpenSource.n);
    }
    return false;
  };

  // If a source beyond #5 moves into the margin (e.g., resizing inline -> twoCols), expand synchronously
  // so `aria-controls` always targets a rendered margin container on the very first commit.
  const openSourceNeedsMarginExpand =
    activeOpenSource !== null &&
    effectiveWhere === "margin" &&
    sources.length > SOURCE_COLLAPSE_AT &&
    sources.findIndex((s) => s.n === activeOpenSource.n) >= SOURCE_SHOWN_FIRST;
  const effectiveShowAllSources = showAllSources || openSourceNeedsMarginExpand;

  const sourcesCollapsed = sources.length > SOURCE_COLLAPSE_AT && !effectiveShowAllSources;
  const hiddenSourceLit = useMemo(() => {
    if (!sourcesCollapsed) return false;
    for (const n of activeSourceRefs) {
      const idx = sources.findIndex((s) => s.n === n);
      if (idx >= SOURCE_SHOWN_FIRST) return true;
    }
    return false;
  }, [activeSourceRefs, sources, sourcesCollapsed]);

  // Brief E A30: when width crosses between one and two columns with a line-opened source,
  // keep it open in its new place, persist expanded sources if needed, and move focus to its button there.
  const prevTwoCols = useRef<boolean>(twoCols);
  useEffect(() => {
    const wasTwoCols = prevTwoCols.current;
    prevTwoCols.current = twoCols;
    if (wasTwoCols === twoCols) return;
    if (!activeOpenSource || activeOpenSource.via !== "line") return;
    if (typeof document !== "undefined" && document.querySelector(".source")) return;
    const focusInsidePage = rootRef.current?.contains(document.activeElement) ?? false;
    if (twoCols) {
      const idx = sources.findIndex((s) => s.n === activeOpenSource.n);
      if (idx >= SOURCE_SHOWN_FIRST && sources.length > SOURCE_COLLAPSE_AT) {
        updateCurrentUi((prev) => (prev.showAllSources ? prev : { ...prev, showAllSources: true }));
      }
      setLinkedSource(activeOpenSource.n);
      if (focusInsidePage) setPendingFocusSource(activeOpenSource.n);
    } else if (activeOpenSource.lineKey) {
      setLinkedSource(null);
      if (focusInsidePage) setPendingFocusRefId(`${uid}-ref-${activeOpenSource.lineKey}-${activeOpenSource.n}`);
    }
  }, [activeOpenSource, sources, twoCols, uid, updateCurrentUi]);

  // Measure and draw the straight maroon edge (`claim-link`, `.mo-tie`) between claim and source in two columns.
  const updateTie = useCallback(() => {
    const tie = tieRef.current;
    const edge = edgeRef.current;
    const root = rootRef.current;
    if (!tie || !edge || !root || !twoCols) {
      if (tie) tie.classList.remove("is-linked", "is-up");
      return;
    }

    const activeLineEl =
      linkedLine !== null
        ? root.querySelector<HTMLElement>(`[data-line-key="${CSS.escape(linkedLine)}"] > .pg-row`)
        : activeOpenSource?.via === "line" && activeOpenSource.lineKey
          ? root.querySelector<HTMLElement>(`[data-line-key="${CSS.escape(activeOpenSource.lineKey)}"] > .pg-row`)
          : null;

    const targetNums = [...activeSourceRefs];
    if (targetNums.length === 0) {
      tie.classList.remove("is-linked", "is-up");
      return;
    }

    const srcEls: HTMLElement[] = [];
    for (const n of targetNums) {
      const el = root.querySelector<HTMLElement>(`[data-src-n="${n}"]`);
      if (el) srcEls.push(el);
    }
    if (srcEls.length === 0 && hiddenSourceLit) {
      const allBtn = root.querySelector<HTMLElement>("[data-src-all]");
      if (allBtn) srcEls.push(allBtn);
    }

    const lineEls: HTMLElement[] = [];
    if (activeLineEl) {
      lineEls.push(activeLineEl);
    } else if (linkedSource !== null || activeOpenSource?.via === "margin") {
      const n = linkedSource ?? activeOpenSource!.n;
      for (const l of lineByKey.values()) {
        if (!l.refs.includes(n)) continue;
        const row = root.querySelector<HTMLElement>(`[data-line-key="${CSS.escape(l.key)}"] > .pg-row`);
        if (row) lineEls.push(row);
      }
    }

    if (lineEls.length === 0 || srcEls.length === 0) {
      tie.classList.remove("is-linked", "is-up");
      return;
    }

    const edgeRect = edge.getBoundingClientRect();
    const ys: number[] = [];
    const anchorRect = lineEls[0]!.getBoundingClientRect();
    const anchorY = anchorRect.bottom - edgeRect.top;
    for (const el of lineEls) {
      const r = el.getBoundingClientRect();
      ys.push(r.top + r.height / 2 - edgeRect.top, r.bottom - edgeRect.top);
    }
    let firstSrcY = anchorY;
    srcEls.forEach((el, idx) => {
      const r = el.getBoundingClientRect();
      const mid = r.top + Math.min(22, r.height / 2) - edgeRect.top;
      if (idx === 0) firstSrcY = mid;
      ys.push(mid);
    });

    const minY = Math.max(0, Math.min(...ys));
    const maxY = Math.max(minY + 3, Math.max(...ys));
    tie.style.top = `${Math.round(minY)}px`;
    tie.style.height = `${Math.round(maxY - minY)}px`;
    tie.classList.toggle("is-up", firstSrcY < anchorY);
    tie.classList.add("is-linked");
  }, [activeOpenSource, activeSourceRefs, hiddenSourceLit, lineByKey, linkedLine, linkedSource, twoCols]);

  useLayoutEffect(() => {
    updateTie();
  }, [updateTie, effectiveShowAllSources, expandedGroups, expandedRefs, groups, sources]);

  useEffect(() => {
    if (!twoCols || activeSourceRefs.size === 0) return;
    window.addEventListener("scroll", updateTie, { passive: true, capture: true });
    window.addEventListener("resize", updateTie);
    return () => {
      window.removeEventListener("scroll", updateTie, true);
      window.removeEventListener("resize", updateTie);
    };
  }, [activeSourceRefs.size, twoCols, updateTie]);

  const toggleMarginSource = (n: number, opener: HTMLElement) => {
    setOpenSource((prev) => {
      const active = prev !== null && (!isOpenedMode || prev.factLink === activeFactLink) ? prev : null;
      const prevWhere =
        active === null ? null : active.via === "margin" ? "margin" : twoCols ? "margin" : "inline";
      if (active && active.n === n && prevWhere === "margin") return null;
      return { n, via: "margin", opener, factLink: activeFactLink };
    });
  };

  const pressLineRef = (n: number, lineKey: string, opener: HTMLElement) => {
    if (activeOpenSource && activeOpenSource.n === n && activeOpenSource.via === "line" && activeOpenSource.lineKey === lineKey) {
      setOpenSource(null);
      return;
    }
    if (twoCols) {
      const idx = sources.findIndex((s) => s.n === n);
      if (idx >= SOURCE_SHOWN_FIRST && sources.length > SOURCE_COLLAPSE_AT) {
        updateCurrentUi((prev) => (prev.showAllSources ? prev : { ...prev, showAllSources: true }));
      }
      setOpenSource({ n, via: "line", lineKey, opener, factLink: activeFactLink });
      setLinkedSource(n);
      setPendingFocusSource(n);
    } else {
      // Narrow / < 1100px: unfold directly under this line, not in the list at the end. Focus stays on the number.
      setOpenSource({ n, via: "line", lineKey, opener, factLink: activeFactLink });
    }
  };

  const toggleAllSources = () => {
    if (!effectiveShowAllSources) {
      updateCurrentUi((prev) => ({ ...prev, showAllSources: true }));
      const sixth = sources[SOURCE_SHOWN_FIRST];
      if (sixth) setPendingFocusSource(sixth.n);
    } else {
      if (openSourceNeedsMarginExpand) setOpenSource(null);
      updateCurrentUi((prev) => ({ ...prev, showAllSources: false }));
    }
  };

  const toggleGroupExpand = (groupId: string, firstNewKey?: string) => {
    updateCurrentUi((prev) => {
      const next = new Set(prev.expandedGroups);
      if (next.has(groupId)) {
        next.delete(groupId);
      } else {
        next.add(groupId);
        if (firstNewKey) setPendingFocusLineKey(firstNewKey);
      }
      return { ...prev, expandedGroups: next };
    });
  };

  const expandLineRefs = (line: PageLine) => {
    updateCurrentUi((prev) => ({ ...prev, expandedRefs: new Set([...prev.expandedRefs, line.key]) }));
    const firstNewN = line.refs[REFS_SHOWN_FIRST];
    if (firstNewN !== undefined) {
      setPendingFocusRefId(`${uid}-ref-${line.key}-${firstNewN}`);
    }
  };

  const jumpToSection = (targetId: string) => {
    const el = document.getElementById(targetId);
    el?.scrollIntoView?.({ block: "nearest" });
    el?.focus?.();
  };

  // Escape closes one layer at a time: SourcePanel (handled first) -> unfolded words -> Back -> Close.
  const handleKeyDown = (e: ReactKeyboardEvent<HTMLElement>) => {
    if (e.key !== "Escape" || e.defaultPrevented) return;
    if (typeof document !== "undefined" && document.querySelector(".source")) return;
    if (activeOpenSource !== null) {
      e.preventDefault();
      e.stopPropagation();
      const opener = activeOpenSource.opener;
      setOpenSource(null);
      queueMicrotask(() => {
        opener?.scrollIntoView?.({ block: "nearest" });
        opener?.focus?.();
      });
      return;
    }
    if (onBack) {
      e.preventDefault();
      e.stopPropagation();
      onBack();
      return;
    }
    if (onClose) {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    }
  };

  const renderLineMark = (line: PageLine) => {
    if (!isOpenedMode || !line.sureState) return null;
    if (line.sureState === "yes") {
      return line.refs.length > 0 ? <span className="pg-mark-yes soft">{SURE.yes.word}</span> : null;
    }
    if (line.markSays) return <ToldMark state={line.sureState} says={line.markSays} />;
    if (line.sureState === "auto" || line.sureState === "waiting") {
      return <SureMark state={line.sureState} alone />;
    }
    if (line.sureState === "conflict" || line.sureState === "disagree" || line.sureState === "youno") {
      return <SureMark state={line.sureState} />;
    }
    return null;
  };

  const renderLineItem = (line: PageLine) => {
    const linked = isLineLinked(line);
    const itemClass = [
      "pg-line",
      line.under ? "pg-under" : "",
      line.dimmed ? "is-dim" : "",
      line.changed ? "is-changed" : "",
      linked ? "is-linked" : "",
    ]
      .filter(Boolean)
      .join(" ");

    const canFollow = Boolean(
      isOpenedMode && onOpen && line.link && line.link.startsWith("sosia:fact/") && !line.suggestion,
    );
    const refsExpanded = expandedRefs.has(line.key);
    const visibleRefs =
      line.refs.length > REFS_SHOWN_FIRST && !refsExpanded ? line.refs.slice(0, REFS_SHOWN_FIRST) : line.refs;
    const moreRefsCount = line.refs.length - REFS_SHOWN_FIRST;

    const inlineOpen =
      activeOpenSource !== null && effectiveWhere === "inline" && activeOpenSource.lineKey === line.key;
    const inlineSrc = inlineOpen ? sourceByN.get(activeOpenSource.n) ?? null : null;

    const openedNote =
      isOpenedMode && line.refs.length === 0 && (line.sureState === "yes" || line.sureState === "waiting")
        ? CARD_WORDS.onlyYourOwnWord
        : isOpenedMode && line.refs.length === 1 && (line.sureState === "waiting" || line.sureState === "one")
          ? SURE.one.word
          : line.note;

    return (
      <li
        key={line.key}
        data-line-key={line.key}
        className={itemClass}
        onMouseEnter={() => setLinkedLine(line.key)}
        onMouseLeave={() => {
          setLinkedLine((cur) => (cur === line.key ? null : cur));
          setLinkedRef(null);
        }}
        onFocus={() => setLinkedLine(line.key)}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setLinkedLine((cur) => (cur === line.key ? null : cur));
            setLinkedRef(null);
          }
        }}
      >
        <div className={`pg-row${isOpenedMode ? " mo-claim" : ""}${linked ? " is-linked" : ""}`}>
          {renderPrefix && <div className="pg-pre">{renderPrefix(line)}</div>}
          <div className="pg-body">
            {canFollow ? (
              <a
                className="pg-a"
                href={linkHref(line.link!)}
                data-link={line.link}
                data-line-focus={line.key}
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                  e.preventDefault();
                  onOpen!(line.link!, e.currentTarget);
                }}
              >
                {line.name}
              </a>
            ) : (
              <span className="pg-name" data-line-focus={line.key} tabIndex={-1}>
                {line.name}
              </span>
            )}
            {line.aside && <span className="pg-note"> {line.aside}</span>}
            {line.dates && <span className="pg-dates"> {line.dates}</span>}
            {openedNote && <span className="pg-note"> {openedNote}</span>}
            <span className="pg-line-end">
              {renderLineMark(line)}
              {line.refs.length > 0 && (
                <span className="pg-refs">
                  {visibleRefs.map((n, idx) => {
                    const src = sourceByN.get(n);
                    const againstSuffix = src?.against ? ", says no" : "";
                    const label = isOpenedMode
                      ? `Source ${n}, ${src?.name ?? "Paper"}${againstSuffix}`
                      : src?.name
                        ? `Source ${n}: ${src.name}${againstSuffix}`
                        : `Source ${n}${againstSuffix}`;
                    const isThisOpen =
                      activeOpenSource !== null &&
                      activeOpenSource.n === n &&
                      (effectiveWhere === "margin"
                        ? twoCols
                        : effectiveWhere === "inline" && activeOpenSource.lineKey === line.key);
                    const isNewlyRevealed = refsExpanded && idx >= REFS_SHOWN_FIRST;
                    const refLit = linked && activeSourceRefs.has(n);
                    const controlsId = twoCols
                      ? `${uid}-src-body-${n}`
                      : isThisOpen
                        ? `${uid}-inline-${line.key}-${n}`
                        : undefined;
                    return (
                      <button
                        key={n}
                        id={`${uid}-ref-${line.key}-${n}`}
                        type="button"
                        className={`pg-ref mo-press${refLit ? " is-linked" : ""}`}
                        aria-label={label}
                        aria-expanded={isThisOpen}
                        aria-controls={controlsId}
                        onMouseEnter={() => setLinkedRef(n)}
                        onMouseLeave={() => setLinkedRef((cur) => (cur === n ? null : cur))}
                        onFocus={() => setLinkedRef(n)}
                        onBlur={() => setLinkedRef((cur) => (cur === n ? null : cur))}
                        onClick={(e) => pressLineRef(n, line.key, e.currentTarget)}
                      >
                        <span className={isNewlyRevealed ? "mo-appear" : undefined}>
                          {isOpenedMode ? n : `[${n}]`}
                        </span>
                        {src?.against && (
                          <svg
                            className="pg-ref-x"
                            viewBox="0 0 16 16"
                            width="10"
                            height="10"
                            aria-hidden="true"
                            focusable="false"
                          >
                            <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" fill="none" stroke="currentColor" strokeWidth="2.6" />
                          </svg>
                        )}
                      </button>
                    );
                  })}
                  {line.refs.length > REFS_SHOWN_FIRST && !refsExpanded && (
                    <button
                      type="button"
                      className="pg-ref pg-ref-more mo-press"
                      aria-label={
                        isOpenedMode
                          ? `+${moreRefsCount} more ${moreRefsCount === 1 ? "source" : "sources"}`
                          : `Show ${moreRefsCount} more ${moreRefsCount === 1 ? "source" : "sources"}`
                      }
                      onClick={() => expandLineRefs(line)}
                    >
                      +{moreRefsCount}
                    </button>
                  )}
                </span>
              )}
            </span>
          </div>
        </div>

        {inlineOpen && inlineSrc && (
          <div id={`${uid}-inline-${line.key}-${inlineSrc.n}`} className="pg-inline-src mo-appear">
            <p className="pg-inline-head">
              <span className="pg-src-n">{inlineSrc.n}</span>{" "}
              <span className="pg-src-name">{inlineSrc.name ?? "Paper"}</span>
              {inlineSrc.against && <SaysNoPill />}
            </p>
            <blockquote className="pg-quote">{inlineSrc.passage}</blockquote>
            {inlineSrc.also && inlineSrc.also.length > 0 && (
              <p className="pg-also-note soft">+ {closeVersionsWords(inlineSrc.also.length)}</p>
            )}
            {onOpenSource && (
              <button
                type="button"
                className="lk mo-press"
                onClick={(e) => onOpenSource(inlineSrc.link, e.currentTarget)}
              >
                {CARD_WORDS.openThePaper}
              </button>
            )}
          </div>
        )}

        {renderAfterLine && renderAfterLine(line)}

        {line.nested && line.nested.length > 0 && (
          <div className="pg-sub-groups">
            {line.nested.map((sub) => (
              <div key={sub.id} className="pg-sub-group">
                <span className="pg-sub-k">{sub.label}</span>
                <ul className="pg-list pg-sub-list">{sub.lines.map(renderLineItem)}</ul>
              </div>
            ))}
          </div>
        )}
      </li>
    );
  };

  const renderGroupLines = (group: PageGroup) => {
    // Opened mode: collapse > 6 projects to 5 + "All N", expanding in place with focus on the 6th line.
    if (isOpenedMode && group.kind === "projects" && group.lines.length > PROJECT_COLLAPSE_AT) {
      const expanded = expandedGroups.has(group.id);
      const firstLines = group.lines.slice(0, PROJECT_SHOWN_FIRST);
      const moreLines = group.lines.slice(PROJECT_SHOWN_FIRST);
      return (
        <>
          <ul className="pg-list">{firstLines.map(renderLineItem)}</ul>
          {expanded && <ul className="pg-list pg-list-more mo-appear">{moreLines.map(renderLineItem)}</ul>}
          <button
            type="button"
            className="lk mo-press pg-all"
            aria-expanded={expanded}
            onClick={() => toggleGroupExpand(group.id, moreLines[0]?.key)}
          >
            {expanded ? CARD_WORDS.showFewer : `All ${group.lines.length}`}
          </button>
        </>
      );
    }

    // Card mode (Brief E / F): group long sections (> 20 items) by year when years are known.
    const dated = group.lines.filter((l) => l.year && !l.under);
    if (!isOpenedMode && group.lines.length > YEAR_GROUP_THRESHOLD && dated.length > 0) {
      const byYear = new Map<string, PageLine[]>();
      const parentYear = new Map<string, string>();
      for (const l of group.lines) {
        if (!l.under) parentYear.set(l.key, l.year ?? CARD_WORDS.withoutDates);
      }
      for (const l of group.lines) {
        const y = l.under
          ? parentYear.get(l.under) ?? l.year ?? CARD_WORDS.withoutDates
          : l.year ?? CARD_WORDS.withoutDates;
        const bucket = byYear.get(y);
        if (bucket) bucket.push(l);
        else byYear.set(y, [l]);
      }
      const years = [...byYear.keys()].sort((a, b) => {
        if (a === CARD_WORDS.withoutDates) return 1;
        if (b === CARD_WORDS.withoutDates) return -1;
        return b.localeCompare(a);
      });
      return (
        <div className="pg-years">
          {years.map((year) => (
            <div key={year} className="pg-year">
              <YearHeading className="pg-year-h">{year}</YearHeading>
              <ul className="pg-list">{byYear.get(year)!.map(renderLineItem)}</ul>
            </div>
          ))}
        </div>
      );
    }

    return <ul className="pg-list">{group.lines.map(renderLineItem)}</ul>;
  };

  const renderSourceItem = (src: PageSource) => {
    const isOpenInMargin =
      activeOpenSource !== null && activeOpenSource.n === src.n && effectiveWhere === "margin";
    const isLinked = activeSourceRefs.has(src.n);
    const lineCount = sourceLineCounts.get(src.n) ?? 0;
    const noId = src.against ? `${uid}-src-no-${src.n}` : undefined;

    return (
      <li
        key={src.n}
        data-src-n={src.n}
        className={`pg-src mo-noted${isLinked ? " is-linked" : ""}${src.against ? " is-against" : ""}`}
        onMouseEnter={() => setLinkedSource(src.n)}
        onMouseLeave={() => setLinkedSource((cur) => (cur === src.n ? null : cur))}
      >
        <div className="pg-src-head">
          <button
            id={`${uid}-src-${src.n}`}
            type="button"
            className="pg-src-btn mo-press"
            aria-expanded={isOpenInMargin}
            aria-controls={`${uid}-src-body-${src.n}`}
            aria-describedby={noId}
            onClick={(e) => toggleMarginSource(src.n, e.currentTarget)}
            onFocus={() => setLinkedSource(src.n)}
            onBlur={() => setLinkedSource((cur) => (cur === src.n ? null : cur))}
          >
            <span className="pg-src-n">{isOpenedMode ? src.n : `[${src.n}]`}</span>
            <span className="pg-src-meta">
              <span className="pg-src-name">{src.name ?? "Paper"}</span>
              {isOpenedMode && (lineCount > 0 || (src.also && src.also.length > 0)) && (
                <small className="pg-src-sub">
                  {lineCount > 0 ? linesHereWords(lineCount) : ""}
                  {lineCount > 0 && src.also && src.also.length > 0 ? " · " : ""}
                  {src.also && src.also.length > 0 ? `+ ${closeVersionsWords(src.also.length)}` : ""}
                </small>
              )}
            </span>
          </button>
          {src.against && <SaysNoPill id={noId} />}
        </div>
        <div id={`${uid}-src-body-${src.n}`} className="pg-src-body" hidden={!isOpenInMargin}>
          {isOpenInMargin && (
            <div className="mo-appear">
              <blockquote className="pg-quote">{src.passage}</blockquote>
              <div className="pg-src-acts">
                {onOpenSource && (
                  <button
                    type="button"
                    className="lk mo-press"
                    onClick={(e) => onOpenSource(src.link, e.currentTarget)}
                  >
                    {CARD_WORDS.openThePaper}
                  </button>
                )}
                {twoCols && activeOpenSource?.via === "line" && activeOpenSource.opener && (
                  <button
                    type="button"
                    className="lk mo-press"
                    onClick={() => {
                      activeOpenSource.opener?.scrollIntoView?.({ block: "nearest" });
                      activeOpenSource.opener?.focus?.();
                    }}
                  >
                    {CARD_WORDS.toTheLine}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </li>
    );
  };

  const headingId = id ? `${id}-h` : `${uid}-h`;
  const descId = isOpenedMode && explained ? `${uid}-desc` : undefined;
  const firstSources = sources.length > SOURCE_COLLAPSE_AT ? sources.slice(0, SOURCE_SHOWN_FIRST) : sources;
  const restSources = sources.length > SOURCE_COLLAPSE_AT ? sources.slice(SOURCE_SHOWN_FIRST) : [];

  const isEmptyJob =
    isOpenedMode &&
    pageState === "ready" &&
    opened?.fact.kind === "employer" &&
    !opened.groups.some((g) => g.kind === "projects" && g.lines.length > 0);
  const isEmptyOther =
    isOpenedMode &&
    pageState === "ready" &&
    opened !== null &&
    opened !== undefined &&
    opened.fact.kind !== "employer" &&
    groups.length === 0 &&
    !topConflict;
  const isOwnWordOnly =
    isOpenedMode && pageState === "ready" && opened !== null && opened !== undefined && sources.length === 0 && heldCount === 0;
  const showMargin = pageState === "ready" && sources.length > 0;

  const sourcesRegionLabel = isOpenedMode
    ? `${CARD_WORDS.whereItIsWritten} (${sources.length}) — ${displayTitle}`
    : `${CARD_WORDS.sourcesHeading} (${sources.length}) — ${displayTitle}`;

  const rootClass = ["opened pg", narrow ? "is-narrow" : "", className].filter(Boolean).join(" ");

  return (
    <article
      id={id}
      ref={rootRef}
      className={rootClass}
      aria-labelledby={headingId}
      onKeyDown={handleKeyDown}
    >
      <header className="pg-head">
        {badge && <div className="pg-badge">{badge}</div>}
        <div className="pg-head-top">
          <div className="pg-head-main">
            {onBack && (
              <button type="button" className="lk mo-press pg-back" onClick={onBack}>
                <svg className="pg-back-ic" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
                  <path d="M10 3.5L5.5 8 10 12.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                <span>{backLabel ?? CARD_WORDS.back}</span>
              </button>
            )}
            <Heading
              id={headingId}
              ref={assignHeadingRef}
              tabIndex={-1}
              className="pg-title"
              aria-describedby={descId}
            >
              <span key={activeFactLink ?? displayTitle} className={isOpenedMode ? "mo-appear" : undefined}>
                {displayTitle}
              </span>
            </Heading>
          </div>
          {onClose && (
            <button type="button" className="btn mo-press pg-close" onClick={onClose}>
              {CARD_WORDS.close}
            </button>
          )}
        </div>

        {isOpenedMode && explained && (
          <div id={descId} className="pg-meta">
            <p className="pg-when">{explained.when}</p>
            {explainedParts.length > 0 && (
              <p className="pg-sure">
                <SureParts parts={explainedParts} />
              </p>
            )}
          </div>
        )}
        {mirror && isOpenedMode && <p className="pg-mirror soft">{CARD_WORDS.mirrorPageNotice}</p>}
        {subtitle && <div className="pg-sub">{subtitle}</div>}
      </header>

      {pageState === "ready" && topConflict && (
        <section className="pg-conflict" aria-labelledby={`${uid}-conflict-h`}>
          <SectionHeading id={`${uid}-conflict-h`} className="pg-conflict-h">
            {topConflict.kind === "source_no" ? SURE.disagree.word : CARD_WORDS.whichOne}
          </SectionHeading>
          <div className="pg-sides">
            {topConflict.choices
              .filter((choice) => choice.choice !== "other" || choice.sources.length > 0)
              .map((choice) => (
                <div key={choice.choice} className="pg-side">
                  <p className="pg-v">{choice.label}</p>
                  {choice.sources.length > 0 && (
                    <p className="pg-side-count soft">{sourceSays(choice.sources.length)}</p>
                  )}
                  {choice.sources.map((src, sIdx) => {
                    const matched = sources.find((s) => s.link === src.link);
                    return (
                      <div key={`${choice.choice}-${sIdx}`} className="pg-cq">
                        {matched && <span className="pg-src-n">{matched.n}</span>}
                        <div className="pg-cq-body">
                          <blockquote className="pg-quote">{src.passage}</blockquote>
                          {src.name && <p className="pg-cq-name soft">{src.name}</p>}
                          {onOpenSource && (
                            <button
                              type="button"
                              className="lk mo-press"
                              onClick={(e) => onOpenSource(src.link, e.currentTarget)}
                            >
                              {CARD_WORDS.openThePaper}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))}
          </div>
        </section>
      )}

      {showJumps && (
        <nav className="pg-jumps" aria-label={`Jump within ${displayTitle}`}>
          {groups.map((g) => (
            <button
              key={g.id}
              type="button"
              className="lk mo-press"
              onClick={() => jumpToSection(`${uid}-sec-${g.id}`)}
            >
              {g.label}
              {g.at === undefined ? "" : ` at ${g.at}`} ({g.lines.length})
            </button>
          ))}
          {sources.length > 0 && (
            <button
              type="button"
              className="lk mo-press"
              onClick={() => jumpToSection(`${uid}-sources`)}
            >
              {isOpenedMode ? CARD_WORDS.whereItIsWritten : CARD_WORDS.sourcesHeading} ({sources.length})
            </button>
          )}
        </nav>
      )}

      <div ref={viewRef} className="pg-view">
        {pageState === "opening" && (
          <p className="pg-wait mo-wait" role="status">
            {CARD_WORDS.readingWhereWritten}
          </p>
        )}

        {pageState === "failed" && (
          <div className="pg-bad mo-appear" role="alert">
            <p>{errorMessage ?? CARD_WORDS.couldNotOpenPage}</p>
            {onRetry && (
              <button type="button" className="btn mo-press" onClick={onRetry}>
                {CARD_WORDS.tryAgain}
              </button>
            )}
          </div>
        )}

        {pageState === "ready" && (
          <div
            key={activeFactLink ?? "card"}
            className={`pg-cols${showMargin ? "" : " is-single"}${isOpenedMode ? " mo-appear" : ""}`}
          >
            <div className="pg-claims">
              {groups
                .filter((g) => g.at === undefined)
                .map((g) => (
                  <section key={g.id} className="pg-sec">
                    <SectionHeading id={`${uid}-sec-${g.id}`} tabIndex={-1} className="pg-sec-h">
                      {g.label}
                      {isOpenedMode && <span className="pg-c"> {g.lines.length}</span>}
                    </SectionHeading>
                    {renderGroupLines(g)}
                  </section>
                ))}
              {[...new Map(groups.flatMap((g) => (g.at === undefined ? [] : [[g.atId, g.at] as const])))].map(([atId, at], n) => (
                <section key={atId} className="pg-sec" aria-labelledby={`${uid}-at-${n}`}>
                  <SectionHeading id={`${uid}-at-${n}`} className="pg-sec-h">
                    At {at}, role not named
                  </SectionHeading>
                  {groups
                    .filter((g) => g.at !== undefined && g.atId === atId)
                    .map((g) => (
                      <div key={g.id} id={`${uid}-sec-${g.id}`} tabIndex={-1} className="pg-sub-group">
                        <span className="pg-sub-k">
                          {g.label} <span className="pg-c">{g.lines.length}</span>
                        </span>
                        {renderGroupLines(g)}
                      </div>
                    ))}
                </section>
              ))}

              {isEmptyJob && <p className="pg-none">{CARD_WORDS.noProjectNamed}</p>}
              {isEmptyOther && <p className="pg-none">{CARD_WORDS.nothingElseOnFile}</p>}
              {isOwnWordOnly && <p className="pg-own soft">{CARD_WORDS.onlyYourOwnWordSentence}</p>}
              {isOpenedMode && sources.length === 0 && heldCount > 0 && (
                <p className="pg-held">
                  <SureMark state="held" alone quiet /> <span>{heldSourcesCount(heldCount)}</span>
                </p>
              )}
            </div>

            {showMargin && (
              <>
                <div ref={edgeRef} className="pg-edge" aria-hidden="true">
                  <div ref={tieRef} className="pg-tie mo-tie" />
                </div>
                <section className="pg-margin" aria-label={sourcesRegionLabel}>
                  <SectionHeading id={`${uid}-sources`} tabIndex={-1} className="pg-margin-h">
                    {isOpenedMode ? (
                      <>
                        {CARD_WORDS.whereItIsWritten} <span className="pg-c">{sources.length}</span>
                      </>
                    ) : (
                      `${CARD_WORDS.sourcesHeading} (${sources.length})`
                    )}
                  </SectionHeading>
                  <ol className="pg-sources">{firstSources.map(renderSourceItem)}</ol>
                  {effectiveShowAllSources && restSources.length > 0 && (
                    <ol start={SOURCE_SHOWN_FIRST + 1} className="pg-sources pg-sources-more mo-appear">
                      {restSources.map(renderSourceItem)}
                    </ol>
                  )}
                  {sources.length > SOURCE_COLLAPSE_AT && (
                    <button
                      type="button"
                      data-src-all="1"
                      className={`lk mo-press pg-src-all${hiddenSourceLit ? " is-linked" : ""}`}
                      aria-expanded={effectiveShowAllSources}
                      onClick={toggleAllSources}
                    >
                      {effectiveShowAllSources ? CARD_WORDS.showFewer : `All ${sources.length}`}
                    </button>
                  )}
                  {heldCount > 0 && (
                    <p className="pg-held">
                      <SureMark state="held" alone quiet /> <span>{heldSourcesCount(heldCount)}</span>
                    </p>
                  )}
                </section>
              </>
            )}
          </div>
        )}
      </div>

      {effectiveFoot && <div className="pg-foot">{effectiveFoot}</div>}
    </article>
  );
}

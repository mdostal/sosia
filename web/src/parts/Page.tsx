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
import { openOnTimelineHref, waitingAutoHref, waitingCardHref } from "../route.ts";
import {
  CARD_WORDS,
  closeVersionsWords,
  heldPiecesCount,
  whichVersionWords,
  linesHereWords,
  otherKindWords,
  questionAboutWords,
  talksWords,
} from "./card-words.ts";
import {
  dotAfter,
  explainWords,
  type Differ,
  type Explained,
  type Part,
  type Piece,
  timeWords,
  type PieceKind,
} from "./explain-words.ts";
import { expiryWords, formatDates, formatShortDate } from "./dates.ts";
import type { AskedKeep } from "./asked.ts";
import { PageQuestion } from "./AskedQuestions.tsx";
import { CertificatePaper } from "./CertificateRow.tsx";
import { emptyWords, flattenOpenedLines, headOf, mapSureState, type TieWords } from "./head-words.ts";
import { Mark, SureMark, ToldMark } from "./Marks.tsx";
import { missing } from "./missing.ts";
import type { FormsKeep } from "./piece-forms.ts";
import { hasForms, PieceForms } from "./PieceForms.tsx";
import { PieceMarks } from "./PieceMarks.tsx";
import { countedWords, isTechnology, usedPlaces } from "./places.ts";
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
  | "talks"
  | "others";

export interface OpenedLine {
  name: string | null;
  link: string;
  suggestion?: string;
  state: PieceState;
  takenIn: boolean;
  from: string | null;
  to: string | null;
  sources: number[];
  /** No paper says it, held or not: only the owner does. */
  ownWord?: boolean;
  conflict?: Question;
  under?: OpenedGroup[];
  /** Set by the timeline: still going by a source, after an employer it names ended. */
  endDisputed?: boolean;
  /** Tied to more than one of the role's employers: all of them, by name. */
  ats?: string[];
  /** Another line in the same list has this name. */
  sameName?: string;
  /** Of a project: the first line of what was built. */
  summary?: string;
  /** An employer the owner was at more than once, and nothing on file says in which stay. */
  noStay?: boolean;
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
  /** What was built, in the words on file. `summaryHeld`: there are some, and they may not be shown. */
  summary?: string;
  summaryHeld?: boolean;
  /** Set by the timeline: a role lies outside this employer's own years. */
  differs?: boolean;
  /** Set by the timeline: still going by a source, after an employer it names ended. */
  endDisputed?: boolean;
}

/** A fact a sentence of the head names and links to; a role at several employers comes with them. */
export interface OpenedPlace {
  id: number;
  kind: string;
  name: string;
  at?: OpenedPlace[];
  /** Only where a technology was used: when, and whether every tie that says so still waits. */
  spans?: Array<{ from: string | null; to: string | null }>;
  waits?: boolean;
}

export interface Opened {
  fact: OpenedFact;
  groups: OpenedGroup[];
  numbered: OpenedSource[];
  held: number;
  /** It was withdrawn: its name and where it was written are all there is. */
  withdrawn?: boolean;
  /** The opened thing itself: its row of the list, and what is tied to it. */
  head?: {
    sources: number;
    heldSources: number;
    /** The owner picked between what its sources say: they do not agree. */
    differed?: true;
    /** It stands as it does with an answer of the owner's. */
    withAnswer?: true;
    /** Only of a certificate: what its row says of it (rt-104). */
    certificate?: {
      version: string | null;
      issuer: string | null;
      credentialId: string | null;
      paper: Place | null;
      seen: Record<"version" | "issuer" | "number" | "paper", "there" | "waiting" | "not_shown" | "none">;
      which?: { versions: string[]; card: number | null };
    };
    presence: Record<"sources" | "employer" | "project" | "client" | "technology" | "used" | "under" | "start" | "end", "there" | "waiting" | "not_shown" | "none">;
    useSpans?: Array<{ from: string | null; to: string | null }>;
    useDatesHeld?: { from: boolean; to: boolean };
    usedAt?: OpenedPlace[];
    clientOf?: Array<{ project?: OpenedPlace; at: OpenedPlace[] }>;
  };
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
  /** What was built, in one line. */
  summary?: string;
  /** Quiet words before the name: what this line gives of the opened piece. */
  lead?: string;
  /** How-sure state rendered on opened-page lines. */
  sureState?: SureState | null;
  /** What the mark is about, where that is not the line itself. */
  markSays?: string;
  /** 1-based source numbers backing this line. */
  refs: number[];
  /** No paper says it, only the owner. */
  ownWord?: boolean;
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
  /** Said after the heading, in place of the number of lines. */
  count?: string;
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
  /** The screen around the page decides where the focus goes on open, Back and Forward. */
  focusByParent?: boolean;
  /** Fact link to restore focus to when returning via Back (e.g., "sosia:fact/42"). */
  focusLink?: string | null;
  /** Counts what the owner pressed to open something here. Where the focus goes after a press is theirs, until the next one. */
  opening?: number;
  /** Play entry fade when opening; set false after first entry so resizes never replay it. */
  animate?: boolean;
  /** Called once the entry animation finishes. */
  onEntryDone?: () => void;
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
  /** A question on this page was answered or undone: read the page again, without the words of opening it. */
  onAnswered?: () => void;
  /** Keeps what was answered here while the page is drawn in another place, as when the window gets narrow. */
  askedKeep?: AskedKeep;
  /** Keeps the receipts of "Say where" and "These two are one" likewise. Another map: a paper changed, and they go. */
  formsKeep?: FormsKeep;
  /** The open piece was joined into another: that one takes its place, and no way leads back to it. */
  onReplaced?: (from: string, to: string) => void;
  onSessionEnded?: () => void;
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
/** Names stand in a line; a long list of them says the first ones, and how many there are. */
const NAMES_COLLAPSE_AT = 12;
const NAMES_SHOWN_FIRST = 10;
const REFS_SHOWN_FIRST = 3;
const YEAR_GROUP_THRESHOLD = 20;
const TWO_COL_REM = 47;
const WIDE_VIEWPORT_PX = 1100;

/** A paper's panel over the page or beside it. The panel the page itself stands in is none. */
const paperOver = (page: HTMLElement | null): boolean => typeof document !== "undefined" && [...document.querySelectorAll(".source")].some((panel) => !page || !panel.contains(page));

function groupHeading(factKind: CareerNodeKind, groupKind: GroupKind): string {
  switch (groupKind) {
    case "roles":
      return "Roles";
    case "projects":
      return factKind === "client" ? "What you did for them" : factKind === "project" ? "Projects tied to it" : "Projects";
    case "technologies":
      if (factKind === "project") return "What you used";
      if (factKind === "certification") return "What it shows that you know";
      if (factKind === "client") return "What you used";
      if (factKind === "role" || factKind === "employer") return "Used there";
      return "Technologies";
    case "clients":
      return "For whom";
    case "certificates":
      return isTechnology(factKind)
        ? "Certificates that show it"
        : "Certificates";
    case "results":
      return "What came of it";
    case "employers":
      if (factKind === "role") return "The job";
      if (factKind === "client") return "Where";
      return "Where it belongs";
    case "talks":
      return "Also came up in talks";
    case "others":
      return "Also tied to";
  }
}

/** Whether a passage gives this date: its year, and its month where that is known. */
function saysDate(passage: string, iso: string): boolean {
  const [year = "", month] = iso.split("-");
  if (!passage.includes(year)) return false;
  if (!month) return true;
  const name = formatShortDate(iso).slice(0, 3).toLowerCase();
  return passage.includes(`${year}-${month}`) || passage.includes(`${month}/${year}`) || passage.includes(`${month}.${year}`) || new RegExp(`\\b${name}`, "i").test(passage);
}

/** "What it says": a certificate's own dates, number and giver, each with the papers that give it. */
function certificateLines(opened: Opened): PageLine[] {
  const { fact, head, numbered } = opened;
  const sureState = mapSureState(fact.state, fact.takenIn, fact.conflict, head?.sources ?? numbered.length);
  const line = (key: string, lead: string, name: string, says: (passage: string) => boolean): PageLine => ({
    key: `says:${key}`, kind: "says", lead, name, sureState, refs: numbered.filter((one) => !one.against && says(one.passage)).map((one) => one.n),
  });
  const words = (value: string) => (passage: string) => passage.toLowerCase().includes(value.toLowerCase());
  const { issuer = null, credentialId = null, seen } = head?.certificate ?? {};
  const unshown = (key: "issuer" | "number", lead: string): PageLine[] =>
    seen?.[key] === "not_shown" ? [{ key: `says:${key}`, kind: "says", lead, name: missing("not_shown", "cell")!, sureState: null, refs: [] }] : [];
  const to = fact.to === "going" ? null : fact.to;
  return [
    ...(fact.from ? [line("from", CARD_WORDS.earned, formatShortDate(fact.from), (p) => saysDate(p, fact.from!))] : []),
    ...(to ? [line("to", expiryWords(to).startsWith("ran") ? CARD_WORDS.ranOut : CARD_WORDS.runsOut, formatShortDate(to), (p) => saysDate(p, to))] : []),
    ...(credentialId ? [line("number", CARD_WORDS.certificateNumber, credentialId, words(credentialId))] : unshown("number", CARD_WORDS.certificateNumber)),
    ...(issuer ? [line("giver", CARD_WORDS.givenBy, issuer, words(issuer))] : unshown("issuer", CARD_WORDS.givenBy)),
  ];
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
      if (paperOver(viewRef.current)) return;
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
  focusByParent = false,
  opening,
  animate = true,
  onEntryDone,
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
  onAnswered,
  askedKeep,
  formsKeep,
  onReplaced,
  onSessionEnded,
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
  const [entryDoneFor, setEntryDoneFor] = useState<string | null>(null);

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
  /** Where the focus stood at the press that opened this, and where it was put since: if it is elsewhere, the owner went there. */
  const focusSince = useRef<{ opening: number | undefined; at: Element | null; put: Element | null }>({ opening: undefined, at: null, put: null });
  useEffect(() => {
    if (!isOpenedMode || focusByParent) return;
    const key = `${opening ?? ""}|${activeFactLink ?? ""}|${pageState}|${focusLink ?? ""}`;
    if (focusedForKey.current === key) return;
    const transitionedToReady = prevPageState.current !== "ready" && pageState === "ready";
    const navigated = focusedForKey.current !== null;
    prevPageState.current = pageState;
    focusedForKey.current = key;
    const now = document.activeElement;
    const since = focusSince.current;
    if (since.opening !== opening) Object.assign(since, { opening, at: now, put: null });
    else if (opening !== undefined && now && now !== document.body && now !== since.at && now !== since.put) return;
    if (!navigated && !transitionedToReady && !focusLink) return;
    // A paper lies open over it and the owner is there: the page has its turn when that is closed.
    if (now?.closest(".source") && paperOver(rootRef.current)) return;

    if (pageState === "ready" && focusLink && rootRef.current) {
      const target = rootRef.current.querySelector<HTMLElement>(`[data-link="${CSS.escape(focusLink)}"]`);
      if (target) {
        since.put = target;
        target.focus({ preventScroll: true });
        // The bottom bar of a phone covers what stands under it: the middle is free on every window.
        const { top, bottom } = target.getBoundingClientRect();
        if (top < 0 || bottom > window.innerHeight * 0.9) target.scrollIntoView?.({ block: "center" });
        return;
      }
    }
    const title = localHeadingRef.current;
    since.put = title;
    title?.focus({ preventScroll: true });
    // On a phone the page stands under the list: without this nothing seems to happen.
    const top = title?.getBoundingClientRect().top ?? 0;
    if (top < 0 || top > window.innerHeight * 0.8) title?.scrollIntoView?.({ block: "start" });
  }, [activeFactLink, focusByParent, focusLink, isOpenedMode, opening, pageState]);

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
  const { sources, groups, sourceLineCounts, explained, explainedParts, ties, heldCount, displayTitle, topConflict } = useMemo(() => {
    if (!isOpenedMode) {
      const srcs = propSources ?? [];
      const grps = propGroups ?? [];
      return {
        sources: srcs,
        groups: grps,
        sourceLineCounts: new Map<number, number>(),
        explained: null as { when: string } | null,
        explainedParts: [] as Explained["parts"],
        ties: [] as TieWords[],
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
        explained: null as { when: string } | null,
        explainedParts: [] as Explained["parts"],
        ties: [] as TieWords[],
        heldCount: 0,
        displayTitle: headTitle || (pageState === "failed" ? "Could not open this page" : "Opening"),
        topConflict: undefined as Question | undefined,
      };
    }

    const head = headOf(opened, effectiveCanAnswer);
    const conflictOnTop =
      opened.fact.conflict &&
      // Asked after a yes too, as on Home: another source came with something else.
      opened.fact.state !== "held" &&
      opened.fact.state !== "denied"
        ? opened.fact.conflict
        : undefined;

    const srcs: PageSource[] = opened.numbered.map((s) => ({
      n: s.n,
      link: s.link,
      name: s.name,
      passage: s.passage,
      against: s.against,
      also: s.also,
    }));

    const aJob = opened.fact.kind === "role" || opened.fact.kind === "employer";
    const saysNo = new Set(srcs.filter((one) => one.against).map((one) => one.n));
    const convertLine = (line: OpenedLine, keyPrefix: string, idx: number, kind: GroupKind): PageLine => {
      const mapped = mapSureState(line.state, line.takenIn, line.conflict, line.sources.length);
      // One paper says yes and another no, and nobody decided: the line says so, not only the cross at the number.
      const sureState = mapped === "waiting" && !aJob && line.sources.some((n) => saysNo.has(n)) ? "disagree" : mapped;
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
        dates: line.endDisputed ? timeWords({ from: line.from, to: line.to, endDisputed: true }) : formatDates(line.from, line.to, LASTING.has(kind)),
        ...(line.sameName || line.ats ? { aside: [line.sameName && (kind === "others" ? otherKindWords(line.sameName) : line.sameName), line.ats && `At ${line.ats.join(" and ")}`].filter(Boolean).join(" · ") } : {}),
        sureState,
        // On a job's page the mark at a line is about the tie: to a project of it, or to what was used or met there.
        ...(sureState === "waiting" && (kind === "projects" || kind === "technologies" || kind === "clients") && aJob
          ? { markSays: tieWords(effectiveCanAnswer, kind) }
          : {}),
        refs: line.sources,
        ...(line.ownWord ? { ownWord: true } : {}),
        ...(line.summary ? { summary: line.summary } : {}),
        nested,
        disputed: Boolean(line.conflict && line.state !== "yes"),
      };
    };

    // A technology's page: one list of where it was used, oldest first. An employer is the heading of its part; the tie
    // to your time there, your roles and the projects stand under it, each with its own years and papers.
    const places = isTechnology(opened.fact.kind) ? usedPlaces(opened) : [];
    const placeKind = { roles: CARD_WORDS.yourRole, projects: CARD_WORDS.aProject, clients: CARD_WORDS.aClient } as const;
    const placeLine = ({ kind, line, itself }: (typeof places)[number], idx: number): PageLine => {
      const made = convertLine(line, "used", idx, kind);
      if (kind !== "employers") return { ...made, aside: [placeKind[kind], made.aside].filter(Boolean).join(" · ") };
      const under = (made.nested ?? []).flatMap((sub) => sub.lines.map((one) => (sub.kind === "roles" ? { ...one, aside: [CARD_WORDS.yourRole, one.aside].filter(Boolean).join(" · ") } : one)));
      const there: PageLine[] = itself ? [{ ...made, key: `${made.key}:itself`, name: CARD_WORDS.fromYourTimeThere, link: undefined, nested: undefined, ...(made.sureState === "waiting" ? { markSays: tieWords(effectiveCanAnswer, "technologies") } : {}) }] : [];
      return {
        ...made, dates: null, sureState: null, refs: [], disputed: false,
        nested: [{ id: `used-${idx}-there`, kind: "projects", label: "", lines: [...there, ...under] }],
      };
    };
    const placed: PageGroup[] = places.length
      ? [{ id: "used", kind: "employers", label: "Where you used it", count: ((n) => (n ? `in ${n}` : String(places.length)))(countedWords(places)), lines: places.map(placeLine) }]
      : [];
    const says = opened.fact.kind === "certification" ? certificateLines(opened) : [];
    const grps: PageGroup[] = opened.groups
      .filter((g) => g.lines.length > 0 && !(places.length && (g.kind === "employers" || g.kind === "roles" || g.kind === "projects" || g.kind === "clients")))
      .map((g) => ({
        id: g.at === undefined ? g.kind : `at-${g.kind}-${g.atId}`,
        kind: g.kind,
        ...(g.at === undefined ? {} : { at: g.at, atId: g.atId }),
        label: g.at === undefined ? groupHeading(opened.fact.kind, g.kind) : (ELSEWHERE_HEADINGS[g.kind] ?? groupHeading(opened.fact.kind, g.kind)),
        lines: g.lines.map((line, idx) => convertLine(line, g.kind, idx, g.kind)),
      }));
    grps.unshift(...placed, ...(says.length ? [{ id: "says", label: CARD_WORDS.whatItSays, count: "", lines: says }] : []));

    const counts = new Map<number, number>();
    const count = (lines: readonly PageLine[]): void => {
      for (const l of lines) {
        for (const n of new Set(l.refs)) counts.set(n, (counts.get(n) ?? 0) + 1);
        for (const sub of l.nested ?? []) count(sub.lines);
      }
    };
    for (const g of grps) count(g.lines);

    return {
      sources: srcs,
      groups: grps,
      sourceLineCounts: counts,
      explained: { when: head.when },
      explainedParts: head.parts,
      ties: head.ties,
      heldCount: opened.held,
      displayTitle: head.name,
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
    if (paperOver(rootRef.current)) return;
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

  // Escape closes one layer at a time wherever focus sits:
  // Explain (window capture) -> SourcePanel (.source) -> unfolded words -> Back -> Close.
  useEffect(() => {
    if (activeOpenSource === null && !onBack && !onClose) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (paperOver(rootRef.current)) return;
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
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [activeOpenSource, onBack, onClose]);

  const renderLineMark = (line: PageLine) => {
    if (!isOpenedMode || !line.sureState) return null;
    if (line.ownWord && line.sureState === "yes") return <span className="pg-mark-yes soft">{CARD_WORDS.ownWord}</span>;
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
      isOpenedMode && onOpen && line.link && line.link.startsWith("sosia:fact/") &&
        // Off a job's page a waiting line may be a place that is on file, and that has a page of its own.
        (!line.suggestion || (opened && opened.fact.kind !== "employer" && opened.fact.kind !== "role")),
    );
    const refsExpanded = expandedRefs.has(line.key);
    const visibleRefs =
      line.refs.length > REFS_SHOWN_FIRST && !refsExpanded ? line.refs.slice(0, REFS_SHOWN_FIRST) : line.refs;
    const moreRefsCount = line.refs.length - REFS_SHOWN_FIRST;

    const inlineOpen =
      activeOpenSource !== null && effectiveWhere === "inline" && activeOpenSource.lineKey === line.key;
    const inlineSrc = inlineOpen ? sourceByN.get(activeOpenSource.n) ?? null : null;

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
            {line.lead && <span className="pg-lead">{line.lead} </span>}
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
            {line.note && <span className="pg-note"> {line.note}</span>}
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
            {line.summary && <p className="pg-built-line">{line.summary}</p>}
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
              <div key={sub.id} className={sub.label ? "pg-sub-group" : "pg-sub-group is-plain"}>
                {sub.label && <span className="pg-sub-k">{sub.label}</span>}
                {renderNames(sub.id, sub.kind, sub.lines, "pg-list pg-sub-list")}
              </div>
            ))}
          </div>
        )}
      </li>
    );
  };

  /** Names without anything under them stand in a line, as on the drawings: one line for each of them is a wall. */
  const renderNames = (id: string, kind: GroupKind | undefined, lines: readonly PageLine[], className: string): ReactNode => {
    const inLine = isOpenedMode && (kind === "technologies" || kind === "clients") && lines.every((line) => !line.nested?.length && !line.summary);
    if (!inLine) return <ul className={className}>{lines.map(renderLineItem)}</ul>;
    const long = lines.length > NAMES_COLLAPSE_AT, expanded = expandedGroups.has(id);
    return (
      <>
        <ul className={`${className} is-names`}>{(long && !expanded ? lines.slice(0, NAMES_SHOWN_FIRST) : lines).map(renderLineItem)}</ul>
        {long && (
          <button type="button" className="lk mo-press pg-all" aria-expanded={expanded} onClick={() => toggleGroupExpand(id, lines[NAMES_SHOWN_FIRST]?.key)}>
            {expanded ? CARD_WORDS.showFewer : `All ${lines.length}`}
          </button>
        )}
      </>
    );
  };

  /** The talks that name a technology: closed, since talking about it is not using it. A line opens the talk itself. */
  const renderTalks = (group: PageGroup) => {
    const open = expandedGroups.has(group.id);
    return (
      <div key={group.id} className="pg-sec pg-talks">
        <button id={`${uid}-sec-${group.id}`} type="button" className="lk mo-press pg-all" aria-expanded={open} aria-controls={`${uid}-talks`} onClick={() => toggleGroupExpand(group.id)}>
          <svg className="pg-talks-ic" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
            <path d="M6 3.5L10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span>{talksWords(group.lines.length)}</span>
        </button>
        <div id={`${uid}-talks`} hidden={!open}>
          {open && (
            <div className="mo-appear">
              <p className="soft">{CARD_WORDS.talkingIsNotUsing}</p>
              <ul className="pg-list">
                {group.lines.map((line) => (
                  <li key={line.key} className="pg-line">
                    <div className="pg-row">
                      <div className="pg-body">
                        {onOpenSource ? (
                          <button type="button" className="pg-a pg-talk mo-press" data-link={line.link} onClick={(e) => onOpenSource(line.link!, e.currentTarget)}>
                            {line.name}
                          </button>
                        ) : (
                          <span className="pg-name">{line.name}</span>
                        )}
                        {line.dates && <span className="pg-dates"> {line.dates}</span>}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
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

    return renderNames(group.id, group.kind, group.lines, "pg-list");
  };

  const renderSourceItem = (src: PageSource) => {
    const isOpenInMargin =
      activeOpenSource !== null && activeOpenSource.n === src.n && effectiveWhere === "margin";
    const isLinked = activeSourceRefs.has(src.n);
    // A source that says no has its pill: "1 line here" would read as a line it backs.
    const lineCount = src.against ? 0 : (sourceLineCounts.get(src.n) ?? 0);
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

  const empty = isOpenedMode && pageState === "ready" && opened && !opened.withdrawn ? emptyWords(opened, Boolean(topConflict)) : null;
  // Of a technology it says where its first list would stand: above what there is beside it.
  const emptyFirst = Boolean(opened && isTechnology(opened.fact.kind));
  /** One the owner said no to has nothing to say where, and is never joined. */
  const offers = Boolean(opened && opened.fact.state !== "denied" && hasForms(opened.fact.kind));
  /** Where it was used, or whose it is, is shown already: then another place is said. */
  const tiedAlready = Boolean(opened && (emptyFirst ? usedPlaces(opened).length : opened.fact.kind === "client" ? opened.head?.clientOf?.length : opened.groups.some((g) => g.kind === "clients" && g.lines.length)));
  // What waits on a job's page is answered from its rows; every other page says where.
  const acts = (() => {
    if (!opened || pageState !== "ready" || !effectiveCanAnswer || opened.fact.kind === "employer" || opened.fact.kind === "role") return null;
    const all = flattenOpenedLines(opened.groups.filter((g) => g.kind !== "talks"));
    const waiting = all.find((line) => line.suggestion && line.state === "waits")?.suggestion;
    const id = waiting ? Number(waiting.slice(1)) : NaN;
    return { card: Number.isSafeInteger(id) ? waitingCardHref(id) : null, auto: all.some((line) => line.takenIn && line.state === "taken_in") };
  })();
  const showMargin = pageState === "ready" && sources.length > 0;
  const built = opened && (opened.fact.summary ?? (opened.fact.summaryHeld ? missing("not_shown", opened.fact.kind === "project" ? "built" : "about") : null));
  const paperLine = isOpenedMode && pageState === "ready" && opened ? <CertificatePaper opened={opened} canAnswer={effectiveCanAnswer} /> : null;
  const which = topConflict?.kind === "version" ? opened?.head?.certificate?.which : undefined;
  // A page with no lines has nothing for its sources to stand beside: one column, and no line drawn across to them.
  const oneColumn = !showMargin || (isOpenedMode && groups.length === 0);

  const sourcesRegionLabel = isOpenedMode
    ? `${CARD_WORDS.whereItIsWritten} (${sources.length}) — ${displayTitle}`
    : `${CARD_WORDS.sourcesHeading} (${sources.length}) — ${displayTitle}`;

  const entryKey = activeFactLink ?? "__open__";
  const showEntryAnim = isOpenedMode && animate && entryDoneFor !== entryKey;

  const rootClass = ["opened pg", narrow ? "is-narrow" : "", className].filter(Boolean).join(" ");

  return (
    <article
      id={id}
      ref={rootRef}
      className={rootClass}
      aria-labelledby={headingId}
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
              <span key={activeFactLink ?? displayTitle} className={showEntryAnim ? "mo-appear" : undefined}>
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
            {explained.when && !opened?.withdrawn && <p className="pg-when">{explained.when}</p>}
            {ties.map((tie, i) => (
              <p className="pg-ties" key={i}>
                {tie.words.map((word, j) =>
                  typeof word === "string" ? (
                    <Fragment key={j}>{word}</Fragment>
                  ) : onOpen ? (
                    <Fragment key={j}>
                    <a
                      className="pg-a"
                      href={linkHref(word.link)}
                      data-link={word.link}
                      onClick={(e) => {
                        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                        e.preventDefault();
                        onOpen(word.link, e.currentTarget);
                      }}
                    >
                      {word.name}
                    </a>
                    {word.waits && <ToldMark state="waiting" says={tieWords(effectiveCanAnswer, "technologies")} />}
                    </Fragment>
                  ) : (
                    <Fragment key={j}>
                      {word.name}
                      {word.waits && <ToldMark state="waiting" says={tieWords(effectiveCanAnswer, "technologies")} />}
                    </Fragment>
                  ),
                )}
              </p>
            ))}
            {opened?.withdrawn ? <p className="pg-sure"><Mark tone="no">{CARD_WORDS.withdrawn}</Mark></p> : explainedParts.length > 0 && (
              <p className="pg-sure">
                <SureParts parts={explainedParts} />
              </p>
            )}
          </div>
        )}
        {acts && (acts.card || acts.auto) && (
          <p className="pg-do">
            {acts.card && <a className="lk mo-press" href={acts.card}>{CARD_WORDS.answerOnCard}</a>}
            {acts.auto && <a className="lk mo-press" href={waitingAutoHref()}>{CARD_WORDS.undoTakenIn}</a>}
          </p>
        )}
        {mirror && isOpenedMode && <p className="pg-mirror soft">{CARD_WORDS.mirrorPageNotice}</p>}
        {subtitle && <div className="pg-sub">{subtitle}</div>}
      </header>

      {isOpenedMode && pageState === "ready" && built && <p className="pg-built">{built}</p>}

      {isOpenedMode && pageState === "ready" && opened && !opened.withdrawn && (offers || emptyFirst) && (
        <PieceForms
          key={`forms:${opened.fact.link}`}
          fact={{ id: opened.fact.id, link: opened.fact.link, kind: opened.fact.kind, name: opened.fact.name }}
          offered={offers}
          empty={emptyFirst ? empty : null}
          tied={tiedAlready}
          readOnly={!effectiveCanAnswer}
          level={headingLevel === 2 ? 3 : headingLevel === 3 ? 4 : 5}
          keep={formsKeep}
          onChanged={onAnswered}
          onReplaced={onReplaced}
          onSessionEnded={onSessionEnded}
        />
      )}

      {isOpenedMode && pageState === "ready" && opened && (
        <PageQuestion
          key={opened.fact.link}
          link={opened.fact.link}
          name={displayTitle}
          keep={askedKeep}
          conflict={topConflict}
          readAs={opened}
          level={headingLevel === 2 ? 3 : headingLevel === 3 ? 4 : 5}
          heading={which && whichVersionWords(which.versions)}
          about={topConflict?.ends ? `${questionAboutWords(topConflict.ends, opened.fact.kind === "employer")} ${displayTitle}` : undefined}
          numberOf={(link) => sources.find((s) => s.link === link)?.n}
          readOnly={!effectiveCanAnswer}
          onOpenSource={onOpenSource}
          onChanged={onAnswered}
          onSessionEnded={onSessionEnded}
        />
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
            className={`pg-cols${oneColumn ? " is-single" : ""}${showEntryAnim ? " mo-appear" : ""}`}
            onAnimationEnd={(e) => {
              if (e.target === e.currentTarget && e.animationName === "mo-appear") {
                setEntryDoneFor(entryKey);
                onEntryDone?.();
              }
            }}
          >
            <div className="pg-claims">
              {groups
                .filter((g) => g.at === undefined)
                .map((g) => g.kind === "talks" ? renderTalks(g) : (
                  <section key={g.id} className="pg-sec">
                    <SectionHeading id={`${uid}-sec-${g.id}`} tabIndex={-1} className="pg-sec-h">
                      {g.label}
                      {isOpenedMode && g.count !== "" && <span className="pg-c"> {g.count ?? g.lines.length}</span>}
                    </SectionHeading>
                    {renderGroupLines(g)}
                  </section>
                ))}
              {[...new Map(groups.flatMap((g) => (g.at === undefined ? [] : [[g.atId, g.at] as const])))].map(([atId, at], n) => (
                <section key={atId} className="pg-sec" aria-labelledby={`${uid}-at-${n}`}>
                  <SectionHeading id={`${uid}-at-${n}`} className="pg-sec-h">
                    Tied to {at} itself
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

              {empty && !emptyFirst && <p className="pg-none">{empty}</p>}
              {!showMargin && paperLine}
              {isOpenedMode && sources.length === 0 && heldCount > 0 && (
                <p className="pg-held">
                  <SureMark state="held" alone quiet /> <span>{heldPiecesCount(heldCount)}</span>
                </p>
              )}
            </div>

            {showMargin && (
              <>
                {!oneColumn && (
                  <div ref={edgeRef} className="pg-edge" aria-hidden="true">
                    <div ref={tieRef} className="pg-tie mo-tie" />
                  </div>
                )}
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
                      <SureMark state="held" alone quiet /> <span>{heldPiecesCount(heldCount)}</span>
                    </p>
                  )}
                  {paperLine}
                </section>
              </>
            )}
          </div>
        )}
      </div>

      {isOpenedMode && pageState === "ready" && opened && !opened.withdrawn && onSessionEnded && (
        <PieceMarks key={`marks:${opened.fact.link}`} id={opened.fact.id} link={opened.fact.link} kind={opened.fact.kind} readOnly={!effectiveCanAnswer} {...(onAnswered ? { onChanged: onAnswered } : {})} onSessionEnded={onSessionEnded} />
      )}

      {effectiveFoot && <div className="pg-foot">{effectiveFoot}</div>}
    </article>
  );
}

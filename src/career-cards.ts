// Career cards (rt-25, rt-63): what waits about the owner's jobs, certificates, clients, and ties.
// One card per employer, per certificate giver, or "No employer named" for the rest.
// Reading writes nothing; every answer goes through src/record.ts. See docs/ARCHITECTURE.md.
import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

import {
  addTitleClaimTuple,
  anyOpenEnd,
  answeredClusterPrimary,
  buildQuestionContext,
  canonicalEmployerScopeKey,
  conflictsOf,
  datesPrint,
  employerCore,
  findEmployerSpellingClusters,
  joinedDateAlternatives,
  joinedDateConflictFactIds,
  openDateAlternatives,
  oneOrTwoPrint,
  pairHasTitleRelation,
  readQuestionAnswers,
  versionPrint,
  whichStayPrint,
  type PreloadedLiveRow,
  type Question,
  type QuestionKind,
  type QuestionAnswerRow,
  type QuestionContext,
  type TitleClaimTuple,
} from "./card-questions.ts";
import { certificateNameKey, certificateVersionBase, exactCertificate, sameCertificate, type CertificateIdentity } from "./certificates.ts";
import { datesDisagree, sharedDate } from "./conflicts.ts";
import { type End } from "./answers-taken.ts";
import { answersOn, datesSaid, oneJobs, pickedOn, stillSaid } from "./said-before.ts";
import { sourceKeyOf } from "./distinct-sources.ts";
import { careerNodeKey, type CareerNodeKind } from "./graph/index.ts";
import { datesOf, readWrittenDate } from "./graph/dates.ts";
import { checkedDate } from "./graph/life.ts";
import { type EvidenceHolds, evidenceHolds, evidenceSetAside } from "./held.ts";
import { activeJoinedSources } from "./joined.ts";
import { nearFactKey, sourceNames } from "./owner.ts";
import { type Holds, sourceHolds } from "./recording-hold.ts";
import { acceptLineIn, acceptTie, type Change, DecisionError, refuseLineIn, refuseTiesIn, type Said, saidFreely, sourcesOf, type SuggestionRow, writer } from "./record.ts";
import { edgesShown, statesFor, type Piece, type Stated } from "./state.ts";
import { type FactsShown, factsShown } from "./fact-shown.ts";
import { certificateIdentity, datesApart, employerOf, type FactIdentities, factIdentities, factMatches, type FactRow, firstDay, lastDay, normalizedDates, splitGluedRole, startsMeet } from "./suggestion-identity.ts";
import { refusalIndex, refusedAcross } from "./suggestion-refusals.ts";
import { certRowMatchesTieEnd, endOnFile, type Tie } from "./ties.ts";

const FACT_KINDS = ["employer", "role", "project", "outcome", "client", "certification"] as const;
type CardFactKind = (typeof FACT_KINDS)[number];
const KINDS = [...FACT_KINDS, "tie"] as const;
export type LineKind = (typeof KINDS)[number];
export type CardOf = "employer" | "giver" | "none";
type FactChange = Extract<Change, { do: "fact" }>;
type NearKind = "skill" | "concept" | "methodology";
const NEAR_KINDS = new Set<string>(["skill", "concept", "methodology"]);
const SCOPED_FACT_KINDS = new Set<string>(["role", "project", "outcome"]);
const NO_EMPLOYER_NAME = "No employer named";
/** Reserved card group & `seen` key for "No employer named"; cannot collide with `careerNodeKey("employer", ...)` (which drops `:`). */
const NONE_GROUP = "card:none";

/** A date somebody gives, and how many distinct sources give it. */
export interface DateCount { at: string; sources: number }
/** One place a line was read: a link that opens it, the document's name, and the words. */
export interface Place {
  link: string;
  name: string | null;
  passage: string;
  against?: true;
  /** On a card: which of its papers, numbered from 1. Two lines of one paper, and its close versions, have one number. */
  paper?: number;
}
export interface CertificateChoice { id: number; link: string; name: string; issuer: string | null; credentialId: string | null; from: string | null; to: string | null; /** A paper of it is held: what is null is not shown. */ notShown?: true }
export interface CareerLine {
  /** Names the line as it was shown. It changes when anything about the line does, so an answer to an older showing is refused. */
  key: string;
  kind: LineKind;
  name: string;
  /** The waiting suggestions of the line. */
  ids: number[];
  /** The fact on file the line is about; `confirmed` when the owner already said yes to it. */
  fact: { id: number; link: string; name: string; confirmed: boolean; from: string | null; to: string | null } | null;
  sources: number;
  ticked: boolean;
  /** Something says it is not so. */
  against: boolean;
  /** Its dates fit more than one stay with this title, or none of them: the owner has to say when it was. */
  unplaced: boolean;
  from: DateCount[];
  to: DateCount[];
  places: Place[];
  /** Key of the line of the tie's far end. */
  under?: string;
  /** Keys of ends that are not on file yet and must be taken first. */
  needs?: string[];
  /** Certificates on file that this line could be. The owner says which one (`LineAnswer.target`), or that it is another one. */
  which?: CertificateChoice[];
  /** Print of an open question (filled by rt-64b). */
  question?: string;
  /** Open questions for this line, with `print` matching `key` (rt-18). */
  questions?: Question[];
}
export interface CareerCard {
  of: CardOf;
  employer: string;
  spellings: string[];
  /** Keys for all spellings of this card; send back in `seen` to page past it. */
  seen: string[];
  sources: number;
  lines: CareerLine[];
}
export interface CareerCards { cards: CareerCard[]; /** True when more unseen cards remain. */ more: boolean }

interface Dates { from: string | null; to: string | null }
/** One source saying one thing. */
export interface LineWords extends Dates { source: string; identity: string; passage: string; link: string }
type Words = LineWords;
interface CertDetails extends CertificateIdentity { skills?: string[] }
interface Item extends Dates {
  id: number;
  read: string;
  change: Change;
  employer: string | null;
  name: string;
  print: string;
  said: Array<Words & { name: string; employer: string | null; issuer: string | null }>;
  cert?: CertDetails;
}
interface TieItem {
  id: number;
  read: string;
  tie: Tie;
  print: string;
  said: Words[];
}
interface Filed extends Dates {
  /** As it is on file, to match by. What a card shows of it is in the other fields. */
  row: FactRow;
  /** Its dates on file, to tell one stay from another. `from` and `to` are what may be shown. */
  on: Dates;
  summary: string | null;
  confirmed: boolean;
  employer: string | null;
  said: Words[];
  denied: Words[];
  cert?: CertDetails;
}
interface Slot extends Dates {
  kind: CardFactKind;
  fact: Filed | null;
  items: Item[];
  unplaced: boolean;
  cert?: CertDetails;
  /** Words from ties that brought this missing end along (no waiting fact suggestions of its own). */
  brought?: Words[];
  broughtName?: string;
  /** True when a synthesized missing end was previously refused by the owner. */
  refused?: boolean;
}
/** `ends`: their dates, with `open` where they do not know. `cannot`: their answer does not fit what is left or came since, so only they can say more. */
export interface LineWord { ends: Partial<Record<End, { at: string | null; open: boolean }>>; cannot: boolean }
interface Line {
  key: string;
  kind: LineKind;
  name: string;
  fact: Filed | null;
  items: Item[];
  unplaced: boolean;
  from: string | null;
  to: string | null;
  sources: Set<string>;
  denied: Words[];
  employer: string;
  cert?: CertDetails;
  brought?: Words[];
  refused?: boolean;
  /** Tie-only fields. */
  tieItems?: TieItem[];
  tieNearKind?: CareerNodeKind;
  ownedSkillIds?: number[];
  under?: string;
  needs?: string[];
  question?: string;
  questions?: Question[];
  /** Dates resolved by an answered `dates` question (never mutates cached slots). */
  resolvedDates?: { from?: DateCount[]; to?: DateCount[] };
  /** What the owner answered about this line, for a pass that takes it in. */
  word?: LineWord;
  /** Stay node id chosen by an answered `which_stay` question for this tie. */
  chosenStayId?: number;
  /** Resolved certification node id on file for a tie targeting a filed (possibly version-merged) certificate. */
  farCertId?: number;
  /** Stable slot identity for tying target keys across end-saving requests. */
  stableTarget?: string;
}
interface Group {
  of: CardOf;
  key: string;
  employer: string;
  spellings: string[];
  seen: string[];
  sources: Set<string>;
  lines: Line[];
}

const isFactKind = (kind: string): kind is CardFactKind => (FACT_KINDS as readonly string[]).includes(kind);
const isNearKind = (kind: string): kind is NearKind => NEAR_KINDS.has(kind);
const memo = <K, V>(make: (key: K) => V): ((key: K) => V) => {
  const known = new Map<K, V>();
  return (key) => {
    if (!known.has(key)) known.set(key, make(key));
    return known.get(key)!;
  };
};
const push = <K, V>(lists: Map<K, V[]>, key: K, ...values: V[]): void => {
  const list = lists.get(key);
  if (list) for (const value of values) list.push(value);
  else lists.set(key, values);
};
/** What is said most often, and of those the first in the alphabet. */
const commonest = (words: Iterable<string>): string => {
  const counts = new Map<string, number>();
  for (const word of words) counts.set(word, (counts.get(word) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]![0];
};
/** Dates the wrong way round say nothing about which stay is meant. */
const ordered = ({ from, to }: Dates): boolean => !from || !to || firstDay(from) <= lastDay(to);

type SourceKey = ReturnType<typeof sourceKeyOf>;

/** The giver of a certificate on file, when it may be shown. */
function issuerShown(details: FactsShown, row: { id: number; attributes: string }): string | null {
  const { issuer } = parseAttr(details.row(row).attributes);
  return typeof issuer === "string" && issuer.trim() ? issuer.trim() : null;
}

function parseAttr(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function certFromChange(change: FactChange): CertDetails {
  const norm = normalizedDates(change) as FactChange;
  return {
    name: norm.name,
    ...(norm.issuer ? { issuer: norm.issuer } : {}),
    ...(norm.credentialId ? { credentialId: norm.credentialId } : {}),
    ...(norm.from ? { from: norm.from } : {}),
    ...(norm.to ? { to: norm.to } : {}),
    ...(norm.skills?.length ? { skills: [...new Set(norm.skills)] } : {}),
  };
}

function mergeCert(a: CertDetails, b: CertDetails): CertDetails {
  const merged = exactCertificate(a, b) as CertDetails;
  if (a.skills?.length || b.skills?.length) {
    merged.skills = [...new Set([...(a.skills ?? []), ...(b.skills ?? [])])];
  }
  return merged;
}

/** What the key of a line is made from: all of the suggestion, and only what its free sources say while one of them is held. */
const printOf = (row: SuggestionRow, { change, sources, waits }: Said): string =>
  !waits ? `${row.what}\n${row.sources ?? ""}\n${JSON.stringify(change)}` : `${JSON.stringify(sources)}\n${JSON.stringify(change)}`;

/** A waiting fact/denial suggestion as a card reads it: what its free sources say. */
function itemOf(sourceKey: SourceKey, row: SuggestionRow, free: Said, employer: string | null): Item {
  const { change, sources } = free, print = printOf(row, free);
  const dates = (said: Change): Dates => {
    const read = normalizedDates(said);
    return read.do === "fact" ? { from: read.from ?? null, to: read.to ?? null } : { from: null, to: null };
  };
  const said = sources.map((source) => {
    const own = source.change ?? change;
    return {
      source: source.source,
      identity: sourceKey(source.source),
      passage: source.passage,
      link: /^(?:sosia:|https?:)/.test(source.source) ? source.source : `sosia:suggestion/${row.id}`,
      name: own.name,
      employer: own.do === "fact" && own.kind !== "employer" ? own.employer ?? null : null,
      issuer: own.do === "fact" && own.kind === "certification" ? own.issuer ?? null : null,
      ...dates(own),
    };
  });
  const cert = change.do === "fact" && change.kind === "certification" ? certFromChange(change) : undefined;
  return { id: row.id, read: readOf(row), change, employer, name: change.name, print, said, ...dates(change), ...(cert ? { cert } : {}) };
}

function tieItemOf(sourceKey: SourceKey, row: SuggestionRow, free: Said): TieItem {
  const { change, sources } = free;
  const tie = change as Tie;
  const print = printOf(row, free);
  const said = sources.map((source) => ({
    source: source.source,
    identity: sourceKey(source.source),
    passage: source.passage,
    link: /^(?:sosia:|https?:)/.test(source.source) ? source.source : `sosia:suggestion/${row.id}`,
    from: null,
    to: null,
  }));
  return { id: row.id, read: readOf(row), tie, print, said };
}

interface WaitingFact { kind: CardFactKind; employer: string | null; item: Item }
interface WaitingExtraFact { kind: "education" | NearKind; employer: string | null; item: Item }
interface WaitingDenial { kind: CareerNodeKind; name: string; said: Words[] }
interface WaitingNear { id: number; key: string }
interface ReadWaiting {
  facts: WaitingFact[];
  extraFacts: WaitingExtraFact[];
  ties: TieItem[];
  denials: WaitingDenial[];
  nearFacts: WaitingNear[];
  liveById: Map<number, PreloadedLiveRow>;
}
/** What the lines of one name were made from, and the lines. */
interface Made { items: readonly Item[]; denied: readonly Words[]; print: string; lines: Line[] }
const NONE: readonly never[] = [];

/** The waiting suggestions cards can hold. One from a held recording or paper is left out, words and count. Yields periodically so large twins stay responsive. */
function* readWaitingSteps(db: DatabaseSync, sourceKey: SourceKey, holds: Holds, extraKinds = false, beside: readonly number[] = [], only?: readonly number[]): Generator<void, ReadWaiting> {
  const facts: WaitingFact[] = [];
  const extraFacts: WaitingExtraFact[] = [];
  const ties: TieItem[] = [];
  const denials: WaitingDenial[] = [];
  const nearRows: Array<{ row: SuggestionRow; key: string }> = [];
  const tieNearKeys = new Set<string>();
  const liveById = new Map<number, PreloadedLiveRow>();

  const rows = (only
    ? db.prepare("SELECT * FROM suggestions WHERE state = 'waiting' AND id IN (SELECT value FROM json_each(?)) ORDER BY id").all(JSON.stringify(only))
    : beside.length
    ? db.prepare("SELECT * FROM suggestions WHERE state = 'waiting' OR id IN (SELECT value FROM json_each(?)) ORDER BY id").all(JSON.stringify(beside))
    : db.prepare("SELECT * FROM suggestions WHERE state = 'waiting' ORDER BY id").all()) as unknown as SuggestionRow[];
  yield;
  let seen = 0;
  for (const row of rows) {
    if ((++seen & 127) === 0) yield;
    let raw: { do?: unknown; kind?: unknown; name?: unknown; stance?: unknown };
    try {
      raw = JSON.parse(row.what) as { do?: unknown; kind?: unknown; name?: unknown; stance?: unknown };
    } catch {
      continue;
    }
    const whatDo = raw.do;
    const whatKind = typeof raw.kind === "string" ? raw.kind : "";
    if (whatDo === "fact" && isNearKind(whatKind)) {
      if (typeof raw.name === "string") nearRows.push({ row, key: nearFactKey(whatKind, raw.name) });
      continue;
    }
    if (extraKinds && whatDo === "fact" && whatKind === "education") {
      const free = saidFreely(row, holds);
      if (free?.change.do === "fact" && free.change.kind === "education") {
        extraFacts.push({ kind: "education", employer: free.change.employer ?? null, item: itemOf(sourceKey, row, free, free.change.employer ?? null) });
      }
      continue;
    }
    if (
      whatDo !== "tie" &&
      !(whatDo === "fact" && isFactKind(whatKind)) &&
      !(whatDo === "evidence" && raw.stance === "denies")
    ) {
      continue;
    }
    const free = saidFreely(row, holds), change = free?.change;
    if (!change) continue;
    liveById.set(row.id, { row, said: free! });
    if (change.do === "tie") {
      ties.push(tieItemOf(sourceKey, row, free!));
      if (isNearKind(change.kind)) tieNearKeys.add(nearFactKey(change.kind, change.name));
      continue;
    }
    if (change.do === "evidence" && change.stance === "denies") {
      const item = itemOf(sourceKey, row, free!, null);
      denials.push({ kind: change.kind, name: change.name, said: item.said });
      continue;
    }
    if (change.do === "fact" && isFactKind(change.kind)) {
      const employer = change.kind === "employer" ? change.name : change.employer ?? null;
      facts.push({ kind: change.kind, employer, item: itemOf(sourceKey, row, free!, employer) });
    }
  }

  // Only inspect skill/concept/methodology fact suggestions whose kind+name is named by a waiting tie (or all of them for automatic passes).
  const nearFacts: WaitingNear[] = [];
  if (tieNearKeys.size || extraKinds) {
    let nearSeen = 0;
    for (const { row, key } of nearRows) {
      if ((++nearSeen & 127) === 0) yield;
      const inTie = tieNearKeys.has(key);
      if (!inTie && !extraKinds) continue;
      const free = saidFreely(row, holds);
      if (!free) continue;
      if (inTie) {
        nearFacts.push({ id: row.id, key });
        liveById.set(row.id, { row, said: free });
      }
      if (extraKinds && free.change.do === "fact" && isNearKind(free.change.kind)) {
        extraFacts.push({ kind: free.change.kind, employer: null, item: itemOf(sourceKey, row, free, null) });
      }
    }
  }
  return { facts, extraFacts, ties, denials, nearFacts, liveById };
}

/** Reads live, visible client -> employer associations from graph edges (`client_of`, and `project`/`role -> client` `part_of`). */
function liveClientEmployers(
  db: DatabaseSync,
  facts: FactIdentities,
  shows: (edgeId: number) => boolean,
  states: (piece: Piece) => Stated,
): Map<string, string[]> {
  const found = new Map<string, string[]>();
  const add = (clientKey: string, empGroup: string): void => {
    const list = found.get(clientKey);
    if (!list) found.set(clientKey, [empGroup]);
    else if (!list.includes(empGroup)) list.push(empGroup);
  };
  const nodeVisible = (nodeId: number): boolean => {
    const s = states({ nodeId }).state;
    return s !== "held" && s !== "denied";
  };

  const clientOfRows = db
    .prepare(
      `SELECT e.id AS edge_id, c.id AS client_id, c.name AS client_name, e.to_id AS emp_id
       FROM career_edges e
       JOIN career_nodes c ON c.id = e.from_id
       JOIN career_nodes emp ON emp.id = e.to_id
       WHERE e.relation = 'client_of'
         AND e.invalidated_at IS NULL
         AND c.kind = 'client' AND c.invalidated_at IS NULL
         AND emp.kind = 'employer' AND emp.invalidated_at IS NULL
       ORDER BY e.id`,
    )
    .all() as Array<{ edge_id: number; client_id: number; client_name: string; emp_id: number }>;
  for (const row of clientOfRows) {
    if (!shows(Number(row.edge_id))) continue;
    if (!nodeVisible(Number(row.client_id)) || !nodeVisible(Number(row.emp_id))) continue;
    add(careerNodeKey("client", row.client_name), `node:${row.emp_id}`);
  }

  const projClientRows = db
    .prepare(
      `SELECT e.id AS edge_id, e.from_id AS proj_id, c.id AS client_id, c.name AS client_name
       FROM career_edges e
       JOIN career_nodes p ON p.id = e.from_id
       JOIN career_nodes c ON c.id = e.to_id
       WHERE e.relation = 'part_of'
         AND e.invalidated_at IS NULL
         AND p.kind IN ('project', 'role') AND p.invalidated_at IS NULL
         AND c.kind = 'client' AND c.invalidated_at IS NULL
       ORDER BY e.id`,
    )
    .all() as Array<{ edge_id: number; proj_id: number; client_id: number; client_name: string }>;
  for (const row of projClientRows) {
    if (!shows(Number(row.edge_id))) continue;
    if (!nodeVisible(Number(row.proj_id)) || !nodeVisible(Number(row.client_id))) continue;
    for (const entry of facts.byId.get(Number(row.proj_id)) ?? []) {
      const emp = entry.identity.employer;
      if (!emp) continue;
      if (emp.startsWith("node:") && !nodeVisible(Number(emp.slice(5)))) continue;
      add(careerNodeKey("client", row.client_name), emp);
    }
  }
  return found;
}

/**
 * Everything that waits, as employer cards, certificate giver cards, and "No employer named".
 * Read once for a card or an answer; `settle` corrects it after a line was answered, so many lines cost one reading.
 */
export function groupLines(db: DatabaseSync) {
  const gen = groupLinesSteps(db);
  for (;;) {
    const step = gen.next();
    if (step.done) return step.value;
  }
}

function* groupLinesSteps(db: DatabaseSync, opts: { extraKinds?: boolean; beside?: readonly number[]; only?: readonly number[] } = {}) {
  const sourceKey = sourceKeyOf(db);
  const holds = sourceHolds(db);
  const waiting = yield* readWaitingSteps(db, sourceKey, holds, opts.extraKinds ?? false, opts.beside, opts.only);
  const keyOf = memo((kind: CareerNodeKind) => memo((name: string) => (kind === "certification" ? certificateNameKey(name) : careerNodeKey(kind, name))));
  const made = new Map<string, Made>();
  const builtGroups = new Map<string, { sig: string; group: Group }>();
  const itemsRev = new Map<string, number>();
  const answered = new Set<number>();
  yield;
  let qCtx: QuestionContext = buildQuestionContext(db, { holds, sourceKey, liveById: waiting.liveById, gone: answered });
  yield;
  let states = qCtx.states, shows = qCtx.shows;
  let facts = qCtx.facts, groups: Group[] = [];
  /** What only a held paper says names no card, no spelling and no date. Matching reads the record (fact-shown.ts). */
  let details = qCtx.details;
  const shownIssuer = (row: FactRow): string | null => issuerShown(details, row);
  const shownScope = (row: FactRow, employer: string | null): string | null => (details.touched(row.id) && details.employer(row.id, employerOf(row.id, facts)) === null ? null : employer);
  let foldedEmployers = new Map<string, { target: string; preferredName?: string }>();
  const refreshFolded = (): void => {
    foldedEmployers = new Map();
    for (const cluster of qCtx.spellingClusters) {
      const primary = answeredClusterPrimary(cluster);
      if (!primary) continue;
      const ans = cluster.answered!;
      const chosenOpt = ans.answer!.startsWith("s")
        ? cluster.options.find((o) => o.suggestionIds.includes(Number(ans.answer!.slice(1))))
        : ans.answer!.startsWith("node:")
          ? cluster.options.find((o) => o.nodeId === Number(ans.answer!.slice(5)))
          : undefined;
      const target = primary.nodeId !== null ? `node:${primary.nodeId}` : primary.key;
      const preferredName = chosenOpt?.label;
      for (const opt of cluster.options) {
        const gKey = opt.nodeId !== null ? `node:${opt.nodeId}` : opt.key;
        if (gKey !== target || preferredName) {
          foldedEmployers.set(gKey, { target, ...(preferredName ? { preferredName } : {}) });
        }
      }
    }
  };
  refreshFolded();
  const groupOf = (name: string): string => {
    const key = keyOf("employer")(name);
    const resolved = facts.employerKeys.get(key) ?? key;
    return foldedEmployers.get(resolved)?.target ?? resolved;
  };
  const giverOf = (issuer: string): string => `giver:${certificateNameKey(issuer)}`;
  /** Versioned certificates share a card bucket by base name so compatible versions land on one line and ask "Which version?" (D29, D71). */
  const certBucketKey = (name: string): string => {
    const base = certificateVersionBase(name);
    return base !== null ? `v:${base}` : certificateNameKey(name);
  };
  /** One employer is one line, however it is spelled; any other line has its own name. */
  const nameKey = (kind: CareerNodeKind, name: string, group: string): string =>
    kind === "employer" ? group : kind === "certification" ? certBucketKey(name) : keyOf(kind)(name);

  /** By card group and then by line, each oldest first. */
  let items: Map<string, Map<string, Item[]>>;
  let denials: Map<string, Words[]>;
  let claims: Map<string, Set<string>>;
  let activeTies: Map<string, TieItem[]>;
  let activeNearFacts: Map<string, number[]>;
  let groupOfType: Map<string, CardOf>;
  let groupSpellings: Map<string, string[]>;

  function* sortSteps(gone: ReadonlySet<number>): Generator<void, void> {
    items = new Map();
    denials = new Map();
    claims = new Map();
    activeTies = new Map();
    activeNearFacts = new Map();
    groupOfType = new Map();
    groupSpellings = new Map();

    const noteGroup = (group: string, of: CardOf, spelling?: string): void => {
      if (!groupOfType.has(group)) groupOfType.set(group, of);
      if (spelling) push(groupSpellings, group, spelling);
    };

    const liveTies = waiting.ties.filter((tie) => !gone.has(tie.id));
    const liveFacts = waiting.facts.filter((fact) => !gone.has(fact.item.id));
    yield;

    for (const denial of waiting.denials) {
      if (denial.kind === "employer") {
        // Denial of an employer matches by its resolved employer key.
        const empGroup = groupOf(denial.name);
        push(denials, `employer|${empGroup}`, ...denial.said);
      } else {
        push(denials, `${denial.kind}|${keyOf(denial.kind)(denial.name)}`, ...denial.said);
      }
    }

    // Build maps for resolving missing employers/issuers on clients, certs, and ties.
    const scopedEmployers = new Map<string, Set<string>>();
    const noteScoped = (kind: CareerNodeKind, name: string, empGroup: string): void => {
      const k = `${kind}|${keyOf(kind)(name)}`;
      let set = scopedEmployers.get(k);
      if (!set) { set = new Set(); scopedEmployers.set(k, set); }
      set.add(empGroup);
    };
    const certIssuers = new Map<string, Set<string>>();
    const certBaseIssuers = new Map<string, Set<string>>();
    const noteCertIssuer = (name: string, issuer: string): void => {
      const k = certificateNameKey(name);
      let set = certIssuers.get(k);
      if (!set) { set = new Set(); certIssuers.set(k, set); }
      set.add(giverOf(issuer));
      const base = certificateVersionBase(name);
      if (base !== null) {
        let baseSet = certBaseIssuers.get(base);
        if (!baseSet) { baseSet = new Set(); certBaseIssuers.set(base, baseSet); }
        baseSet.add(giverOf(issuer));
      }
      noteGroup(giverOf(issuer), "giver", issuer);
    };
    for (const [first] of facts.byId.values()) {
      const { row, identity } = first!;
      if (row.invalidated_at) continue;
      const st = states({ nodeId: row.id }).state;
      if (st === "held") continue;
      const employer = SCOPED_FACT_KINDS.has(row.kind) ? shownScope(row, identity.employer) : null;
      if (employer) {
        const empGroup = foldedEmployers.get(employer)?.target ?? employer;
        const empVisible =
          !empGroup.startsWith("node:") ||
          states({ nodeId: Number(empGroup.slice(5)) }).state !== "held";
        if (empVisible) noteScoped(row.kind, row.name, empGroup);
      }
      if (row.kind === "certification" && st !== "denied") {
        const issuer = shownIssuer(row);
        if (issuer) noteCertIssuer(row.name, issuer);
      }
    }
    for (const fact of liveFacts) {
      if (SCOPED_FACT_KINDS.has(fact.kind) && fact.employer) {
        const empGroup = groupOf(fact.employer);
        noteScoped(fact.kind, fact.item.name, empGroup);
        noteGroup(empGroup, "employer", fact.employer);
      }
      if (fact.kind === "certification" && fact.item.cert?.issuer) {
        noteCertIssuer(fact.item.name, fact.item.cert.issuer);
      }
    }

    const clientEmployers = liveClientEmployers(db, facts, shows, states);
    const addClientEmployer = (clientName: string, empGroup: string, empSpelling?: string): void => {
      const k = keyOf("client")(clientName);
      const list = clientEmployers.get(k);
      if (!list) clientEmployers.set(k, [empGroup]);
      else if (!list.includes(empGroup)) list.push(empGroup);
      noteGroup(empGroup, "employer", empSpelling);
    };
    for (const fact of liveFacts) {
      if (fact.kind === "client" && fact.employer) addClientEmployer(fact.item.name, groupOf(fact.employer), fact.employer);
    }
    for (const tieItem of liveTies) {
      const { tie } = tieItem;
      if (tie.kind === "client" && tie.to.kind === "employer") {
        addClientEmployer(tie.name, groupOf(tie.to.name), tie.to.name);
      } else if (tie.kind === "project" && tie.to.kind === "client") {
        if (tie.employer) {
          addClientEmployer(tie.to.name, groupOf(tie.employer), tie.employer);
        } else {
          const emps = scopedEmployers.get(`project|${keyOf("project")(tie.name)}`);
          if (emps?.size === 1) addClientEmployer(tie.to.name, [...emps][0]!);
        }
      } else if (tie.to.kind === "client" && tie.to.employer) {
        addClientEmployer(tie.to.name, groupOf(tie.to.employer), tie.to.employer);
      } else if (tie.to.kind === "certification" && tie.to.issuer) {
        noteCertIssuer(tie.to.name, tie.to.issuer);
      }
    }

    const uniqueScoped = (kind: CareerNodeKind, name: string): string | null => {
      const emps = scopedEmployers.get(`${kind}|${keyOf(kind)(name)}`);
      return emps?.size === 1 ? [...emps][0]! : null;
    };
    const uniqueIssuer = (name: string): string | null => {
      const issuers = certIssuers.get(certificateNameKey(name));
      if (issuers?.size === 1) return [...issuers][0]!;
      const base = certificateVersionBase(name);
      if (base !== null) {
        const baseIssuers = certBaseIssuers.get(base);
        if (baseIssuers?.size === 1) return [...baseIssuers][0]!;
      }
      return null;
    };

    // Place waiting facts into their card group.
    let factStep = 0;
    for (const fact of liveFacts) {
      if ((++factStep & 255) === 0) yield;
      let group: string;
      let lineName = fact.item.name;
      if (fact.kind === "employer") {
        group = groupOf(fact.item.name);
        noteGroup(group, "employer", fact.item.name);
      } else if (fact.kind === "certification") {
        const issuer = fact.item.cert?.issuer;
        if (issuer) {
          group = giverOf(issuer);
          noteGroup(group, "giver", issuer);
        } else {
          group = uniqueIssuer(fact.item.name) ?? NONE_GROUP;
          noteGroup(group, group === NONE_GROUP ? "none" : "giver");
        }
      } else if (fact.kind === "client") {
        const emps = clientEmployers.get(keyOf("client")(fact.item.name));
        if (fact.employer) {
          group = groupOf(fact.employer);
          noteGroup(group, "employer", fact.employer);
        } else if (emps?.length) {
          group = emps[0]!;
          noteGroup(group, "employer");
        } else {
          group = NONE_GROUP;
          noteGroup(NONE_GROUP, "none");
        }
      } else if (fact.employer) {
        group = groupOf(fact.employer);
        noteGroup(group, "employer", fact.employer);
      } else if (fact.kind === "role") {
        const glued = splitGluedRole(fact.item.name);
        const gluedGroup = glued ? groupOf(glued.employer) : null;
        const gluedLine = glued ? `role|${keyOf("role")(glued.title)}` : null;
        if (glued && gluedGroup && gluedLine && scopedEmployers.get(gluedLine)?.has(gluedGroup)) {
          group = gluedGroup;
          lineName = glued.title;
          noteGroup(group, "employer");
        } else {
          group = NONE_GROUP;
          noteGroup(NONE_GROUP, "none");
        }
      } else {
        group = NONE_GROUP;
        noteGroup(NONE_GROUP, "none");
      }
      if (fact.kind !== "employer" && fact.kind !== "certification") {
        const matched = factMatches(fact.item.change, facts);
        if (matched.sure.length === 1) {
          const keepRow = matched.sure[0]!;
          if (!keepRow.invalidated_at && states({ nodeId: keepRow.id }).state !== "held") {
            const keepKey = keyOf(fact.kind)(keepRow.name);
            if (keepKey !== keyOf(fact.kind)(lineName)) {
              lineName = keepRow.name;
              if (group === NONE_GROUP) {
                const keepEmp = facts.byId.get(keepRow.id)?.[0]?.identity.employer;
                if (keepEmp) {
                  group = foldedEmployers.get(keepEmp)?.target ?? keepEmp;
                  noteGroup(group, "employer");
                }
              }
            }
          }
        }
      }
      const line = `${fact.kind}|${nameKey(fact.kind, lineName, group)}`;
      if (!items.has(group)) items.set(group, new Map());
      push(items.get(group)!, line, fact.item);
      if (groupOfType.get(group) === "employer") {
        if (!claims.has(line)) claims.set(line, new Set());
        claims.get(line)!.add(group);
      }
    }

    // Place waiting ties into their card group.
    const liveTieNearKeys = new Set<string>();
    let tieStep = 0;
    for (const tieItem of liveTies) {
      if ((++tieStep & 255) === 0) yield;
      const { tie } = tieItem;
      if (isNearKind(tie.kind)) liveTieNearKeys.add(nearFactKey(tie.kind, tie.name));
      let group: string;
      if (tie.to.kind === "employer") {
        group = groupOf(tie.to.name);
        noteGroup(group, "employer", tie.to.name);
      } else if (tie.to.kind === "certification") {
        if (tie.to.issuer) {
          group = giverOf(tie.to.issuer);
          noteGroup(group, "giver", tie.to.issuer);
        } else {
          group = uniqueIssuer(tie.to.name) ?? NONE_GROUP;
          noteGroup(group, group === NONE_GROUP ? "none" : "giver");
        }
      } else if (tie.to.kind === "client") {
        if (tie.kind === "project" && tie.employer) {
          group = groupOf(tie.employer);
          noteGroup(group, "employer", tie.employer);
        } else if (tie.to.employer) {
          group = groupOf(tie.to.employer);
          noteGroup(group, "employer", tie.to.employer);
        } else {
          const fromProject = tie.kind === "project" ? uniqueScoped("project", tie.name) : null;
          const fromClient = clientEmployers.get(keyOf("client")(tie.to.name))?.[0] ?? null;
          group = fromProject ?? fromClient ?? NONE_GROUP;
          noteGroup(group, group === NONE_GROUP ? "none" : "employer");
        }
      } else if (tie.to.employer) {
        group = groupOf(tie.to.employer);
        noteGroup(group, "employer", tie.to.employer);
      } else {
        const inferred = uniqueScoped(tie.to.kind, tie.to.name);
        group = inferred ?? NONE_GROUP;
        noteGroup(group, group === NONE_GROUP ? "none" : "employer");
      }
      push(activeTies, group, tieItem);
    }

    for (const near of waiting.nearFacts) {
      if (gone.has(near.id) || !liveTieNearKeys.has(near.key)) continue;
      push(activeNearFacts, near.key, near.id);
    }
  }
  const sort = (gone: ReadonlySet<number>): void => {
    const gen = sortSteps(gone);
    while (!gen.next().done) {
      // drain
    }
  };

  function* arrangeSteps(): Generator<void, void> {
    const filed = filedFacts(db, facts, sourceKey, evidenceHolds(db, holds), details);
    const onFile = new Map<string, Map<string, Filed[]>>();
    const put = (group: string, line: string, fact: Filed): void => {
      if (!onFile.has(group)) onFile.set(group, new Map());
      push(onFile.get(group)!, line, fact);
    };

    // Which confirmed facts on file are needed as tie parents or tie ends on each card.
    const tieTargets = new Map<string, Set<string>>();
    const needTarget = (group: string, line: string): void => {
      let set = tieTargets.get(group);
      if (!set) { set = new Set(); tieTargets.set(group, set); }
      set.add(line);
    };
    for (const [group, ties] of activeTies) {
      for (const { tie } of ties) {
        needTarget(group, `${tie.to.kind}|${nameKey(tie.to.kind, tie.to.name, group)}`);
        if (isFactKind(tie.kind)) needTarget(group, `${tie.kind}|${nameKey(tie.kind, tie.name, group)}`);
      }
    }

    const clientEmployers = liveClientEmployers(db, facts, shows, states);
    for (const [group, ties] of activeTies) {
      if (groupOfType.get(group) !== "employer") continue;
      for (const { tie } of ties) {
        if (tie.to.kind === "client") {
          const k = keyOf("client")(tie.to.name);
          const list = clientEmployers.get(k);
          if (!list) clientEmployers.set(k, [group]);
          else if (!list.includes(group)) list.push(group);
        }
      }
    }

    const joinedConflicts = joinedDateConflictFactIds(db, qCtx), sameJob = oneJobs(db, qCtx);
    const openFact = (row: FactRow): boolean =>
      joinedConflicts.has(row.id) || sameJob.has(row.id) || (row.confirmation_state !== "owner_confirmed" && states({ nodeId: row.id }).state !== "taken_in");
    for (const [first] of facts.byId.values()) {
      const { row, identity } = first!;
      if (row.invalidated_at || !isFactKind(row.kind)) continue;
      const nodeState = states({ nodeId: row.id }).state;
      if (nodeState === "held") continue;
      if (row.kind === "employer") {
        const group = `node:${row.id}`;
        const line = `employer|${group}`;
        if (openFact(row) || items.get(group)?.has(line) || tieTargets.get(group)?.has(line)) {
          if (!groupOfType.has(group)) groupOfType.set(group, "employer");
          put(group, line, filed(row));
        }
        continue;
      }
      if (row.kind === "certification") {
        if (nodeState === "denied") continue;
        const issuer = shownIssuer(row);
        const line = `certification|${certBucketKey(row.name)}`;
        if (issuer) {
          const group = giverOf(issuer);
          if (openFact(row) || items.get(group)?.has(line) || tieTargets.get(group)?.has(line)) {
            if (!groupOfType.has(group)) groupOfType.set(group, "giver");
            push(groupSpellings, group, issuer);
            put(group, line, filed(row));
          }
        } else {
          // An issuer-less certificate on file can match ties on giver cards via sameCertificate.
          const matchedGroups: string[] = [];
          for (const group of new Set([...items.keys(), ...tieTargets.keys()])) {
            if (group !== NONE_GROUP && !group.startsWith("giver:")) continue;
            if (items.get(group)?.has(line) || tieTargets.get(group)?.has(line)) matchedGroups.push(group);
          }
          if (!openFact(row)) {
            if (matchedGroups.length) {
              const filedRow = filed(row);
              for (const group of matchedGroups) {
                if (!groupOfType.has(group)) groupOfType.set(group, group === NONE_GROUP ? "none" : "giver");
                put(group, line, filedRow);
              }
            }
          } else {
            const target = matchedGroups.length === 1 ? matchedGroups[0]! : NONE_GROUP;
            if (!groupOfType.has(target)) groupOfType.set(target, target === NONE_GROUP ? "none" : "giver");
            put(target, line, filed(row));
          }
        }
        continue;
      }
      if (row.kind === "client") {
        const k = keyOf("client")(row.name);
        const line = `client|${k}`;
        const empGroups = clientEmployers.get(k) ?? [];
        const targets = empGroups.length ? empGroups : [NONE_GROUP];
        for (const group of targets) {
          const needed = items.get(group)?.has(line) || tieTargets.get(group)?.has(line);
          if (needed || (openFact(row) && group === targets[0])) {
            if (!groupOfType.has(group)) groupOfType.set(group, group === NONE_GROUP ? "none" : "employer");
            put(group, line, filed(row));
          }
        }
        continue;
      }
      const group = shownScope(row, identity.employer);
      if (row.kind === "role") {
        const glued = splitGluedRole(row.name);
        if (glued) {
          const gluedGroup = groupOf(glued.employer);
          const resolvedGroup = group ? foldedEmployers.get(group)?.target ?? group : null;
          const gluedLine = `role|${keyOf("role")(glued.title)}`;
          if (
            (!resolvedGroup || resolvedGroup === gluedGroup) &&
            (items.get(gluedGroup)?.get(gluedLine)?.some((item) => factMatches(item.change, facts).maybe.some((m) => m.id === row.id)) ||
              tieTargets.get(gluedGroup)?.has(gluedLine))
          ) {
            if (!groupOfType.has(gluedGroup)) groupOfType.set(gluedGroup, "employer");
            put(gluedGroup, gluedLine, filed(row));
            continue;
          }
        }
      }
      if (group) {
        const resolvedGroup = foldedEmployers.get(group)?.target ?? group;
        const line = `${row.kind}|${nameKey(row.kind, row.name, resolvedGroup)}`;
        if (openFact(row) || items.get(resolvedGroup)?.has(line) || tieTargets.get(resolvedGroup)?.has(line)) {
          if (!groupOfType.has(resolvedGroup)) groupOfType.set(resolvedGroup, "employer");
          put(resolvedGroup, line, filed(row));
        }
        continue;
      }
      // No employer on file: if claimed by a single employer, place there; else if unconfirmed or referenced on NONE_GROUP, place on NONE_GROUP.
      const line = `${row.kind}|${identity.key}`, claimed = claims.get(line);
      if (claimed?.size === 1) {
        const [only] = claimed as Set<string> & Iterable<string>;
        if (items.get(only!)!.get(line)!.some((item) => factMatches(item.change, facts).sure.some((sure) => sure.id === row.id))) {
          put(only!, line, filed(row));
          continue;
        }
      }
      if (openFact(row) || items.get(NONE_GROUP)?.has(line) || tieTargets.get(NONE_GROUP)?.has(line)) {
        if (!groupOfType.has(NONE_GROUP)) groupOfType.set(NONE_GROUP, "none");
        put(NONE_GROUP, line, filed(row));
      }
    }

    groups = [];
    let cachedRefusals: ReturnType<typeof refusalIndex> | undefined;
    const getRefusals = (): ReturnType<typeof refusalIndex> => (cachedRefusals ??= refusalIndex(db, facts));
    const canReuseGroups = activeTies.size === 0;
    const clusterSig = qCtx.spellingClusters.length
      ? qCtx.spellingClusters.map((c) => `${c.question}:${c.answered?.state ?? ""}:${c.suggestionIds.join(",")}`).join(";")
      : "";
    const denialSig = qCtx.waitingDenials.length ? qCtx.waitingDenials.map((d) => d.id).join(",") : "";
    const joinedConflictSig = joinedConflicts.size ? [...joinedConflicts].sort((a, b) => a - b).join(",") : "";
    const certTieNodeIds = new Set<number>();
    for (const [tieGroup, groupTies] of activeTies) {
      if (!groupTies.some((t) => t.tie.to.kind === "certification")) continue;
      const filedInGroup = onFile.get(tieGroup);
      if (!filedInGroup) continue;
      for (const filedList of filedInGroup.values()) {
        for (const f of filedList) {
          if (f.row.kind === "certification") certTieNodeIds.add(f.row.id);
        }
      }
    }
    const certVersionCoverage = buildCertVersionCoverage(db, certTieNodeIds, qCtx);

    const allGroupKeys = new Set([...items.keys(), ...onFile.keys(), ...activeTies.keys()]);
    for (const key of allGroupKeys) {
      yield;
      const of: CardOf = key === NONE_GROUP ? "none" : key.startsWith("giver:") ? "giver" : groupOfType.get(key) ?? "employer";
      const said = items.get(key) ?? new Map<string, Item[]>();
      const known = onFile.get(key) ?? new Map<string, Filed[]>();
      const ties = activeTies.get(key) ?? NONE;
      const node = of === "employer" && key.startsWith("node:") ? facts.byId.get(Number(key.slice(5)))?.[0]?.row : undefined;
      let groupSig = "";
      if (canReuseGroups) {
        const knownSig = known.size
          ? [...known.entries()]
              .map(([k, fs]) => `${k}:${fs.map((f) => `${f.row.id},${f.row.name},${f.from ?? ""},${f.to ?? ""},${f.confirmed ? 1 : 0},${f.said.length},${f.denied.length}`).join(";")}`)
              .join("|")
          : "";
        const nodeSig = node && !node.invalidated_at ? `${node.id}:${node.name}:${node.confirmation_state}:${node.attributes}` : "";
        const fold = foldedEmployers.get(key);
        groupSig = `${of}|${itemsRev.get(key) ?? 0}|${knownSig}|${nodeSig}|${fold?.target ?? ""}:${fold?.preferredName ?? ""}|${clusterSig}|${denialSig}|${joinedConflictSig}`;
        const cached = builtGroups.get(key);
        if (cached && cached.sig === groupSig) {
          groups.push(cached.group);
          continue;
        }
      }

      let employer: string;
      let spellings: string[];
      let seen: string[];
      let visibleEmployerNode: FactRow | undefined;
      if (of === "none") {
        employer = NO_EMPLOYER_NAME;
        spellings = [NO_EMPLOYER_NAME];
        seen = [NONE_GROUP];
      } else if (of === "giver") {
        const spelled = [
          ...[...said.values()].flat().flatMap((item) => item.said.map((one) => one.issuer).filter((s): s is string => !!s)),
          ...ties.map((t) => t.tie.to.issuer).filter((s): s is string => !!s),
          ...(groupSpellings.get(key) ?? []),
        ];
        employer = commonest(spelled);
        spellings = [...new Set([employer, ...spelled])];
        seen = [...new Set(spellings.map((spelling) => giverOf(spelling)))];
      } else {
        const spelled = [
          ...[...said.values()].flat().flatMap((item) =>
            item.said.map((one) => (item.change.kind === "employer" ? one.name : one.employer ?? item.employer)).filter((s): s is string => !!s),
          ),
          ...ties.flatMap((t) => [t.tie.to.kind === "employer" ? t.tie.to.name : t.tie.to.employer, t.tie.employer].filter((s): s is string => !!s)),
          ...(groupSpellings.get(key) ?? []),
        ];
        const storedAs = [...known.values()].flat().map((fact) => fact.employer).filter((name): name is string => name !== null);
        const foldedPref = foldedEmployers.get(key)?.preferredName;
        const visibleNode = node && !node.invalidated_at && states({ nodeId: node.id }).state !== "held" && states({ nodeId: node.id }).state !== "denied" ? node : undefined;
        visibleEmployerNode = visibleNode;
        employer = visibleNode ? visibleNode.name : foldedPref ?? commonest(spelled.length ? spelled : [...storedAs, ...(node ? [node.name] : [])]);
        const aliases = visibleNode ? (JSON.parse(details.row(visibleNode).attributes) as { aliases?: unknown }).aliases : [];
        spellings = [...new Set([employer, ...spelled, ...(Array.isArray(aliases) ? aliases.filter((alias): alias is string => typeof alias === "string") : [])])];
        seen = [...new Set(spellings.map((spelling) => careerNodeKey("employer", spelling)))];
      }

      const cardStableKey = of === "employer" ? careerNodeKey("employer", employer) : key;
      const rawFactLines: Line[] = [];
      const confirmedContext = new Map<string, Line[]>();
      for (const name of new Set([...said.keys(), ...known.keys()])) {
        const onFile = known.get(name) ?? NONE, keep = (tieTargets.get(key)?.has(name) ?? false) || (sameJob.size > 0 && onFile.some((one) => sameJob.has(one.row.id)));
        const built = linesOf(`${key} ${name}`, name, employer, said.get(name) ?? NONE, onFile, keep, joinedConflicts);
        for (const line of built) {
          if (
            (line.fact?.confirmed || (line.fact && states({ nodeId: line.fact.row.id }).state === "taken_in")) &&
            line.items.length === 0 &&
            (!line.fact || !joinedConflicts.has(line.fact.row.id))
          ) push(confirmedContext, name, line);
          else rawFactLines.push(line);
        }
      }

      // Group role titles of one stay on this employer card using titleRelation (D84), respecting answered "two".
      const empScopeKey = of === "employer" ? canonicalEmployerScopeKey(employer, qCtx) : "";
      // A paper with another title of a job they said is one goes to that job, and makes no second one.
      if (sameJob.size && of === "employer") {
        const titleOf = (name: string): string => careerNodeKey("role", unwrapGluedRoleForEmployer(name, empScopeKey, qCtx));
        for (const [name, lines] of confirmedContext) for (const line of [...lines]) {
          const titles = new Set((sameJob.get(line.fact!.row.id) ?? []).map(titleOf));
          if (!titles.size || !rawFactLines.some((one) => one.kind === "role" && !one.fact && titles.has(titleOf(one.name)))) continue;
          rawFactLines.push(line);
          confirmedContext.set(name, lines.filter((one) => one !== line));
        }
      }
      const mergedFactLines = of === "employer" ? mergeRoleStays(db, rawFactLines, empScopeKey, employer, qCtx) : rawFactLines;
      const factLines = mergedFactLines.map((line) => finalizeLineWithQuestions(db, line, empScopeKey, qCtx));

      const { extraEnds: rawExtraEnds, tieLines: rawTieLines, usedContextKeys } = ties.length
        ? buildTiesForCard(db, of, key, cardStableKey, employer, visibleEmployerNode, factLines, confirmedContext, ties, denials, keyOf, getRefusals, qCtx, certVersionCoverage)
        : { extraEnds: NONE as readonly Line[], tieLines: NONE as readonly Line[], usedContextKeys: new Set<string>() };

      const extraEnds = rawExtraEnds.map((line) => finalizeLineWithQuestions(db, line, empScopeKey, qCtx));
      const tieLines = rawTieLines.map((line) => finalizeLineWithQuestions(db, line, empScopeKey, qCtx));
      const keptContext = [...confirmedContext.values()].flat().filter((line) => usedContextKeys.has(line.key));
      const lines = [...factLines, ...keptContext, ...extraEnds, ...tieLines];
      if (!lines.length) continue;
      lines.sort(
        (a, b) =>
          KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) ||
          b.sources.size - a.sources.size ||
          (a.name < b.name ? -1 : a.name > b.name ? 1 : a.key < b.key ? -1 : 1),
      );
      const builtGroup: Group = { of, key, employer, spellings, seen, lines, sources: new Set(lines.flatMap((line) => [...line.sources])) };
      if (canReuseGroups) builtGroups.set(key, { sig: groupSig, group: builtGroup });
      groups.push(builtGroup);
    }

    // Attach each waiting skill/concept/methodology fact suggestion to one deterministic tie line naming it.
    // Register every tieItem's spelling so punctuation/hyphen variants grouped into one tie line never drop a waiting skill.
    if (activeNearFacts.size && activeTies.size) {
      const firstTieByNear = new Map<string, { tieId: number; line: Line }>();
      for (const group of groups) {
        for (const line of group.lines) {
          if (line.kind !== "tie" || !line.tieNearKind || !isNearKind(line.tieNearKind) || !line.tieItems?.length) continue;
          const tieId = line.tieItems[0]!.id;
          for (const tieItem of line.tieItems) {
            const k = nearFactKey(line.tieNearKind, tieItem.tie.name);
            if (!activeNearFacts.has(k)) continue;
            const cur = firstTieByNear.get(k);
            if (!cur || tieId < cur.tieId) firstTieByNear.set(k, { tieId, line });
          }
        }
      }
      for (const [k, ids] of activeNearFacts) {
        const owner = firstTieByNear.get(k);
        if (!owner) continue;
        const existing = owner.line.ownedSkillIds;
        if (!existing) owner.line.ownedSkillIds = [...ids];
        else {
          for (const id of ids) if (!existing.includes(id)) existing.push(id);
        }
      }
    }

    groups.sort(
      (a, b) =>
        b.sources.size - a.sources.size ||
        Number(a.of === "none") - Number(b.of === "none") ||
        (a.key < b.key ? -1 : 1),
    );
  }
  const arrange = (): void => {
    const gen = arrangeSteps();
    while (!gen.next().done) {
      // drain
    }
  };

  /** The lines of one name on one card: those made before when nothing they are made from is different. */
  function linesOf(
    at: string,
    name: string,
    employer: string,
    said: readonly Item[],
    known: readonly Filed[],
    keepConfirmed: boolean,
    joinedConflicts: ReadonlySet<number>,
  ): Line[] {
    const kind = name.slice(0, name.indexOf("|")) as CardFactKind;
    const hasJoinedConflict = known.some((f) => joinedConflicts.has(f.row.id));
    if (kind === "certification") {
      const bucketNames = new Set<string>();
      for (const f of known) bucketNames.add(certificateNameKey(f.row.name));
      for (const it of said) {
        bucketNames.add(certificateNameKey(it.name));
        for (const s of it.said) bucketNames.add(certificateNameKey(s.name));
      }
      const bucketDenied: Words[] = [];
      for (const k of [...bucketNames].sort()) {
        const list = denials.get(`certification|${k}`);
        if (list) bucketDenied.push(...list);
      }
      const print = JSON.stringify([employer, known, keepConfirmed, hasJoinedConflict, bucketDenied.map((w) => [w.link, w.passage])]);
      const before = made.get(at);
      if (before && before.items === said && before.print === print) return before.lines;
      const deniedForSlot = (slot: Slot): readonly Words[] => {
        const keys = new Set<string>();
        if (slot.fact) keys.add(certificateNameKey(slot.fact.row.name));
        if (slot.cert) keys.add(certificateNameKey(slot.cert.name));
        for (const it of slot.items) {
          keys.add(certificateNameKey(it.name));
          for (const s of it.said) keys.add(certificateNameKey(s.name));
        }
        const out: Words[] = [];
        for (const k of keys) out.push(...(denials.get(`certification|${k}`) ?? NONE));
        return out;
      };
      const lines = slotsOf(kind, said, known)
        .filter(
          (slot) =>
            slot.items.length ||
            (slot.fact &&
              ((!slot.fact.confirmed && states({ nodeId: slot.fact.row.id }).state !== "taken_in") ||
                keepConfirmed ||
                joinedConflicts.has(slot.fact.row.id))),
        )
        .map((slot) => lineOf(slot, employer, deniedForSlot(slot)));
      made.set(at, { items: said, denied: bucketDenied, print, lines });
      return lines;
    }
    const denied = denials.get(name) ?? NONE, print = JSON.stringify([employer, known, keepConfirmed, hasJoinedConflict]), before = made.get(at);
    if (before && before.items === said && before.denied === denied && before.print === print) return before.lines;
    const lines = slotsOf(kind, said, known)
      .filter(
        (slot) =>
          slot.items.length ||
          (slot.fact &&
            ((!slot.fact.confirmed && states({ nodeId: slot.fact.row.id }).state !== "taken_in") ||
              keepConfirmed ||
              joinedConflicts.has(slot.fact.row.id))),
      )
      .map((slot) =>
        lineOf(
          slot,
          employer,
          denied,
          kind === "role" && employer !== NO_EMPLOYER_NAME
            ? (rawName: string) => {
                const glued = splitGluedRole(rawName);
                return glued && groupOf(glued.employer) === groupOf(employer) ? glued.title : rawName;
              }
            : undefined,
        ),
      );
    made.set(at, { items: said, denied, print, lines });
    return lines;
  }

  yield* sortSteps(answered);
  yield* arrangeSteps();
  return {
    get facts() { return facts; },
    get details() { return details; },
    get groups() { return groups; },
    /** Internal read helpers used by waitingForAuto() without scanning suggestions again. */
    _auto(): { qCtx: QuestionContext; extraFacts: WaitingExtraFact[]; denials: Map<string, Words[]>; filed: (row: FactRow) => Filed; groupOf: (name: string) => string } {
      return { qCtx, extraFacts: waiting.extraFacts, denials, filed: filedFacts(db, facts, sourceKey, evidenceHolds(db, holds), details), groupOf };
    },
    /** After the answer to one or more lines of `group` was stored: their suggestions wait no more, and the facts are read again. */
    settle(group: string, ids: readonly number[]): void {
      for (const id of ids) {
        answered.add(id);
        qCtx.liveById.delete(id);
        qCtx.liveSuggestionCache.delete(id);
      }
      const beforeFacts = facts;
      const before = facts.employerKeys;
      states = statesFor(db, holds);
      shows = edgesShown(db, "owner", undefined, states);
      facts = factIdentities(db, shows);
      const employerKeysChanged = before.size !== facts.employerKeys.size || [...before].some(([key, node]) => facts.employerKeys.get(key) !== node);
      const clusterNodeChanged =
        qCtx.spellingClusters.length > 0 &&
        qCtx.spellingClusters.some((c) =>
          c.options.some((o) => {
            if (o.nodeId === null) return false;
            const prev = beforeFacts.byId.get(o.nodeId)?.[0]?.row;
            const curr = facts.byId.get(o.nodeId)?.[0]?.row;
            return (
              prev?.confirmation_state !== curr?.confirmation_state ||
              prev?.name !== curr?.name ||
              prev?.invalidated_at !== curr?.invalidated_at
            );
          }),
        );
      qCtx.states = states;
      qCtx.shows = shows;
      qCtx.facts = facts;
      details = qCtx.details = factsShown(db, { evHolds: qCtx.evHolds });
      if (qCtx.waitingDenials.length) {
        qCtx.waitingDenials = qCtx.waitingDenials
          .filter((d) => !answered.has(d.id))
          .map((d) =>
            employerKeysChanged && d.kind === "employer"
              ? { ...d, employerGroup: facts.employerKeys.get(d.nameKey) ?? d.nameKey }
              : d,
          );
      }
      const clusterTouched =
        employerKeysChanged ||
        clusterNodeChanged ||
        (qCtx.spellingClusters.length > 0 && ids.length > 0 && qCtx.spellingClusters.some((c) => c.suggestionIds.some((id) => ids.includes(id))));
      if (clusterTouched) {
        qCtx.spellingClusters = findEmployerSpellingClusters(db, holds, qCtx.evHolds, qCtx.aside, qCtx.nameOf, facts, qCtx.answers, qCtx.liveById, qCtx.evidenceStmt);
      }
      refreshFolded();
      const hasTies = waiting.ties.length > 0;
      // An employer was made, renamed or let go, or ties are present: re-sort from the in-memory waiting set.
      if (hasTies || employerKeysChanged || clusterNodeChanged) {
        builtGroups.clear();
        sort(answered);
      } else if (ids.length) {
        const lines = items.get(group);
        if (lines) {
          for (const [line, all] of lines) {
            const left = all.filter((item) => !answered.has(item.id));
            if (left.length === all.length) continue;
            if (left.length) { lines.set(line, left); continue; }
            lines.delete(line);
            claims.get(line)?.delete(group);
          }
          // In the order a new reading finds them: by the oldest suggestion of each.
          if (lines.size) items.set(group, new Map([...lines].sort(([, a], [, b]) => a[0]!.id - b[0]!.id)));
          else items.delete(group);
          itemsRev.set(group, (itemsRev.get(group) ?? 0) + 1);
          builtGroups.delete(group);
        }
      }
      arrange();
    },
  };
}
type Grouped = ReturnType<typeof groupLines>;

interface CertVersionCoverage {
  /** Whether a certificate node on file has explicitly resolved `farNameKey` (via accepted version suggestions or answered `version` questions). */
  covers(nodeId: number, baseCert: CertDetails, farNameKey: string): boolean;
}

const EMPTY_CERT_VERSION_COVERAGE: CertVersionCoverage = { covers: () => false };

/**
 * Computes which certificate version names each filed certificate node explicitly covers,
 * from free accepted suggestions on that node and answered `version` questions (never reading held sources).
 */
function buildCertVersionCoverage(
  db: DatabaseSync,
  certNodeIds: ReadonlySet<number>,
  qCtx: QuestionContext,
): CertVersionCoverage {
  if (!certNodeIds.size) return EMPTY_CERT_VERSION_COVERAGE;

  const acceptedNamesByNode = new Map<number, Set<string>>();
  const sugToNode = new Map<number, number>();
  const sugRowsById = new Map<number, SuggestionRow>();

  const addFreeNames = (row: SuggestionRow, target: Set<string>): void => {
    const free = saidFreely(row, qCtx.holds);
    if (!free || free.change.do !== "fact") return;
    target.add(certificateNameKey(free.change.name));
    for (const s of free.sources) {
      if (s.change?.do === "fact") target.add(certificateNameKey(s.change.name));
    }
  };

  const acceptedRows = db
    .prepare(
      `SELECT id, from_source, what, passage, place, fingerprint, state, undo, made_at, decided_at, sources
       FROM suggestions
       WHERE state = 'yes'
         AND json_extract(what, '$.kind') = 'certification'
         AND CAST(json_extract(undo, '$.nodeId') AS INTEGER) IN (SELECT value FROM json_each(?))
       ORDER BY id`,
    )
    .all(JSON.stringify([...certNodeIds])) as unknown as SuggestionRow[];

  for (const row of acceptedRows) {
    sugRowsById.set(row.id, row);
    let nodeId: number | null = null;
    if (row.undo) {
      try {
        const parsed = JSON.parse(row.undo) as { nodeId?: unknown };
        if (typeof parsed.nodeId === "number" && Number.isSafeInteger(parsed.nodeId)) nodeId = parsed.nodeId;
      } catch {
        // ignore malformed undo
      }
    }
    if (nodeId === null || !certNodeIds.has(nodeId)) continue;
    sugToNode.set(row.id, nodeId);
    let names = acceptedNamesByNode.get(nodeId);
    if (!names) {
      names = new Set();
      acceptedNamesByNode.set(nodeId, names);
    }
    addFreeNames(row, names);
  }

  interface VersionAnswerEntry {
    question: string;
    rowSugKeys: Set<string>;
    allowHashFallback: boolean;
  }
  const versionAnswersByNode = new Map<number, VersionAnswerEntry[]>();
  const pendingAnswers: Array<{
    ans: QuestionAnswerRow;
    nodeIds: number[];
    sugIds: number[];
    refSugIds: number[];
    isDirectRename: boolean;
  }> = [];
  const missingSugIds = new Set<number>();

  for (const ans of qCtx.answers.values()) {
    if (ans.kind !== "version" || ans.state !== "answered" || !ans.answer || ans.answer === "later" || ans.answer === "unknown") continue;
    let sugIds: number[] = [];
    try {
      const parsed = JSON.parse(ans.suggestion_ids) as unknown;
      if (Array.isArray(parsed)) sugIds = parsed.filter((id): id is number => typeof id === "number" && Number.isSafeInteger(id));
    } catch {
      sugIds = [];
    }
    let oldNameFrom: number | null = null;
    let undoFactId: number | null = null;
    let isDirectRename = false;
    if (ans.undo) {
      try {
        const parsed = JSON.parse(ans.undo) as { oldNameFrom?: unknown; factId?: unknown; renamed?: unknown };
        if (typeof parsed.oldNameFrom === "number" && Number.isSafeInteger(parsed.oldNameFrom)) oldNameFrom = parsed.oldNameFrom;
        if (typeof parsed.factId === "number" && Number.isSafeInteger(parsed.factId)) undoFactId = parsed.factId;
        if (parsed.renamed === true && parsed.oldNameFrom == null) isDirectRename = true;
      } catch {
        // ignore malformed undo
      }
    }
    const matchedNodeIds = new Set<number>();
    if (ans.about?.startsWith("node:")) {
      const nid = Number(ans.about.slice(5));
      if (certNodeIds.has(nid)) matchedNodeIds.add(nid);
    }
    if (undoFactId !== null && certNodeIds.has(undoFactId)) matchedNodeIds.add(undoFactId);
    for (const sid of sugIds) {
      const nid = sugToNode.get(sid);
      if (nid !== undefined && certNodeIds.has(nid)) matchedNodeIds.add(nid);
    }
    if (!matchedNodeIds.size) continue;
    const refSugIds = [...new Set([...sugIds, ...(oldNameFrom !== null ? [oldNameFrom] : [])])];
    for (const sid of refSugIds) {
      if (!sugRowsById.has(sid) && !qCtx.liveById.has(sid)) missingSugIds.add(sid);
    }
    pendingAnswers.push({ ans, nodeIds: [...matchedNodeIds], sugIds, refSugIds, isDirectRename });
  }

  if (missingSugIds.size) {
    const extraRows = db
      .prepare("SELECT * FROM suggestions WHERE state IN ('waiting', 'yes') AND id IN (SELECT value FROM json_each(?)) ORDER BY id")
      .all(JSON.stringify([...missingSugIds])) as unknown as SuggestionRow[];
    for (const row of extraRows) sugRowsById.set(row.id, row);
  }

  const nodeHeldEvidenceCache = new Map<number, boolean>();
  const nodeHasHeldEvidence = (nodeId: number): boolean => {
    const cached = nodeHeldEvidenceCache.get(nodeId);
    if (cached !== undefined) return cached;
    const pieces = qCtx.evidenceStmt.all(`node:${nodeId}`) as Array<{ id: number; source: string; source_kind: string; passage: string; stance: string | null }>;
    const hasHeld = pieces.some((piece) => qCtx.evHolds(piece) !== null);
    nodeHeldEvidenceCache.set(nodeId, hasHeld);
    return hasHeld;
  };

  for (const { ans, nodeIds, sugIds, refSugIds, isDirectRename } of pendingAnswers) {
    const rowSugKeys = new Set<string>();
    const freeById = new Map<number, { row: SuggestionRow; free: Said | null }>();
    for (const sid of refSugIds) {
      const live = qCtx.liveById.get(sid);
      if (live) {
        freeById.set(sid, { row: live.row, free: live.said });
        if (live.said.change.do === "fact") {
          rowSugKeys.add(certificateNameKey(live.said.change.name));
          for (const s of live.said.sources) {
            if (s.change?.do === "fact") rowSugKeys.add(certificateNameKey(s.change.name));
          }
        }
        continue;
      }
      const row = sugRowsById.get(sid);
      if (row) {
        const free = saidFreely(row, qCtx.holds);
        freeById.set(sid, { row, free });
        if (free && free.change.do === "fact") {
          rowSugKeys.add(certificateNameKey(free.change.name));
          for (const s of free.sources) {
            if (s.change?.do === "fact") rowSugKeys.add(certificateNameKey(s.change.name));
          }
        }
      }
    }

    const allSugIdsUnheld =
      sugIds.length > 0 &&
      sugIds.every((sid) => {
        const rec = freeById.get(sid);
        return rec !== undefined && rec.free !== null && rec.free.sources.length === sourcesOf(rec.row).length;
      });

    for (const nid of nodeIds) {
      const allowHashFallback =
        isDirectRename &&
        ans.about === `node:${nid}` &&
        allSugIdsUnheld &&
        !nodeHasHeldEvidence(nid);
      const entry: VersionAnswerEntry = { question: ans.question, rowSugKeys, allowHashFallback };
      let list = versionAnswersByNode.get(nid);
      if (!list) {
        list = [];
        versionAnswersByNode.set(nid, list);
      }
      list.push(entry);
    }
  }

  return {
    covers(nodeId, baseCert, farNameKey) {
      const st = qCtx.states({ nodeId }).state;
      if (st === "held" || st === "denied") return false;
      if (acceptedNamesByNode.get(nodeId)?.has(farNameKey)) return true;
      const ansList = versionAnswersByNode.get(nodeId);
      if (!ansList?.length) return false;
      const baseNameKey = certificateNameKey(baseCert.name);
      for (const entry of ansList) {
        if (entry.rowSugKeys.has(farNameKey)) return true;
        if (!entry.allowHashFallback) continue;
        const scopeKey = `node:${nodeId}`;
        if (
          versionPrint(scopeKey, [...entry.rowSugKeys, farNameKey]) === entry.question ||
          versionPrint(scopeKey, [...entry.rowSugKeys, baseNameKey, farNameKey]) === entry.question
        ) {
          return true;
        }
      }
      return false;
    },
  };
}

/**
 * Places waiting ties on a card: groups by stay (D82), synthesizes missing ends as lines of their own (D38),
 * computes `under` and ends-first `needs`, and builds stable tie line keys.
 */
function buildTiesForCard(
  db: DatabaseSync,
  of: CardOf,
  groupKey: string,
  cardStableKey: string,
  employer: string,
  employerNode: FactRow | undefined,
  factLines: readonly Line[],
  confirmedContext: ReadonlyMap<string, Line[]>,
  ties: readonly TieItem[],
  denials: ReadonlyMap<string, Words[]>,
  keyOf: (kind: CareerNodeKind) => (name: string) => string,
  getRefusals: () => ReturnType<typeof refusalIndex>,
  qCtx: QuestionContext,
  certVersionCoverage: CertVersionCoverage = EMPTY_CERT_VERSION_COVERAGE,
): { extraEnds: Line[]; tieLines: Line[]; usedContextKeys: Set<string> } {
  const usedContextKeys = new Set<string>();
  const allFactLines = [...factLines, ...[...confirmedContext.values()].flat()];

  // Track synthesized missing ends so multiple ties needing the same missing end share ONE synthesized line.
  interface SynthEnd {
    kind: CardFactKind;
    name: string;
    from: string | null;
    cert?: CertDetails;
    words: Words[];
    line?: Line;
  }
  const synthEnds: SynthEnd[] = [];

  const certOfLine = (line: Line): CertDetails => line.cert ?? { name: line.name, ...(line.from ? { from: line.from } : {}), ...(line.to ? { to: line.to } : {}) };
  const roleMatchesStart = (line: Line, start: string): boolean => {
    const starts = [line.fact?.from, line.from, ...line.items.map((item) => item.from)].filter((d): d is string => !!d);
    if (starts.length) return starts.some((d) => startsMeet(d, start));
    return false;
  };

  type TargetRef = { kind: "line"; line: Line; chosenStayId?: number } | { kind: "synth"; synth: SynthEnd } | { kind: "unplaced" };

  // Find or synthesize the employer line if this is an employer card and the employer is not on file yet.
  let empLine: Line | undefined = allFactLines.find((line) => line.kind === "employer");
  let synthEmp: SynthEnd | undefined;
  const ensureEmployerEnd = (words: Words[]): Line | SynthEnd | undefined => {
    if (of !== "employer" || employerNode) return empLine;
    if (empLine) return empLine;
    if (!synthEmp) {
      synthEmp = { kind: "employer", name: employer, from: null, words: [] };
      synthEnds.push(synthEmp);
    }
    synthEmp.words.push(...words);
    return synthEmp;
  };

  const empScopeKey = of === "employer" ? canonicalEmployerScopeKey(employer, qCtx) : "";
  const unwrapRoleName = (rawName: string): string =>
    of === "employer" && empScopeKey ? unwrapGluedRoleForEmployer(rawName, empScopeKey, qCtx) : rawName;

  const candidatesFor = (farKind: CardFactKind, farName: string, farCert?: CertDetails): Array<Line | SynthEnd> => {
    const wantKey = farKind === "role" ? keyOf("role")(unwrapRoleName(farName)) : keyOf(farKind)(farName);
    const matchesLine = (line: Line): boolean => {
      if (line.kind !== farKind || line.unplaced) return false;
      if (farKind === "employer") return true;
      if (farKind === "certification") {
        const baseCert = certOfLine(line);
        const lineNames = new Set([baseCert.name, ...line.items.map((it) => it.cert?.name ?? it.name)]);
        if (farCert) {
          if ([...lineNames].some((n) => sameCertificate({ ...baseCert, name: n }, farCert))) return true;
          if (
            line.fact !== null &&
            sameCertificate(baseCert, farCert, { versions: true }) &&
            certVersionCoverage.covers(line.fact.row.id, baseCert, certificateNameKey(farCert.name))
          ) {
            return true;
          }
          return false;
        }
        return [...lineNames].some((n) => certificateNameKey(n) === wantKey);
      }
      return keyOf(farKind)(farKind === "role" ? unwrapRoleName(line.name) : line.name) === wantKey;
    };
    const matchesSynth = (s: SynthEnd): boolean => {
      if (s.kind !== farKind) return false;
      if (farKind === "employer") return true;
      if (farKind === "certification") return farCert && s.cert ? sameCertificate(s.cert, farCert) : certificateNameKey(s.name) === wantKey;
      return keyOf(farKind)(farKind === "role" ? unwrapRoleName(s.name) : s.name) === wantKey;
    };
    return [...allFactLines.filter(matchesLine), ...synthEnds.filter(matchesSynth)];
  };

  // Pass 1 (D82): place dated ties first so every stay named by any tie exists before placing undated ties.
  const placedTarget = new Map<number, TargetRef>();
  const nearSynth = new Map<number, Line | SynthEnd>();
  const needsEmployer = new Set<number>();

  const datedTies = ties
    .filter((t) => Boolean(t.tie.to.from))
    .sort((a, b) => b.tie.to.from!.length - a.tie.to.from!.length || a.id - b.id);
  const undatedTies = ties.filter((t) => !t.tie.to.from);

  // Under D82, an undated role line may absorb dated ties only when all dated ties for that role belong to one stay.
  const datedStartsByRole = new Map<string, string[]>();
  for (const tieItem of datedTies) {
    if (tieItem.tie.to.kind !== "role" || !tieItem.tie.to.from) continue;
    push(datedStartsByRole, keyOf("role")(unwrapRoleName(tieItem.tie.to.name)), tieItem.tie.to.from);
  }
  const hasMultipleDatedStays = (roleKey: string): boolean => {
    const starts = datedStartsByRole.get(roleKey);
    if (!starts || starts.length < 2) return false;
    for (let a = 0; a < starts.length; a++) {
      for (let b = a + 1; b < starts.length; b++) {
        if (!startsMeet(starts[a]!, starts[b]!)) return true;
      }
    }
    return false;
  };

  const ensureNearFactEnd = (tieItem: TieItem): void => {
    const { tie } = tieItem;
    if (!isFactKind(tie.kind)) return;
    const cands = candidatesFor(tie.kind, tie.name);
    if (cands.length >= 1) {
      nearSynth.set(tieItem.id, cands[0]!);
      return;
    }
    const created: SynthEnd = { kind: tie.kind, name: tie.name, from: null, words: [...tieItem.said] };
    synthEnds.push(created);
    nearSynth.set(tieItem.id, created);
  };

  const assignTarget = (tieItem: TieItem, dated: boolean): void => {
    const { tie } = tieItem;
    const farKind = tie.to.kind as CardFactKind;
    const farCert: CertDetails | undefined =
      farKind === "certification"
        ? {
            name: tie.to.name,
            ...(tie.to.issuer ? { issuer: tie.to.issuer } : {}),
            ...(tie.to.credentialId ? { credentialId: tie.to.credentialId } : {}),
            ...(tie.to.from ? { from: tie.to.from } : {}),
          }
        : undefined;

    if (farKind === "employer") {
      const target = ensureEmployerEnd(tieItem.said);
      if (target) {
        placedTarget.set(tieItem.id, "key" in target ? { kind: "line", line: target } : { kind: "synth", synth: target });
      } else {
        placedTarget.set(tieItem.id, { kind: "unplaced" });
      }
      ensureNearFactEnd(tieItem);
      return;
    }

    const cands = candidatesFor(farKind, tie.to.name, farCert);
    if (dated && farKind === "role") {
      const start = tie.to.from!;
      const fit = cands.filter((c) => ("key" in c ? roleMatchesStart(c, start) : c.from !== null && startsMeet(c.from, start)));
      if (fit.length === 1) {
        const chosen = fit[0]!;
        if (!("key" in chosen)) {
          chosen.words.push(...tieItem.said);
          if (!chosen.from || start.length > chosen.from.length) chosen.from = start;
        }
        placedTarget.set(tieItem.id, "key" in chosen ? { kind: "line", line: chosen } : { kind: "synth", synth: chosen });
      } else if (fit.length > 1) {
        placedTarget.set(tieItem.id, { kind: "unplaced" });
      } else if (
        !hasMultipleDatedStays(keyOf("role")(unwrapRoleName(tie.to.name))) &&
        cands.length === 1 &&
        ("key" in cands[0]! ? cands[0]!.from === null && !cands[0]!.fact?.from : cands[0]!.from === null)
      ) {
        // Single undated stay fits this dated tie (and no other dated tie names a distinct stay).
        const only = cands[0]!;
        if (!("key" in only)) {
          only.words.push(...tieItem.said);
          only.from = start;
        }
        placedTarget.set(tieItem.id, "key" in only ? { kind: "line", line: only } : { kind: "synth", synth: only });
      } else {
        const created: SynthEnd = { kind: "role", name: tie.to.name, from: start, words: [...tieItem.said] };
        synthEnds.push(created);
        placedTarget.set(tieItem.id, { kind: "synth", synth: created });
      }
    } else if (cands.length === 1) {
      const only = cands[0]!;
      if (!("key" in only)) {
        only.words.push(...tieItem.said);
        if (farCert && only.cert) only.cert = mergeCert(only.cert, farCert);
      }
      placedTarget.set(tieItem.id, "key" in only ? { kind: "line", line: only } : { kind: "synth", synth: only });
    } else if (cands.length > 1) {
      // Check if an answered which_stay question already picked one of the candidate stays on file.
      const filedCands = cands.filter((c): c is Line => "key" in c && c.fact !== null);
      let resolved: Line | undefined;
      let chosenStayId: number | undefined;
      if (filedCands.length >= 2) {
        const stayIds = filedCands.map((c) => c.fact!.row.id).sort((a, b) => a - b);
        const qPrint = whichStayPrint(
          tie.kind,
          keyOf(tie.kind)(tie.name),
          farKind,
          keyOf(farKind)(tie.to.name),
          groupKey,
          stayIds,
        );
        const ans = qCtx.answers.get(qPrint);
        if (ans?.state === "answered" && ans.answer?.startsWith("node:")) {
          const pickedId = Number(ans.answer.slice(5));
          const match = filedCands.find((c) => c.fact!.row.id === pickedId);
          if (match) {
            resolved = match;
            chosenStayId = pickedId;
          }
        }
      }
      if (resolved) {
        placedTarget.set(tieItem.id, { kind: "line", line: resolved, ...(chosenStayId !== undefined ? { chosenStayId } : {}) });
      } else {
        // D82: fits more than one stay -> line of its own ("years not said").
        placedTarget.set(tieItem.id, { kind: "unplaced" });
      }
    } else {
      const created: SynthEnd = {
        kind: farKind,
        name: tie.to.name,
        from: tie.to.from ?? null,
        ...(farCert ? { cert: farCert } : {}),
        words: [...tieItem.said],
      };
      synthEnds.push(created);
      placedTarget.set(tieItem.id, { kind: "synth", synth: created });
    }

    ensureNearFactEnd(tieItem);
    // If this tie is on an employer card and its far end (or near end) is not on file yet, bring the employer along too.
    if (of === "employer" && !employerNode) {
      const ref = placedTarget.get(tieItem.id);
      const targetMissing = ref !== undefined && (ref.kind === "synth" || (ref.kind === "line" && ref.line.fact === null));
      const nearEnd = nearSynth.get(tieItem.id);
      const nearMissing = nearEnd !== undefined && (!("key" in nearEnd) || nearEnd.fact === null);
      if (ref && ref.kind !== "unplaced" && (targetMissing || nearMissing)) {
        ensureEmployerEnd(tieItem.said);
        needsEmployer.add(tieItem.id);
      }
    }
  };

  for (const tieItem of datedTies) assignTarget(tieItem, true);
  for (const tieItem of undatedTies) assignTarget(tieItem, false);

  // Materialize synthesized ends into Lines.
  const extraEnds: Line[] = [];
  for (const s of synthEnds) {
    const denied = s.kind === "employer" ? denials.get(`employer|${groupKey}`) ?? NONE : denials.get(`${s.kind}|${keyOf(s.kind)(s.name)}`) ?? NONE;
    const synthChange: FactChange = {
      do: "fact",
      kind: s.kind,
      name: s.name,
      ...(of === "employer" && SCOPED_FACT_KINDS.has(s.kind) ? { employer } : {}),
      ...(s.from ? { from: s.from } : {}),
      ...(s.cert?.issuer ? { issuer: s.cert.issuer } : {}),
      ...(s.cert?.credentialId ? { credentialId: s.cert.credentialId } : {}),
    };
    const refused = refusedAcross(db, synthChange, getRefusals());
    const slot: Slot = {
      kind: s.kind,
      fact: null,
      items: [],
      unplaced: false,
      from: s.from,
      to: null,
      ...(s.cert ? { cert: s.cert } : {}),
      brought: s.words.map((w) => ({ ...w, from: s.from, to: null })),
      broughtName: s.name,
      ...(refused ? { refused: true } : {}),
    };
    const built = lineOf(slot, employer, denied);
    s.line = built;
    extraEnds.push(built);
    if (s === synthEmp) empLine = built;
  }

  // Group ties by (nearKind, nearNameKey, targetSlot).
  interface TieBucket {
    nearKind: CareerNodeKind;
    items: TieItem[];
    targetLine: Line | null;
    chosenStayId?: number;
    farKind: CardFactKind;
    farNameKey: string;
    nearLines: Line[];
    needsEmp: boolean;
  }
  const buckets = new Map<string, TieBucket>();
  for (const tieItem of ties) {
    const ref = placedTarget.get(tieItem.id)!;
    const targetLine = ref.kind === "line" ? ref.line : ref.kind === "synth" ? ref.synth.line! : null;
    const chosenStayId = ref.kind === "line" ? ref.chosenStayId : undefined;
    if (targetLine?.fact && targetLine.items.length === 0) usedContextKeys.add(targetLine.key);
    const farKind = tieItem.tie.to.kind as CardFactKind;
    const farNameKey = keyOf(farKind)(tieItem.tie.to.name);
    const targetSlot = targetLine ? `line:${targetLine.key}` : `unplaced:${farKind}:${farNameKey}`;
    const bucketKey = `${tieItem.tie.kind}|${keyOf(tieItem.tie.kind)(tieItem.tie.name)}|${targetSlot}`;
    let bucket = buckets.get(bucketKey);
    if (!bucket) {
      bucket = { nearKind: tieItem.tie.kind, items: [], targetLine, ...(chosenStayId !== undefined ? { chosenStayId } : {}), farKind, farNameKey, nearLines: [], needsEmp: false };
      buckets.set(bucketKey, bucket);
    }
    bucket.items.push(tieItem);
    if (needsEmployer.has(tieItem.id)) bucket.needsEmp = true;
    const nearEnd = nearSynth.get(tieItem.id);
    if (nearEnd) {
      const nLine = "key" in nearEnd ? nearEnd : nearEnd.line!;
      if (!bucket.nearLines.includes(nLine)) bucket.nearLines.push(nLine);
    }
  }

  const tieLines: Line[] = [];
  for (const bucket of buckets.values()) {
    const sortedItems = [...bucket.items].sort((a, b) => a.id - b.id);
    const name = commonest(sortedItems.map((item) => item.tie.name));
    const nearDenied = denials.get(`${bucket.nearKind}|${keyOf(bucket.nearKind)(name)}`) ?? NONE;
    const targetLine = bucket.targetLine;
    const unplaced = targetLine === null;
    const said = sortedItems.flatMap((item) => item.said);
    const sources = new Set(said.map((one) => one.identity));

    // Stable target identity: does NOT change when employer/role/cert/client is saved (or its `from` chosen) in an earlier step or request (AC 9).
    const targetStable = targetLine && targetLine.kind !== "tie"
      ? [targetLine.kind, keyOf(targetLine.kind)(targetLine.kind === "role" ? unwrapRoleName(targetLine.name) : targetLine.name), cardStableKey]
      : ["unplaced", bucket.farKind, bucket.farNameKey, cardStableKey];

    const key = createHash("sha256")
      .update(
        JSON.stringify([
          "tie",
          unplaced,
          sources.size,
          sortedItems.map((item) => [item.id, item.print, item.said.map((one) => one.source)]),
          targetStable,
          nearDenied.map((one) => [one.link, one.passage]),
        ]),
      )
      .digest("hex")
      .slice(0, 32);

    const needsList: string[] = [];
    const addNeed = (line: Line | undefined): void => {
      if (line && line.fact === null && !needsList.includes(line.key)) needsList.push(line.key);
    };
    if (bucket.needsEmp || (of === "employer" && !employerNode && targetLine && targetLine.fact === null)) {
      addNeed(empLine);
    }
    for (const nLine of bucket.nearLines) addNeed(nLine);
    if (targetLine) addNeed(targetLine);

    const farCertId = targetLine?.kind === "certification" && targetLine.fact !== null ? targetLine.fact.row.id : undefined;

    tieLines.push({
      key,
      kind: "tie",
      name,
      fact: null,
      items: [],
      tieItems: sortedItems,
      tieNearKind: bucket.nearKind,
      unplaced,
      from: null,
      to: null,
      sources,
      denied: [...nearDenied],
      employer,
      ...(targetLine ? { under: targetLine.key } : {}),
      ...(needsList.length ? { needs: needsList } : {}),
      ...(bucket.chosenStayId !== undefined ? { chosenStayId: bucket.chosenStayId } : {}),
      ...(farCertId !== undefined ? { farCertId } : {}),
      stableTarget: JSON.stringify(targetStable),
    });
  }

  return { extraEnds, tieLines, usedContextKeys };
}

/** Facts on file with their dates and what stands behind them. Held evidence, and evidence set aside, counts for nothing. */
function filedFacts(db: DatabaseSync, facts: FactIdentities, sourceKey: SourceKey, holds: EvidenceHolds, details: FactsShown): (row: FactRow) => Filed {
  const aside = evidenceSetAside(db);
  const evidence = db.prepare("SELECT id, source, source_kind, passage, stance FROM career_evidence WHERE target = ? ORDER BY id");
  const onFile = (row: FactRow): { from: string | null; to: string | null } => { const { from, to } = datesOf({ kind: row.kind, validFrom: row.valid_from, validTo: row.valid_to, attributes: parseAttr(row.attributes) }); return { from, to }; };
  return (row) => {
    const may = details.row(row), attr = parseAttr(may.attributes);
    const on = onFile(row), { from, to } = may === row ? on : onFile(may);
    const cert: CertDetails | undefined =
      row.kind === "certification"
        ? {
            name: row.name,
            ...(typeof attr.issuer === "string" && attr.issuer.trim() ? { issuer: attr.issuer.trim() } : {}),
            ...(typeof attr.credentialId === "string" && attr.credentialId.trim() ? { credentialId: attr.credentialId.trim() } : {}),
            ...(from ? { from } : {}),
            ...(to ? { to } : {}),
          }
        : undefined;
    const fact: Filed = { row, on, summary: may.summary ?? null, from, to, confirmed: row.confirmation_state === "owner_confirmed", employer: details.employer(row.id, employerOf(row.id, facts)), said: [], denied: [], ...(cert ? { cert } : {}) };
    for (const piece of evidence.all(`node:${row.id}`) as Array<{ id: number; source: string; source_kind: string; passage: string; stance: string | null }>) {
      // The owner's own yes is not a source that says it.
      if (aside.has(piece.id) || /^sosia:(?:suggestion|fact)\//.test(piece.source) || holds(piece) !== null) continue;
      const identity = sourceKey(piece.source, piece.source_kind);
      (piece.stance === "denies" ? fact.denied : fact.said).push({ source: piece.source, identity, passage: piece.passage, link: piece.source.startsWith("sosia:") ? piece.source : `sosia:evidence/${piece.id}`, from, to });
    }
    return fact;
  };
}

/**
 * One title at one employer is one line, unless its dates show separate stays (rt-25, rule 4). A fact on file is a line of its own.
 * A range that has days in common with two stays that have none in common with each other joins neither: it is a line
 * of its own, for the owner to place. What is left meets all of its stay or none of it, so the order never matters.
 */
function slotsOf(kind: CardFactKind, items: readonly Item[], filed: readonly Filed[]): Slot[] {
  const slots = placeSlots(kind, items, filed);
  // A date that only a held paper says told the stays apart, and goes no further.
  for (const slot of slots) {
    const { fact } = slot;
    if (!fact || (fact.on.from === fact.from && fact.on.to === fact.to)) continue;
    const ends = (end: "from" | "to"): string[] => [fact[end], ...slot.items.map((item) => item[end])].filter((date): date is string => !!date);
    slot.from = ends("from").sort((a, b) => (firstDay(a) + a < firstDay(b) + b ? -1 : 1))[0] ?? null;
    slot.to = ends("to").sort((a, b) => (lastDay(a) + a < lastDay(b) + b ? -1 : 1)).at(-1) ?? null;
  }
  return slots;
}
function placeSlots(kind: CardFactKind, items: readonly Item[], filed: readonly Filed[]): Slot[] {
  const slots: Slot[] = [...filed].sort((a, b) => Number(b.confirmed) - Number(a.confirmed) || a.row.id - b.row.id)
    .map((fact) => ({ kind, fact, items: [], unplaced: false, ...(fact.cert ? { cert: fact.cert } : {}), ...(ordered(fact.on) ? { from: fact.on.from, to: fact.on.to } : { from: null, to: null }) }));
  const open = (item: Item, unplaced = false): void => { slots.push({ kind, fact: null, items: [item], from: item.from, to: item.to, unplaced, ...(item.cert ? { cert: item.cert } : {}) }); };
  if (kind === "certification") {
    const detailScore = (c: CertificateIdentity): number =>
      (c.credentialId ? 8 : 0) +
      (c.from ? 4 + (c.from.length > 4 ? 1 : 0) : 0) +
      (c.to ? 2 + (c.to.length > 4 ? 1 : 0) : 0) +
      (c.issuer ? 1 : 0);
    const orderedItems = [...items].sort((a, b) => {
      const ca = a.cert ?? { name: a.name, ...(a.from ? { from: a.from } : {}), ...(a.to ? { to: a.to } : {}) };
      const cb = b.cert ?? { name: b.name, ...(b.from ? { from: b.from } : {}), ...(b.to ? { to: b.to } : {}) };
      return detailScore(cb) - detailScore(ca) || a.id - b.id;
    });
    for (const item of orderedItems) {
      const itemCert = item.cert ?? { name: item.name, ...(item.from ? { from: item.from } : {}), ...(item.to ? { to: item.to } : {}) };
      const slotCert = (slot: Slot): CertificateIdentity => slot.cert ?? { name: slot.fact?.row.name ?? item.name };
      const slotMatches = (slot: Slot, opts?: { versions?: boolean }): boolean => {
        const base = slotCert(slot);
        const names = new Set<string>([base.name]);
        if (slot.fact) names.add(slot.fact.row.name);
        for (const existing of slot.items) names.add(existing.cert?.name ?? existing.name);
        return [...names].some((n) => sameCertificate({ ...base, name: n }, itemCert, opts));
      };
      const exactMatches = slots.filter((slot) => slotMatches(slot));
      let match: Slot | undefined;
      if (exactMatches.length === 1) {
        match = exactMatches[0];
      } else if (exactMatches.length === 0) {
        const versionMatches = slots.filter((slot) => slotMatches(slot, { versions: true }));
        if (versionMatches.length === 1) match = versionMatches[0];
      }
      if (match) {
        match.items.push(item);
        match.cert = mergeCert(match.cert ?? itemCert, itemCert);
        match.from = match.cert.from ?? match.from;
        match.to = match.cert.to ?? match.to;
      } else {
        open(item);
      }
    }
    return slots;
  }
  if (kind !== "role") {
    for (const item of items) if (slots[0]) slots[0].items.push(item); else open(item);
    return slots;
  }
  type Whole = { from: string; to: string };
  const whole = <T extends Dates>(dates: T): dates is T & Whole => !!dates.from && !!dates.to && ordered(dates);
  const agrees = (date: string | null | undefined, other: string | null): boolean => !!date && other !== null && startsMeet(date, other);

  // Whole stays first. Each range is compared once, however many sources give it.
  const rangeKey = ({ from, to }: Whole): string => `${from}|${to}`;
  const ranges = [...new Map([...slots, ...items].filter(whole).map((one) => [rangeKey(one), { from: one.from, to: one.to }])).values()];
  // A range meets every stay that starts before it ends and ends after it starts. Two of those are apart
  // exactly when the first to end does so before the last to start, and both of these meet the range.
  const firsts = ranges.map((range) => firstDay(range.from)).sort(), lasts = ranges.map((range) => lastDay(range.to)).sort();
  /** How many of the sorted days come before this one, or are it. */
  const until = (days: string[], day: string, orSame: boolean): number => {
    let low = 0, high = days.length;
    while (low < high) { const mid = (low + high) >> 1; if (days[mid]! < day || (orSame && days[mid] === day)) low = mid + 1; else high = mid; }
    return low;
  };
  const bridges = new Set(ranges.filter((range) => lasts[until(lasts, firstDay(range.from), false)]! < firsts[until(firsts, lastDay(range.to), true) - 1]!).map(rangeKey));

  const stays: Array<{ from: string; to: string; items: Item[] }> = [];
  const dated = items.filter(whole).sort((a, b) => (firstDay(a.from) < firstDay(b.from) ? -1 : firstDay(a.from) > firstDay(b.from) ? 1 : a.id - b.id));
  for (const item of dated) {
    if (bridges.has(rangeKey(item))) continue;
    // They come by their first day, so only the last stay can still be going.
    const stay = stays.at(-1);
    if (!stay || datesApart(stay, item)) { stays.push({ from: item.from, to: item.to, items: [item] }); continue; }
    stay.items.push(item);
    if (lastDay(item.to) > lastDay(stay.to)) stay.to = item.to;
  }

  // Which fact on file a stay is: one it shares days with, else one with no whole dates that fits it.
  const least = (one: string, other: string): string => (one < other ? one : other), most = (one: string, other: string): string => (one > other ? one : other);
  const sharedDays = (a: Whole, b: Whole): number => (Date.parse(least(lastDay(a.to), lastDay(b.to))) || Infinity) - Date.parse(most(firstDay(a.from), firstDay(b.from)));
  const half = slots.filter((slot) => !whole(slot));
  const single = stays.length === 1 && slots.length === 1;
  const undated: typeof stays = [];
  for (const stay of stays) {
    const started = (slot: Slot): boolean => stay.items.some((item) => agrees(slot.fact?.on.from, item.from));
    const best = slots.filter((slot): slot is Slot & Whole => whole(slot) && !bridges.has(rangeKey(slot)) && !datesApart(slot, stay))
      .map((slot, at) => ({ slot, at, start: started(slot), shared: sharedDays(slot, stay) }))
      .sort((a, b) => Number(b.start) - Number(a.start) || b.shared - a.shared || a.at - b.at)[0];
    if (!best) { undated.push(stay); continue; }
    best.slot.items.push(...stay.items);
  }
  for (const stay of undated) {
    const at = half.findIndex((slot) => single || stay.items.some((item) => agrees(slot.fact?.on.from, item.from)) || stay.items.some((item) => agrees(slot.fact?.on.to, item.to)));
    const [slot] = at < 0 ? [] : half.splice(at, 1);
    if (slot) { slot.items.push(...stay.items); slot.from = stay.from; slot.to = stay.to; }
    else slots.push({ kind, fact: null, items: stay.items, from: stay.from, to: stay.to, unplaced: false });
  }
  for (const slot of slots) for (const item of slot.items) {
    if (!whole(slot) || !whole(item)) continue;
    if (firstDay(item.from) < firstDay(slot.from)) slot.from = item.from;
    if (lastDay(item.to) > lastDay(slot.to)) slot.to = item.to;
  }
  // The same bridging range from several sources is one question.
  const between = new Map<string, Slot>();
  for (const item of dated.filter((one) => bridges.has(rangeKey(one)))) {
    const known = between.get(rangeKey(item));
    if (known) { known.items.push(item); continue; }
    open(item, true);
    between.set(rangeKey(item), slots.at(-1)!);
  }

  // Then what gives one date or none. With several stays it goes where its date says, or nowhere. The stays and
  // their dates are read before the first one is placed, so none is placed by another and the order never matters.
  const placed = slots.filter((slot) => !slot.unplaced).map((slot) => ({
    slot, whole: whole(slot) ? { first: firstDay(slot.from), last: lastDay(slot.to) } : null,
    starts: [...new Set([slot.fact?.on.from, ...slot.items.map((item) => item.from)])], ends: [...new Set([slot.fact?.on.to, ...slot.items.map((item) => item.to)])],
  }));
  const only = (test: (one: (typeof placed)[number]) => boolean): Slot | undefined => { const found = placed.filter(test); return found.length === 1 ? found[0]!.slot : undefined; };
  const homes = new Map<string, Slot | undefined>();
  const homeOf = ({ from, to }: Dates): Slot | undefined => {
    if (placed.length < 2) return placed[0]?.slot;
    if (!ordered({ from, to })) return undefined;
    const at = from ?? to;
    return only((one) => one.starts.some((date) => agrees(date, from))) ?? only((one) => one.ends.some((date) => agrees(date, to))) ?? only((one) => at !== null && !!one.whole && lastDay(at) >= one.whole.first && firstDay(at) <= one.whole.last);
  };
  let loose: Slot | undefined;
  for (const item of items.filter((one) => !whole(one))) {
    const key = `${item.from}|${item.to}`;
    if (!homes.has(key)) homes.set(key, homeOf(item));
    const home = homes.get(key) ?? loose;
    if (home) home.items.push(item);
    else { open(item, placed.length > 0); loose = slots.at(-1)!; }
  }
  // Their own line is about all the time they speak of, whichever was read first.
  if (loose) {
    const days = (dates: Array<string | null>, day: (date: string) => string): string[] => dates.filter((date) => date !== null).sort((a, b) => (day(a) + a < day(b) + b ? -1 : 1));
    loose.from = days(loose.items.map((item) => item.from), firstDay)[0] ?? null;
    loose.to = days(loose.items.map((item) => item.to), lastDay).at(-1) ?? null;
  }
  return slots;
}

function lineOf(slot: Slot, employer: string, waitingNo: readonly Words[], displayName?: (rawName: string) => string): Line {
  const denied = [...waitingNo, ...(slot.fact?.denied ?? [])];
  const said = [...slot.items.flatMap((item) => item.said), ...(slot.fact?.said ?? []), ...(slot.brought ?? [])];
  const sources = new Set(said.map((one) => one.identity));
  const { fact } = slot;
  const items = [...slot.items].sort((a, b) => a.id - b.id);
  const name =
    fact?.row.name ??
    (slot.items.length
      ? commonest(slot.items.flatMap((item) => item.said.map((one) => (displayName && !one.employer ? displayName(one.name) : one.name))))
      : slot.broughtName ?? slot.cert?.name ?? employer);
  const broughtPrint = slot.brought?.length
    ? [name, slot.from, slot.to, slot.cert ?? null, !!slot.refused, slot.brought.map((one) => [one.source, one.passage])]
    : null;
  const key = createHash("sha256").update(JSON.stringify([
    slot.kind, slot.unplaced, sources.size, items.map((item) => [item.id, item.print, item.said.map((one) => one.source)]),
    fact && [fact.row.id, fact.row.name, fact.from, fact.to, fact.confirmed, fact.said.map((one) => one.link)],
    ...(broughtPrint ? [broughtPrint] : []),
    denied.map((one) => [one.link, one.passage]),
  ])).digest("hex").slice(0, 32);
  return { ...slot, items, key, employer, denied, name, sources };
}

/** Each date with its distinct sources, the most first. `2019` agrees with `2019-03` (-> `2019-03`); `2019-03` and `2019-05` -> `2019` (D30). */
function countDates(line: Line, end: "from" | "to"): DateCount[] {
  if (line.kind === "tie") return [];
  if (line.resolvedDates?.[end] !== undefined) return line.resolvedDates[end]!;
  const by = new Map<string, Set<string>>();
  const filed = line.fact?.[end];
  if (filed) by.set(filed, new Set());
  for (const one of [...line.items.flatMap((item) => item.said), ...(line.fact?.said ?? []), ...(line.brought ?? [])]) {
    const at = one[end];
    if (at) by.set(at, (by.get(at) ?? new Set()).add(one.identity));
  }
  const keys = [...by.keys()];
  if (keys.length > 1 && !datesDisagree(keys)) {
    const common = sharedDate(keys);
    if (common) {
      const all = new Set<string>();
      for (const sources of by.values()) for (const s of sources) all.add(s);
      return [{ at: common, sources: all.size }];
    }
  }
  const exact = (at: string): boolean => !keys.some((other) => other.startsWith(`${at}-`));
  const counts = new Map([...by].filter(([at]) => exact(at)).map(([at, sources]) => [at, new Set(sources)]));
  for (const [at, sources] of by) if (!exact(at)) for (const [other, all] of counts) if (other.startsWith(`${at}-`)) for (const source of sources) all.add(source);
  return [...counts].map(([at, sources]) => ({ at, sources: sources.size })).sort((a, b) => b.sources - a.sources || (a.at < b.at ? -1 : 1));
}

const certFieldsOf = (line: Line): Pick<CertDetails, "issuer" | "credentialId" | "skills"> =>
  line.kind !== "certification"
    ? {}
    : {
        ...(line.cert?.issuer ? { issuer: line.cert.issuer } : {}),
        ...(line.cert?.credentialId ? { credentialId: line.cert.credentialId } : {}),
        ...(line.cert?.skills?.length ? { skills: line.cert.skills } : {}),
      };

/** The certificates on file that a certificate line without a fact could be: never a withdrawn, denied or held one. */
function certificatesFor(line: Line, facts: FactIdentities): FactRow[] {
  if (line.kind !== "certification" || line.fact || !line.items.length) return [];
  const sole = (end: "from" | "to"): string | undefined => { const dates = countDates(line, end); return dates.length === 1 ? dates[0]!.at : undefined; };
  const from = sole("from"), to = sole("to");
  return factMatches({ do: "fact", kind: "certification", name: line.name, ...certFieldsOf(line), ...(from ? { from } : {}), ...(to ? { to } : {}) }, facts).sure;
}

function shown(nameOf: ReturnType<typeof sourceNames>, line: Line, facts?: () => FactIdentities, details?: FactsShown, paperOf?: (identity: string) => number): CareerLine {
  const places = new Map<string, Place>();
  const add = (one: Words, against: boolean): void => {
    const key = JSON.stringify([one.source, one.passage, against]);
    if (!places.has(key)) places.set(key, { link: one.link, name: nameOf(one.source), passage: one.passage, ...(against ? { against: true } : {}), ...(paperOf ? { paper: paperOf(one.identity) } : {}) });
  };
  for (const one of line.items.flatMap((item) => item.said)) add(one, false);
  for (const one of line.tieItems?.flatMap((item) => item.said) ?? []) add(one, false);
  for (const one of line.fact?.said ?? []) add(one, false);
  for (const one of line.brought ?? []) add(one, false);
  for (const one of line.denied) add(one, true);
  const { fact } = line, against = line.denied.length > 0 || !!line.refused;
  const ids =
    line.kind === "tie"
      ? [...(line.tieItems?.map((item) => item.id) ?? []), ...(line.ownedSkillIds ?? [])]
      : line.items.map((item) => item.id);
  const which = facts && line.kind === "certification" && !fact && line.items.length ? certificatesFor(line, facts()) : [];
  return {
    key: line.key,
    kind: line.kind,
    name: line.name,
    ids,
    fact: fact && { id: fact.row.id, link: `sosia:fact/${fact.row.id}`, name: fact.row.name, confirmed: fact.confirmed, from: fact.from, to: fact.to },
    sources: line.sources.size,
    ticked: !against && !line.unplaced && !line.question && !which.length,
    against,
    unplaced: line.unplaced,
    from: countDates(line, "from"),
    to: countDates(line, "to"),
    places: [...places.values()],
    ...(line.under ? { under: line.under } : {}),
    ...(line.needs?.length ? { needs: line.needs } : {}),
    ...(which.length
      ? {
          which: which.map((row) => {
            const is = certificateIdentity(details?.row(row) ?? row);
            return { id: row.id, link: `sosia:fact/${row.id}`, name: row.name, issuer: is.issuer ?? null, credentialId: is.credentialId ?? null, from: is.from ?? null, to: is.to ?? null, ...(details?.touched(row.id) ? { notShown: true as const } : {}) };
          }),
        }
      : {}),
    ...(line.question ? { question: line.question } : {}),
    ...(line.questions?.length ? { questions: line.questions } : {}),
  };
}

/** A line that waits on an employer card, as an automatic pass reads it (rt-27b; ties and other kinds are rt-66). */
export interface WaitingLine {
  kind: Exclude<CardFactKind, "certification">;
  name: string;
  employer: string;
  /** Its waiting suggestions, each as it was read. */
  items: Array<{ id: number; change: Change; read: string; said: LineWords[] }>;
  /** The fact on file it is about, and the sources behind that. */
  fact: { row: FactRow; said: LineWords[]; dates?: { on: Dates; shown: Dates } } | null;
  against: boolean;
  unplaced: boolean;
  /** True when a non-date conflict question (such as two titles for one stay) waits on this line. */
  titleConflict: boolean;
}
/** What a suggestion holds, to see later whether it is still the same. */
export const readOf = (row: Pick<SuggestionRow, "what" | "sources">): string => `${row.what}\n${row.sources ?? ""}`;

const AUTO_KINDS = new Set<string>(["employer", "role", "project", "outcome", "client"]);

/** Every employer-card fact line with waiting suggestions, yielded group by group. Reads only. */
export function* waitingLines(db: DatabaseSync): Generator<void, WaitingLine[]> {
  const grouped = yield* groupLinesSteps(db);
  const out: WaitingLine[] = [];
  for (const group of grouped.groups) {
    yield;
    if (group.of !== "employer") continue;
    for (const line of group.lines) {
      if (!line.items.length || !AUTO_KINDS.has(line.kind)) continue;
      out.push({
        kind: line.kind as WaitingLine["kind"],
        name: line.name,
        employer: line.employer,
        against: line.denied.length > 0,
        unplaced: line.unplaced,
        titleConflict: Boolean(line.questions?.some((q) => q.kind === "one_or_two" || q.kind === "source_no")),
        items: line.items.map((item) => ({ id: item.id, change: item.change, read: item.read, said: item.said })),
        fact: line.fact && { row: line.fact.row, said: line.fact.said, dates: { on: line.fact.on, shown: { from: line.fact.from, to: line.fact.to } } },
      });
    }
  }
  return out;
}

export type AutoFactKind = CardFactKind | "education" | NearKind;

/** The answers on the suggestions of a line, for a look right before it is written. */
export interface LineAnswers { ids: number[]; print: string; questions: string[] }

export interface AutoFactCandidate {
  candidate: "fact";
  kind: AutoFactKind;
  cardOf: CardOf;
  groupKey: string;
  lineKey: string;
  name: string;
  employer: string | null;
  spellings: string[];
  cert?: { issuer?: string; credentialId?: string; from?: string; to?: string; skills?: string[] };
  items: Array<{ id: number; change: Change; read: string; said: LineWords[] }>;
  fact: { row: FactRow; said: LineWords[]; dates?: { on: Dates; shown: Dates } } | null;
  /** What the owner answered about the line: what goes with it, and the answers as they stood when it was read. */
  word?: LineWord;
  words?: LineAnswers;
  against: boolean;
  unplaced: boolean;
  openQuestions: QuestionKind[];
}

export interface AutoTieCandidate {
  candidate: "tie";
  kind: "tie";
  cardOf: CardOf;
  groupKey: string;
  lineKey: string;
  name: string;
  nearKind: CareerNodeKind;
  farKind: CardFactKind;
  farName: string;
  employer: string | null;
  spellings: string[];
  under: string | null;
  chosenStayId: number | null;
  farCertId: number | null;
  farFactId: number | null;
  farAgainst: boolean;
  farOpenQuestions: QuestionKind[];
  tieItems: Array<{ id: number; tie: Tie; read: string; said: LineWords[] }>;
  words?: LineAnswers;
  against: boolean;
  unplaced: boolean;
  openQuestions: QuestionKind[];
}

export type AutoCandidate = AutoFactCandidate | AutoTieCandidate;

/**
 * Everything that waits across every card kind, ties, education, and skills, grouped ONCE for a pass (rt-66, S1).
 * Yields cooperatively across reading, sorting, arranging, and extra-kind grouping so large twins never freeze the server.
 */
export function* waitingForAuto(db: DatabaseSync, beside: readonly number[] = [], only?: readonly number[]): Generator<void, AutoCandidate[]> {
  const grouped = yield* groupLinesSteps(db, { extraKinds: true, beside, ...(only ? { only } : {}) });
  const { extraFacts, denials, filed, groupOf, qCtx } = grouped._auto();
  const out: AutoCandidate[] = [], { answers } = qCtx;
  const answersOf = (ids: number[]): LineAnswers => ({ ids, ...answersOn(answers, ids) });
  /** A firm they named by a spelling that nothing free gives now: no job goes in under the other one. */
  const firmGone = (group: Group, ids: readonly number[]): boolean => {
    const ans = group.of === "employer" && !group.key.startsWith("node:") ? pickedOn(qCtx, "employer_spelling", ids) : null;
    if (!ans?.answer?.startsWith("s") || qCtx.spellingClusters.some((one) => one.answered === ans)) return false;
    const change = JSON.parse((db.prepare("SELECT what FROM suggestions WHERE id = ?").get(Number(ans.answer.slice(1))) as { what: string } | undefined)?.what ?? "{}") as { kind?: string; name?: string; employer?: string; to?: { kind: string; name: string; employer?: string } };
    const named = change.to ? (change.to.kind === "employer" ? change.to.name : change.to.employer ?? change.employer) : change.kind === "employer" ? change.name : change.employer;
    return !named || careerNodeKey("employer", named) !== careerNodeKey("employer", group.employer);
  };

  for (const group of grouped.groups) {
    yield;
    const byKey = new Map<string, Line>();
    for (const line of group.lines) byKey.set(line.key, line);
    const groupEmployer = group.of === "employer" ? group.employer : null;

    for (const line of group.lines) {
      if (line.kind === "tie") {
        if (!line.tieItems?.length || !line.tieNearKind) continue;
        const targetLine = line.under ? byKey.get(line.under) : undefined;
        const firstTie = line.tieItems[0]!.tie;
        out.push({
          candidate: "tie",
          kind: "tie",
          cardOf: group.of,
          groupKey: group.key,
          lineKey: line.key,
          name: line.name,
          nearKind: line.tieNearKind,
          farKind: (targetLine && targetLine.kind !== "tie" ? targetLine.kind : firstTie.to.kind) as CardFactKind,
          farName: targetLine ? targetLine.name : firstTie.to.name,
          employer: groupEmployer,
          spellings: group.spellings,
          under: line.under ?? null,
          chosenStayId: line.chosenStayId ?? null,
          farCertId: line.farCertId ?? null,
          farFactId: targetLine?.fact?.row.id ?? null,
          farAgainst: Boolean(targetLine && (targetLine.denied.length > 0 || targetLine.refused)),
          farOpenQuestions: targetLine?.questions?.map((q) => q.kind) ?? [],
          tieItems: line.tieItems.map((ti) => ({ id: ti.id, tie: ti.tie, read: ti.read, said: ti.said })),
          words: answersOf(line.tieItems.map((ti) => ti.id)),
          against: line.denied.length > 0 || !!line.refused,
          unplaced: line.unplaced,
          openQuestions: line.questions?.map((q) => q.kind) ?? [],
        });
        continue;
      }
      if (!line.items.length) continue;
      out.push({
        candidate: "fact",
        kind: line.kind,
        cardOf: group.of,
        groupKey: group.key,
        lineKey: line.key,
        name: line.name,
        employer: groupEmployer,
        spellings: group.spellings,
        ...(line.cert ? { cert: line.cert } : {}),
        items: line.items.map((item) => ({ id: item.id, change: item.change, read: item.read, said: item.said })),
        fact: line.fact && { row: line.fact.row, said: line.fact.said, dates: { on: line.fact.on, shown: { from: line.fact.from, to: line.fact.to } } },
        ...(firmGone(group, line.items.map((item) => item.id)) ? { word: { ends: line.word?.ends ?? {}, cannot: true } } : line.word ? { word: line.word } : {}),
        words: answersOf(line.items.map((item) => item.id)),
        against: line.denied.length > 0 || !!line.refused,
        unplaced: line.unplaced,
        openQuestions: line.questions?.map((q) => q.kind) ?? [],
      });
    }
  }

  // Group standalone education and skill/concept/methodology fact suggestions.
  const extraBuckets = new Map<string, WaitingExtraFact[]>();
  for (const extra of extraFacts) {
    const k = `${extra.kind}|${careerNodeKey(extra.kind, extra.item.name)}`;
    push(extraBuckets, k, extra);
  }
  let extraStep = 0;
  for (const [baseKey, list] of extraBuckets) {
    if ((++extraStep & 127) === 0) yield;
    const kind = list[0]!.kind;
    const normKey = baseKey.slice(kind.length + 1);
    const subGroups: Array<{ empGroup: string | null; items: WaitingExtraFact[] }> = [];
    if (kind === "education") {
      const empGroups = new Set(list.map((e) => (e.employer ? groupOf(e.employer) : null)).filter((g): g is string => g !== null));
      if (empGroups.size > 1) {
        const byEmp = new Map<string, WaitingExtraFact[]>();
        for (const e of list) push(byEmp, e.employer ? groupOf(e.employer) : "", e);
        for (const [eg, items] of byEmp) subGroups.push({ empGroup: eg || null, items });
      } else {
        subGroups.push({ empGroup: empGroups.size === 1 ? [...empGroups][0]! : null, items: list });
      }
    } else {
      subGroups.push({ empGroup: null, items: list });
    }

    const waitingDenied = denials.get(`${kind}|${normKey}`) ?? NONE;
    const filedCandidates = (grouped.facts.byKey.get(`${kind}:${normKey}`) ?? []).filter(({ row }) => !row.invalidated_at);

    for (const sub of subGroups) {
      const sortedItems = [...sub.items].sort((a, b) => a.item.id - b.item.id);
      const empNames = sortedItems.map((e) => e.employer).filter((s): s is string => !!s);
      const employer = empNames.length ? commonest(empNames) : null;
      const filedRow = filedCandidates[0]?.row;
      const filedFact = filedRow ? filed(filedRow) : null;
      const name = filedFact?.row.name ?? commonest(sortedItems.flatMap((e) => e.item.said.map((s) => s.name)));
      const spellings = employer ? [...new Set([employer, ...empNames])] : [];
      out.push({
        candidate: "fact",
        kind,
        cardOf: employer ? "employer" : "none",
        groupKey: sub.empGroup ?? NONE_GROUP,
        lineKey: `extra:${kind}:${normKey}:${sub.empGroup ?? ""}`,
        name,
        employer,
        spellings,
        items: sortedItems.map(({ item }) => ({ id: item.id, change: item.change, read: item.read, said: item.said })),
        fact: filedFact && { row: filedFact.row, said: filedFact.said, dates: { on: filedFact.on, shown: { from: filedFact.from, to: filedFact.to } } },
        against: waitingDenied.length > 0 || (filedFact?.denied.length ?? 0) > 0,
        unplaced: false,
        openQuestions: [],
      });
    }
  }
  return out;
}

/** A date the owner typed that the record can store (same reader as `normalizedDates`). */
export function careerDate(text: string): string | null {
  const checked = checkedDate(text);
  if (checked !== text) return null;
  const read = readWrittenDate(checked);
  return read && "at" in read && read.at === text ? read.at : null;
}

export const MAX_SEEN = 300;

/** Read only when a line asks for it, and then once. */
const factsOnce = (db: DatabaseSync): (() => FactIdentities) => {
  let facts: FactIdentities | undefined;
  return () => (facts ??= factIdentities(db));
};

function toCareerCard(nameOf: ReturnType<typeof sourceNames>, group: Group, facts: () => FactIdentities, details: FactsShown): CareerCard {
  const papers = new Map<string, number>();
  const paperOf = (identity: string): number => papers.get(identity) ?? (papers.set(identity, papers.size + 1), papers.size);
  return {
    of: group.of,
    employer: group.employer,
    spellings: group.spellings,
    seen: group.seen,
    sources: group.sources.size,
    lines: group.lines.map((line) => shown(nameOf, line, facts, details, paperOf)),
  };
}

/** Counts active, non-held, non-denied facts on file backed by exactly one distinct free source. */
export function countOneSourceFacts(db: DatabaseSync): number {
  const holds = sourceHolds(db);
  const states = statesFor(db, holds);
  const sourceKey = sourceKeyOf(db);
  const evHolds = evidenceHolds(db, holds);
  const aside = evidenceSetAside(db);
  const activeNodes = db
    .prepare("SELECT id FROM career_nodes WHERE invalidated_at IS NULL")
    .all() as Array<{ id: number }>;
  if (!activeNodes.length) return 0;
  const eligible = new Set<number>();
  for (const row of activeNodes) {
    const st = states({ nodeId: Number(row.id) }).state;
    if (st !== "held" && st !== "denied") eligible.add(Number(row.id));
  }
  if (!eligible.size) return 0;
  const sourcesByNode = new Map<number, Set<string>>();
  const rows = db
    .prepare("SELECT id, target, source, source_kind, stance FROM career_evidence WHERE target LIKE 'node:%'")
    .all() as Array<{ id: number; target: string; source: string; source_kind: string; stance: string | null }>;
  for (const row of rows) {
    const nodeId = Number(row.target.slice(5));
    if (!eligible.has(nodeId)) continue;
    if (aside.has(Number(row.id)) || row.stance === "denies" || /^sosia:(?:suggestion|fact)\//.test(row.source) || evHolds(row) !== null) continue;
    const identity = sourceKey(row.source, row.source_kind);
    let set = sourcesByNode.get(nodeId);
    if (!set) {
      set = new Set();
      sourcesByNode.set(nodeId, set);
    }
    set.add(identity);
  }
  let count = 0;
  for (const set of sourcesByNode.values()) {
    if (set.size === 1) count += 1;
  }
  return count;
}

/** The next few cards, those with the most distinct sources first. Reads only. `seen`: card keys already shown. */
export function careerCards(db: DatabaseSync, { limit = 3, seen = [] }: { limit?: number; seen?: readonly string[] } = {}): CareerCards {
  if (seen.length > MAX_SEEN) throw new Error(`At most ${MAX_SEEN} seen employer keys may be sent`);
  const shownKeys = new Set(seen);
  const grouped = groupLines(db), { details } = grouped;
  const left = grouped.groups.filter((group) => !group.seen.some((key) => shownKeys.has(key)));
  const page = left.slice(0, limit), nameOf = sourceNames(db), facts = factsOnce(db);
  return {
    cards: page.map((group) => toCareerCard(nameOf, group, facts, details)),
    more: left.length > page.length,
  };
}

/**
 * How many lines wait on all cards together, for the one count of what waits (src/waiting-count.ts). A line that only
 * says where the others belong (a fact with its yes and nothing new about it) does not wait, and one about a fact in
 * `listed` is counted where that fact is listed by itself.
 */
export function countWaitingLines(db: DatabaseSync, listed: ReadonlySet<number>): number {
  let n = 0;
  for (const group of groupLines(db).groups)
    for (const line of group.lines) {
      const context = line.fact?.confirmed && !line.items.length && !line.tieItems?.length && !line.ownedSkillIds?.length;
      if (!context && !(line.fact && listed.has(line.fact.row.id))) n += 1;
    }
  return n;
}

/** The single card holding a waiting suggestion (even when not among the first three), or null. */
export function careerCardForSuggestion(db: DatabaseSync, suggestionId: number): CareerCard | null {
  if (!Number.isSafeInteger(suggestionId) || suggestionId <= 0) return null;
  const nameOf = sourceNames(db), { groups, details } = groupLines(db);
  for (const group of groups) {
    const has = group.lines.some((line) =>
      line.kind === "tie"
        ? (line.tieItems?.some((item) => item.id === suggestionId) ?? false) || (line.ownedSkillIds?.includes(suggestionId) ?? false)
        : line.items.some((item) => item.id === suggestionId),
    );
    if (has) return toCareerCard(nameOf, group, factsOnce(db), details);
  }
  return null;
}

/** Shared single-pass read context passed into `conflictsForEmployerFacts` by `opened()`. */
export interface ScopedConflictsShared {
  holds: Holds;
  evHolds: EvidenceHolds;
  aside: Set<number>;
  nameOf: ReturnType<typeof sourceNames>;
  sourceKey: ReturnType<typeof sourceKeyOf>;
  states: (piece: Piece) => Stated;
  shows: (edgeId: number) => boolean;
}

/**
 * Evaluates open card questions (via `conflictsOf`) once for the facts visible on an opened job page,
 * scanning `suggestions` in a single pre-filtered pass so tens of thousands of unrelated waiting suggestions
 * stay well under budget. Reuses the caller's `statesFor`/`edgesShown`/`sourceKeyOf`/`sourceHolds`,
 * returning the first open `Question` per `fact.id` with `print` matching the card line key.
 */
export function conflictsForEmployerFacts(
  db: DatabaseSync,
  employerIds: readonly number[],
  pageFactIds: ReadonlySet<number>,
  shared: ScopedConflictsShared,
): Map<number, Question> {
  const result = new Map<number, Question>();
  if (!pageFactIds.size) return result;

  const hasSuggestions = Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'suggestions'").get());
  const pageIdList = [...pageFactIds];
  const nodeRows = db
    .prepare("SELECT id, kind, name, attributes FROM career_nodes WHERE id IN (SELECT value FROM json_each(?)) AND invalidated_at IS NULL")
    .all(JSON.stringify(pageIdList)) as Array<{ id: number; kind: CareerNodeKind; name: string; attributes: string }>;
  if (!nodeRows.length) return result;

  const keyOf = memo((kind: CareerNodeKind) => memo((name: string) => (kind === "certification" ? certificateNameKey(name) : careerNodeKey(kind, name))));
  const certBucketKey = (name: string): string => {
    const base = certificateVersionBase(name);
    return base !== null ? `v:${base}` : certificateNameKey(name);
  };
  const giverOf = (issuer: string): string => `giver:${certificateNameKey(issuer)}`;

  const pageDetails = factsShown(db, { evHolds: shared.evHolds, aside: shared.aside });
  const targetEmpKeys = new Set<string>();
  const targetEmpCores = new Set<string>();
  const targetChildKeys = new Set<string>();
  const targetCertBuckets = new Set<string>();
  const targetCertNames = new Set<string>();
  const targetCertGivers = new Set<string>();
  const empIdSet = new Set(employerIds);

  const noteEmp = (name: string): void => {
    targetEmpKeys.add(careerNodeKey("employer", name));
    const core = employerCore(name);
    if (core) targetEmpCores.add(core);
  };

  for (const row of nodeRows) {
    if (row.kind === "employer") {
      empIdSet.add(Number(row.id));
      noteEmp(row.name);
      const attr = parseAttr(row.attributes);
      if (Array.isArray(attr.aliases)) {
        for (const alias of attr.aliases) {
          if (typeof alias === "string") noteEmp(alias);
        }
      }
    } else if (row.kind === "certification") {
      targetCertBuckets.add(certBucketKey(row.name));
      targetCertNames.add(certificateNameKey(row.name));
      const issuer = issuerShown(pageDetails, row);
      if (issuer) targetCertGivers.add(giverOf(issuer));
    } else if (isFactKind(row.kind)) {
      targetChildKeys.add(`${row.kind}|${careerNodeKey(row.kind, row.name)}`);
    }
  }
  // Ensure employers passed in `employerIds` that weren't in `pageFactIds` are also indexed.
  const missingEmpIds = [...empIdSet].filter((id) => !pageFactIds.has(id));
  if (missingEmpIds.length) {
    const empRows = db
      .prepare("SELECT id, name, attributes FROM career_nodes WHERE id IN (SELECT value FROM json_each(?)) AND invalidated_at IS NULL")
      .all(JSON.stringify(missingEmpIds)) as Array<{ id: number; name: string; attributes: string }>;
    for (const row of empRows) {
      noteEmp(row.name);
      const attr = parseAttr(row.attributes);
      if (Array.isArray(attr.aliases)) {
        for (const alias of attr.aliases) {
          if (typeof alias === "string") noteEmp(alias);
        }
      }
    }
  }

  const hasNodeDenial = Boolean(
    db
      .prepare("SELECT 1 FROM career_evidence WHERE stance = 'denies' AND target IN (SELECT 'node:' || value FROM json_each(?)) LIMIT 1")
      .get(JSON.stringify(pageIdList)),
  );

  const liveById = new Map<number, PreloadedLiveRow>();
  const waitingFacts: WaitingFact[] = [];
  const waitingDenialsRaw: WaitingDenial[] = [];
  const empMatchCache = new Map<string, boolean>();
  const matchesEmp = (empName: string): boolean => {
    let hit = empMatchCache.get(empName);
    if (hit !== undefined) return hit;
    const k = keyOf("employer")(empName);
    if (targetEmpKeys.has(k)) {
      hit = true;
    } else {
      const core = employerCore(empName);
      hit = !!core && targetEmpCores.has(core);
    }
    empMatchCache.set(empName, hit);
    return hit;
  };
  const tieAltSpellingCache = new Map<string, boolean>();
  const matchesAltEmpSpelling = (empName: string): boolean => {
    let hit = tieAltSpellingCache.get(empName);
    if (hit !== undefined) return hit;
    const k = keyOf("employer")(empName);
    if (targetEmpKeys.has(k)) {
      hit = false;
    } else {
      const core = employerCore(empName);
      hit = !!core && targetEmpCores.has(core);
    }
    tieAltSpellingCache.set(empName, hit);
    return hit;
  };

  if (hasSuggestions) {
    const stmt = db.prepare(
      "SELECT id, from_source, what, passage, place, fingerprint, state, undo, made_at, decided_at, sources FROM suggestions WHERE state = 'waiting' ORDER BY id",
    );
    stmt.setReturnArrays(true);
    const rows = stmt.all() as unknown as Array<[number, string, string, string, string | null, string, string, string | null, string, string | null, string]>;
    for (let i = 0; i < rows.length; i += 1) {
      const arr = rows[i]!;
      const whatText = arr[2];
      let raw: { do?: unknown; kind?: unknown; name?: unknown; employer?: unknown; issuer?: unknown; stance?: unknown; to?: { kind?: unknown; name?: unknown; employer?: unknown } };
      try {
        raw = JSON.parse(whatText) as typeof raw;
      } catch {
        continue;
      }
      const whatDo = raw.do;
      const whatKind = typeof raw.kind === "string" ? raw.kind : "";
      let relevant = false;
      if (whatDo === "fact" && isFactKind(whatKind) && typeof raw.name === "string") {
        if (whatKind === "employer") {
          relevant = matchesEmp(raw.name);
        } else if (whatKind === "certification") {
          relevant =
            targetCertBuckets.size > 0 &&
            (targetCertBuckets.has(certBucketKey(raw.name)) ||
              (typeof raw.issuer === "string" && targetCertGivers.has(giverOf(raw.issuer))));
        } else if (typeof raw.employer === "string") {
          relevant = matchesEmp(raw.employer);
        } else if (whatKind === "role") {
          const glued = splitGluedRole(raw.name);
          relevant =
            (glued !== null && matchesEmp(glued.employer)) ||
            targetChildKeys.has(`role|${careerNodeKey("role", raw.name)}`);
        } else {
          relevant = targetChildKeys.has(`${whatKind}|${careerNodeKey(whatKind, raw.name)}`);
        }
      } else if (whatDo === "evidence" && raw.stance === "denies" && isFactKind(whatKind) && typeof raw.name === "string") {
        if (whatKind === "employer") relevant = matchesEmp(raw.name);
        else if (whatKind === "certification") relevant = targetCertNames.has(certificateNameKey(raw.name)) || targetCertBuckets.has(certBucketKey(raw.name));
        else relevant = targetChildKeys.has(`${whatKind}|${careerNodeKey(whatKind, raw.name)}`);
      } else if (whatDo === "tie" && targetEmpCores.size > 0) {
        // Only ties introducing an alternate employer spelling with the same employerCore can affect employer_spelling clusters.
        const to = raw.to;
        const empName =
          to && typeof to === "object"
            ? to.kind === "employer" && typeof to.name === "string"
              ? to.name
              : typeof to.employer === "string"
                ? to.employer
                : typeof raw.employer === "string"
                  ? raw.employer
                  : null
            : null;
        if (empName && matchesAltEmpSpelling(empName)) relevant = true;
      }
      if (!relevant) continue;

      const row: SuggestionRow = {
        id: Number(arr[0]),
        from_source: arr[1],
        what: whatText,
        passage: arr[3],
        place: arr[4],
        fingerprint: arr[5],
        state: arr[6] as SuggestionRow["state"],
        undo: arr[7],
        made_at: arr[8],
        decided_at: arr[9],
        sources: arr[10],
      };
      const free = saidFreely(row, shared.holds);
      if (!free) continue;
      liveById.set(row.id, { row, said: free });
      const change = free.change;
      if (change.do === "evidence" && change.stance === "denies") {
        const item = itemOf(shared.sourceKey, row, free, null);
        waitingDenialsRaw.push({ kind: change.kind, name: change.name, said: item.said });
      } else if (change.do === "fact" && isFactKind(change.kind)) {
        const employer = change.kind === "employer" ? change.name : change.employer ?? null;
        waitingFacts.push({ kind: change.kind, employer, item: itemOf(shared.sourceKey, row, free, employer) });
      }
    }
  }

  // A name that was joined into a thing on the page may bring another date, or a pass took a thing in from papers that
  // differ on one: a question without anything that waits.
  const hasJoins = [...pageFactIds].some((id) => activeJoinedSources(db, id).length > 0);
  if (!liveById.size && !hasNodeDenial && !hasJoins && !anyOpenEnd(db, pageIdList)) return result;

  const facts = factIdentities(db, shared.shows);
  const details = factsShown(db, { evHolds: shared.evHolds, aside: shared.aside });
  const shownScope = (row: FactRow, employer: string | null): string | null => (details.touched(row.id) && details.employer(row.id, employerOf(row.id, facts)) === null ? null : employer);
  const answers = readQuestionAnswers(db);
  const evidenceStmt = db.prepare("SELECT id, source, source_kind, passage, stance FROM career_evidence WHERE target = ? ORDER BY id");
  const spellingClusters = findEmployerSpellingClusters(
    db,
    shared.holds,
    shared.evHolds,
    shared.aside,
    shared.nameOf,
    facts,
    answers,
    liveById,
    evidenceStmt,
  );
  const waitingDenials = [...liveById.values()]
    .filter(({ said }) => said.change.do === "evidence" && said.change.stance === "denies")
    .map(({ row, said }) => {
      const { change, sources } = said;
      const nk = change.kind === "certification" ? certificateNameKey(change.name) : careerNodeKey(change.kind, change.name);
      const employerGroup = change.kind === "employer" ? facts.employerKeys.get(nk) ?? nk : null;
      const places: Place[] = sources.map((s) => ({
        link: /^(?:sosia:|https?:)/.test(s.source) ? s.source : `sosia:suggestion/${row.id}`,
        name: shared.nameOf(s.source),
        passage: s.passage,
        against: true,
      }));
      return { id: row.id, kind: change.kind, nameKey: nk, employerGroup, places };
    });

  const qCtx: QuestionContext = {
    holds: shared.holds,
    evHolds: shared.evHolds,
    aside: shared.aside,
    nameOf: shared.nameOf,
    sourceKey: shared.sourceKey,
    states: shared.states,
    shows: shared.shows,
    facts,
    details,
    answers,
    spellingClusters,
    waitingDenials,
    liveById,
    liveSuggestionCache: new Map(),
    evidenceStmt,
  };

  const joinedConflicts = joinedDateConflictFactIds(db, qCtx);

  const foldedEmployers = new Map<string, { target: string; preferredName?: string }>();
  for (const cluster of spellingClusters) {
    const primary = answeredClusterPrimary(cluster);
    if (!primary) continue;
    const ans = cluster.answered!;
    const chosenOpt = ans.answer!.startsWith("s")
      ? cluster.options.find((o) => o.suggestionIds.includes(Number(ans.answer!.slice(1))))
      : ans.answer!.startsWith("node:")
        ? cluster.options.find((o) => o.nodeId === Number(ans.answer!.slice(5)))
        : undefined;
    const target = primary.nodeId !== null ? `node:${primary.nodeId}` : primary.key;
    const preferredName = chosenOpt?.label;
    for (const opt of cluster.options) {
      const gKey = opt.nodeId !== null ? `node:${opt.nodeId}` : opt.key;
      if (gKey !== target || preferredName) {
        foldedEmployers.set(gKey, { target, ...(preferredName ? { preferredName } : {}) });
      }
    }
  }
  const groupOf = (name: string): string => {
    const k = keyOf("employer")(name);
    const resolved = facts.employerKeys.get(k) ?? k;
    return foldedEmployers.get(resolved)?.target ?? resolved;
  };
  const nameKey = (kind: CareerNodeKind, name: string, group: string): string =>
    kind === "employer" ? group : kind === "certification" ? certBucketKey(name) : keyOf(kind)(name);

  const denials = new Map<string, Words[]>();
  for (const denial of waitingDenialsRaw) {
    if (denial.kind === "employer") push(denials, `employer|${groupOf(denial.name)}`, ...denial.said);
    else push(denials, `${denial.kind}|${keyOf(denial.kind)(denial.name)}`, ...denial.said);
  }

  const targetGroupKeys = new Set<string>();
  for (const empId of empIdSet) {
    const g = `node:${empId}`;
    targetGroupKeys.add(foldedEmployers.get(g)?.target ?? g);
  }
  for (const g of targetCertGivers) targetGroupKeys.add(g);
  if (targetCertBuckets.size > 0 || empIdSet.size === 0) targetGroupKeys.add(NONE_GROUP);

  const scopedEmployers = new Map<string, Set<string>>();
  const noteScoped = (kind: CareerNodeKind, name: string, empGroup: string): void => {
    const k = `${kind}|${keyOf(kind)(name)}`;
    let set = scopedEmployers.get(k);
    if (!set) { set = new Set(); scopedEmployers.set(k, set); }
    set.add(empGroup);
  };
  const certIssuers = new Map<string, Set<string>>();
  const certBaseIssuers = new Map<string, Set<string>>();
  const noteCertIssuer = (name: string, issuer: string): void => {
    const k = certificateNameKey(name);
    let set = certIssuers.get(k);
    if (!set) { set = new Set(); certIssuers.set(k, set); }
    set.add(giverOf(issuer));
    const base = certificateVersionBase(name);
    if (base !== null) {
      let baseSet = certBaseIssuers.get(base);
      if (!baseSet) { baseSet = new Set(); certBaseIssuers.set(base, baseSet); }
      baseSet.add(giverOf(issuer));
    }
  };
  for (const [first] of facts.byId.values()) {
    const { row, identity } = first!;
    if (row.invalidated_at) continue;
    if (shared.states({ nodeId: row.id }).state === "held") continue;
    const employer = SCOPED_FACT_KINDS.has(row.kind) ? shownScope(row, identity.employer) : null;
    if (employer) {
      const empGroup = foldedEmployers.get(employer)?.target ?? employer;
      if (!empGroup.startsWith("node:") || shared.states({ nodeId: Number(empGroup.slice(5)) }).state !== "held") {
        noteScoped(row.kind, row.name, empGroup);
      }
    }
    if (row.kind === "certification" && shared.states({ nodeId: row.id }).state !== "denied") {
      const issuer = issuerShown(details, row);
      if (issuer) noteCertIssuer(row.name, issuer);
    }
  }
  for (const fact of waitingFacts) {
    if (SCOPED_FACT_KINDS.has(fact.kind) && fact.employer) noteScoped(fact.kind, fact.item.name, groupOf(fact.employer));
    if (fact.kind === "certification" && fact.item.cert?.issuer) noteCertIssuer(fact.item.name, fact.item.cert.issuer);
  }
  const clientEmployers = liveClientEmployers(db, facts, shared.shows, shared.states);
  for (const fact of waitingFacts) {
    if (fact.kind === "client" && fact.employer) {
      const k = keyOf("client")(fact.item.name);
      const list = clientEmployers.get(k);
      const g = groupOf(fact.employer);
      if (!list) clientEmployers.set(k, [g]);
      else if (!list.includes(g)) list.push(g);
    }
  }
  if (!targetGroupKeys.has(NONE_GROUP)) {
    for (const id of pageFactIds) {
      const first = facts.byId.get(id)?.[0];
      if (!first || first.row.invalidated_at || !isFactKind(first.row.kind)) continue;
      if (first.row.kind === "employer") continue;
      if (first.row.kind === "client") {
        if ((clientEmployers.get(keyOf("client")(first.row.name))?.length ?? 0) === 0) {
          targetGroupKeys.add(NONE_GROUP);
          break;
        }
      } else if (first.row.kind !== "certification" && !first.identity.employer) {
        targetGroupKeys.add(NONE_GROUP);
        break;
      }
    }
  }
  const uniqueIssuer = (name: string): string | null => {
    const issuers = certIssuers.get(certificateNameKey(name));
    if (issuers?.size === 1) return [...issuers][0]!;
    const base = certificateVersionBase(name);
    if (base !== null) {
      const baseIssuers = certBaseIssuers.get(base);
      if (baseIssuers?.size === 1) return [...baseIssuers][0]!;
    }
    return null;
  };

  const items = new Map<string, Map<string, Item[]>>();
  const claims = new Map<string, Set<string>>();
  for (const fact of waitingFacts) {
    let group: string;
    let lineName = fact.item.name;
    if (fact.kind === "employer") {
      group = groupOf(fact.item.name);
    } else if (fact.kind === "certification") {
      const issuer = fact.item.cert?.issuer;
      group = issuer ? giverOf(issuer) : uniqueIssuer(fact.item.name) ?? NONE_GROUP;
    } else if (fact.kind === "client") {
      const emps = clientEmployers.get(keyOf("client")(fact.item.name));
      group = fact.employer ? groupOf(fact.employer) : emps?.[0] ?? NONE_GROUP;
    } else if (fact.employer) {
      group = groupOf(fact.employer);
    } else if (fact.kind === "role") {
      const glued = splitGluedRole(fact.item.name);
      const gluedGroup = glued ? groupOf(glued.employer) : null;
      const gluedLine = glued ? `role|${keyOf("role")(glued.title)}` : null;
      if (glued && gluedGroup && gluedLine && scopedEmployers.get(gluedLine)?.has(gluedGroup)) {
        group = gluedGroup;
        lineName = glued.title;
      } else {
        group = NONE_GROUP;
      }
    } else {
      group = NONE_GROUP;
    }
    if (!targetGroupKeys.has(group)) continue;
    const line = `${fact.kind}|${nameKey(fact.kind, lineName, group)}`;
    if (!items.has(group)) items.set(group, new Map());
    push(items.get(group)!, line, fact.item);
    if (group !== NONE_GROUP && !group.startsWith("giver:")) {
      if (!claims.has(line)) claims.set(line, new Set());
      claims.get(line)!.add(group);
    }
  }

  const filed = filedFacts(db, facts, shared.sourceKey, shared.evHolds, details);
  const onFile = new Map<string, Map<string, Filed[]>>();
  const put = (group: string, line: string, fact: Filed): void => {
    if (!targetGroupKeys.has(group)) return;
    if (!onFile.has(group)) onFile.set(group, new Map());
    push(onFile.get(group)!, line, fact);
  };
  // As in careerCards(): a joined name may disagree with a thing that has its yes, and nothing waits for it.
  const openFact = (row: FactRow): boolean =>
    joinedConflicts.has(row.id) || (row.confirmation_state !== "owner_confirmed" && shared.states({ nodeId: row.id }).state !== "taken_in");

  for (const [first] of facts.byId.values()) {
    const { row, identity } = first!;
    if (row.invalidated_at || !isFactKind(row.kind)) continue;
    if (shared.states({ nodeId: row.id }).state === "held") continue;
    if (row.kind === "employer") {
      const g = foldedEmployers.get(`node:${row.id}`)?.target ?? `node:${row.id}`;
      if (!targetGroupKeys.has(g)) continue;
      const line = `employer|${g}`;
      if (openFact(row) || items.get(g)?.has(line)) put(g, line, filed(row));
      continue;
    }
    if (row.kind === "certification") {
      if (shared.states({ nodeId: row.id }).state === "denied") continue;
      if (!pageFactIds.has(row.id) && !targetCertBuckets.has(certBucketKey(row.name))) continue;
      const issuer = issuerShown(details, row), g = issuer ? giverOf(issuer) : NONE_GROUP;
      const line = `certification|${certBucketKey(row.name)}`;
      if (openFact(row) || items.get(g)?.has(line)) put(g, line, filed(row));
      continue;
    }
    if (row.kind === "client") {
      const k = keyOf("client")(row.name);
      const line = `client|${k}`;
      const emps = clientEmployers.get(k) ?? [];
      const targets = emps.length ? emps : [NONE_GROUP];
      for (const g of targets) {
        if (!targetGroupKeys.has(g)) continue;
        if (items.get(g)?.has(line) || (openFact(row) && g === targets[0])) put(g, line, filed(row));
      }
      continue;
    }
    const scope = shownScope(row, identity.employer), g = scope ? foldedEmployers.get(scope)?.target ?? scope : null;
    if (row.kind === "role") {
      const glued = splitGluedRole(row.name);
      if (glued) {
        const gluedGroup = groupOf(glued.employer);
        const gluedLine = `role|${keyOf("role")(glued.title)}`;
        if (
          targetGroupKeys.has(gluedGroup) &&
          (!g || g === gluedGroup) &&
          items.get(gluedGroup)?.get(gluedLine)?.some((it) => factMatches(it.change, facts).maybe.some((m) => m.id === row.id))
        ) {
          put(gluedGroup, gluedLine, filed(row));
          continue;
        }
      }
    }
    if (g && targetGroupKeys.has(g)) {
      const line = `${row.kind}|${nameKey(row.kind, row.name, g)}`;
      if (openFact(row) || items.get(g)?.has(line)) put(g, line, filed(row));
      continue;
    }
    if (g) continue;
    const line = `${row.kind}|${identity.key}`;
    const claimed = claims.get(line);
    if (claimed?.size === 1) {
      const [only] = claimed as Set<string> & Iterable<string>;
      if (targetGroupKeys.has(only!) && items.get(only!)?.get(line)?.some((it) => factMatches(it.change, facts).sure.some((s) => s.id === row.id))) {
        put(only!, line, filed(row));
        continue;
      }
    }
    if (targetGroupKeys.has(NONE_GROUP) && (openFact(row) || items.get(NONE_GROUP)?.has(line))) {
      put(NONE_GROUP, line, filed(row));
    }
  }

  for (const groupKey of targetGroupKeys) {
    const said = items.get(groupKey) ?? new Map<string, Item[]>();
    const known = onFile.get(groupKey) ?? new Map<string, Filed[]>();
    if (!said.size && !known.size) continue;
    const of: CardOf = groupKey === NONE_GROUP ? "none" : groupKey.startsWith("giver:") ? "giver" : "employer";
    let employer: string;
    if (of === "none") {
      employer = NO_EMPLOYER_NAME;
    } else if (of === "giver") {
      const spelled = [...said.values()].flat().flatMap((it) => it.said.map((s) => s.issuer).filter((x): x is string => !!x));
      const filedIssuers = [...known.values()].flat().map((f) => f.cert?.issuer).filter((x): x is string => !!x);
      const all = spelled.length ? spelled : filedIssuers;
      employer = all.length ? commonest(all) : groupKey;
    } else {
      const node = groupKey.startsWith("node:") ? facts.byId.get(Number(groupKey.slice(5)))?.[0]?.row : undefined;
      const visibleNode =
        node && !node.invalidated_at && shared.states({ nodeId: node.id }).state !== "held" && shared.states({ nodeId: node.id }).state !== "denied"
          ? node
          : undefined;
      employer = visibleNode ? visibleNode.name : foldedEmployers.get(groupKey)?.preferredName ?? groupKey;
    }

    const rawFactLines: Line[] = [];
    for (const lineKey of new Set([...said.keys(), ...known.keys()])) {
      const kind = lineKey.slice(0, lineKey.indexOf("|")) as CardFactKind;
      const lineItems = said.get(lineKey) ?? NONE;
      const lineFiled = known.get(lineKey) ?? NONE;
      const deniedFor = (slot: Slot): readonly Words[] => {
        if (kind !== "certification") return denials.get(lineKey) ?? NONE;
        const keys = new Set<string>();
        if (slot.fact) keys.add(certificateNameKey(slot.fact.row.name));
        if (slot.cert) keys.add(certificateNameKey(slot.cert.name));
        for (const it of slot.items) {
          keys.add(certificateNameKey(it.name));
          for (const s of it.said) keys.add(certificateNameKey(s.name));
        }
        const out: Words[] = [];
        for (const k of keys) out.push(...(denials.get(`certification|${k}`) ?? NONE));
        return out;
      };
      for (const slot of slotsOf(kind, lineItems, lineFiled)) {
        if (
          slot.items.length === 0 &&
          !(slot.fact && joinedConflicts.has(slot.fact.row.id)) &&
          (!slot.fact || slot.fact.confirmed || shared.states({ nodeId: slot.fact.row.id }).state === "taken_in")
        ) {
          continue;
        }
        const line = lineOf(
          slot,
          employer,
          deniedFor(slot),
          kind === "role" && employer !== NO_EMPLOYER_NAME
            ? (rawName: string) => {
                const glued = splitGluedRole(rawName);
                return glued && groupOf(glued.employer) === groupOf(employer) ? glued.title : rawName;
              }
            : undefined,
        );
        rawFactLines.push(line);
      }
    }

    const empScopeKey = of === "employer" ? canonicalEmployerScopeKey(employer, qCtx) : "";
    const mergedFactLines = of === "employer" ? mergeRoleStays(db, rawFactLines, empScopeKey, employer, qCtx) : rawFactLines;
    for (const line of mergedFactLines) {
      if (!line.fact || !pageFactIds.has(line.fact.row.id)) continue;
      const finalized = finalizeLineWithQuestions(db, line, empScopeKey, qCtx);
      if (finalized.questions?.length) {
        result.set(line.fact.row.id, finalized.questions[0]!);
      }
    }
  }

  return result;
}

/** The owner's answer to one line. A date is one of the line's, one the owner typed, or null for "not known". */
/** `target`: one of the line's `which`, or "new" when it is another one. */
export interface LineAnswer { key: string; yes: boolean; from?: string | null | undefined; to?: string | null | undefined; target?: number | "new" | undefined }
export interface LineResult {
  key: string;
  /** `changed`: the line is no longer as it was shown. `conflict`: `message` says what is in the way. Neither stored anything. */
  state: "saved" | "changed" | "conflict";
  message?: string;
  /** The fact a yes went onto. */
  fact?: number;
  /** For a yes: hand each to takeBack, in this order, and the twin is as it was. */
  takeBack?: number[];
}

/**
 * The owner's answers to lines of a card. A tie and the lines in its `needs` run in ONE write(), ends first;
 * if any fails, none of them is stored. Independent lines run in transactions of their own so a stop keeps
 * what was answered. A line that is not named stays waiting: not ticked is not a no.
 */
export function answerCard(home: string, input: { lines: readonly LineAnswer[] }, opts: { now?: string } = {}): { lines: LineResult[] } {
  // Single pass over input.lines reading ONLY `key` and `target` so lazy/throwing getters on `yes` run only when that line is answered.
  const indexOfKey = new Map<string, number>();
  const keys: string[] = [], turns: number[] = [];
  for (let i = 0; i < input.lines.length; i++) {
    const { key, target } = input.lines[i]!;
    turns.push(target === "new" ? 0 : target !== undefined ? 1 : 2);
    if (indexOfKey.has(key)) throw new DecisionError("decided", "One line was answered twice");
    indexOfKey.set(key, i);
    keys.push(key);
  }

  const twin = writer(home);
  let grouped: Grouped | undefined;
  /** Suggestions settled since the groups were last right. */
  let stored: { group: string; ids: number[] } | null = null;
  const results: Array<LineResult | undefined> = Array.from({ length: input.lines.length });
  const deferredErrors = new Map<number, string>();
  const now = opts.now ?? new Date().toISOString();

  const findLine = (g: Grouped, key: string): { group: Group; line: Line } | undefined => {
    for (const group of g.groups) for (const line of group.lines) if (line.key === key) return { group, line };
    return undefined;
  };
  const hasAnyTies = (g: Grouped): boolean => g.groups.some((group) => group.lines.some((line) => line.kind === "tie"));

  const yesCache = new Map<number, boolean>();
  const yesOf = (idx: number, ans: LineAnswer): boolean => {
    let v = yesCache.get(idx);
    if (v === undefined) {
      v = ans.yes;
      yesCache.set(idx, v);
    }
    return v;
  };

  /** Collects a `yes: true` tie and all its unsaved `yes: true` `needs` in ends-first order. */
  const bundleFor = (
    g: Grouped,
    key: string,
    currentAnswer: LineAnswer,
    currentIdx: number,
  ): Array<{ key: string; index: number; answer: LineAnswer; yes: boolean; found: { group: Group; line: Line } }> | null => {
    if (!hasAnyTies(g) || !yesOf(currentIdx, currentAnswer)) return null;
    const target = findLine(g, key);
    if (!target) return null;

    const readPendingYes = (k: string): { index: number; answer: LineAnswer } | null => {
      const idx = indexOfKey.get(k);
      if (idx === undefined || results[idx] !== undefined) return null;
      const ans = idx === currentIdx ? currentAnswer : input.lines[idx]!;
      return yesOf(idx, ans) ? { index: idx, answer: ans } : null;
    };

    // Choose the tie to bundle: either this line itself (if it's a tie) or the first pending `yes: true` tie that needs this line.
    let tieEntry: { group: Group; line: Line; index: number; answer: LineAnswer } | undefined;
    if (target.line.kind === "tie") {
      tieEntry = { ...target, index: currentIdx, answer: currentAnswer };
    } else {
      for (const group of g.groups) {
        for (const line of group.lines) {
          if (line.kind !== "tie" || !line.needs?.includes(key)) continue;
          const pending = readPendingYes(line.key);
          if (!pending) continue;
          if (!tieEntry || pending.index < tieEntry.index) tieEntry = { group, line, ...pending };
        }
      }
    }
    if (!tieEntry) return null;

    // Only bundle when the tie actually has unsaved `needs` that are answered `yes: true` in this request.
    const ordered: Array<{ key: string; index: number; answer: LineAnswer; yes: boolean; found: { group: Group; line: Line } }> = [];
    for (const needKey of tieEntry.line.needs ?? []) {
      const pending = readPendingYes(needKey);
      if (!pending) continue;
      const needFound = findLine(g, needKey);
      if (needFound) ordered.push({ key: needKey, index: pending.index, answer: pending.answer, yes: true, found: needFound });
    }
    if (!ordered.length) return null;
    ordered.push({ key: tieEntry.line.key, index: tieEntry.index, answer: tieEntry.answer, yes: true, found: { group: tieEntry.group, line: tieEntry.line } });
    return ordered;
  };

  // "Another one" first, then the lines with a certificate chosen: a line saved before them can change which ones they fit,
  // and the choice was made for the lines as they were shown.
  const order = keys.map((_, at) => at).sort((a, b) => turns[a]! - turns[b]! || a - b);

  try {
    for (const i of order) {
      if (results[i] !== undefined) continue;
      const answer = input.lines[i]!;
      let bundleMeta: Array<{ key: string; index: number; answer: LineAnswer; yes: boolean; found: { group: Group; line: Line } }> | null = null;
      let singleFound: { group: Group; line: Line } | undefined;
      try {
        const outcome = twin.write((db, untouched) => {
          if (!grouped || !untouched) grouped = groupLines(db);
          else if (stored) grouped.settle(stored.group, stored.ids);
          stored = null;

          bundleMeta = bundleFor(grouped, answer.key, answer, i);
          if (bundleMeta) {
            const out: Array<{ index: number; result: LineResult; settledIds: number[]; groupKey: string }> = [];
            const bundleKeys = new Set(bundleMeta.map((b) => b.key));
            const bundleFacts = new Map<string, number>();
            for (const step of bundleMeta) {
              const stepFacts = factIdentities(db);
              const res = answerIn(db, stepFacts, step.found, step.answer, step.yes, now, bundleKeys, bundleFacts);
              if (res.state !== "saved") throw new DecisionError("decided", res.message ?? "Line could not be saved");
              if (res.fact !== undefined) bundleFacts.set(step.key, res.fact);
              out.push({ index: step.index, result: res, settledIds: settledIdsOf(step.found.line, step.yes), groupKey: step.found.group.key });
            }
            return { bundled: true as const, out };
          }

          singleFound = findLine(grouped, answer.key);
          const yes = singleFound ? yesOf(i, answer) : false;
          const res = answerIn(db, grouped.facts, singleFound, answer, yes, now);
          return { bundled: false as const, res, yes };
        });

        if (outcome.bundled) {
          const allIds: number[] = [];
          let groupKey = "";
          for (const item of outcome.out) {
            results[item.index] = item.result;
            allIds.push(...item.settledIds);
            groupKey = item.groupKey;
          }
          stored = { group: groupKey, ids: allIds };
        } else {
          results[i] = outcome.res;
          if (singleFound && outcome.res.state === "saved") {
            stored = { group: singleFound.group.key, ids: settledIdsOf(singleFound.line, outcome.yes) };
          }
        }
      } catch (error) {
        if (error instanceof DecisionError) {
          if (bundleMeta) {
            const failed = bundleMeta as Array<{ key: string; index: number; answer: LineAnswer; yes: boolean; found: { group: Group; line: Line } }>;
            const tieStep = failed[failed.length - 1]!;
            results[tieStep.index] = { key: tieStep.key, state: "conflict", message: error.message };
            // Mark each end in this bundle as conflict unless another pending `yes: true` tie in this request still needs it.
            for (const step of failed.slice(0, -1)) {
              const stillNeeded = grouped
                ? keys.some((k, idx) => {
                    if (idx === tieStep.index || results[idx] !== undefined) return false;
                    const cand = findLine(grouped!, k);
                    return cand?.line.kind === "tie" && cand.line.needs?.includes(step.key) && yesOf(idx, input.lines[idx]!) === true;
                  })
                : false;
              if (!stillNeeded) results[step.index] = { key: step.key, state: "conflict", message: error.message };
              else deferredErrors.set(step.index, error.message);
            }
          } else {
            results[i] = { key: answer.key, state: "conflict", message: error.message };
          }
        } else {
          throw error;
        }
      }
    }
    for (let i = 0; i < results.length; i++) {
      if (results[i] === undefined) {
        results[i] = {
          key: keys[i]!,
          state: "conflict",
          message: deferredErrors.get(i) ?? "Line could not be saved",
        };
      }
    }
    return { lines: results as LineResult[] };
  } finally {
    twin.close();
  }
}

function settledIdsOf(line: Line, yes: boolean): number[] {
  if (line.kind !== "tie") return line.items.map((item) => item.id);
  const tieIds = line.tieItems?.map((item) => item.id) ?? [];
  return yes ? [...tieIds, ...(line.ownedSkillIds ?? [])] : tieIds;
}

function answerIn(
  db: DatabaseSync,
  facts: FactIdentities,
  found: { group: Group; line: Line } | undefined,
  answer: LineAnswer,
  yes: boolean,
  now: string,
  bundledKeys?: ReadonlySet<string>,
  bundleFacts?: ReadonlyMap<string, number>,
): LineResult {
  if (!found) return { key: answer.key, state: "changed", message: "This line changed since it was shown. Look at it again" };
  const { group, line } = found;

  if (line.kind === "tie") {
    return answerTieIn(db, line, yes, now, bundledKeys, bundleFacts);
  }

  const { fact } = line;
  const employer = group.of === "employer" && SCOPED_FACT_KINDS.has(line.kind) ? { employer: line.employer } : {};
  const certFields = certFieldsOf(line);

  if (!yes) {
    refuseLineIn(db, {
      ids: line.items.map((item) => item.id),
      // A fact that says no employer may be about another one: only the suggestions are refused.
      fact: fact && !fact.confirmed && (line.kind === "employer" || line.kind === "certification" || line.kind === "client" || fact.employer || group.of === "none") ? fact.row.id : null,
      about: fact?.row.id ?? null,
      change: { do: "fact", kind: line.kind, name: line.name, ...employer, ...certFields, ...(line.from ? { from: line.from } : {}), ...(line.to ? { to: line.to } : {}) },
    }, now);
    return { key: line.key, state: "saved" };
  }

  if (line.unplaced && answer.from === undefined) throw new DecisionError("decided", "This could be more than one stay. Say when it started, or that you do not know");
  // Confirmed context line with no waiting suggestions and no date edits is already on file.
  if (fact?.confirmed && line.items.length === 0 && answer.from === undefined && answer.to === undefined) {
    return { key: line.key, state: "saved", fact: fact.row.id, takeBack: [] };
  }
  const from = chosen(line, "from", answer.from), to = chosen(line, "to", answer.to);
  if (!ordered({ from, to })) throw new DecisionError("decided", "Start must not be after end");
  // The first one gives a new fact its details: the one with the chosen dates, then one that says more.
  const fit = (item: Item): number => (item.change.do === "fact" ? 8 : 0) + (from && item.from === from ? 4 : 0) + (to && item.to === to ? 2 : 0) + (item.change.do === "fact" && item.change.summary ? 1 : 0);
  const lead = [...line.items].sort((a, b) => fit(b) - fit(a) || a.id - b.id);
  const ids = lead.map((item) => item.id), dates = { ...(from ? { from } : {}), ...(to ? { to } : {}) };
  if (fact) {
    const kept = { do: "fact", kind: line.kind, name: fact.row.name, ...(fact.summary ? { summary: fact.summary } : {}), ...(fact.employer ? {} : employer), ...certFields, ...dates } as FactChange;
    const result = acceptLineIn(db, { ids, fact: fact.row.id, change: kept, edit: from !== fact.from || to !== fact.to, typed: { ...(answer.from && from ? { from } : {}), ...(answer.to && to ? { to } : {}) } }, now);
    return { key: line.key, state: "saved", ...result };
  }
  const first = lead[0]?.change, summary = first?.do === "fact" ? first.summary : undefined;
  const change: FactChange = { do: "fact", kind: line.kind, name: line.name, ...employer, ...certFields, ...(summary ? { summary } : {}), ...dates };
  if (line.kind === "certification") {
    const could = certificatesFor(line, facts), fits = factMatches(change, facts).sure;
    if (typeof answer.target === "number" && !could.some((row) => row.id === answer.target)) {
      throw new DecisionError("decided", "That certificate no longer matches this line. Look at it again");
    }
    const onto = typeof answer.target === "number" ? could.find((row) => row.id === answer.target) : answer.target === undefined && fits.length === 1 ? fits[0] : undefined;
    if (onto) {
      // The dates on file stay, unless the owner typed others.
      const is = certificateIdentity(onto);
      const start = answer.from === undefined ? (is.from ?? null) : from, end = answer.to === undefined ? (is.to ?? null) : to;
      if (!ordered({ from: start, to: end })) throw new DecisionError("decided", "Start must not be after end");
      const kept: FactChange = {
        do: "fact", kind: "certification", name: onto.name, ...certFields, ...(onto.summary ? { summary: onto.summary } : {}),
        ...(is.issuer ? { issuer: is.issuer } : {}), ...(is.credentialId ? { credentialId: is.credentialId } : {}), ...(start ? { from: start } : {}), ...(end ? { to: end } : {}),
      };
      const result = acceptLineIn(db, { ids, fact: onto.id, change: kept, edit: start !== (is.from ?? null) || end !== (is.to ?? null) }, now);
      return { key: line.key, state: "saved", ...result };
    }
    if (answer.target !== "new" && fits.length) throw new DecisionError("decided", "This could be more than one certificate on file. Say which one it is, or that it is another one");
    const result = acceptLineIn(db, { ids, fact: null, apart: true, change, edit: true }, now);
    return { key: line.key, state: "saved", ...result };
  }
  const same = factMatches(change, facts);
  const sameStates = same.sure.length ? statesFor(db, sourceHolds(db)) : null;
  if (
    same.sure.some((row) => {
      const st = sameStates!({ nodeId: row.id }).state;
      if (st === "held" || st === "denied") return false;
      return (
        row.kind === "employer" ||
        row.kind === "client" ||
        group.of === "none" ||
        facts.byId.get(row.id)?.some((entry) => entry.identity.employer === group.key)
      );
    })
  ) {
    throw new DecisionError("decided", "A fact on file already says this, with these dates. Change the dates, or look at that fact first");
  }
  // A line with fact: null always makes a new fact and never silently resurrects a withdrawn or employer-less one.
  const result = acceptLineIn(db, { ids, fact: null, apart: true, change, edit: true }, now);
  return { key: line.key, state: "saved", ...result };
}

function answerTieIn(
  db: DatabaseSync,
  line: Line,
  yes: boolean,
  now: string,
  bundledKeys?: ReadonlySet<string>,
  bundleFacts?: ReadonlyMap<string, number>,
): LineResult {
  const tieIds = line.tieItems?.map((item) => item.id) ?? [];
  if (!yes) {
    refuseTiesIn(db, tieIds, now);
    return { key: line.key, state: "saved" };
  }

  if (line.unplaced) {
    throw new DecisionError("decided", "This could be more than one stay. Say when it started, or that you do not know");
  }
  for (const needKey of line.needs ?? []) {
    if (!bundledKeys?.has(needKey)) {
      throw new DecisionError("decided", "Take this tie together with the ends it needs");
    }
  }

  const holds = sourceHolds(db);
  const rows = tieIds.map((id) => {
    const row = db.prepare("SELECT * FROM suggestions WHERE id = ?").get(id) as SuggestionRow | undefined;
    if (!row) throw new DecisionError("not_found", `No suggestion ${id}`);
    if (row.state !== "waiting") throw new DecisionError("decided", `Suggestion ${id} was already decided`);
    const free = saidFreely(row, holds);
    if (!free || free.change.do !== "tie") throw new DecisionError("decided", `Suggestion ${id} comes from a held source. Let it in first`);
    return { row, tie: free.change };
  });

  // Ensure a near skill/concept/methodology end is on file (and accept any waiting fact suggestions owned by this tie).
  let skillTakeBack: number[] = [];
  if (line.tieNearKind && isNearKind(line.tieNearKind)) {
    const currentFacts = factIdentities(db);
    const nearStates = statesFor(db, holds);
    const nearRow = endOnFile({ kind: line.tieNearKind, name: line.name }, currentFacts, {
      visible: (nodeId) => {
        const st = nearStates({ nodeId }).state;
        return st !== "held" && st !== "denied";
      },
    });
    if (nearRow === "several") throw new DecisionError("decided", `${line.name}: which stay?`);
    const waitingSkillIds = (line.ownedSkillIds ?? []).filter((id) => {
      const r = db.prepare("SELECT state FROM suggestions WHERE id = ?").get(id) as { state: string } | undefined;
      return r?.state === "waiting";
    });
    if (waitingSkillIds.length > 0) {
      const nearId = nearRow === "none" ? null : nearRow.id;
      const res = acceptLineIn(
        db,
        {
          ids: waitingSkillIds,
          fact: nearId,
          ...(nearId === null ? { apart: true } : {}),
          change: { do: "fact", kind: line.tieNearKind, name: line.name },
          edit: nearId === null,
        },
        now,
      );
      skillTakeBack = res.takeBack;
    } else if (nearRow === "none") {
      const res = acceptLineIn(
        db,
        {
          ids: [],
          fact: null,
          apart: true,
          change: { do: "fact", kind: line.tieNearKind, name: line.name },
          edit: true,
        },
        now,
      );
      skillTakeBack = res.takeBack;
    }
  }

  const rawCertFarId = line.farCertId ?? (line.under ? bundleFacts?.get(line.under) : undefined);
  const certFacts = line.chosenStayId === undefined && rawCertFarId !== undefined ? factIdentities(db) : null;
  const certStates = certFacts ? statesFor(db, holds) : null;

  const acceptedTieIds: number[] = [];
  for (const { row, tie } of rows) {
    let farId = line.chosenStayId;
    if (farId === undefined && rawCertFarId !== undefined && tie.to.kind === "certification" && certFacts && certStates) {
      const picked = certFacts.byId.get(rawCertFarId)?.[0]?.row;
      if (picked && !picked.invalidated_at && picked.kind === "certification") {
        const st = certStates({ nodeId: rawCertFarId }).state;
        if (st === "held") throw new DecisionError("decided", `${tie.to.name} comes from a held source. Let it in first`);
        if (st === "denied") throw new DecisionError("decided", `${tie.to.name} was denied`);
        if (certRowMatchesTieEnd(picked, tie.to, { versions: true })) {
          farId = rawCertFarId;
        }
      }
    }
    acceptTie(db, row, tie, now, "owner", { holds, ...(farId !== undefined ? { farId } : {}) });
    acceptedTieIds.push(row.id);
  }
  return { key: line.key, state: "saved", takeBack: [...acceptedTieIds.reverse(), ...skillTakeBack] };
}

/** The date to keep. One the owner did not choose stays as it is on file; for a new fact it has to be clear. */
function chosen(line: Line, end: "from" | "to", said: string | null | undefined): string | null {
  if (said === null) return null;
  if (said !== undefined) {
    const at = careerDate(said);
    if (!at) throw new DecisionError("decided", `Not a date: use 2019, 2019-03 or 2019-03-01`);
    return at;
  }
  if (line.fact) return line.fact[end];
  const dates = countDates(line, end);
  if (dates.length > 1) throw new DecisionError("decided", `The sources give more than one ${end === "from" ? "start" : "end"}. Choose one`);
  return dates[0]?.at ?? null;
}

const yearsApart = (a: Dates, b: Dates): boolean => {
  const af = a.from?.slice(0, 4), at = a.to?.slice(0, 4);
  const bf = b.from?.slice(0, 4), bt = b.to?.slice(0, 4);
  if ((af && at && at < af) || (bf && bt && bt < bf)) return false;
  return (!!at && !!bf && at < bf) || (!!bt && !!af && bt < af);
};

function unwrapGluedRoleForEmployer(raw: string, empGroupKey: string, qCtx: QuestionContext): string {
  if (!empGroupKey) return raw;
  const glued = splitGluedRole(raw);
  return glued && canonicalEmployerScopeKey(glued.employer, qCtx) === empGroupKey ? glued.title : raw;
}

function claimTuplesOfRoleLine(line: Line, empGroupKey: string, qCtx: QuestionContext): TitleClaimTuple[] {
  const unwrap = (raw: string): string => unwrapGluedRoleForEmployer(raw, empGroupKey, qCtx);
  const map = new Map<string, TitleClaimTuple>();
  if (line.fact) {
    const src = line.fact.said[0]?.identity ?? `node:${line.fact.row.id}`;
    addTitleClaimTuple(map, unwrap(line.fact.row.name), src, line.fact.from, line.fact.to);
  }
  for (const item of line.items) {
    for (const s of item.said) addTitleClaimTuple(map, unwrap(s.name), s.identity, s.from, s.to);
  }
  return [...map.values()];
}

/** Chooses the offered title for a merged one-stay line: most distinct sources, else longest, else alphabetical. */
function pickStayTitle(lines: readonly Line[], empGroupKey: string, qCtx: QuestionContext): string {
  const filed = lines.find((l) => l.fact !== null);
  if (filed?.fact) return filed.fact.row.name;
  const byTitle = new Map<string, Set<string>>();
  for (const l of lines) {
    for (const item of l.items) {
      for (const s of item.said) {
        const title = !s.employer ? unwrapGluedRoleForEmployer(s.name, empGroupKey, qCtx) : s.name;
        let set = byTitle.get(title);
        if (!set) { set = new Set(); byTitle.set(title, set); }
        set.add(s.identity);
      }
    }
  }
  if (!byTitle.size) return lines[0]!.name;
  return [...byTitle]
    .sort((a, b) => b[1].size - a[1].size || b[0].length - a[0].length || (a[0] < b[0] ? -1 : 1))[0]![0];
}

/**
 * Merges role lines of one stay on an employer card using `titleRelation` (D84).
 * - Pairwise `"one_name"` -> one line, offering the title most distinct sources name (else longer), keeping all places.
 * - Any pair `"one_or_two"` -> one line asking `one_or_two`, unless the owner already answered `"two"` (then kept split).
 * - Promotions (same source or differing years) and non-touching stays remain separate lines.
 */
function mergeRoleStays(
  db: DatabaseSync,
  lines: readonly Line[],
  empGroupKey: string,
  employer: string,
  qCtx: QuestionContext,
): Line[] {
  const eligibleIdx: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    if (l.kind === "role" && !l.unplaced && (l.from !== null || l.to !== null) && ordered(l)) {
      eligibleIdx.push(i);
    }
  }
  if (eligibleIdx.length < 2) return [...lines];

  const n = eligibleIdx.length;
  const roleLines = eligibleIdx.map((idx) => lines[idx]!);
  const claims = roleLines.map((line) => claimTuplesOfRoleLine(line, empGroupKey, qCtx));
  const titleKeys = roleLines.map((l) => careerNodeKey("role", unwrapGluedRoleForEmployer(l.name, empGroupKey, qCtx)));

  // Fast exit if every eligible role line already shares the exact same title key.
  if (new Set(titleKeys).size < 2) return [...lines];

  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (x: number): number => (parent[x] === x ? x : (parent[x] = find(parent[x]!)));
  const unite = (a: number, b: number): void => {
    const ra = find(a), rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  for (let i = 0; i < n; i++) {
    const a = roleLines[i]!;
    for (let j = i + 1; j < n; j++) {
      const b = roleLines[j]!;
      if (titleKeys[i] === titleKeys[j]) continue;
      if (a.fact && b.fact && a.fact.row.id !== b.fact.row.id) continue;
      if (yearsApart(a, b)) continue;
      let promotion = false;
      for (const ca of claims[i]!) {
        for (const cb of claims[j]!) {
          if (pairHasTitleRelation(ca, cb, "promotion")) {
            promotion = true;
            break;
          }
        }
        if (promotion) break;
      }
      if (!promotion) unite(i, j);
    }
  }

  const components = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const r = find(i);
    const list = components.get(r);
    if (list) list.push(i);
    else components.set(r, [i]);
  }

  const consumed = new Set<number>();
  const mergedLines: Line[] = [];

  for (const comp of components.values()) {
    if (comp.length < 2) continue;
    const compLines = comp.map((k) => roleLines[k]!);
    const compTupleMap = new Map<string, TitleClaimTuple>();
    for (const k of comp) {
      for (const t of claims[k]!) {
        for (const s of t.sources) addTitleClaimTuple(compTupleMap, t.title, s, t.from, t.to);
      }
    }
    const compTuples = [...compTupleMap.values()];

    let hasOneOrTwo = false;
    for (let a = 0; a < compTuples.length && !hasOneOrTwo; a++) {
      for (let b = a + 1; b < compTuples.length; b++) {
        if (pairHasTitleRelation(compTuples[a]!, compTuples[b]!, "one_or_two")) {
          hasOneOrTwo = true;
          break;
        }
      }
    }

    if (hasOneOrTwo) {
      const allTitleKeys = [...new Set(compTuples.map((c) => careerNodeKey("role", c.title)))];
      const allFromYears = [...new Set(compTuples.map((c) => c.from?.slice(0, 4)).filter((y): y is string => !!y))];
      const allToYears = [...new Set(compTuples.map((c) => c.to?.slice(0, 4)).filter((y): y is string => !!y))];
      const print = oneOrTwoPrint(empGroupKey, allTitleKeys, allFromYears, allToYears);
      const facts = compLines.flatMap((l) => l.fact?.row.id ?? []), ids = compLines.flatMap((l) => l.items.map((item) => item.id));
      const ans = stillSaid(db, qCtx, "one_or_two", { print, facts, ids, names: allTitleKeys, keyOf: (name) => careerNodeKey("role", unwrapGluedRoleForEmployer(name, empGroupKey, qCtx)), from: allFromYears, to: allToYears });
      if (ans?.answer === "two") {
        // Owner already said these are two jobs: leave them as separate lines.
        continue;
      }
    }

    for (const k of comp) consumed.add(eligibleIdx[k]!);

    const itemMap = new Map<number, Item>();
    for (const l of compLines) for (const item of l.items) itemMap.set(item.id, item);
    const mergedItems = [...itemMap.values()].sort((a, b) => a.id - b.id);
    const fact = compLines.find((l) => l.fact !== null)?.fact ?? null;

    const deniedMap = new Map<string, Words>();
    for (const l of compLines) for (const d of l.denied) deniedMap.set(`${d.link}|${d.passage}`, d);
    const mergedDenied = [...deniedMap.values()];

    const froms = compLines.map((l) => l.from).filter((d): d is string => d !== null).sort((a, b) => (firstDay(a) < firstDay(b) ? -1 : 1));
    const tos = compLines.map((l) => l.to).filter((d): d is string => d !== null).sort((a, b) => (lastDay(a) < lastDay(b) ? -1 : 1));
    const name = pickStayTitle(compLines, empGroupKey, qCtx);
    const said = [...mergedItems.flatMap((item) => item.said), ...(fact?.said ?? [])];
    const sources = new Set(said.map((one) => one.identity));

    const key = createHash("sha256")
      .update(
        JSON.stringify([
          "role",
          false,
          sources.size,
          mergedItems.map((item) => [item.id, item.print, item.said.map((one) => one.source)]),
          fact && [fact.row.id, fact.row.name, fact.from, fact.to, fact.confirmed, fact.said.map((one) => one.link)],
          mergedDenied.map((one) => [one.link, one.passage]),
        ]),
      )
      .digest("hex")
      .slice(0, 32);

    mergedLines.push({
      key,
      kind: "role",
      name,
      fact,
      items: mergedItems,
      unplaced: false,
      from: froms[0] ?? null,
      to: tos.at(-1) ?? null,
      sources,
      denied: mergedDenied,
      employer,
    });
  }

  if (!mergedLines.length) return [...lines];
  const out: Line[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!consumed.has(i)) out.push(lines[i]!);
  }
  out.push(...mergedLines);
  return out;
}

/** Applies any answered card questions (dates, version) and attaches the open question print to a line without mutating cached slots. */
function finalizeLineWithQuestions(db: DatabaseSync, line: Line, empGroupKey: string, qCtx: QuestionContext): Line {
  let next: Line = { ...line };
  let appliedAnswer: string | null = null;

  if (next.kind !== "tie") {
    const allFrom: string[] = [];
    const allTo: string[] = [];
    const titleKeys = new Set<string>();
    const lineKind = next.kind;
    const titleKeyFor = (raw: string): string =>
      lineKind === "certification"
        ? certificateNameKey(raw)
        : careerNodeKey(lineKind, lineKind === "role" ? unwrapGluedRoleForEmployer(raw, empGroupKey, qCtx) : raw);
    if (next.fact) {
      if (next.fact.from) allFrom.push(next.fact.from);
      if (next.fact.to) allTo.push(next.fact.to);
      titleKeys.add(titleKeyFor(next.fact.row.name));
    }
    for (const item of next.items) {
      for (const s of item.said) {
        if (s.from) allFrom.push(s.from);
        if (s.to) allTo.push(s.to);
        titleKeys.add(titleKeyFor(s.name));
      }
    }
    if (!titleKeys.size) {
      titleKeys.add(titleKeyFor(next.name));
    }

    const joinedDates = next.fact ? joinedDateAlternatives(db, next.fact.row.id, qCtx) : [];
    const openDates = next.fact ? openDateAlternatives(db, next.fact.row.id, next.fact, qCtx) : [];
    for (const alt of [...joinedDates, ...openDates]) {
      if (alt.from) allFrom.push(alt.from);
      if (alt.to) allTo.push(alt.to);
    }
    const fromDisagrees = datesDisagree(allFrom), toDisagrees = datesDisagree(allTo);
    const scopeKey = next.fact ? `node:${next.fact.row.id}` : JSON.stringify([next.kind, empGroupKey, [...titleKeys].sort()]);
    const givers = [...(next.fact ? [next.fact] : []), ...next.items.flatMap((item) => item.said), ...joinedDates, ...openDates];
    const { words } = datesSaid(db, qCtx, { scope: scopeKey, fact: next.fact?.row.id ?? null, ids: next.items.map((item) => item.id), from: allFrom, to: allTo, givers });
    const countFor = (end: End, target: string | null): DateCount[] => {
      if (!target) return [];
      const yr = target.slice(0, 4);
      const sources = new Set<string>();
      for (const one of [...next.items.flatMap((it) => it.said), ...(next.fact?.said ?? [])]) {
        if (one[end]?.slice(0, 4) === yr) sources.add(one.identity);
      }
      return [{ at: target, sources: Math.max(sources.size, 1) }];
    };
    const applied = new Set<string>();
    for (const end of ["from", "to"] as const) {
      const said = words[end];
      if (!said || said.legacy) continue;
      if (!next.fact) {
        if (!said.holds) next.word = { ends: next.word?.ends ?? {}, cannot: true };
        if (said.at !== null || said.present || said.unknown) next.word = { cannot: next.word?.cannot ?? false, ends: { ...next.word?.ends, [end]: { at: said.at, open: said.unknown === true } } };
      } else if (!said.holds) next.word = { ends: {}, cannot: true };
      if (!said.holds) continue;
      const differs = end === "from" ? fromDisagrees : toDisagrees;
      // What they typed or do not know also stands where the papers that are left agree.
      if (!differs && ((!said.typed && !said.unknown) || (end === "from" ? allFrom : allTo).every((date) => date === said.at))) continue;
      next.resolvedDates = { ...next.resolvedDates, [end]: countFor(end, said.at) };
      next[end] = said.at;
      applied.add(said.answer);
    }
    if (applied.size) appliedAnswer = `dates:${[...applied].join(",")}`;
    // An answer kept before the cards showed years names one paper, and holds for just the years they saw.
    const old = words.from?.legacy ? words.from : words.to?.legacy ? words.to : undefined;
    if (old && !old.holds && !next.fact) next.word = { ends: {}, cannot: true };
    if (old?.holds) {
      const ans = { answer: old.answer };
      appliedAnswer = `dates:${ans.answer}`;
      let chosenFrom: string | null = null;
      let chosenTo: string | null = null;
      if (ans.answer.startsWith("s")) {
        const id = Number(ans.answer.slice(1));
        const item = next.items.find((it) => it.id === id);
        if (item) {
          chosenFrom = item.from;
          chosenTo = item.to;
        } else {
          const pre = qCtx.liveById.get(id);
          const free = pre?.said ?? (() => {
            const row = db.prepare("SELECT * FROM suggestions WHERE id = ?").get(id) as SuggestionRow | undefined;
            return row ? saidFreely(row, qCtx.holds) : null;
          })();
          if (free?.change.do === "fact") {
            const norm = normalizedDates(free.change);
            if (norm.do === "fact") {
              chosenFrom = norm.from ?? null;
              chosenTo = norm.to ?? null;
            }
          }
        }
      } else if (next.fact && ans.answer === `node:${next.fact.row.id}`) {
        chosenFrom = next.fact.from;
        chosenTo = next.fact.to;
      } else {
        const joinedAlt = joinedDates.find((alt) => ans.answer === `node:${alt.dropId}`);
        if (joinedAlt) {
          chosenFrom = joinedAlt.from;
          chosenTo = joinedAlt.to;
        }
      }
      next.resolvedDates = {
        ...(fromDisagrees ? { from: countFor("from", chosenFrom) } : {}),
        ...(toDisagrees ? { to: countFor("to", chosenTo) } : {}),
      };
      if (fromDisagrees) next.from = chosenFrom;
      if (toDisagrees) next.to = chosenTo;
      if (!next.fact) next.word = { cannot: !chosenFrom && !chosenTo, ends: { ...(fromDisagrees ? { from: { at: chosenFrom, open: !chosenFrom } } : {}), ...(toDisagrees ? { to: { at: chosenTo, open: !chosenTo } } : {}) } };
    }

    // Apply answered version on waiting certificate lines.
    if (next.kind === "certification" && !next.fact) {
      const ids = next.items.map((item) => item.id), issuerKey = certificateNameKey(next.cert?.issuer ?? "");
      const ans = titleKeys.size >= 2 ? stillSaid(db, qCtx, "version", { print: versionPrint(JSON.stringify(["certification", issuerKey]), [...titleKeys]), facts: [], ids, names: titleKeys, keyOf: certificateNameKey }) : pickedOn(qCtx, "version", ids);
      const item = ans?.answer?.startsWith("s") ? next.items.find((it) => it.id === Number(ans.answer!.slice(1))) : undefined;
      if (item && titleKeys.size >= 2) {
        next.name = item.name;
        if (next.cert) next.cert = { ...next.cert, name: item.name };
        appliedAnswer = `version:${ans!.answer}`;
      }
      // Their version is held, or they do not know: what is left does not stand in for it.
      if (ans && !item) next.word = { ends: next.word?.ends ?? {}, cannot: true };
    }
  }

  const unsure = new Set<QuestionKind>();
  const openQs = conflictsOf(db, shown(qCtx.nameOf, next), qCtx, unsure);
  if (unsure.size) next.word = { ends: next.word?.ends ?? {}, cannot: true };
  if (openQs.length) {
    next.question = openQs[0]!.question;
  }

  if (next.question || appliedAnswer) {
    next.key = createHash("sha256")
      .update(JSON.stringify([next.key, next.question ?? null, appliedAnswer]))
      .digest("hex")
      .slice(0, 32);
  }
  if (openQs.length) {
    // The same objects: what each rests on is kept by them (`asksWithHeld`).
    next.questions = openQs.map((q) => Object.assign(q, { print: next.key }));
  }
  return next;
}

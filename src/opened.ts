// `opened`: the tree under a job (story rt-78, PANT-4873), and the same page from the other end: a technology, a
// project, a client, a certificate and every other kind (story rt-81, PANT-4876).
// Reads everything in one go with one statesFor, one edgesShown, and one source-family map.
// Never writes to the database, never invents screen prose, and never leaks held pieces.
import type { DatabaseSync } from "node:sqlite";

import { withAnswer } from "./came-with.ts";
import { answeredBetween, asksWithHeld, openBetween, type Question } from "./card-questions.ts";
import { type FactsShown, factsShown } from "./fact-shown.ts";
import { conflictsForEmployerFacts, type Place } from "./career-cards.ts";
import { talksNaming } from "./connections.ts";
import { NO_PAPER, OWN_TYPING, sourceKeyOf } from "./distinct-sources.ts";
import { evidenceHolds, evidenceSetAside } from "./evidence-held.ts";
import { readWrittenDate } from "./graph/dates.ts";
import { versionQuestions } from "./certificate-row.ts";
import { certificatesShown } from "./certificate-shown.ts";
import { careerNodeKey, getCareerNode, type CareerEdgeRelation, type CareerNodeKind } from "./graph/index.ts";
import { datesOfRow, severalEmployers } from "./graph/store.ts";
import { listFacts, mergeUseSpans, sourceNames, yearsOfRoles, type FactRow } from "./owner.ts";
import { heldDrops } from "./join-held.ts";
import { RELATIONS, type Presence, type Relation } from "./presence.ts";
import { roleWorkIn, TECH_KINDS, TECH_RELATIONS, type WorkTie } from "./role-work.ts";
import { sourceHolds } from "./recording-hold.ts";
import { allSpans } from "./spans.ts";
import { summaryShown } from "./summary-shown.ts";
import { edgesShown, factHidden, statesFor, type PieceState, type Stated } from "./state.ts";
import { firstDay } from "./suggestion-identity.ts";
import { waitingTiesByFarEnd, type WaitingTieSource, type WaitingTieTarget } from "./ties.ts";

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
  ownWord?: true;
  conflict?: Question;
  /** Of a project: the first line of its summary, where that may be shown. */
  summary?: string;
  /** An employer the owner was at more than once, where nothing on file says in which stay: no stay of its own. */
  noStay?: true;
  under?: OpenedGroup[];
  /** The employers it belongs to, by name: where a role's piece is tied to more than one, and where the page is not that employer's. */
  ats?: string[];
  /** Another line in the same list has this name, or the list holds several kinds: the kind tells them apart. */
  sameName?: CareerNodeKind;
}

export type GroupKind = "roles" | "projects" | "technologies" | "clients" | "certificates" | "results" | "employers" | "talks" | "others";

export interface OpenedGroup {
  kind: GroupKind;
  /** On a role's page: these are tied to this employer and to no role, so the page says so. */
  at?: string;
  /** That employer's id: two employers of one name are two. */
  atId?: number;
  lines: OpenedLine[];
}

export interface Opened {
  fact: {
    id: number;
    link: string;
    kind: CareerNodeKind;
    name: string;
    from: string | null;
    to: string | null;
    state: PieceState;
    takenIn: boolean;
    conflict?: Question;
    /** What was built, in the words on file. Absent: nothing is on file, or `summaryHeld` says that it is not shown. */
    summary?: string;
    summaryHeld?: true;
  };
  groups: OpenedGroup[];
  /** `against`: it says no to what its number stands at. Not told on a job's page. */
  numbered: Array<Place & { n: number; also: Place[]; against?: true }>;
  held: number;
  head: OpenedHead;
  /** The fact was withdrawn: its name and where it was written are all there is to open. */
  withdrawn?: true;
}

/** What the page's head may say of the opened thing itself: its own row of the list, and what is tied to it at all. */
export interface OpenedHead {
  /** Distinct sources that name this thing: the number its row shows. */
  sources: number;
  /** For each thing the page can speak of: shown, held, or nothing on file (src/presence.ts). */
  presence: Presence;
  /** Its own sources that are held; of a certificate only whether any is (1 or 0). */
  heldSources: number;
  /** Its sources differ: the owner answered between them, or one of its dates is open for it. Nobody says that they agree. */
  differed?: true;
  /** It stands as it does with an answer of the owner's. */
  withAnswer?: true;
  /** Only of a certificate: what its row says of it (src/certificate-row.ts). */
  certificate?: {
    version: string | null;
    issuer: string | null;
    credentialId: string | null;
    paper: Place | null;
    seen: NonNullable<FactRow["certificateSeen"]>;
    which?: NonNullable<FactRow["whichVersion"]>;
  };
  /** A technology's years of use. */
  useSpans?: NonNullable<FactRow["useSpans"]>;
  useDatesHeld?: NonNullable<FactRow["useDatesHeld"]>;
  usedAt?: NonNullable<FactRow["usedAt"]>;
  clientOf?: NonNullable<FactRow["clientOf"]>;
}

interface NodeRow {
  id: number;
  kind: CareerNodeKind;
  name: string;
  summary: string | null;
  attributes: string;
  valid_from: string | null;
  valid_to: string | null;
  invalidated_at: string | null;
}

interface EdgeRow {
  id: number;
  from_id: number;
  to_id: number;
  relation: CareerEdgeRelation;
}

interface EvidenceRow {
  id: number;
  target: string;
  source: string;
  source_kind: string;
  passage: string;
  stance: string | null;
}

interface LineCandidate {
  /** Fact node id on file, or null for a waiting-tie-only line. */
  nodeId: number | null;
  kind: CareerNodeKind;
  name: string;
  link: string;
  suggestionId?: number;
  state: PieceState;
  takenIn: boolean;
  from: string | null;
  to: string | null;
  edgeIds: number[];
  includeNodeEvidence: boolean;
  waitingSources: WaitingTieSource[];
  underCandidates?: Map<GroupKind, Map<string, LineCandidate>>;
  ats?: string[];
  /** In a list of several kinds: the line says its own. */
  saysKind?: true;
  noStay?: true;
  /** A stay that is only known from what stands under it: `from`, `to` and the state are worked out from there. */
  derived?: true;
}

const CERT_RELATIONS = new Set<CareerEdgeRelation>(["evidenced_by", "learned_in", "part_of"]);
const RESULT_RELATIONS = new Set<CareerEdgeRelation>(["achieved", "evidenced_by", "part_of"]);

const EMPLOYER_GROUP_ORDER: readonly GroupKind[] = ["roles", "projects", "technologies", "clients", "certificates", "results"];
const ROLE_GROUP_ORDER: readonly GroupKind[] = ["employers", "projects", "technologies", "clients", "certificates", "results"];
const UNDER_ORDER: readonly GroupKind[] = ["roles", "projects", "technologies", "clients", "results"];
/** Where a technology was used: one list on its page, oldest first, whatever the places are. */
const PLACES: readonly GroupKind[] = ["employers", "roles", "projects", "clients"];
const TECH_GROUP_ORDER: readonly GroupKind[] = [...PLACES, "results", "certificates", "technologies", "others", "talks"];
const PROJECT_GROUP_ORDER: readonly GroupKind[] = ["employers", "roles", "clients", "technologies", "results", "certificates", "projects", "others"];
const CLIENT_GROUP_ORDER: readonly GroupKind[] = ["employers", "roles", "projects", "technologies", "clients", "results", "certificates", "others"];
const OTHER_GROUP_ORDER: readonly GroupKind[] = ["employers", "roles", "projects", "clients", "technologies", "results", "certificates", "others"];
const WORK_KINDS: ReadonlySet<CareerNodeKind> = new Set<CareerNodeKind>(["employer", "role", "project", "client"]);

const GROUP_OF: Partial<Record<CareerNodeKind, GroupKind>> = { employer: "employers", role: "roles", project: "projects", client: "clients", certification: "certificates", outcome: "results" };
/** A page lists the newest talks; the window says that there may be more. */
const TALKS_AT_MOST = 50;
/** Under which heading a piece stands on the page of a thing that is no job: by its own kind. */
const groupOf = (kind: CareerNodeKind): GroupKind => (TECH_KINDS.has(kind) ? "technologies" : GROUP_OF[kind] ?? "others");

const STATE_RANK: Record<PieceState, number> = {
  yes: 0,
  gigradar: 1,
  taken_in: 2,
  waits: 3,
  denied: 4,
  held: 5,
};

function mergeStated(a: Stated, b: Stated): Stated {
  const best = STATE_RANK[a.state] <= STATE_RANK[b.state] ? a : b;
  const takenIn = best.state === "yes" ? false : a.takenIn || b.takenIn;
  return { state: best.state, takenIn };
}

function parseAliases(attributes: string): string[] {
  if (!attributes.includes("aliases")) return [];
  try {
    const parsed = JSON.parse(attributes) as { aliases?: unknown };
    return Array.isArray(parsed.aliases) ? parsed.aliases.filter((a): a is string => typeof a === "string" && a.trim().length > 0) : [];
  } catch {
    return [];
  }
}

function stripFragment(source: string): string {
  const cut = source.indexOf("#");
  return (cut < 0 ? source : source.slice(0, cut)).trim();
}

function bestWaitingLink(sources: readonly WaitingTieSource[], suggestionId: number): string {
  let best = `sosia:suggestion/${suggestionId}`;
  let bestRank = 0;
  for (const s of sources) {
    let rank = 1;
    if (/^sosia:document\/\d+#/.test(s.link)) rank = 4;
    else if (/^sosia:document\/\d+$/.test(s.link)) rank = 3;
    else if (/^(?:sosia:|https?:)/.test(s.link)) rank = 2;
    if (rank > bestRank) {
      bestRank = rank;
      best = s.link;
    }
  }
  return best;
}

const ISO_DATE_RE = /^\d{4}(?:-\d{2}(?:-\d{2})?)?$/;

function sortDateKey(raw: string | null): string | null {
  if (raw === null) return null;
  if (ISO_DATE_RE.test(raw)) return firstDay(raw);
  const parsed = readWrittenDate(raw);
  if (parsed && "at" in parsed) return firstDay(parsed.at);
  return null;
}

function endSortDateKey(raw: string | null): string | null {
  if (raw === null || raw === "going") return null;
  const iso = ISO_DATE_RE.test(raw) ? raw : (() => {
    const parsed = readWrittenDate(raw);
    return parsed && "at" in parsed ? parsed.at : null;
  })();
  if (!iso) return null;
  if (iso.length === 4) return `${iso}-12-31`;
  if (iso.length === 7) return `${iso}-31`;
  return iso;
}

function compareCandidates(a: LineCandidate, b: LineCandidate): number {
  const fa = sortDateKey(a.from);
  const fb = sortDateKey(b.from);
  if (fa !== null && fb !== null) {
    if (fa !== fb) return fa < fb ? -1 : 1;
    if (a.from !== b.from) return (a.from ?? "") < (b.from ?? "") ? -1 : 1;
  } else if (fa !== null) {
    return -1;
  } else if (fb !== null) {
    return 1;
  }
  const byName = a.name.localeCompare(b.name, "en");
  if (byName !== 0) return byName;
  return a.link < b.link ? -1 : a.link > b.link ? 1 : 0;
}

/** Rows with only the dates that may be shown; a summary goes through summaryShown(), which also tells that it is held. */
function loadNodes(db: DatabaseSync, ids: Iterable<number>, cache: Map<number, NodeRow | null>, told: FactsShown): void {
  const missing: number[] = [];
  for (const id of ids) {
    if (!cache.has(id)) missing.push(id);
  }
  if (!missing.length) return;
  for (const id of missing) cache.set(id, null);
  const rows = db
    .prepare("SELECT id, kind, name, summary, attributes, valid_from, valid_to, invalidated_at FROM career_nodes WHERE id IN (SELECT value FROM json_each(?))")
    .all(JSON.stringify(missing)) as unknown as NodeRow[];
  for (const row of rows) {
    cache.set(Number(row.id), { ...told.dates(row), id: Number(row.id) });
  }
}

function loadEdgesTouching(db: DatabaseSync, nodeIds: readonly number[]): EdgeRow[] {
  if (!nodeIds.length) return [];
  const jsonIds = JSON.stringify(nodeIds);
  const rows = db
    .prepare(
      `SELECT id, from_id, to_id, relation
       FROM career_edges
       WHERE invalidated_at IS NULL
         AND (from_id IN (SELECT value FROM json_each(?))
           OR to_id IN (SELECT value FROM json_each(?)))
       ORDER BY id`,
    )
    .all(jsonIds, jsonIds) as unknown as EdgeRow[];
  const deduped: EdgeRow[] = [];
  const seen = new Set<number>();
  for (const row of rows) {
    const id = Number(row.id);
    if (seen.has(id)) continue;
    seen.add(id);
    deduped.push({ id, from_id: Number(row.from_id), to_id: Number(row.to_id), relation: row.relation });
  }
  return deduped;
}

/** A withdrawn fact as Record lists it: what it was called and where it was written. Null for one that is not withdrawn, or not to be shown. */
export function openedWithdrawn(db: DatabaseSync, id: number): Opened | null {
  const nodes = new Map<number, NodeRow | null>(), holds = sourceHolds(db);
  loadNodes(db, [id], nodes, factsShown(db));
  const node = nodes.get(id);
  if (!node || node.invalidated_at === null || factHidden(statesFor(db, holds), id) || heldDrops(db, holds).has(id)) return null;
  const evHolds = evidenceHolds(db, holds), nameOf = sourceNames(db), keyOf = sourceKeyOf(db), seen = new Set<string>();
  const rows = db.prepare("SELECT id, target, source, source_kind, passage, stance FROM career_evidence WHERE target = 'node:' || ? ORDER BY id").all(String(id)) as unknown as EvidenceRow[];
  const numbered: Opened["numbered"] = [];
  for (const row of rows) {
    if (NO_PAPER.test(row.source) || evHolds({ id: Number(row.id), source: row.source }) !== null) continue;
    const against = row.stance === "denies", key = `${against ? "no " : ""}${keyOf(row.source, row.source_kind)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    numbered.push({ n: numbered.length + 1, link: evidenceLink(row), name: nameOf(row.source), passage: row.passage, also: [], ...(against ? { against: true as const } : {}) });
  }
  return {
    fact: { id, link: `sosia:fact/${id}`, kind: node.kind as CareerNodeKind, name: node.name, from: null, to: null, state: "denied", takenIn: false },
    groups: [],
    numbered,
    held: 0,
    head: { sources: numbered.length, presence: Object.fromEntries(RELATIONS.map((relation) => [relation, "there"])) as Presence, heldSources: 0 },
    withdrawn: true,
  };
}

/** Where a passage is opened: its own place, or the piece of evidence where the source has no address of its own. */
const evidenceLink = (ev: { id: number; source: string }): string => (ev.source.startsWith("sosia:") || /^https?:\/\//i.test(ev.source) ? ev.source : `sosia:evidence/${ev.id}`);

/**
 * Opens one fact as its tree of roles, projects, technologies, clients, certificates and results.
 * Returns `null` for an unknown, withdrawn or held fact id. Reads only.
 */
export function opened(db: DatabaseSync, id: number): Opened | null {
  if (!Number.isSafeInteger(id) || id <= 0) return null;

  const nodeCache = new Map<number, NodeRow | null>(), shown = factsShown(db);
  loadNodes(db, [id], nodeCache, shown);
  const root = nodeCache.get(id);
  if (!root || root.invalidated_at !== null) return null;

  // Single-pass shared read context for the entire page.
  const holds = sourceHolds(db);
  const states = statesFor(db, holds);
  const shows = edgesShown(db, "owner", undefined, states);
  const rootStated = states({ nodeId: id });
  if (factHidden(states, id)) return null;

  const sourceKey = sourceKeyOf(db);
  const nameOf = sourceNames(db);
  const evHolds = evidenceHolds(db, holds);
  const aside = evidenceSetAside(db);
  const several = severalEmployers(db);

  const datesCache = new Map<number, { from: string | null; to: string | null }>();
  const datesOfNode = (node: NodeRow): { from: string | null; to: string | null } => {
    let found = datesCache.get(node.id);
    if (!found) {
      const d = datesOfRow(node, several);
      found = { from: d.from, to: d.end === "ongoing" ? "going" : d.to };
      datesCache.set(node.id, found);
    }
    return found;
  };

  /** The first line of a project's summary, for a list. */
  const firstLine = (nodeId: number | null): { summary?: string } => {
    const node = nodeId === null ? null : nodeCache.get(nodeId);
    const said = node?.kind === "project" ? summaryShown(db, node, { evHolds, aside }) : null;
    return said && said !== "held" ? { summary: said.words.split(/\r?\n/)[0]!.trim() } : {};
  };

  const rootDates = datesOfNode(root);
  const rootSummary = summaryShown(db, root, { evHolds, aside });
  const factBase: Opened["fact"] = {
    id: root.id,
    link: `sosia:fact/${root.id}`,
    kind: root.kind,
    name: root.name,
    from: rootDates.from,
    to: rootDates.to,
    state: rootStated.state,
    takenIn: rootStated.takenIn,
    ...(rootSummary === "held" ? { summaryHeld: true as const } : rootSummary ? { summary: rootSummary.words } : {}),
  };

  /** A job or a role: the page looks down from it. Every other kind looks to what it is tied to. */
  const isJob = root.kind === "employer" || root.kind === "role";

  // Source numbering helper (1-indexed in first-use order; close versions in `also`).
  interface NumberedEntry {
    n: number;
    link: string;
    name: string | null;
    passage: string;
    also: Place[];
    seenBases: Set<string>;
    against?: true;
  }
  const numberedEntries: NumberedEntry[] = [];
  const familyToEntry = new Map<string, NumberedEntry>();
  const registerSource = (rawSource: string, sourceKind: string | undefined, passage: string, link: string, against = false): number => {
    // A paper that says yes to one thing and no to another is two numbers: a cross is never beside its yes.
    const family = `${against ? "no " : ""}${sourceKey(rawSource, sourceKind)}`;
    const base = stripFragment(rawSource);
    let entry = familyToEntry.get(family);
    if (!entry) {
      entry = {
        n: numberedEntries.length + 1,
        link,
        name: nameOf(rawSource),
        passage,
        also: [],
        seenBases: new Set([base]),
        ...(against ? { against } : {}),
      };
      familyToEntry.set(family, entry);
      numberedEntries.push(entry);
    } else if (!entry.seenBases.has(base)) {
      entry.seenBases.add(base);
      entry.also.push({ link, name: nameOf(rawSource), passage });
    }
    return entry.n;
  };

  const toNumbered = (): Opened["numbered"] =>
    numberedEntries.map(({ n, link, name, passage, also, against }) => ({ n, link, name, passage, also, ...(against ? { against } : {}) }));

  /** What the owner said themselves, and what a held paper says, by its target. */
  const ownSaid = new Set<string>(), heldSaid = new Set<string>();

  const loadFreeEvidence = (targets: readonly string[]): Map<string, EvidenceRow[]> => {
    const byTarget = new Map<string, EvidenceRow[]>();
    if (!targets.length) return byTarget;
    const rows = db
      .prepare("SELECT id, target, source, source_kind, passage, stance FROM career_evidence WHERE target IN (SELECT value FROM json_each(?)) ORDER BY id")
      .all(JSON.stringify(targets)) as unknown as EvidenceRow[];
    for (const row of rows) {
      const evId = Number(row.id);
      // What the owner said is no paper to list: the page says that it is their own word.
      if (OWN_TYPING.test(row.source)) {
        if (row.stance !== "denies" && !aside.has(evId)) ownSaid.add(row.target);
      } else if (!NO_PAPER.test(row.source) && evHolds({ id: evId, source: row.source }) !== null) heldSaid.add(row.target);
      if (aside.has(evId) || (isJob && row.stance === "denies") || NO_PAPER.test(row.source) || evHolds({ id: evId, source: row.source }) !== null) {
        continue;
      }
      const list = byTarget.get(row.target);
      if (list) list.push({ ...row, id: evId });
      else byTarget.set(row.target, [{ ...row, id: evId }]);
    }
    return byTarget;
  };

  /** The numbers of what is written about one fact or tie; the sources that say no come last. */
  const numbersOf = (rows: readonly EvidenceRow[] = []): number[] =>
    [false, true].flatMap((against) => rows.filter((ev) => (ev.stance === "denies") === against).map((ev) => registerSource(ev.source, ev.source_kind, ev.passage, evLinkOf(ev), against)));

  const evLinkOf = evidenceLink;

  /** The fact's own row, and for an employer or a role what the page itself lists and what it keeps back. */
  const headOfRoot = (groups: readonly OpenedGroup[] = [], heldLines: readonly CareerNodeKind[] = []): OpenedHead => {
    const row = listFacts(db, { one: root.id }).items[0];
    const presence = row?.presence ?? (Object.fromEntries(RELATIONS.map((r) => [r, "not_shown"])) as Presence);
    const listed = (relation: Relation, ...kinds: GroupKind[]) => {
      if (groups.some((g) => g.lines.some((l) => kinds.includes(g.kind) || l.under?.some((u) => kinds.includes(u.kind))))) presence[relation] = "there";
    };
    listed("employer", "employers");
    listed("project", "projects");
    listed("client", "clients");
    listed("technology", "technologies");
    listed("used", "employers", "projects");
    listed("under", ...ROLE_GROUP_ORDER, ...EMPLOYER_GROUP_ORDER);
    for (const kind of heldLines) {
      const relation: Relation | null = kind === "project" ? "project" : kind === "client" ? "client" : TECH_KINDS.has(kind) ? "technology" : null;
      for (const one of relation ? ([relation, "under"] as const) : (["under"] as const)) if (presence[one] === "none") presence[one] = "not_shown";
    }
    return {
      sources: row?.sources ?? 0,
      presence,
      heldSources: row?.held ?? 0,
      ...(answeredBetween(db, root.id) || openBetween(db, root.id) ? { differed: true as const } : {}),
      ...(withAnswer(db, [root.id]).size ? { withAnswer: true as const } : {}),
      ...(row?.certificateSeen
        ? {
            certificate: {
              version: row.version ?? null,
              issuer: row.issuer ?? null,
              credentialId: row.certificate?.credentialId ?? null,
              paper: row.paper ?? null,
              seen: row.certificateSeen,
              ...(row.whichVersion ? { which: row.whichVersion } : {}),
            },
          }
        : {}),
      ...(row?.useSpans ? { useSpans: row.useSpans } : {}),
      ...(row?.useDatesHeld ? { useDatesHeld: row.useDatesHeld } : {}),
      ...(row?.usedAt ? { usedAt: row.usedAt } : {}),
      ...(row?.clientOf ? { clientOf: row.clientOf } : {}),
    };
  };

  // ---- Graph traversal (every edge gated by `shows(edge.id)`) ----
  const visiblePairs = new Set<string>();
  const deniedPairs = new Set<string>();
  const heldPairCandidates = new Map<string, string>();
  const pairKey = (parentId: number, childId: number): string => `${parentId}|${childId}`;

  const addCandidate = (
    bucket: Map<GroupKind, Map<string, LineCandidate>>,
    groupKind: GroupKind,
    node: NodeRow,
    edgeId: number,
    edgeStated: Stated,
    includeNodeEvidence: boolean,
  ): LineCandidate => {
    let map = bucket.get(groupKind);
    if (!map) {
      map = new Map();
      bucket.set(groupKind, map);
    }
    const key = `node:${node.id}`;
    const existing = map.get(key);
    if (existing) {
      const merged = mergeStated({ state: existing.state, takenIn: existing.takenIn }, edgeStated);
      existing.state = merged.state;
      existing.takenIn = merged.takenIn;
      if (!existing.edgeIds.includes(edgeId)) existing.edgeIds.push(edgeId);
      return existing;
    }
    const d = datesOfNode(node);
    const created: LineCandidate = {
      nodeId: node.id,
      kind: node.kind,
      name: node.name,
      link: `sosia:fact/${node.id}`,
      state: edgeStated.state,
      takenIn: edgeStated.takenIn,
      from: d.from,
      to: d.to,
      edgeIds: [edgeId],
      includeNodeEvidence,
      waitingSources: [],
    };
    map.set(key, created);
    return created;
  };

  /** Evaluates an edge anchored at `parentId` whose far end is `otherId`. Returns the live, visible node + edge state, or null. */
  const inspectEdge = (
    parentId: number,
    edge: EdgeRow,
    expectedMatch: (other: NodeRow) => boolean,
  ): { other: NodeRow; stated: Stated } | null => {
    const otherId = edge.from_id === parentId ? edge.to_id : edge.from_id;
    const other = nodeCache.get(otherId);
    if (!other || other.invalidated_at !== null) return null;
    if (!expectedMatch(other)) return null;

    const edgeStated = states({ edgeId: edge.id });
    const otherStated = states({ nodeId: other.id });
    const pk = pairKey(parentId, other.id);
    const targetOtherKey = `${parentId}|${other.kind}|${careerNodeKey(other.kind, other.name)}`;

    if (!shows(edge.id)) {
      // A no comes first. Else: not shown because the tie is held, or the far end is hidden, and either way on file.
      if (edgeStated.state === "denied") {
        deniedPairs.add(pk);
      } else if ((edgeStated.state === "held" || factHidden(states, other.id)) && otherStated.state !== "denied") {
        heldPairCandidates.set(pk, targetOtherKey);
      }
      return null;
    }
    if (otherStated.state === "denied") return null;

    visiblePairs.add(pk);
    return { other, stated: edgeStated };
  };

  const standing = (nodeId: number): boolean => {
    const node = nodeCache.get(nodeId);
    if (!node || node.invalidated_at !== null) return false;
    return !factHidden(states, nodeId) && states({ nodeId }).state !== "denied";
  };

  const topGroups = new Map<GroupKind, Map<string, LineCandidate>>();
  const visibleRoles: NodeRow[] = [];
  const visibleProjects: NodeRow[] = [];
  const visibleEmployers: NodeRow[] = [];
  const projectCandidates = new Map<number, LineCandidate>();
  const employerOnly: Array<{ at: string; atId: number; bucket: Map<GroupKind, Map<string, LineCandidate>> }> = [];
  const visibleTargetOtherKeys = new Set<string>();
  const deniedTargetOtherKeys = new Set<string>();

  const notePairKindKey = (target: Set<string>, parentId: number, otherKind: CareerNodeKind, otherName: string): void => {
    target.add(`${parentId}|${otherKind}|${careerNodeKey(otherKind, otherName)}`);
  };

  const classifyProjectUnder = (projId: number, edges: readonly EdgeRow[], underMap: Map<GroupKind, Map<string, LineCandidate>>, rollCertsTo?: Map<GroupKind, Map<string, LineCandidate>>): void => {
    for (const edge of edges) {
      if (edge.from_id !== projId && edge.to_id !== projId) continue;
      const otherId = edge.from_id === projId ? edge.to_id : edge.from_id;
      const other = nodeCache.get(otherId);
      if (!other || other.invalidated_at !== null) continue;

      let groupKind: GroupKind | null = null;
      let targetBucket = underMap;
      let includeNodeEv = false;
      if (TECH_KINDS.has(other.kind) && TECH_RELATIONS.has(edge.relation)) {
        groupKind = "technologies";
      } else if (other.kind === "client" && (edge.relation === "part_of" || edge.relation === "client_of")) {
        groupKind = "clients";
      } else if (other.kind === "outcome" && RESULT_RELATIONS.has(edge.relation)) {
        groupKind = "results";
        includeNodeEv = true;
      } else if (rollCertsTo && other.kind === "certification" && CERT_RELATIONS.has(edge.relation)) {
        groupKind = "certificates";
        targetBucket = rollCertsTo;
        includeNodeEv = true;
      }
      if (!groupKind) continue;

      const checked = inspectEdge(projId, edge, () => true);
      if (!checked) {
        if (deniedPairs.has(pairKey(projId, other.id))) {
          notePairKindKey(deniedTargetOtherKeys, projId, other.kind, other.name);
        }
        continue;
      }
      notePairKindKey(visibleTargetOtherKeys, projId, other.kind, other.name);
      addCandidate(targetBucket, groupKind, checked.other, edge.id, checked.stated, includeNodeEv);
    }
  };

  const classifyDirectMember = (parentId: number, edges: readonly EdgeRow[], bucket: Map<GroupKind, Map<string, LineCandidate>>): void => {
    for (const edge of edges) {
      if (edge.from_id !== parentId && edge.to_id !== parentId) continue;
      const otherId = edge.from_id === parentId ? edge.to_id : edge.from_id;
      const other = nodeCache.get(otherId);
      if (!other || other.invalidated_at !== null) continue;

      let groupKind: GroupKind | null = null;
      let includeNodeEv = false;
      if (TECH_KINDS.has(other.kind) && TECH_RELATIONS.has(edge.relation)) {
        groupKind = "technologies";
      } else if (other.kind === "client" && (edge.relation === "client_of" || edge.relation === "part_of")) {
        groupKind = "clients";
      } else if (other.kind === "certification" && CERT_RELATIONS.has(edge.relation)) {
        groupKind = "certificates";
        includeNodeEv = true;
      } else if (other.kind === "outcome" && RESULT_RELATIONS.has(edge.relation)) {
        groupKind = "results";
        includeNodeEv = true;
      }
      if (!groupKind) continue;

      const checked = inspectEdge(parentId, edge, () => true);
      if (!checked) {
        if (deniedPairs.has(pairKey(parentId, other.id))) {
          notePairKindKey(deniedTargetOtherKeys, parentId, other.kind, other.name);
        }
        continue;
      }
      notePairKindKey(visibleTargetOtherKeys, parentId, other.kind, other.name);
      addCandidate(bucket, groupKind, checked.other, edge.id, checked.stated, includeNodeEv);
    }
  };

  if (root.kind === "employer") {
    visibleEmployers.push(root);
    const hop1 = loadEdgesTouching(db, [root.id]);
    loadNodes(db, hop1.flatMap((e) => [e.from_id, e.to_id]), nodeCache, shown);

    for (const edge of hop1) {
      if (edge.relation === "role_at" && edge.to_id === root.id) {
        const checked = inspectEdge(root.id, edge, (o) => o.kind === "role");
        if (checked) {
          addCandidate(topGroups, "roles", checked.other, edge.id, checked.stated, true);
          if (!visibleRoles.some((r) => r.id === checked.other.id)) visibleRoles.push(checked.other);
        }
        continue;
      }
      if (edge.relation === "part_of" && edge.to_id === root.id) {
        const checked = inspectEdge(root.id, edge, (o) => o.kind === "project");
        if (checked) {
          const cand = addCandidate(topGroups, "projects", checked.other, edge.id, checked.stated, true);
          if (!cand.underCandidates) cand.underCandidates = new Map();
          projectCandidates.set(checked.other.id, cand);
          if (!visibleProjects.some((p) => p.id === checked.other.id)) visibleProjects.push(checked.other);
        }
        continue;
      }
    }
    classifyDirectMember(root.id, hop1, topGroups);

    // Derive employer span from visible dated roles when the employer node carries no own dates.
    if (factBase.from === null && factBase.to === null) Object.assign(factBase, yearsOfRoles(visibleRoles.map(datesOfNode)));

    // Hop 2: what is tied to the roles. The projects of a role that was nowhere else are this employer's too.
    const roleTies = visibleRoles.length ? loadEdgesTouching(db, visibleRoles.map((r) => r.id)) : [];
    loadNodes(db, roleTies.flatMap((e) => [e.from_id, e.to_id]), nodeCache, shown);
    for (const role of visibleRoles) {
      classifyDirectMember(role.id, roleTies, topGroups);
      const at = new Set(roleTies.filter((e) => e.relation === "role_at" && e.from_id === role.id && shows(e.id) && standing(e.to_id)).map((e) => e.to_id));
      if (at.size > 1) continue;
      for (const edge of roleTies) {
        if (edge.relation !== "part_of" || edge.to_id !== role.id || projectCandidates.has(edge.from_id)) continue;
        const checked = inspectEdge(role.id, edge, (o) => o.kind === "project");
        if (!checked) continue;
        const cand = addCandidate(topGroups, "projects", checked.other, edge.id, checked.stated, true);
        cand.underCandidates ??= new Map();
        projectCandidates.set(checked.other.id, cand);
        visibleProjects.push(checked.other);
      }
    }
    // Hop 3: ONE batched query for what stands under the projects.
    if (visibleProjects.length) {
      const projectTies = loadEdgesTouching(db, visibleProjects.map((p) => p.id));
      loadNodes(db, projectTies.flatMap((e) => [e.from_id, e.to_id]), nodeCache, shown);
      for (const proj of visibleProjects) classifyProjectUnder(proj.id, projectTies, projectCandidates.get(proj.id)!.underCandidates!, topGroups);
    }
  } else if (root.kind === "role") {
    const hop1 = loadEdgesTouching(db, [root.id]);
    loadNodes(db, hop1.flatMap((e) => [e.from_id, e.to_id]), nodeCache, shown);

    for (const edge of hop1) {
      if (edge.relation === "role_at" && edge.from_id === root.id) {
        const checked = inspectEdge(root.id, edge, (o) => o.kind === "employer");
        if (checked) {
          addCandidate(topGroups, "employers", checked.other, edge.id, checked.stated, true);
          if (!visibleEmployers.some((e) => e.id === checked.other.id)) visibleEmployers.push(checked.other);
        }
      }
    }
    classifyDirectMember(root.id, hop1, topGroups);

    // Which piece stands where is said in one place, for the list and for this page (src/role-work.ts).
    const tiesSeen = new Map<number, WorkTie[]>();
    const work = roleWorkIn({
      ties: (ids) =>
        ids.flatMap((nodeId) => {
          let found = tiesSeen.get(nodeId);
          if (!found) {
            const edges = loadEdgesTouching(db, [nodeId]);
            loadNodes(db, edges.flatMap((e) => [e.from_id, e.to_id]), nodeCache, shown);
            found = edges
              .filter((e) => shows(e.id) && standing(e.from_id) && standing(e.to_id))
              .map((e) => ({ from: e.from_id, to: e.to_id, relation: e.relation }));
            tiesSeen.set(nodeId, found);
          }
          return found;
        }),
      kind: (nodeId) => nodeCache.get(nodeId)?.kind,
    })(root.id);

    const addProject = (bucket: Map<GroupKind, Map<string, LineCandidate>>, parentId: number, edge: EdgeRow): void => {
      const checked = inspectEdge(parentId, edge, (o) => o.kind === "project");
      if (!checked) return;
      const cand = addCandidate(bucket, "projects", checked.other, edge.id, checked.stated, true);
      if (!cand.underCandidates) cand.underCandidates = new Map();
      projectCandidates.set(checked.other.id, cand);
      if (!visibleProjects.some((p) => p.id === checked.other.id)) visibleProjects.push(checked.other);
    };
    /** Keeps the lines on file that are placed here. A waiting line has no id yet and stays. */
    const keepOnly = (bucket: Map<GroupKind, Map<string, LineCandidate>>, group: "technologies" | "clients", placed: ReadonlySet<number>): void => {
      const map = bucket.get(group);
      for (const [k, cand] of map ?? []) if (cand.nodeId !== null && !placed.has(cand.nodeId)) map!.delete(k);
    };
    for (const edge of hop1) {
      if (edge.relation === "part_of" && edge.to_id === root.id) addProject(topGroups, root.id, edge);
    }
    keepOnly(topGroups, "technologies", work.own.technologies);
    keepOnly(topGroups, "clients", work.own.clients);

    // Hop 2: what belongs to this role's visible employer(s) and to no role there.
    if (work.employers.length) {
      const hop2 = loadEdgesTouching(db, work.employers.map((e) => e.id));
      loadNodes(db, hop2.flatMap((e) => [e.from_id, e.to_id]), nodeCache, shown);
      for (const part of work.employers) {
        const emp = nodeCache.get(part.id)!;
        const bucket = new Map<GroupKind, Map<string, LineCandidate>>();
        for (const edge of hop2) {
          if (edge.relation !== "part_of" || edge.to_id !== emp.id) continue;
          // A tie that is not shown is still looked at, so that a held one is counted.
          if (part.projects.has(edge.from_id) || !shows(edge.id)) addProject(bucket, emp.id, edge);
        }
        // The employer's own technologies and clients. Its certificates and results are on its own page.
        const members = hop2.filter((e) => {
          const other = nodeCache.get(e.from_id === emp.id ? e.to_id : e.from_id);
          return other !== undefined && other !== null && (TECH_KINDS.has(other.kind) || other.kind === "client");
        });
        classifyDirectMember(emp.id, members, bucket);
        keepOnly(bucket, "technologies", part.technologies);
        keepOnly(bucket, "clients", part.clients);
        for (const map of bucket.values()) {
          for (const cand of map.values()) {
            const at = cand.nodeId === null ? undefined : work.shared.get(cand.nodeId);
            if (at) cand.ats = at.map((e) => nodeCache.get(e)!.name);
          }
        }
        employerOnly.push({ at: emp.name, atId: emp.id, bucket });
      }
    }

    // Hop 3: each project's `under` (technologies, clients, results), with or without an employer.
    if (visibleProjects.length) {
      const hop3 = loadEdgesTouching(db, visibleProjects.map((p) => p.id));
      loadNodes(db, hop3.flatMap((e) => [e.from_id, e.to_id]), nodeCache, shown);
      for (const proj of visibleProjects) {
        const under = projectCandidates.get(proj.id)!.underCandidates!;
        classifyProjectUnder(proj.id, hop3, under);
        const placed = work.under.get(proj.id);
        keepOnly(under, "technologies", placed?.technologies ?? new Set());
        keepOnly(under, "clients", placed?.clients ?? new Set());
      }
    }
  }

  // ---- Every other kind: what it is tied to, and where that was ----
  const isTech = TECH_KINDS.has(root.kind);
  const edgesOf = new Map<number, EdgeRow[]>();
  /** Reads the ties of these pieces and the pieces at their ends, once. */
  const readTies = (ids: readonly number[]): void => {
    const missing = [...new Set(ids)].filter((id) => !edgesOf.has(id));
    if (!missing.length) return;
    for (const id of missing) edgesOf.set(id, []);
    const rows = loadEdgesTouching(db, missing);
    loadNodes(db, rows.flatMap((e) => [e.from_id, e.to_id]), nodeCache, shown);
    for (const edge of rows) for (const end of [edge.from_id, edge.to_id]) if (missing.includes(end)) edgesOf.get(end)!.push(edge);
  };
  /**
   * The shown ties of a piece that is not the opened one. What is held here is not counted: it is a matter of that
   * piece, and its own page counts it.
   */
  const shownTies = (id: number, fits: (other: NodeRow, edge: EdgeRow) => boolean): Array<{ other: NodeRow; edge: EdgeRow }> =>
    edgesOf.get(id)!.flatMap((edge) => {
      const other = nodeCache.get(edge.from_id === id ? edge.to_id : edge.from_id);
      return other && fits(other, edge) && shows(edge.id) && standing(other.id) ? [{ other, edge }] : [];
    });
  type At = { employer: NodeRow; edges: number[] };
  /** The employers a role or a project belongs to, a project's through its role too. Of a role at several nobody knows which. */
  const employersAt = (work: NodeRow): At[] => {
    const found = new Map<number, At>();
    readTies([work.id]);
    for (const { other, edge } of shownTies(work.id, (o, e) => e.from_id === work.id && (o.kind === "employer" || (o.kind === "role" && e.relation === "part_of")))) {
      const more = other.kind === "employer" ? [{ employer: other, edges: [edge.id] }] : employersAt(other).map((at) => ({ ...at, edges: [edge.id, ...at.edges] }));
      for (const at of more) if (!found.has(at.employer.id)) found.set(at.employer.id, at);
    }
    return [...found.values()].sort((a, b) => a.employer.id - b.employer.id);
  };
  const names = (at: readonly At[]): string[] => [...new Set(at.map((one) => one.employer.name))];

  const stays = new Map<number, Array<{ from: string | null; to: string | null }>>();
  /** The owner's stays at an employer: its dated roles, joined where they touch. Without one, the employer's own dates. */
  const staysAt = (employer: NodeRow): Array<{ from: string | null; to: string | null }> => {
    let found = stays.get(employer.id);
    if (!found) {
      const roles = shownTies(employer.id, (o, e) => e.relation === "role_at" && o.kind === "role").map(({ other }) => datesOfNode(other));
      found = mergeUseSpans(roles.filter((d) => d.from !== null));
      const own = datesOfNode(employer);
      if (!found.length && (own.from || own.to)) found = [own];
      stays.set(employer.id, found);
    }
    return found;
  };
  /** Which of the stays a dated piece falls in. -1: nothing on file says which. */
  const stayOf = (employer: NodeRow, when: { from: string | null; to: string | null } | null): number => {
    const all = staysAt(employer);
    if (all.length < 2) return 0;
    const begins = sortDateKey(when?.from ?? null) ?? sortDateKey(when?.to === "going" ? null : when?.to ?? null);
    if (begins === null) return -1;
    return all.findIndex((stay) => {
      const first = sortDateKey(stay.from), last = stay.to === "going" ? null : endSortDateKey(stay.to);
      return (first === null || first <= begins) && (stay.to === "going" || last === null ? true : begins <= last);
    });
  };

  /** What says that a line belongs here: a tie on file, or a suggestion that waits. */
  type Said = { stated: Stated; edges: readonly number[]; suggestion?: number; sources?: readonly WaitingTieSource[] };
  const put = (bucket: Map<GroupKind, Map<string, LineCandidate>>, group: GroupKind, node: NodeRow, said: Said, more: Partial<LineCandidate> & { key?: string } = {}): LineCandidate => {
    const { key = `node:${node.id}`, ...rest } = more;
    let map = bucket.get(group);
    if (!map) bucket.set(group, (map = new Map()));
    const known = map.get(key);
    if (known) {
      // A stay that was only worked out gets a tie of its own, or the other way round: its own tie speaks.
      if (known.derived && !rest.derived) Object.assign(known, { ...rest, derived: undefined, state: said.stated.state, takenIn: said.stated.takenIn });
      else if (!rest.derived) Object.assign(known, mergeStated(known, said.stated));
      for (const edge of rest.derived && !known.derived ? [] : said.edges) if (!known.edgeIds.includes(edge)) known.edgeIds.push(edge);
      if (said.suggestion !== undefined && known.state === "waits") known.suggestionId = Math.min(known.suggestionId ?? Infinity, said.suggestion);
      known.waitingSources.push(...(said.sources ?? []));
      return known;
    }
    const d = datesOfNode(node);
    const line: LineCandidate = {
      nodeId: node.id,
      kind: node.kind,
      name: node.name,
      link: `sosia:fact/${node.id}`,
      ...(said.suggestion === undefined ? {} : { suggestionId: said.suggestion }),
      state: said.stated.state,
      takenIn: said.stated.takenIn,
      from: d.from,
      to: d.to,
      edgeIds: [...said.edges],
      includeNodeEvidence: false,
      waitingSources: [...(said.sources ?? [])],
      ...(groupOf(node.kind) === "others" ? { saysKind: true as const } : {}),
      ...rest,
    };
    map.set(key, line);
    return line;
  };
  const underOf = (line: LineCandidate) => (line.underCandidates ??= new Map<GroupKind, Map<string, LineCandidate>>());
  const weaker = (a: Stated, b: Stated): Stated => (STATE_RANK[a.state] >= STATE_RANK[b.state] ? a : b);

  /** What a project was made with and what came of it, under its line on another page. */
  const fillProject = (line: LineCandidate, id: number, groups: readonly GroupKind[]): void => {
    readTies([id]);
    for (const { other, edge } of shownTies(id, () => true)) {
      const group = groupOf(other.kind);
      if (!groups.includes(group) || other.id === root.id) continue;
      if (group === "technologies" && !TECH_RELATIONS.has(edge.relation)) continue;
      put(underOf(line), group, other, { stated: states({ edgeId: edge.id }), edges: [edge.id] }, { includeNodeEvidence: group === "results" });
    }
  };

  /** One place a technology was used: under the stay at its employer, or by itself where no employer shows. */
  const putPlace = (work: NodeRow, said: Said): void => {
    readTies([work.id]);
    const at = work.kind === "employer" ? [] : employersAt(work);
    readTies(at.map((one) => one.employer.id));
    const when = datesOfNode(work);
    const stay = (employer: NodeRow, index: number, own: Said | null): LineCandidate => {
      const years = index < 0 ? null : staysAt(employer)[index];
      return put(topGroups, "employers", employer, own ?? { stated: { state: "waits", takenIn: false }, edges: [] }, {
        key: `stay:${employer.id}:${index}`,
        from: years?.from ?? null,
        to: years?.to ?? null,
        ...(index < 0 ? { noStay: true as const } : {}),
        ...(own ? {} : { derived: true as const }),
      });
    };
    if (work.kind === "employer") {
      stay(work, stayOf(work, null), said);
      return;
    }
    const sharedBy = at.length > 1 ? { ats: names(at) } : {};
    let line: LineCandidate;
    if (work.kind === "client" || !at.length || (work.kind === "role" && at.length > 1)) line = put(topGroups, groupOf(work.kind), work, said, sharedBy);
    else line = put(underOf(stay(at[0]!.employer, stayOf(at[0]!.employer, when), null)), groupOf(work.kind), work, said, sharedBy);
    if (work.kind === "project") fillProject(line, work.id, ["clients", "results"]);
  };

  /** A piece the opened one is tied to, where the page is not a technology's. */
  const putOther = (other: NodeRow, said: Said): void => {
    readTies([other.id]);
    const at = other.kind === "role" || other.kind === "project" ? employersAt(other) : [];
    const ats = at.length ? { ats: names(at) } : {};
    const lasting = root.kind === "project" || root.kind === "client";
    if (other.kind === "employer") {
      put(topGroups, "employers", other, said, { from: null, to: null });
    } else if (other.kind === "role" && lasting && at.length === 1) {
      const job = put(topGroups, "employers", at[0]!.employer, { stated: said.stated, edges: [] }, { derived: true, from: null, to: null });
      put(underOf(job), "roles", other, said);
    } else if (other.kind === "project" && root.kind === "client") {
      for (const one of at) {
        const stated = one.edges.reduce((worst, edgeId) => weaker(worst, states({ edgeId })), said.stated);
        put(topGroups, "employers", one.employer, { stated, edges: [...said.edges, ...one.edges], sources: said.sources }, { from: null, to: null });
      }
      fillProject(put(topGroups, "projects", other, said, { ...ats, includeNodeEvidence: true }), other.id, ["technologies", "results"]);
    } else {
      const group = groupOf(other.kind);
      put(topGroups, group, other, said, { ...ats, includeNodeEvidence: group === "results" || group === "certificates" });
    }
  };
  const putPiece = (other: NodeRow, said: Said): void => (isTech && WORK_KINDS.has(other.kind) ? putPlace(other, said) : putOther(other, said));

  if (!isJob) {
    readTies([root.id]);
    const own = edgesOf.get(root.id)!;
    readTies(own.map((edge) => (edge.from_id === root.id ? edge.to_id : edge.from_id)));
    for (const edge of own) {
      const other = nodeCache.get(edge.from_id === root.id ? edge.to_id : edge.from_id);
      if (!other || other.invalidated_at !== null) continue;
      const checked = inspectEdge(root.id, edge, () => true);
      if (checked) notePairKindKey(visibleTargetOtherKeys, root.id, other.kind, other.name);
      else if (deniedPairs.has(pairKey(root.id, other.id))) notePairKindKey(deniedTargetOtherKeys, root.id, other.kind, other.name);
      if (checked) putPiece(checked.other, { stated: checked.stated, edges: [edge.id] });
    }
    if (root.kind === "project") visibleEmployers.push(...employersAt(root).map((at) => at.employer));
  }

  // ---- Waiting ties from `suggestions` (single batched scan via src/ties.ts) ----
  const employerNames = visibleEmployers.flatMap((e) => [e.name, ...parseAliases(e.attributes)]);
  const tieTargets: WaitingTieTarget[] = [];
  /** Every piece of work that stands: a technology or a client may wait to be tied to any of it. */
  const placesOnFile = (): NodeRow[] => {
    if (!isTech && root.kind !== "client") return [];
    const waits = db.prepare(`SELECT 1 FROM suggestions WHERE state = 'waiting' AND (instr(what, '"tie"') > 0 OR instr(what, '\\u') > 0) LIMIT 1`);
    if (!waits.get()) return [];
    const ids = (db.prepare("SELECT id FROM career_nodes WHERE invalidated_at IS NULL AND kind IN ('employer', 'role', 'project', 'client') ORDER BY id").all() as Array<{ id: number }>).map((r) => Number(r.id));
    loadNodes(db, ids, nodeCache, shown);
    readTies(ids);
    return ids.filter((nodeId) => nodeId !== root.id && standing(nodeId)).map((nodeId) => nodeCache.get(nodeId)!);
  };
  if (!isJob) {
    // A technology is only ever the near end of a waiting tie, so it is looked for from every place.
    for (const node of isTech ? placesOnFile() : [root, ...placesOnFile().filter((n) => n.kind !== "client")]) {
      const at = node.kind === "role" || node.kind === "project" ? employersAt(node).flatMap((one) => [one.employer.name, ...parseAliases(one.employer.attributes)]) : [];
      tieTargets.push({
        id: node.id,
        kind: node.kind,
        name: node.name,
        ...(node.kind === "employer" ? { aliases: parseAliases(node.attributes) } : { employerNames: at, from: datesOfNode(node).from }),
      });
    }
  } else if (root.kind === "employer") {
    tieTargets.push({ id: root.id, kind: "employer", name: root.name, aliases: parseAliases(root.attributes) });
    for (const role of visibleRoles) {
      tieTargets.push({ id: role.id, kind: "role", name: role.name, employerNames, from: datesOfNode(role).from });
    }
  } else {
    tieTargets.push({ id: root.id, kind: "role", name: root.name, employerNames, from: rootDates.from });
  }
  for (const proj of visibleProjects) {
    tieTargets.push({ id: proj.id, kind: "project", name: proj.name, employerNames, from: datesOfNode(proj).from });
  }

  const waitingTies = waitingTiesByFarEnd(db, tieTargets, holds, {
    visible: (nodeId) => !factHidden(states, nodeId) && states({ nodeId }).state !== "denied",
    shows,
  });
  const projectIdSet = new Set(visibleProjects.map((p) => p.id));

  if (!isJob) {
    const WAITS: Stated = { state: "waits", takenIn: false };
    const rootKey = careerNodeKey(root.kind, root.name);
    const told = new Set<number>();
    for (const hit of waitingTies.hits) {
      const otherKey = careerNodeKey(hit.otherKind, hit.otherName);
      const said: Said = { stated: WAITS, edges: [], suggestion: hit.suggestionId, sources: hit.sources };
      if (hit.targetId !== root.id) {
        // Another piece is the far end, and this one is what waits to be tied to it.
        if (hit.otherKind !== root.kind || otherKey !== rootKey) continue;
        told.add(hit.suggestionId);
        const pair = pairKey(root.id, hit.targetId);
        if (!visiblePairs.has(pair) && !deniedPairs.has(pair)) putPiece(nodeCache.get(hit.targetId)!, said);
        continue;
      }
      // A client's projects are found from the project's end above.
      const pairTag = `${root.id}|${hit.otherKind}|${otherKey}`;
      if (hit.otherKind === "project" || deniedTargetOtherKeys.has(pairTag) || visibleTargetOtherKeys.has(pairTag)) continue;
      const nameless = { ...root, id: 0, kind: hit.otherKind, name: hit.otherName, attributes: "{}", valid_from: null, valid_to: null };
      const line = put(topGroups, groupOf(hit.otherKind), nameless, said, { key: `wait:${hit.otherKind}:${otherKey}`, nodeId: null, from: null, to: null });
      line.link = bestWaitingLink(line.waitingSources, line.suggestionId!);
    }
    // A place that only waiting words name, or that fits two stays, has no fact to open. The timeline draws it, so it stands here too.
    if (isTech) {
      const row = db.prepare("SELECT from_source, what, passage, sources FROM suggestions WHERE id = ?");
      for (const span of allSpans(db).waiting) {
        if (span.skill !== root.id || span.work > 0 || span.suggestion === null || told.has(span.suggestion)) continue;
        const kept = row.get(span.suggestion) as { from_source: string; what: string; passage: string; sources: string | null } | undefined;
        if (!kept) continue;
        const far = (JSON.parse(kept.what) as { to?: { kind?: CareerNodeKind; employer?: string } }).to;
        const listed = (JSON.parse(kept.sources || "[]") as Array<{ source: string; passage: string }>).filter((one) => typeof one.source === "string");
        const all = listed.length ? listed : [{ source: kept.from_source, passage: kept.passage }];
        const free = all.filter((one) => holds(one.source) === null);
        const kind = far?.kind && WORK_KINDS.has(far.kind) ? far.kind : "project";
        if (!free.length) continue;
        const sources = free.map((one) => ({ source: one.source, passage: one.passage, link: /^(?:sosia:|https?:)/.test(one.source) ? one.source : `sosia:suggestion/${span.suggestion}` }));
        put(topGroups, groupOf(kind), { ...root, id: 0, kind, name: span.viaName, attributes: "{}" }, { stated: WAITS, edges: [], suggestion: span.suggestion, sources }, {
          key: `wait:${span.suggestion}`,
          nodeId: null,
          link: bestWaitingLink(sources, span.suggestion),
          from: span.from,
          to: span.end === "ongoing" ? "going" : span.to,
          // With one of several sources held, the words may be that one's.
          ...(far?.employer && kind !== "employer" && free.length === all.length ? { ats: [far.employer] } : {}),
        });
      }
    }
    /** A stay known only from what stands under it has the dates and the state of that. What waits gives a counted one no date. */
    for (const stay of topGroups.get("employers")?.values() ?? []) {
      if (!stay.derived) continue;
      const parts = [...(stay.underCandidates?.values() ?? [])].flatMap((map) => [...map.values()]).filter((line) => line.kind === "role" || line.kind === "project");
      Object.assign(stay, parts.map(({ state, takenIn }) => ({ state, takenIn })).reduce(mergeStated));
      if (!isTech) continue;
      const counted = parts.filter((line) => line.state !== "waits");
      const dated = (counted.length ? counted : parts).filter((line) => line.from || line.to);
      const first = dated.filter((line) => line.from).sort((a, b) => ((sortDateKey(a.from) ?? "") < (sortDateKey(b.from) ?? "") ? -1 : 1))[0];
      const last = dated.find((line) => line.to === "going") ?? dated.filter((line) => line.to).sort((a, b) => ((endSortDateKey(a.to) ?? "") > (endSortDateKey(b.to) ?? "") ? -1 : 1))[0];
      stay.from = first?.from ?? null;
      stay.to = last?.to ?? null;
    }
  }

  for (const hit of isJob ? waitingTies.hits : []) {
    const otherKey = careerNodeKey(hit.otherKind, hit.otherName);
    const pairTag = `${hit.targetId}|${hit.otherKind}|${otherKey}`;
    if (deniedTargetOtherKeys.has(pairTag) || visibleTargetOtherKeys.has(pairTag)) continue;

    let targetBucket: Map<GroupKind, Map<string, LineCandidate>>;
    let groupKind: GroupKind | null = null;

    if (projectIdSet.has(hit.targetId)) {
      targetBucket = projectCandidates.get(hit.targetId)!.underCandidates!;
      if (TECH_KINDS.has(hit.otherKind)) groupKind = "technologies";
      else if (hit.otherKind === "client") groupKind = "clients";
    } else {
      targetBucket = topGroups;
      if (TECH_KINDS.has(hit.otherKind)) groupKind = "technologies";
      else if (hit.otherKind === "client") groupKind = "clients";
      else if (hit.otherKind === "certification") groupKind = "certificates";
    }
    if (!groupKind) continue;

    // On an employer page, deduplicate waiting tech against any visible stored tech already in topGroups.
    let map = targetBucket.get(groupKind);
    if (!map) {
      map = new Map();
      targetBucket.set(groupKind, map);
    }
    const alreadyStored = [...map.values()].some(
      (c) => c.nodeId !== null && c.kind === hit.otherKind && careerNodeKey(c.kind, c.name) === otherKey,
    );
    if (alreadyStored) continue;

    const waitKey = `wait:${hit.otherKind}:${otherKey}`;
    const existing = map.get(waitKey);
    if (existing) {
      if (hit.suggestionId < (existing.suggestionId ?? Infinity)) {
        existing.suggestionId = hit.suggestionId;
      }
      existing.waitingSources.push(...hit.sources);
      existing.link = bestWaitingLink(existing.waitingSources, existing.suggestionId!);
    } else {
      map.set(waitKey, {
        nodeId: null,
        kind: hit.otherKind,
        name: hit.otherName,
        link: bestWaitingLink(hit.sources, hit.suggestionId),
        suggestionId: hit.suggestionId,
        state: "waits",
        takenIn: false,
        from: null,
        to: null,
        edgeIds: [],
        includeNodeEvidence: false,
        waitingSources: [...hit.sources],
      });
    }
  }

  // ---- D36 finest-end rule: technologies on a project do not repeat in top-level technologies ----
  const projectTechIds = new Set<number>();
  const projectTechKeys = new Set<string>();
  const projectResultNodeIds = new Set<number>();
  for (const proj of visibleProjects) {
    const under = projectCandidates.get(proj.id)?.underCandidates;
    if (!under) continue;
    for (const tech of under.get("technologies")?.values() ?? []) {
      if (tech.nodeId !== null) projectTechIds.add(tech.nodeId);
      projectTechKeys.add(`${tech.kind}|${careerNodeKey(tech.kind, tech.name)}`);
    }
    for (const res of under.get("results")?.values() ?? []) {
      if (res.nodeId !== null) projectResultNodeIds.add(res.nodeId);
    }
  }
  const onProject = (cand: LineCandidate): boolean =>
    cand.nodeId !== null ? projectTechIds.has(cand.nodeId) : projectTechKeys.has(`${cand.kind}|${careerNodeKey(cand.kind, cand.name)}`);
  const topTech = isJob ? topGroups.get("technologies") : undefined;
  for (const [k, cand] of topTech ?? []) if (onProject(cand)) topTech!.delete(k);
  const topResults = topGroups.get("results");
  if (topResults && projectResultNodeIds.size) {
    for (const [k, cand] of topResults) {
      if (cand.nodeId !== null && projectResultNodeIds.has(cand.nodeId)) {
        topResults.delete(k);
      }
    }
  }

  // ---- Held count (only unseen held edges/children/waiting ties; zero names/words) ----
  let heldCount = 0;
  const heldEdgeTargetOtherKeys = new Set<string>();
  for (const [pk, targetOtherKey] of heldPairCandidates) {
    if (visiblePairs.has(pk)) continue;
    heldCount += 1;
    heldEdgeTargetOtherKeys.add(targetOtherKey);
  }
  const countedWaitingHeldKeys = new Set<string>();
  for (const wk of waitingTies.heldKeys) {
    const parts = wk.split("|");
    const targetId = Number(parts[0]);
    const otherKind = parts[2] as CareerNodeKind;
    const otherKey = parts.slice(3).join("|");
    if (!isJob && targetId !== root.id) {
      // Only what would be tied to this piece is a matter of this page.
      if (otherKind !== root.kind || otherKey !== careerNodeKey(root.kind, root.name)) continue;
      const pair = pairKey(root.id, targetId);
      if (!visiblePairs.has(pair) && !heldPairCandidates.has(pair) && !deniedPairs.has(pair)) countedWaitingHeldKeys.add(wk);
      continue;
    }
    const targetOtherKey = `${targetId}|${otherKind}|${otherKey}`;
    if (visibleTargetOtherKeys.has(targetOtherKey) || heldEdgeTargetOtherKeys.has(targetOtherKey)) continue;
    countedWaitingHeldKeys.add(targetOtherKey);
  }
  heldCount += countedWaitingHeldKeys.size;

  // ---- Sort groups & lines BEFORE assigning source numbers (first-use order) ----
  const groupOrder =
    root.kind === "employer" ? EMPLOYER_GROUP_ORDER
    : root.kind === "role" ? ROLE_GROUP_ORDER
    : isTech ? TECH_GROUP_ORDER
    : root.kind === "project" ? PROJECT_GROUP_ORDER
    : root.kind === "client" ? CLIENT_GROUP_ORDER
    : OTHER_GROUP_ORDER;
  const sortedGroups: Array<{ kind: GroupKind; at?: string; atId?: number; candidates: LineCandidate[] }> = [];
  for (const { at, atId, bucket } of [{ at: undefined, atId: undefined, bucket: topGroups }, ...employerOnly]) {
    for (const gk of groupOrder) {
      const map = bucket.get(gk);
      if (!map || map.size === 0) continue;
      const list = [...map.values()].sort(compareCandidates);
      sortedGroups.push({ kind: gk, ...(at !== undefined ? { at, atId } : {}), candidates: list });
    }
  }

  // ---- Batch-load ALL evidence for the page in ONE query ----
  const evidenceTargets = new Set<string>([`node:${root.id}`]);
  const pageFactIds = new Set<number>([root.id]);

  const collectEvidenceTargets = (cand: LineCandidate): void => {
    if (cand.nodeId !== null) {
      pageFactIds.add(cand.nodeId);
      if (cand.includeNodeEvidence) evidenceTargets.add(`node:${cand.nodeId}`);
    }
    for (const eid of cand.edgeIds) evidenceTargets.add(`edge:${eid}`);
    if (cand.underCandidates) {
      for (const gk of UNDER_ORDER) {
        const sub = cand.underCandidates.get(gk);
        if (!sub) continue;
        for (const subCand of sub.values()) collectEvidenceTargets(subCand);
      }
    }
  };
  for (const g of sortedGroups) {
    for (const cand of g.candidates) collectEvidenceTargets(cand);
  }

  const evidenceByTarget = loadFreeEvidence([...evidenceTargets]);

  // ---- Evaluate card conflicts once for all facts on this page ----
  const reading = { holds, evHolds, aside, nameOf, sourceKey, states, shows };
  const asked = conflictsForEmployerFacts(
    db,
    visibleEmployers.map((e) => e.id),
    // On another page the question stands where it is about: at the opened piece itself, and at a client's projects.
    isJob || root.kind === "client" ? pageFactIds : new Set([root.id]),
    reading,
  );

  // While a paper of a question is held it is not asked, here as on Home.
  const withHeld = asksWithHeld(db, evHolds, holds);
  const free = (from: ReadonlyMap<number, Question>): Map<number, Question> => new Map([...from].filter(([, question]) => !withHeld(question)));
  const conflicts = free(asked);

  // ---- Assign source numbers in display order and materialize OpenedLines ----
  const numberOwn = (): void => void numbersOf(evidenceByTarget.get(`node:${root.id}`));
  // A page that is read from its first line has its own papers last; a certificate's first lines rest on them.
  if (isJob || root.kind === "certification") numberOwn();

  /** One list's lines. Two technologies of one name get their kind. */
  const told = (list: readonly LineCandidate[]): OpenedLine[] =>
    list.map((cand) => {
      const line = materializeLine(cand);
      const twin = cand.saysKind || TECH_KINDS.has(cand.kind) && list.some((other) => other !== cand && other.name === cand.name);
      return twin ? { ...line, sameName: cand.kind } : line;
    });

  const materializeLine = (cand: LineCandidate): OpenedLine => {
    const nums = new Set<number>();
    for (const eid of cand.edgeIds) for (const n of numbersOf(evidenceByTarget.get(`edge:${eid}`))) nums.add(n);
    if (cand.includeNodeEvidence && cand.nodeId !== null) for (const n of numbersOf(evidenceByTarget.get(`node:${cand.nodeId}`))) nums.add(n);
    for (const ws of cand.waitingSources) {
      nums.add(registerSource(ws.source, undefined, ws.passage, ws.link));
    }

    let under: OpenedGroup[] | undefined;
    if (cand.underCandidates) {
      const builtUnder: OpenedGroup[] = [];
      for (const gk of UNDER_ORDER) {
        const subMap = cand.underCandidates.get(gk);
        if (!subMap || subMap.size === 0) continue;
        const subLines = told([...subMap.values()].sort(compareCandidates));
        builtUnder.push({ kind: gk, lines: subLines });
      }
      if (builtUnder.length) under = builtUnder;
    }

    const conflict = cand.nodeId !== null ? conflicts.get(cand.nodeId) : undefined;
    const targets = [...cand.edgeIds.map((eid) => `edge:${eid}`), ...(cand.includeNodeEvidence && cand.nodeId !== null ? [`node:${cand.nodeId}`] : [])];
    return {
      name: cand.name,
      link: cand.link,
      ...(cand.suggestionId !== undefined ? { suggestion: `s${cand.suggestionId}` } : {}),
      state: cand.state,
      takenIn: cand.takenIn,
      from: cand.from,
      to: cand.to,
      sources: [...nums].sort((a, b) => a - b),
      ...(!nums.size && targets.some((target) => ownSaid.has(target)) && !targets.some((target) => heldSaid.has(target)) ? { ownWord: true as const } : {}),
      ...(conflict ? { conflict } : {}),
      ...firstLine(cand.nodeId),
      ...(cand.noStay ? { noStay: true as const } : {}),
      ...(under ? { under } : {}),
      ...(cand.ats ? { ats: cand.ats } : {}),
    };
  };

  // The places a technology was used are one list on the page, oldest first: the numbers follow it.
  if (isTech) for (const cand of sortedGroups.filter((g) => PLACES.includes(g.kind)).flatMap((g) => g.candidates).sort(compareCandidates)) materializeLine(cand);

  const groups: OpenedGroup[] = sortedGroups.map((g) => ({
    kind: g.kind,
    ...(g.at !== undefined ? { at: g.at, atId: g.atId } : {}),
    lines: told(g.candidates),
  }));

  if (!isJob) numberOwn();
  if (isTech) {
    const talks = talksNaming(db, root, holds);
    heldCount += talks.held;
    // Nobody decided anything about a talk, so its state is never a yes. It is no proof and has no number.
    if (talks.shown.length)
      groups.push({ kind: "talks", lines: talks.shown.slice(0, TALKS_AT_MOST).map((talk) => ({ name: talk.title, link: talk.link, state: "waits", takenIn: false, from: talk.date, to: null, sources: [] })) });
  }

  const rootConflict = root.kind === "certification" ? free(versionQuestions(db, [root.id], reading)).get(root.id) ?? conflicts.get(root.id) : conflicts.get(root.id);
  const fact: Opened["fact"] = rootConflict ? { ...factBase, conflict: rootConflict } : factBase;

  return {
    fact,
    groups,
    numbered: toNumbered(),
    held: heldCount,
    // Of the held pieces only a waiting line is not in the ties the row looked through; it says what it is.
    head: headOfRoot(groups, isJob ? [...countedWaitingHeldKeys].map((key) => key.split("|")[1] as CareerNodeKind) : []),
  };
}

// Where a skill was used, as stretches of work (rt-48), so the timeline can draw bars. Worked out on every read and never
// stored: nothing here writes, and no years of use, level or freshness read it. Only for the owner's own screens.
//
// Two things are never done. A role never takes its employer's years: what has no years is listed, not drawn. And two
// stays with one title are never one: `sameTie` compares a pair and is no grouping (D82), so what waits is grouped by the
// stay it names. docs/ARCHITECTURE.md, "Where a skill was used, as spans".
import type { DatabaseSync } from "node:sqlite";

import { factsShown } from "./fact-shown.ts";
import { sourceKeyOf } from "./distinct-sources.ts";
import { type FactDates, readWrittenDate } from "./graph/dates.ts";
import { careerNodeKey, datesOfRow, severalEmployers } from "./graph/index.ts";
import { checkedDate } from "./graph/life.ts";
import type { CareerNodeKind } from "./graph/schema.ts";
import { type CareerEdgeSummary, careerStateSnapshot, counted, factHidden, type PieceState, type StandingEdgeEvidence, type Stated } from "./state.ts";
import { firstDay, lastDay, startsMeet } from "./suggestion-identity.ts";

export type State = "yes" | "taken_in" | "waits" | "denied" | "held";
/**
 * One skill at one work. `skill` and `work` are facts on file. When what a waiting tie names is not on file, or is not
 * certain (two stays fit), the number is below zero: minus the oldest suggestion that names it.
 */
export interface Span {
  skill: number;
  from: string | null;
  to: string | null;
  /** "unknown": no end is on file. It is drawn in its start period only, never to today. */
  end: "known" | "ongoing" | "unknown";
  /** `outline_some`: some time in these years, which are the employer's. */
  draw: "filled" | "outline" | "outline_some" | "none";
  work: number;
  /** The link of the work: a fact, or the suggestion that names it. */
  via: string;
  viaName: string;
  state: State;
  /** GigRadar brought it and the owner said no yes yet. */
  fromGigradar: boolean;
  /** Free sources name different years for this work. */
  conflict: boolean;
  edge: number | null;
  /** The oldest waiting suggestion of this pair, also beside an edge. */
  suggestion: number | null;
  /** Distinct sources, without those that are held. */
  sources: number;
  /** Where it is written. */
  paper: string | null;
  /** A date of this work is on file and not shown: a paper of it is held. */
  datesHeld?: true;
}

interface NodeRow {
  id: number;
  kind: CareerNodeKind;
  name: string;
  attributes: string;
  valid_from: string | null;
  valid_to: string | null;
  invalidated_at: string | null;
}

type Dates = Pick<Span, "from" | "to">;
type Time = Pick<Span, "from" | "to" | "end" | "draw">;
/** A stay a tie can mean: a fact on file, one block of an employer's years, or one that only waiting ties name. */
interface Stay extends Dates {
  fact: NodeRow | null;
  /** Single employer key, a set of employer keys, or null when none is known. */
  employers: ReadonlySet<string> | string | null;
  fromFirst: string | null;
  toLast: string | null;
  time: Time | null;
  lines: Claim[];
  loose?: true;
}
interface StayTemplate extends Dates {
  fact: NodeRow;
  employers: ReadonlySet<string> | string | null;
  fromFirst: string | null;
  toLast: string | null;
  time: Time;
}
/** What the waiting ties of one skill and one name say alike: the employer and the start, either may be missing. */
interface Claim {
  employer: string | null;
  from: string | null;
  fromFirst: string | null;
  /** Oldest suggestion id in this claim (rows arrive in ascending id order). */
  minId: number;
  /** Display name of the far end from the oldest suggestion in this claim. */
  viaName: string;
  /** Raw sources (only collected when building waiting spans). */
  sources: string[];
  /** Best paper link seen in this claim and the suggestion id that supplied it. */
  bestRank: number;
  bestId: number;
  bestLink: string | null;
}
interface Group {
  skillKey: string;
  skillFact: NodeRow | undefined;
  far: CareerNodeKind;
  name: string;
  claims: Claim[];
}
interface FlatTie {
  nearKind: CareerNodeKind;
  nearName: string;
  farKind: CareerNodeKind;
  farName: string;
  farEmployer: string | null;
  from: string | null;
}
interface ResolvedTie {
  kind: "tie";
  skillKey: string;
  skillFact: NodeRow | undefined;
  groupKey: string;
  nearName: string;
  farKind: CareerNodeKind;
  farKey: string;
  farName: string;
  employer: string | null;
  from: string | null;
  fromFirst: string | null;
}
const SKIP_TIE = { kind: "skip" } as const;
interface Held { source: string; change?: unknown }

const SKILLS: ReadonlySet<string> = new Set<CareerNodeKind>(["skill", "concept", "methodology"]);
const WORKS: ReadonlySet<string> = new Set<CareerNodeKind>(["role", "project", "client", "employer"]);
const NOWHERE: Time = { from: null, to: null, end: "unknown", draw: "none" };
const PAPER = /^sosia:document\/\d+(#(?:line|slide)=\d+)?$/;
const SOURCE_LINK = /^(?:sosia:|https?:)/;
const INTERNAL_SOURCE = /^sosia:(?:suggestion|fact)\//;
const link = (fact: number): string => `sosia:fact/${fact}`;

const ISO_DATE_CACHE = new Map<string, boolean>();

const push = <K, V>(lists: Map<K, V[]>, key: K, value: V): void => {
  const list = lists.get(key);
  if (list) list.push(value);
  else lists.set(key, [value]);
};
const once = <T>(make: () => T): (() => T) => {
  let made: { value: T } | undefined;
  return () => (made ??= { value: make() }).value;
};

/** Valid ISO date string as `TieSchema` accepts (`2019`, `2019-03`, `2019-03-12`). */
function isIsoDate(value: string): boolean {
  let ok = ISO_DATE_CACHE.get(value);
  if (ok === undefined) {
    const read = readWrittenDate(value);
    ok = !!read && "at" in read && read.at === value;
    if (ISO_DATE_CACHE.size < 4096) ISO_DATE_CACHE.set(value, ok);
  }
  return ok;
}

const trimmedString = (value: unknown): string | undefined => {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length ? trimmed : undefined;
};

const parseObject = (json: string): Record<string, unknown> | null => {
  try {
    const parsed = JSON.parse(json) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};

/** Fast structural equivalent of `TieSchema` restricted to skill -> work ties. */
function parseTie(raw: unknown): FlatTie | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (obj.do !== "tie" || typeof obj.kind !== "string" || !SKILLS.has(obj.kind)) return null;
  for (const k in obj) {
    if (k !== "do" && k !== "kind" && k !== "name" && k !== "to" && k !== "employer") return null;
  }
  const nearName = trimmedString(obj.name);
  if (!nearName) return null;
  if (obj.employer !== undefined && !trimmedString(obj.employer)) return null;

  const toRaw = obj.to;
  if (!toRaw || typeof toRaw !== "object" || Array.isArray(toRaw)) return null;
  const to = toRaw as Record<string, unknown>;
  if (typeof to.kind !== "string" || !WORKS.has(to.kind)) return null;
  for (const k in to) {
    if (k !== "kind" && k !== "name" && k !== "employer" && k !== "from" && k !== "issuer" && k !== "credentialId") return null;
  }
  const farName = trimmedString(to.name);
  if (!farName) return null;
  let farEmployer: string | null = null;
  if (to.employer !== undefined) {
    const emp = trimmedString(to.employer);
    if (!emp) return null;
    farEmployer = emp;
  }
  let from: string | null = null;
  if (to.from !== undefined) {
    const f = trimmedString(to.from);
    if (!f || !isIsoDate(f)) return null;
    from = f;
  }
  if (to.issuer !== undefined && !trimmedString(to.issuer)) return null;
  if (to.credentialId !== undefined && !trimmedString(to.credentialId)) return null;

  return {
    nearKind: obj.kind as CareerNodeKind,
    nearName,
    farKind: to.kind as CareerNodeKind,
    farName,
    farEmployer,
    from,
  };
}

/** The first day after a date: `2012` ends where `2013` begins. */
function dayAfter(date: string): string {
  const [year, month, day] = date.slice(0, 10).split("-").map(Number) as [number, number?, number?];
  const next = new Date(0);
  next.setUTCFullYear(day ? year : month ? year : year + 1, day ? month! - 1 : month ?? 0, day ? day + 1 : 1);
  return next.toISOString().slice(0, 10);
}

/** Everything both functions and the routes give, from one read. */
export interface AllSpans { spans: Span[]; undrawn: Span[]; held: number; waiting: Span[]; /** The name of each `skill`. */ names: Map<number, string> }

type Mode = "all" | "spans" | "waiting";

function computeSpans(db: DatabaseSync, mode: Mode): AllSpans {
  const needSpans = mode !== "waiting";
  const needWaiting = mode !== "spans";

  // Load nodes without reading raw `confirmation_state`: all state decisions come from src/state.ts.
  const shown = factsShown(db), unsaid = new Set<number>();
  const allNodes = (db.prepare("SELECT id, kind, name, attributes, valid_from, valid_to, invalidated_at FROM career_nodes").all() as unknown as NodeRow[]).map((node) => {
    const held = shown.datesHeld(node);
    if (held.from || held.to) unsaid.add(node.id);
    return shown.dates(node);
  });
  const byId = new Map<number, NodeRow>();
  for (const node of allNodes) byId.set(node.id, node);

  // Single-pass batched edge states, standing evidence, and shared node state/hold context via src/state.ts.
  // For reader "owner" with no `sees` filter, `edgesShown(db, "owner")` is exactly `counted(stated) || stated.state === "waits"`
  // for every existing edge in `career_edges` (see src/state.ts:edgesShown).
  const snapshot = careerStateSnapshot(db);
  const byEdge = snapshot.edgeStates;
  const shows = (edgeId: number): boolean => {
    const stated = byEdge.get(edgeId);
    return !!stated && (counted(stated) || stated.state === "waits");
  };
  const nodeStates = snapshot.nodeStates;
  const holds = snapshot.holds;
  const isHeld = (source: string): boolean => holds(source) !== null;
  const sourceKey = sourceKeyOf(db);
  const several = severalEmployers(db);
  const names = new Map<number, string>();
  const row = (id: number): NodeRow | undefined => byId.get(id);

  const nodeStateCache = new Map<number, PieceState>();
  const nodeState = (fact: NodeRow): PieceState => {
    if (fact.invalidated_at !== null) return "denied";
    let state = nodeStateCache.get(fact.id);
    if (state === undefined) {
      state = nodeStates({ nodeId: fact.id }).state;
      nodeStateCache.set(fact.id, state);
    }
    return state;
  };
  /** Withdrawn, or the owner said no: as if it were not there. */
  const gone = (fact: NodeRow): boolean => nodeState(fact) === "denied";
  /** A fact known only from what is held: invisible in spans and waiting ties alike. One whose source is only gone is shown. */
  const heldNodes = new Map<number, boolean>();
  const nodeHeld = (fact: NodeRow): boolean => {
    let held = heldNodes.get(fact.id);
    if (held === undefined) heldNodes.set(fact.id, (held = fact.invalidated_at === null && factHidden(nodeStates, fact.id)));
    return held;
  };

  // Only live employers enter `employerKeys`: held and withdrawn employers never leak aliases or shadow live ones.
  const employerKeys = new Map<string, string>();
  const liveEmployers: Array<{ node: NodeRow; canonical: string }> = [];
  for (const node of allNodes) {
    if (node.kind !== "employer" || gone(node) || nodeHeld(node)) continue;
    const key = careerNodeKey("employer", node.name);
    let canonical = employerKeys.get(key);
    if (canonical === undefined) {
      canonical = `node:${node.id}`;
      employerKeys.set(key, canonical);
    }
    liveEmployers.push({ node, canonical });
  }
  for (const { node, canonical } of liveEmployers) {
    if (!node.attributes.includes("aliases")) continue;
    const attr = parseObject(node.attributes);
    if (attr && Array.isArray(attr.aliases)) {
      for (const alias of attr.aliases) {
        if (typeof alias !== "string") continue;
        const aliasKey = careerNodeKey("employer", alias);
        if (!employerKeys.has(aliasKey)) employerKeys.set(aliasKey, canonical);
      }
    }
  }
  const byKey = new Map<string, NodeRow[]>();
  const keyCaches = new Map<CareerNodeKind, Map<string, string>>();
  const keyOf = (kind: CareerNodeKind, name: string): string => {
    let cache = keyCaches.get(kind);
    if (!cache) keyCaches.set(kind, (cache = new Map()));
    let found = cache.get(name);
    if (found === undefined) {
      const key = careerNodeKey(kind, name);
      found = kind === "employer" ? employerKeys.get(key) ?? key : key;
      cache.set(name, found);
    }
    return found;
  };
  for (const node of allNodes) {
    if (!SKILLS.has(node.kind) && !WORKS.has(node.kind)) continue;
    push(byKey, `${node.kind}:${keyOf(node.kind, node.name)}`, node);
  }

  // ---- the years of a work ----
  const at = once(() => employers(snapshot.edges, byId, employerKeys, shows, (edgeId) => byEdge.get(edgeId)?.state === "denied", (fact) => gone(fact) || nodeHeld(fact)));
  const rolesAt = once(() => {
    const roles = new Map<number, NodeRow[]>();
    for (const [fact, where] of at()) {
      const role = row(fact)!;
      if (role.kind === "role" && !gone(role) && !nodeHeld(role)) for (const employer of where) push(roles, employer, role);
    }
    return roles;
  });
  const datesCache = new Map<number, FactDates>();
  const dates = (fact: NodeRow): FactDates => {
    let found = datesCache.get(fact.id);
    if (!found) {
      found = datesOfRow(fact, several);
      datesCache.set(fact.id, found);
    }
    return found;
  };
  const stays = new Map<number, Time[]>();
  /** The stays at an employer: its dated roles, joined where they touch or overlap. Without a dated role, its own years. */
  function staysAt(employer: NodeRow): Time[] {
    let blocks = stays.get(employer.id);
    if (blocks) return blocks;
    blocks = joined((rolesAt().get(employer.id) ?? []).map(dates).filter((one) => one.from !== null));
    if (!blocks.length) {
      const { from, to, end } = dates(employer);
      if (from) blocks = [{ from, to, end, draw: "outline" }];
    }
    stays.set(employer.id, blocks);
    return blocks;
  }
  const times = new Map<number, Time>();
  /** When a work was, and how that is drawn. Its own years; an undated project or client lies somewhere in the one stay it belongs to. */
  function timeOf(work: NodeRow): Time {
    let time = times.get(work.id);
    if (time) return time;
    const { from, to, end } = dates(work);
    if (work.kind === "employer") {
      const blocks = staysAt(work);
      time = blocks.length === 1 ? blocks[0]! : blocks.length ? NOWHERE : { from, to, end, draw: "none" };
    } else if (from || to || work.kind === "role") {
      time = { from, to, end, draw: !from ? "none" : work.kind === "role" ? "outline" : "filled" };
    } else {
      const where = [...(at().get(work.id) ?? [])].map((id) => row(id)!).filter((one) => !gone(one) && !nodeHeld(one));
      const blocks = where.length === 1 ? staysAt(where[0]!) : [];
      time = blocks.length === 1 ? { ...blocks[0]!, draw: "outline_some" } : NOWHERE;
    }
    times.set(work.id, time);
    return time;
  }
  /** Whether a date that timeOf() would have read is on file and not shown. */
  const datesKept = (work: NodeRow): boolean =>
    unsaid.size > 0 &&
    (unsaid.has(work.id) ||
      (work.kind === "employer"
        ? (rolesAt().get(work.id) ?? []).some((role) => unsaid.has(role.id))
        : work.kind !== "role" && timeOf(work).draw !== "filled" && [...(at().get(work.id) ?? [])].some((id) => unsaid.has(id) || (rolesAt().get(id) ?? []).some((role) => unsaid.has(role.id)))));

  // ---- what is on file ----
  type Pair = { skill: NodeRow; work: NodeRow; edges: Array<{ id: number; stated: Stated }>; suggestion: number | null };
  const pairs = new Map<string, Pair>(), denied = new Set<string>();
  const pairSkills = new Set<number>(), pairWorks = new Set<number>();
  let held = 0;
  // Every edge between a skill and a work, whichever way round an older program wrote it.
  for (let ei = 0; ei < snapshot.edges.length; ei += 1) {
    const edge = snapshot.edges[ei]!;
    if (edge.relation !== "uses_skill" && edge.relation !== "practiced_in") continue;
    const a = row(edge.a), b = row(edge.b);
    const skill = a && SKILLS.has(a.kind) ? a : b && SKILLS.has(b.kind) ? b : undefined;
    const work = a && WORKS.has(a.kind) ? a : b && WORKS.has(b.kind) ? b : undefined;
    if (!skill || !work || gone(skill) || gone(work)) continue;
    const stated = byEdge.get(edge.id)!, key = `${skill.id}|${work.id}`;
    if (!shows(edge.id)) {
      if (stated.state === "held") held += 1;
      else if (stated.state === "denied") denied.add(key);
      continue;
    }
    if (nodeHeld(skill) || nodeHeld(work)) {
      held += 1;
      continue;
    }
    let pair = pairs.get(key);
    if (!pair) {
      pair = { skill, work, edges: [], suggestion: null };
      pairs.set(key, pair);
      pairSkills.add(skill.id);
      pairWorks.add(work.id);
    }
    pair.edges.push({ id: edge.id, stated });
  }

  // ---- what waits ----
  const onFileCache = new Map<string, { live: NodeRow[]; known: boolean }>();
  const onFile = (kind: CareerNodeKind, key: string): { live: NodeRow[]; known: boolean } => {
    const cacheKey = `${kind}\0${key}`;
    let res = onFileCache.get(cacheKey);
    if (!res) {
      const raw = byKey.get(`${kind}:${key}`) ?? [];
      const visible = raw.filter((fact) => !nodeHeld(fact));
      res = { live: visible.filter((fact) => !gone(fact)), known: visible.length > 0 };
      onFileCache.set(cacheKey, res);
    }
    return res;
  };
  const canonicalEmployer = (empId: number): string => {
    const emp = row(empId);
    return emp ? keyOf("employer", emp.name) : `node:${empId}`;
  };
  const employersOfFact = (id: number): ReadonlySet<string> | string | null => {
    const set = at().get(id);
    if (!set || !set.size) return null;
    if (set.size === 1) {
      for (const empId of set) return canonicalEmployer(empId);
    }
    const keys = new Set<string>();
    for (const empId of set) keys.add(canonicalEmployer(empId));
    return keys;
  };
  const filedCache = new Map<string, Filed[]>();
  const filed = (kind: CareerNodeKind, key: string): Filed[] => {
    const cacheKey = `${kind}\0${key}`;
    let found = filedCache.get(cacheKey);
    if (!found) {
      found = onFile(kind, key).live.map((fact) => {
        const { from, to } = dates(fact);
        return { fact, employers: employersOfFact(fact.id), from, to, fromFirst: from ? firstDay(from) : null, toLast: to ? lastDay(to) : null };
      });
      filedCache.set(cacheKey, found);
    }
    return found;
  };
  const templateCache = new Map<string, StayTemplate[]>();
  /** Reusable read-only stay templates on file under one name. */
  const templatesNamed = (kind: CareerNodeKind, key: string): StayTemplate[] => {
    const cacheKey = `${kind}\0${key}`;
    let templates = templateCache.get(cacheKey);
    if (!templates) {
      templates = filed(kind, key).flatMap((one) => {
        if (kind !== "employer") {
          const time = timeOf(one.fact);
          return [{ fact: one.fact, employers: one.employers, from: one.from, to: one.to, fromFirst: one.from ? firstDay(one.from) : null, toLast: one.to ? lastDay(one.to) : null, time }];
        }
        const blocks = staysAt(one.fact);
        return (blocks.length ? blocks : [timeOf(one.fact)]).map((time) => ({
          fact: one.fact,
          employers: one.employers,
          from: time.from,
          to: time.to,
          fromFirst: time.from ? firstDay(time.from) : null,
          toLast: time.to ? lastDay(time.to) : null,
          time,
        }));
      });
      templateCache.set(cacheKey, templates);
    }
    return templates;
  };

  // Which works on file could ever be asked about date conflicts.
  const workKeysOf = (ids: Iterable<number>): Set<string> => {
    const keys = new Set<string>();
    for (const id of ids) {
      const work = row(id);
      if (!work || gone(work) || nodeHeld(work)) continue;
      keys.add(`${work.kind}\0${keyOf(work.kind, work.name)}`);
      if (work.kind === "employer") {
        for (const role of rolesAt().get(work.id) ?? []) keys.add(`role\0${keyOf("role", role.name)}`);
      }
    }
    return keys;
  };
  const relevantWorkKeys = needWaiting
    ? workKeysOf(allNodes.filter((n) => WORKS.has(n.kind)).map((n) => n.id))
    : workKeysOf(pairWorks);

  const groups = new Map<string, Group>();
  const oldest = new Map<string, { id: number; name: string }>();
  const waiting: Span[] = [];
  const conflicts = new Set<number>();

  if (needWaiting || pairs.size > 0) {
    // Incremental year-conflict tracker: equivalent to `datesDisagree` (monotonic once two distinct 4-digit years appear).
    const yearsSeen = new Map<number, { fromYear: string | null; toYear: string | null }>();
    const recordDated = (one: Dated): void => {
      const workKey = `${one.kind}\0${one.nameKey}`;
      if (!relevantWorkKeys.has(workKey)) return;
      const stays = filed(one.kind, one.nameKey);
      if (!stays.length) {
        relevantWorkKeys.delete(workKey);
        return;
      }
      const employer = one.employer === null ? null : keyOf("employer", one.employer);
      let fitOnly: Filed | null = null;
      let fitCount = 0;
      let startOnly: Filed | null = null;
      let startCount = 0;
      for (let si = 0; si < stays.length; si += 1) {
        const stay = stays[si]!;
        if (!meetsEmployer(employer, stay.employers)) continue;
        if ((one.toLast !== null && stay.fromFirst !== null && one.toLast < stay.fromFirst) || (stay.toLast !== null && one.fromFirst !== null && stay.toLast < one.fromFirst)) continue;
        fitCount += 1;
        if (fitCount === 1) fitOnly = stay;
        if (one.from !== null && stay.from !== null && startsMeet(one.from, stay.from)) {
          startCount += 1;
          if (startCount === 1) startOnly = stay;
        }
      }
      const only = startCount > 0 ? (startCount === 1 ? startOnly : null) : fitCount === 1 ? fitOnly : null;
      if (!only || conflicts.has(only.fact.id)) return;
      let seen = yearsSeen.get(only.fact.id);
      if (!seen) {
        seen = { fromYear: yearOf(only.from), toYear: yearOf(only.to) };
        yearsSeen.set(only.fact.id, seen);
      }
      const fy = yearOf(one.from);
      const ty = yearOf(one.to);
      let disagreed = false;
      if (fy !== null) {
        if (seen.fromYear === null) seen.fromYear = fy;
        else if (seen.fromYear !== fy) disagreed = true;
      }
      if (!disagreed && ty !== null) {
        if (seen.toYear === null) seen.toYear = ty;
        else if (seen.toYear !== ty) disagreed = true;
      }
      if (disagreed) {
        conflicts.add(only.fact.id);
        yearsSeen.delete(only.fact.id);
        if (stays.every((s) => conflicts.has(s.fact.id))) relevantWorkKeys.delete(workKey);
      }
    };
    const seenDated = new Set<string>();
    const addDated = (d: Dated, key: string): void => {
      if (seenDated.has(key)) return;
      seenDated.add(key);
      recordDated(d);
    };
    const resolveTie = (flat: FlatTie): ResolvedTie | typeof SKIP_TIE => {
      const near = keyOf(flat.nearKind, flat.nearName);
      const nearOnFile = onFile(flat.nearKind, near);
      if (nearOnFile.known && !nearOnFile.live.length) return SKIP_TIE;
      const skillFact = nearOnFile.live[0];
      if (!needWaiting && (!skillFact || !pairSkills.has(skillFact.id))) return SKIP_TIE;
      const far = keyOf(flat.farKind, flat.farName);
      const farOnFile = onFile(flat.farKind, far);
      if (farOnFile.known && !farOnFile.live.length) return SKIP_TIE;
      if (!needWaiting) {
        let hasPair = false;
        const sid = skillFact!.id;
        for (let i = 0; i < farOnFile.live.length; i += 1) {
          const workId = farOnFile.live[i]!.id;
          if (pairWorks.has(workId) && pairs.has(`${sid}|${workId}`)) { hasPair = true; break; }
        }
        if (!hasPair) return SKIP_TIE;
      }
      const skillKey = `${flat.nearKind}|${near}`;
      const groupKey = `${skillKey}|${flat.farKind}|${far}`;
      const employer = flat.farEmployer === null ? null : keyOf("employer", flat.farEmployer);
      const from = flat.from;
      return {
        kind: "tie",
        skillKey,
        skillFact,
        groupKey,
        nearName: flat.nearName,
        farKind: flat.farKind,
        farKey: far,
        farName: flat.farName,
        employer,
        from,
        fromFirst: from ? firstDay(from) : null,
      };
    };

    type ParsedWhat = ResolvedTie | typeof SKIP_TIE | { kind: "dated"; dated: Dated; key: string } | null;
    const parsedCache = new Map<string, ParsedWhat>();
    const parseWhatObj = (obj: unknown): ParsedWhat => {
      if (!obj || typeof obj !== "object" || Array.isArray(obj)) return null;
      const rec = obj as { do?: unknown; kind?: unknown; name?: unknown; employer?: unknown; from?: unknown; to?: unknown };
      if (rec.do === "tie") {
        const flat = parseTie(obj);
        return flat ? resolveTie(flat) : null;
      }
      if (rec.do === "fact" && typeof rec.kind === "string" && WORKS.has(rec.kind) && typeof rec.name === "string") {
        if (relevantWorkKeys.size === 0) return null;
        const nameKey = keyOf(rec.kind as CareerNodeKind, rec.name);
        if (!relevantWorkKeys.has(`${rec.kind}\0${nameKey}`)) return null;
        const from = rec.from === undefined ? null : dateOf(rec.from);
        const to = rec.to === undefined ? null : dateOf(rec.to);
        if (from || to) {
          const employer = rec.kind === "employer" ? null : typeof rec.employer === "string" ? rec.employer : null;
          return {
            kind: "dated",
            dated: { kind: rec.kind as CareerNodeKind, name: rec.name, nameKey, employer, from, to, fromFirst: from ? firstDay(from) : null, toLast: to ? lastDay(to) : null },
            key: `${rec.kind}\0${nameKey}\0${employer ?? ""}\0${from ?? ""}\0${to ?? ""}`,
          };
        }
      }
      return null;
    };
    const parseWhatStr = (what: string, checked = false): ParsedWhat => {
      const isTieOrEscaped = what.includes('"tie"') || what.includes("\\u");
      if (isTieOrEscaped) {
        const cached = parsedCache.get(what);
        if (cached !== undefined) return cached;
        let parsed: ParsedWhat;
        try {
          parsed = parseWhatObj(JSON.parse(what));
        } catch {
          parsed = null;
        }
        parsedCache.set(what, parsed);
        return parsed;
      }
      if (relevantWorkKeys.size === 0) return null;
      if (!checked && !what.includes('"from"') && !what.includes('"to"')) return null;
      if (!what.includes('"role"') && !what.includes('"project"') && !what.includes('"client"') && !what.includes('"employer"')) return null;
      try {
        return parseWhatObj(JSON.parse(what));
      } catch {
        return null;
      }
    };

    const addTieSource = (claim: Claim, id: number, source: string): void => {
      claim.sources.push(source);
      if (claim.bestRank === 0) return;
      const sourceLink = SOURCE_LINK.test(source) ? source : null;
      const rank = linkRank(sourceLink);
      if (rank < claim.bestRank) {
        claim.bestRank = rank;
        claim.bestId = id;
        claim.bestLink = sourceLink;
      }
    };

    const recordTie = (resolved: ResolvedTie, id: number, singleSource: string | null, multiSources: readonly Held[] | null): void => {
      if (needWaiting && !resolved.skillFact && !oldest.has(resolved.skillKey)) oldest.set(resolved.skillKey, { id, name: resolved.nearName });
      let found = groups.get(resolved.groupKey);
      let claim: Claim | undefined;
      if (!found) {
        claim = {
          employer: resolved.employer,
          from: resolved.from,
          fromFirst: resolved.fromFirst,
          minId: id,
          viaName: resolved.farName,
          sources: [],
          bestRank: 4,
          bestId: id,
          bestLink: null,
        };
        found = { skillKey: resolved.skillKey, skillFact: resolved.skillFact, far: resolved.farKind, name: resolved.farKey, claims: [claim] };
        groups.set(resolved.groupKey, found);
      } else {
        const claims = found.claims;
        for (let i = 0; i < claims.length; i += 1) {
          const existing = claims[i]!;
          if (existing.employer === resolved.employer && existing.from === resolved.from) {
            claim = existing;
            break;
          }
        }
        if (!claim) {
          claim = {
            employer: resolved.employer,
            from: resolved.from,
            fromFirst: resolved.fromFirst,
            minId: id,
            viaName: resolved.farName,
            sources: [],
            bestRank: 4,
            bestId: id,
            bestLink: null,
          };
          claims.push(claim);
        }
      }
      if (needWaiting) {
        if (singleSource !== null) {
          addTieSource(claim, id, singleSource);
        } else if (multiSources) {
          for (let i = 0; i < multiSources.length; i += 1) addTieSource(claim, id, multiSources[i]!.source);
        }
      }
    };

    const suggStmt = db.prepare(
      `SELECT id, from_source, what, NULLIF(sources, '[]') AS sources
       FROM suggestions
       WHERE state = 'waiting'
         AND (
           instr(what, '"tie"') OR instr(what, '"from"') OR instr(what, '"to"') OR instr(what, '\\u')
           OR (sources <> '[]' AND (instr(sources, '"change"') OR instr(sources, '\\u')))
         )
       ORDER BY id`,
    );
    suggStmt.setReturnArrays(true);
    const suggRows = suggStmt.all() as unknown as Array<[number, string, string, string | null]>;
    for (let ri = 0; ri < suggRows.length; ri += 1) {
      const r = suggRows[ri]!;
      const rId = r[0];
      const rFrom = r[1];
      const rWhat = r[2];
      const rSources = r[3];
      if (rSources === null) {
        const parsed = parseWhatStr(rWhat, true);
        if (!parsed || parsed.kind === "skip") continue;
        if (parsed.kind === "dated" && seenDated.has(parsed.key)) continue;
        if (isHeld(rFrom)) continue;
        if (parsed.kind === "tie") recordTie(parsed, rId, rFrom, null);
        else addDated(parsed.dated, parsed.key);
        continue;
      }
      if (relevantWorkKeys.size === 0 && !rWhat.includes('"tie"') && !rWhat.includes("\\u") && !rSources.includes('"tie"') && !rSources.includes("\\u")) continue;
      const mayHaveChange = rSources.includes('"change"') || rSources.includes("\\u");
      if (!mayHaveChange) {
        const pre = parseWhatStr(rWhat);
        if (!pre || pre.kind === "skip" || (pre.kind === "dated" && seenDated.has(pre.key))) continue;
      }
      let parsedSources: unknown;
      try {
        parsedSources = JSON.parse(rSources);
      } catch {
        continue;
      }
      if (!Array.isArray(parsedSources)) continue;
      const kept: Held[] = [];
      let valid = true;
      for (let i = 0; i < parsedSources.length; i += 1) {
        const one = parsedSources[i];
        if (!one || typeof one !== "object" || Array.isArray(one) || typeof (one as { source?: unknown }).source !== "string") {
          valid = false;
          break;
        }
        kept.push(one as Held);
      }
      if (!valid) continue;
      if (!kept.length) {
        const parsed = parseWhatStr(rWhat);
        if (!parsed || parsed.kind === "skip") continue;
        if (parsed.kind === "dated" && seenDated.has(parsed.key)) continue;
        if (isHeld(rFrom)) continue;
        if (parsed.kind === "tie") recordTie(parsed, rId, rFrom, null);
        else addDated(parsed.dated, parsed.key);
        continue;
      }
      const free = kept.filter((one) => !isHeld(one.source));
      // With one of several held, only those that kept their own words speak: the row says what all say together.
      const allFree = free.length === kept.length;
      const speak = allFree ? free : free.filter((one) => one.change !== undefined);
      if (!speak.length) continue;
      const firstParsed = allFree ? parseWhatStr(rWhat) : parseWhatObj(speak[0]!.change);
      if (firstParsed?.kind === "skip") continue;
      if (firstParsed?.kind === "tie") {
        recordTie(firstParsed, rId, null, speak);
        continue;
      }
      if (allFree && !mayHaveChange) {
        if (firstParsed?.kind === "dated") addDated(firstParsed.dated, firstParsed.key);
        continue;
      }
      for (const one of speak) {
        const parsed = one.change === undefined ? parseWhatStr(rWhat) : parseWhatObj(one.change);
        if (parsed?.kind === "dated") addDated(parsed.dated, parsed.key);
      }
    }
  }

  /** An employer's years are those of its roles, so their conflicts are its own. */
  const disputed = (work: NodeRow): boolean => conflicts.has(work.id) || (work.kind === "employer" && (rolesAt().get(work.id) ?? []).some((role) => conflicts.has(role.id)));

  for (const group of groups.values()) {
    const fact = group.skillFact;
    const first = fact ? undefined : oldest.get(group.skillKey)!;
    const skill = fact ? fact.id : -first!.id;
    const stays = placed(group.claims, templatesNamed(group.far, group.name));
    for (let si = 0; si < stays.length; si += 1) {
      const stay = stays[si]!;
      let oldestLine = stay.lines[0]!;
      for (let i = 1; i < stay.lines.length; i += 1) {
        if (stay.lines[i]!.minId < oldestLine.minId) oldestLine = stay.lines[i]!;
      }
      const workFact = stay.fact;
      const key = workFact ? `${skill}|${workFact.id}` : "";
      const pair = workFact ? pairs.get(key) : undefined;
      // The edge says it already, or the owner said no to it.
      if (pair) {
        if (pair.suggestion === null || oldestLine.minId < pair.suggestion) pair.suggestion = oldestLine.minId;
        continue;
      }
      if (!needWaiting || (workFact && denied.has(key))) continue;
      names.set(skill, fact ? fact.name : first!.name);
      let conflict = !!workFact && disputed(workFact);
      if (!conflict && !stay.loose) {
        let firstYear: string | null = stay.from ? stay.from.slice(0, 4) : null;
        for (let i = 0; i < stay.lines.length; i += 1) {
          const lineFrom = stay.lines[i]!.from;
          if (lineFrom === null) continue;
          const year = lineFrom.slice(0, 4);
          if (firstYear === null) firstYear = year;
          else if (year !== firstYear) { conflict = true; break; }
        }
      }
      const d = drawn(stay, group.far);
      const t = toldClaims(stay.lines, sourceKey);
      waiting.push({
        skill,
        from: d.from,
        to: d.to,
        end: d.end,
        draw: d.draw,
        work: workFact ? workFact.id : -oldestLine.minId,
        via: workFact ? link(workFact.id) : `sosia:suggestion/${oldestLine.minId}`,
        viaName: workFact ? workFact.name : oldestLine.viaName,
        state: "waits",
        fromGigradar: false,
        conflict,
        edge: null,
        suggestion: oldestLine.minId,
        sources: t.sources,
        paper: t.paper,
        ...(workFact && datesKept(workFact) ? { datesHeld: true as const } : {}),
      });
    }
  }

  const spans: Span[] = [], undrawn: Span[] = [];
  if (needSpans) {
    const emptyEvidence: readonly StandingEdgeEvidence[] = [];
    for (const { skill, work, edges, suggestion } of pairs.values()) {
      // An older program may have written the pair twice: one span, in the surest state.
      let best = edges[0]!;
      if (edges.length > 1) {
        let bestSure = sureness(best.stated);
        for (let i = 1; i < edges.length; i += 1) {
          const s = sureness(edges[i]!.stated);
          if (s < bestSure) { best = edges[i]!; bestSure = s; }
        }
      }
      const { id, stated } = best, time = timeOf(work), state = stateIn(stated);
      names.set(skill.id, skill.name);
      // The owner's own yes to a job fills it (the story's first criterion); every other tie to a job is an outline.
      const draw = work.kind === "role" && time.draw === "outline" && state === "yes" ? "filled" : time.draw;
      const said = edges.length === 1
        ? (snapshot.edgeEvidence.get(edges[0]!.id) ?? emptyEvidence)
        : edges.flatMap((edge) => snapshot.edgeEvidence.get(edge.id) ?? emptyEvidence);
      const t = told(said, sourceKey);
      (draw === "none" ? undrawn : spans).push({
        skill: skill.id,
        from: time.from,
        to: time.to,
        end: time.end,
        draw,
        work: work.id,
        via: link(work.id),
        viaName: work.name,
        state,
        fromGigradar: stated.state === "gigradar",
        conflict: disputed(work),
        edge: id,
        suggestion,
        sources: t.sources,
        paper: t.paper,
        ...(datesKept(work) ? { datesHeld: true as const } : {}),
      });
    }
  }
  return { spans, undrawn, held, waiting, names };
}

/**
 * Read-only cache per unchanged connection, matching `src/paper-held.ts`: invalidated by `data_version:total_changes`
 * and bypassed inside transactions so rollbacks can never serve stale results.
 */
const keptSpans = new WeakMap<DatabaseSync, { print: string; value: AllSpans }>();
function cachedAllSpans(db: DatabaseSync): AllSpans {
  if (db.isTransaction) return computeSpans(db, "all");
  const { version } = db.prepare("SELECT data_version AS version FROM pragma_data_version").get() as { version: number };
  const print = `${version}:${(db.prepare("SELECT total_changes() AS n").get() as { n: number }).n}`;
  const last = keptSpans.get(db);
  if (last?.print === print) return last.value;
  const value = computeSpans(db, "all");
  keptSpans.set(db, { print, value });
  return value;
}

export function allSpans(db: DatabaseSync): AllSpans {
  const all = cachedAllSpans(db);
  return { spans: [...all.spans], undrawn: [...all.undrawn], held: all.held, waiting: [...all.waiting], names: new Map(all.names) };
}

/** The spans of what is on file: every edge between a skill and a work that the owner sees. `held`: edges left out. */
export function spans(db: DatabaseSync): { spans: Span[]; undrawn: Span[]; held: number } {
  const all = cachedAllSpans(db);
  return { spans: [...all.spans], undrawn: [...all.undrawn], held: all.held };
}
/** The spans of ties that still wait and that no edge says yet, one for each stay they name. Never part of `spans`: nobody may take one for a fact. */
export const waitingSpans = (db: DatabaseSync): Span[] => [...cachedAllSpans(db).waiting];

/** A piece of GigRadar's waits for the owner too, unless a pass took it in. */
const stateIn = ({ state, takenIn }: Stated): State => (state !== "gigradar" ? state : takenIn ? "taken_in" : "waits");
const sureness = (stated: Stated): number => {
  const s = stateIn(stated);
  return s === "yes" ? 0 : s === "taken_in" ? 1 : 2;
};

const linkRank = (source: string | null): number => {
  if (source === null) return 3;
  const paper = PAPER.exec(source);
  return paper ? (paper[1] ? 0 : 1) : 2;
};

/** How many distinct sources say it, and where it is best read: a paper with its line, then any paper, then the rest. */
function told(said: readonly StandingEdgeEvidence[], sourceKey: (source: string, sourceKind?: string) => string): Pick<Span, "sources" | "paper"> {
  if (said.length === 0) return { sources: 0, paper: null };
  if (said.length === 1) {
    const one = said[0]!;
    if (INTERNAL_SOURCE.test(one.source)) return { sources: 0, paper: null };
    return { sources: 1, paper: PAPER.test(one.source) ? one.source : `sosia:evidence/${one.id}` };
  }
  let bestLink: string | null = null, bestRank = 4, bestId = Infinity;
  const identities = new Set<string>();
  for (let i = 0; i < said.length; i += 1) {
    const one = said[i]!;
    if (INTERNAL_SOURCE.test(one.source)) continue;
    identities.add(sourceKey(one.source, one.kind));
    const linkStr = PAPER.test(one.source) ? one.source : `sosia:evidence/${one.id}`;
    const rank = linkRank(linkStr);
    if (rank < bestRank || (rank === bestRank && one.id < bestId)) { bestRank = rank; bestId = one.id; bestLink = linkStr; }
  }
  return { sources: identities.size, paper: bestLink };
}

function toldClaims(lines: readonly Claim[], sourceKey: (source: string, sourceKind?: string) => string): Pick<Span, "sources" | "paper"> {
  if (lines.length === 1 && lines[0]!.sources.length === 1) {
    return { sources: 1, paper: lines[0]!.bestLink };
  }
  let bestLink: string | null = null, bestRank = 4, bestId = Infinity;
  const identities = new Set<string>();
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    if (line.bestRank < bestRank || (line.bestRank === bestRank && line.bestId < bestId)) {
      bestRank = line.bestRank;
      bestId = line.bestId;
      bestLink = line.bestLink;
    }
    const sources = line.sources;
    for (let j = 0; j < sources.length; j += 1) {
      identities.add(sourceKey(sources[j]!));
    }
  }
  return { sources: identities.size, paper: bestLink };
}

/** The years of a stay a tie names. A stay not on file, or on file without a start, has only the start the tie gives. */
function drawn(stay: Stay, kind: CareerNodeKind): Time {
  if (stay.time?.from) return stay.time;
  let from: string | null = null;
  for (const line of stay.lines) {
    if (line.from !== null && (from === null || line.from.length > from.length)) from = line.from;
  }
  const to = stay.to;
  if (!from || (to && lastDay(to) < firstDay(from))) return stay.time ?? NOWHERE;
  return { from, to, end: to ? "known" : stay.time?.end ?? "unknown", draw: kind === "role" || kind === "employer" ? "outline" : "filled" };
}

/** Dated roles as stays: what touches or overlaps is one. */
function joined(roles: Array<Pick<Span, "from" | "to" | "end">>): Time[] {
  // How far a role reaches: to its end, on and on, or only through the period it starts in.
  const reach = (role: (typeof roles)[number]): string => (role.end === "ongoing" ? "9999" : dayAfter(role.to ?? role.from!));
  const blocks: Array<{ time: Time; until: string }> = [];
  for (const role of [...roles].sort((a, b) => firstDay(a.from!).localeCompare(firstDay(b.from!)))) {
    const last = blocks.at(-1), until = reach(role);
    if (!last || firstDay(role.from!) > last.until) {
      blocks.push({ time: { from: role.from, to: role.to, end: role.end, draw: "outline" }, until });
      continue;
    }
    // Of two that reach equally far, the one with an end on file says it.
    if (until > last.until || (until === last.until && last.time.end === "unknown")) {
      last.until = until;
      last.time.to = role.to;
      last.time.end = role.end;
    }
  }
  return blocks.map((block) => block.time);
}

/** The employers of each role, project and client: by the edges the owner sees, else the one the fact itself names. */
function employers(
  edges: readonly CareerEdgeSummary[],
  byId: ReadonlyMap<number, NodeRow>,
  employerKeys: ReadonlyMap<string, string>,
  shows: (edgeId: number) => boolean,
  isDenied: (edgeId: number) => boolean,
  hidden: (fact: NodeRow) => boolean,
): Map<number, Set<number>> {
  const found = new Map<number, Set<number>>(), no = new Set<string>();
  for (let i = 0; i < edges.length; i += 1) {
    const edge = edges[i]!;
    if (edge.relation !== "role_at" && edge.relation !== "part_of" && edge.relation !== "client_of") continue;
    const empRow = byId.get(edge.b);
    if (!empRow || empRow.kind !== "employer" || empRow.invalidated_at !== null || hidden(empRow)) continue;
    if (shows(edge.id)) {
      let set = found.get(edge.a);
      if (!set) found.set(edge.a, (set = new Set()));
      set.add(edge.b);
    } else if (isDenied(edge.id)) {
      no.add(`${edge.a}|${edge.b}`);
    }
  }
  for (const [id, row] of byId) {
    if (found.has(id) || row.invalidated_at || (row.kind !== "role" && row.kind !== "project") || !row.attributes.includes("suggestionEmployer")) continue;
    const said = parseObject(row.attributes);
    if (!said) continue;
    const named = typeof said.suggestionEmployerId === "number"
      ? `node:${said.suggestionEmployerId}`
      : typeof said.suggestionEmployer === "string"
        ? employerKeys.get(careerNodeKey("employer", said.suggestionEmployer))
        : undefined;
    const employer = named ? byId.get(Number(named.slice(5))) : undefined;
    if (employer?.kind === "employer" && !hidden(employer) && !no.has(`${id}|${employer.id}`)) found.set(id, new Set([employer.id]));
  }
  return found;
}

/** A work on file with its own years. */
interface Filed extends Dates { fact: NodeRow; employers: ReadonlySet<string> | string | null; fromFirst: string | null; toLast: string | null }
interface Dated extends Dates { kind: CareerNodeKind; name: string; nameKey: string; employer: string | null; fromFirst: string | null; toLast: string | null }

const DATE_CACHE = new Map<string, string | null>();
const dateOf = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  let cached = DATE_CACHE.get(value);
  if (cached === undefined) {
    const read = readWrittenDate(value);
    cached = read && "at" in read ? read.at : null;
    if (DATE_CACHE.size < 4096) DATE_CACHE.set(value, cached);
  }
  return cached;
};

const YEAR_CACHE = new Map<string, string | null>();
const yearOf = (value: string | null): string | null => {
  if (value === null) return null;
  let cached = YEAR_CACHE.get(value);
  if (cached === undefined) {
    const checked = checkedDate(value);
    cached = checked === null ? null : checked.slice(0, 4);
    if (YEAR_CACHE.size < 4096) YEAR_CACHE.set(value, cached);
  }
  return cached;
};

const mightMatter = (json: string): boolean =>
  json.includes('"tie"') || json.includes('"from"') || json.includes('"to"') || json.includes("\\u");

const meetsEmployer = (employer: string | null, stayEmployers: ReadonlySet<string> | string | null): boolean =>
  employer === null || stayEmployers === null || (typeof stayEmployers === "string" ? stayEmployers === employer : stayEmployers.has(employer));

const makeLine = (claim: Claim, unsure: boolean): Stay => ({
  fact: null,
  employers: claim.employer,
  from: claim.from,
  to: null,
  fromFirst: claim.fromFirst,
  toLast: null,
  time: null,
  lines: [claim],
  ...(unsure ? { loose: true as const } : {}),
});

const stayFromTemplate = (tpl: StayTemplate, lines: Claim[]): Stay => ({
  fact: tpl.fact,
  employers: tpl.employers,
  from: tpl.from,
  to: tpl.to,
  fromFirst: tpl.fromFirst,
  toLast: tpl.toLast,
  time: tpl.time,
  lines,
});

/** Those a claim could mean: its start agrees, else lies in the stay's years, else the stay has no start on file. */
function fittingStays<T extends { employers: ReadonlySet<string> | string | null; from: string | null; fromFirst: string | null; toLast: string | null }>(
  stays: readonly T[],
  { employer, from, fromFirst }: Claim,
): T[] {
  if (from === null) {
    const here: T[] = [];
    for (let i = 0; i < stays.length; i += 1) {
      const stay = stays[i]!;
      if (meetsEmployer(employer, stay.employers)) here.push(stay);
    }
    return here;
  }
  let exact: T[] | null = null, inside: T[] | null = null, undated: T[] | null = null;
  for (let i = 0; i < stays.length; i += 1) {
    const stay = stays[i]!;
    if (!meetsEmployer(employer, stay.employers)) continue;
    if (stay.from !== null) {
      if (startsMeet(from, stay.from)) {
        (exact ??= []).push(stay);
      } else if (!exact && stay.toLast !== null && stay.fromFirst !== null && stay.toLast >= fromFirst! && lastDay(from) >= stay.fromFirst) {
        (inside ??= []).push(stay);
      }
    } else if (!exact && !inside && (stay.toLast === null || stay.toLast >= fromFirst!)) {
      (undated ??= []).push(stay);
    }
  }
  return exact ?? inside ?? undated ?? [];
}

/**
 * Which stay each claim means (D82). First those with a start, the most exact first, then those without one. A claim joins
 * a stay only when exactly one fits; when two fit it is a line of its own. A stay that does not say its start, or its
 * employer, takes no claims that differ in it: those are stays of their own.
 */
function placed(claims: readonly Claim[], templates: readonly StayTemplate[]): Stay[] {
  // Fast path: a single claim needs no round sorting, cloning of untouched templates, or refusal checks.
  if (claims.length === 1) {
    const claim = claims[0]!;
    if (!templates.length) return [makeLine(claim, false)];
    const fit = fittingStays(templates, claim);
    if (fit.length === 1) return [stayFromTemplate(fit[0]!, [claim])];
    if (!fit.length) return [makeLine(claim, false)];
    const one = makeLine(claim, true);
    let onlyFact: NodeRow | null = fit[0]!.fact;
    for (let i = 1; i < fit.length; i += 1) {
      if (fit[i]!.fact !== onlyFact) { onlyFact = null; break; }
    }
    if (onlyFact !== null) one.fact = onlyFact;
    return [one];
  }

  const stays: Stay[] = new Array(templates.length);
  for (let i = 0; i < templates.length; i += 1) stays[i] = stayFromTemplate(templates[i]!, []);
  const loose: Stay[] = [];
  const refuses = new Set<Stay>();
  const hasOpenStay = (): boolean => {
    for (let i = 0; i < stays.length; i += 1) {
      const s = stays[i]!;
      if (!refuses.has(s) && (s.employers === null || s.from === null)) return true;
    }
    return false;
  };
  const fitAllowed = (claim: Claim): Stay[] => {
    const rawFit = fittingStays(stays, claim);
    return refuses.size ? rawFit.filter((stay) => !refuses.has(stay)) : rawFit;
  };
  // Claims that ask for one stay (across any rounds) and differ in what it does not say cannot all be right.
  const checkRefusals = (candidates: readonly Claim[]): boolean => {
    if (!candidates.length || !hasOpenStay()) return false;
    const asked = new Map<Stay, Claim[]>();
    for (let i = 0; i < candidates.length; i += 1) {
      const claim = candidates[i]!;
      const fit = fitAllowed(claim);
      if (fit.length === 1) {
        const only = fit[0]!;
        if (only.employers === null || only.from === null) push(asked, only, claim);
      }
    }
    let added = false;
    for (const [stay, those] of asked) {
      if (stay.lines.length + those.length < 2) continue;
      if (stay.employers === null) {
        let firstEmp: string | null = null;
        let diffEmp = false;
        for (let i = 0; i < stay.lines.length && !diffEmp; i += 1) {
          const emp = stay.lines[i]!.employer;
          if (emp === null) continue;
          if (firstEmp === null) firstEmp = emp;
          else if (emp !== firstEmp) diffEmp = true;
        }
        for (let i = 0; i < those.length && !diffEmp; i += 1) {
          const emp = those[i]!.employer;
          if (emp === null) continue;
          if (firstEmp === null) firstEmp = emp;
          else if (emp !== firstEmp) diffEmp = true;
        }
        if (diffEmp) {
          refuses.add(stay);
          added = true;
          continue;
        }
      }
      if (stay.from === null) {
        const combined = stay.lines.length ? [...stay.lines, ...those] : those;
        let diffFrom = false;
        for (let i = 0; i < combined.length && !diffFrom; i += 1) {
          const a = combined[i]!.from;
          if (a === null) continue;
          for (let j = i + 1; j < combined.length; j += 1) {
            const b = combined[j]!.from;
            if (b !== null && !startsMeet(a, b)) { diffFrom = true; break; }
          }
        }
        if (diffFrom) {
          refuses.add(stay);
          added = true;
        }
      }
    }
    return added;
  };
  // Pre-check across all rounds before attaching to any open template stay.
  while (checkRefusals(claims)) { /* fixed point: at most stays.length iterations */ }

  const r0: Claim[] = [], r1: Claim[] = [], r2: Claim[] = [], r3: Claim[] = [];
  for (let i = 0; i < claims.length; i += 1) {
    const claim = claims[i]!;
    if (claim.from !== null) (claim.employer !== null ? r0 : r1).push(claim);
    else (claim.employer !== null ? r2 : r3).push(claim);
  }
  const rounds = [r0, r1, r2, r3];
  for (let ri = 0; ri < 4; ri += 1) {
    const round = rounds[ri]!;
    if (!round.length) continue;
    if (round.length > 1) round.sort((a, b) => (b.from?.length ?? 0) - (a.from?.length ?? 0) || (`${a.from}|${a.employer}` < `${b.from}|${b.employer}` ? -1 : 1));
    while (checkRefusals(round)) { /* check stays created in earlier rounds too */ }
    for (let i = 0; i < round.length; i += 1) {
      const claim = round[i]!;
      const fit = fitAllowed(claim);
      if (fit.length === 1) fit[0]!.lines.push(claim);
      else if (fit.length) loose.push(makeLine(claim, true));
      else stays.push(makeLine(claim, false));
    }
  }
  // One work on file, but not which of its stays: the work is certain, its years are not.
  for (let i = 0; i < loose.length; i += 1) {
    const one = loose[i]!;
    const matched = fittingStays(stays, one.lines[0]!);
    let onlyFact: NodeRow | null = null;
    let ok = matched.length > 0;
    for (let j = 0; j < matched.length; j += 1) {
      const stay = matched[j]!;
      if (stay.fact === null) { ok = false; break; }
      if (onlyFact === null) onlyFact = stay.fact;
      else if (onlyFact !== stay.fact) { ok = false; break; }
    }
    if (ok && onlyFact !== null) one.fact = onlyFact;
  }
  const result: Stay[] = [];
  for (let i = 0; i < stays.length; i += 1) if (stays[i]!.lines.length) result.push(stays[i]!);
  for (let i = 0; i < loose.length; i += 1) if (loose[i]!.lines.length) result.push(loose[i]!);
  return result;
}

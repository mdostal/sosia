// What comes up, how often, and with what. Plain reads of twin.db: nothing
// here writes, and nothing becomes true by being counted.
//
// A moment is one source at one time: one recording, or one document.
// Ten mentions in one call are one moment. A mention is the owner's own
// turn in a recording that is not held, or a piece of evidence that is not
// held, naming a fact by its whole name. A mention found by name is a
// mention, never proof: proof stays what the evidence says (src/twin.ts).
import type { DatabaseSync } from "node:sqlite";

import { type FactsShown, factsShown } from "./fact-shown.ts";
import { OWN_TYPING, sourceKeyOf } from "./distinct-sources.ts";

import { endOfPeriod, listCareerNodes, RATIONALE_RELATIONS, type CareerEdgeRelation, type CareerNode, type CareerNodeKind, type ConfirmationState } from "./graph/index.ts";
import { foldText, keyTokens } from "./graph/text-key.ts";
import { evidenceHolds, originOf, reasonShown } from "./held.ts";
import { sourceHolds, type Holds } from "./recording-hold.ts";
import { edgesShown, factHidden, statesFor, type PieceState } from "./state.ts";
import { standings, type Level, type Proof, type Standing } from "./twin.ts";

/** What a theme is, in the owner's words. Concepts and methodologies are skills; domains, study and courses are subjects. */
export type ThemeKind = "skill" | "role" | "subject" | "project";
const THEME_OF: Partial<Record<CareerNodeKind, ThemeKind>> = {
  skill: "skill",
  concept: "skill",
  methodology: "skill",
  role: "role",
  domain: "subject",
  education: "subject",
  coursework: "subject",
  project: "project",
};

/** Two mentions this many turns apart, or fewer, in one recording came up together. */
export const TURNS_APART = 10;
/** A document that names more themes than this is a list (a profile, a skills page), not a context, so it joins no pair. */
export const DOCUMENT_THEMES_MAX = 100;

export interface Moment {
  /** The recording's link, or the name of the document the evidence came from. */
  source: string;
  /** Opens with the door's `open`: a recording turn or a piece of evidence. */
  link: string;
  /** When it happened, or null: undated, never guessed. */
  date: string | null;
  mentions: number;
  /** "on the fact": evidence hangs on the fact. "by name": its name came up, which is a mention, never proof. */
  found: "on the fact" | "by name";
}

export interface Theme {
  link: string;
  kind: ThemeKind;
  factKind: CareerNodeKind;
  name: string;
  /** Dated moments by date, then undated ones. */
  moments: Moment[];
  /** How many different sources it came up in. */
  sources: number;
  first: string | null;
  last: string | null;
  /** The year it came up in most often, or null when no moment has a date. */
  peak: { year: string; moments: number } | null;
  undated: number;
  // The four values, kept apart and never mixed into one score.
  level: Level | null;
  proof: Proof;
  /** When it was last used, or null: unknown. */
  lastUsed: string | null;
  /** There is a level, or a last use, that only a held paper says: then null is "not shown". */
  levelNotShown?: true;
  lastUsedNotShown?: true;
  confirmed: boolean;
  answer: Standing["answer"];
  strong: boolean;
}

/** The rule for strong, as the screen says it. isStrong() is the same rule in code. */
export const STRONG_RULE = "Strong means proof 2 or more, the owner's yes, nothing against it, and moments in at least 3 sources.";

/** The one rule for strong. A mention counts toward sources, never toward proof. */
export function isStrong(theme: { proof: number; confirmed: boolean; answer?: string; sources: number }): boolean {
  const against = theme.answer === "disputed" || theme.answer === "denied by the owner" || theme.answer === "withdrawn";
  return theme.proof >= 2 && theme.confirmed && !against && theme.sources >= 3;
}

export type Reason =
  | { why: "same passage"; source: string; link: string; date: string | null }
  | { why: "within 10 turns"; source: string; link: string; date: string | null; turns: number }
  | { why: "same document"; source: string; link: string; other: string; date: null }
  | { why: "edge"; relation: CareerEdgeRelation; rationale: string | null; confirmation: ConfirmationState; state: PieceState; link: string }
  /** Reserved for search by meaning (so-04), and always marked as such. Not made by words alone. */
  | { why: "close in meaning"; link: string; marked: "by meaning, not by words" };

export interface Connection {
  a: { link: string; name: string; kind: ThemeKind };
  b: { link: string; name: string; kind: ThemeKind };
  reasons: Reason[];
}

interface Options {
  /** Only what happened by then. Undated moments cannot say, so they are left out. */
  until?: string;
  /** Filter evidence before choosing a representative of identical documents. */
  visible?: (link: string) => boolean;
  /** Counts what the owner said themselves as a source. A neighbour's answer does; the owner's own map does not. */
  ownWord?: boolean;
}

interface Mention {
  theme: number;
  source: string;
  identity?: string;
  link: string;
  date: string | null;
  onFact: boolean;
  /** Where in the source: a recording turn, or one piece of evidence. */
  place: { turn: number } | { evidence: number };
}

const hasTable = (db: DatabaseSync, table: string): boolean => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table));
const dateOf = (text: string | null): string | null => (text && /^\d{4}/.test(text.trim()) && !Number.isNaN(endOfPeriod(text.trim().slice(0, 10))) ? text.trim() : null);
const yearOf = (date: string): string => date.slice(0, 4);
/** The first instant a partial date can mean ("2019" is 1 January 2019). NaN when unreadable, which never compares as later. */
const startOf = (text: string): number => {
  const value = text.trim();
  return Date.parse(/^\d{4}$/.test(value) ? `${value}-01-01` : /^\d{4}-\d{2}$/.test(value) ? `${value}-01` : value);
};

/** Finds facts by their whole name in a text: the words of the name, in order, as whole words. */
class NameMatcher {
  private readonly byFirst = new Map<string, Array<{ id: number; words: string[] }>>();
  constructor(nodes: Iterable<{ id: number; name: string }>) {
    for (const node of nodes) {
      const words = keyTokens(foldText(node.name));
      if (!words.length) continue;
      const list = this.byFirst.get(words[0]!) ?? [];
      list.push({ id: node.id, words });
      this.byFirst.set(words[0]!, list);
    }
  }
  /** Each fact named in the text, with how many times. */
  find(text: string): Map<number, number> {
    const found = new Map<number, number>();
    const words = keyTokens(foldText(text));
    words.forEach((word, at) => {
      for (const name of this.byFirst.get(word) ?? []) {
        if (name.words.every((w, i) => words[at + i] === w)) found.set(name.id, (found.get(name.id) ?? 0) + 1);
      }
    });
    return found;
  }
}

export interface NamingTalk {
  title: string;
  /** The first turn of the owner's that names it. */
  link: string;
  /** The day, or null: never guessed. */
  date: string | null;
}

/**
 * The recordings in which the owner's own words name one thing, newest first, and how many more are held. By the same
 * rule as a theme's moments found by name: a mention, never proof. Of a held one nothing is given but the number.
 */
export function talksNaming(db: DatabaseSync, node: { id: number; name: string }, holds: Holds): { shown: NamingTalk[]; held: number } {
  if (!hasTable(db, "passages") || !hasTable(db, "episodes")) return { shown: [], held: 0 };
  const matcher = new NameMatcher([node]), first = new Map<number, number>();
  const word = keyTokens(foldText(node.name))[0];
  if (!word) return { shown: [], held: 0 };
  // Plain letters need no folding: most turns do not hold the word at all, and stay in the database.
  const near = db.prepare("SELECT recording_id, seq, text FROM passages WHERE own = 1 AND (instr(lower(text), ?) > 0 OR length(text) <> length(CAST(text AS BLOB))) ORDER BY recording_id, seq");
  for (const row of near.iterate(word) as Iterable<{ recording_id: number; seq: number; text: string }>) {
    if (first.has(row.recording_id)) continue;
    if (matcher.find(row.text).size) first.set(row.recording_id, row.seq);
  }
  const read = db.prepare("SELECT title, occurred_at FROM episodes WHERE id = ?");
  const shown: NamingTalk[] = [];
  let held = 0;
  for (const [id, seq] of first) {
    if (holds(`sosia:recording/${id}`) !== null) {
      held += 1;
      continue;
    }
    const row = read.get(id) as { title: string; occurred_at: string | null } | undefined;
    if (row) shown.push({ title: row.title, link: `sosia:recording/${id}#turn=${seq}`, date: dateOf(row.occurred_at)?.slice(0, 10) ?? null });
  }
  return { shown: shown.sort((a, b) => plain(b.date ?? "", a.date ?? "") || plain(a.link, b.link)), held };
}

/** Every mention of every current theme, from what may be shown. */
function gather(db: DatabaseSync, opts: Options): { nodes: Map<number, CareerNode>; mentions: Mention[]; counts: Map<string, number>; holds: Holds; states: ReturnType<typeof statesFor>; told: FactsShown } {
  const holds = sourceHolds(db), states = statesFor(db, holds), evidenceHeld = evidenceHolds(db, holds);
  const nodes = new Map<number, CareerNode>(), told = factsShown(db, { evHolds: evidenceHeld });
  for (const node of listCareerNodes({}, { db })) if (!node.invalidatedAt && THEME_OF[node.kind] && !factHidden(states, node.id)) nodes.set(node.id, told.node(node));
  const matcher = new NameMatcher(nodes.values());
  const mentions: Mention[] = [];
  /** How many mentions each (theme, source) holds. */
  const counts = new Map<string, number>();
  const sourceKey = sourceKeyOf(db);
  const add = (mention: Mention, times = 1, sourceKind?: string) => {
    if (opts.visible && !opts.visible(mention.link)) return;
    mention.identity = sourceKey(mention.source, sourceKind);
    mentions.push(mention);
    const key = `${mention.theme}\u0000${mention.identity}`;
    counts.set(key, (counts.get(key) ?? 0) + times);
  };

  const dates = new Map<number, string | null>();
  if (hasTable(db, "episodes")) {
    for (const row of db.prepare("SELECT id, occurred_at FROM episodes").iterate() as Iterable<{ id: number; occurred_at: string | null }>) dates.set(row.id, dateOf(row.occurred_at));
  }

  // The owner's own turns, in recordings that are not held. Other people's words are not the owner's.
  if (hasTable(db, "passages")) {
    const turns = db.prepare(
      `SELECT p.recording_id, p.seq, p.text FROM passages p
       WHERE p.own = 1
       ORDER BY p.recording_id, p.seq`,
    );
    for (const row of turns.iterate() as Iterable<{ recording_id: number; seq: number; text: string }>) {
      const source = `sosia:recording/${row.recording_id}`;
      if (holds(source) !== null) continue;
      for (const [theme, times] of matcher.find(row.text)) {
        add({ theme, source, link: `${source}#turn=${row.seq}`, date: dates.get(row.recording_id) ?? null, onFact: false, place: { turn: row.seq } }, times);
      }
    }
  }

  // Evidence that is not held: on a theme itself (or a version of it), and any theme its words name.
  const evidence = db.prepare(
    `SELECT e.id, e.target, e.source, e.source_kind, e.passage, e.stance, v.skill_id
     FROM career_evidence e LEFT JOIN career_skill_versions v ON e.target = 'version:' || v.id ORDER BY e.id`,
  );
  const origins = new Map<string, ReturnType<typeof originOf>>();
  for (const row of evidence.iterate() as Iterable<{ id: number; target: string; source: string; source_kind: Parameters<typeof originOf>[1]["sourceKind"]; passage: string; stance: string | null; skill_id: number | null }>) {
    if (evidenceHeld(row) !== null) continue;
    // Accepting a suggestion also writes the owner's yes. It adds proof, but the passage already counts.
    if (row.source_kind === "owner" && /^sosia:suggestion\/\d+$/.test(row.source)) continue;
    // The owner is no source on their own map. Who asks for a neighbour still counts it (`ownWord`).
    if (!opts.ownWord && OWN_TYPING.test(row.source)) continue;
    const originKey = `${row.source_kind}\u0000${row.source}`;
    let origin = origins.get(originKey);
    if (!origin) origins.set(originKey, (origin = originOf(db, { source: row.source, sourceKind: row.source_kind })));
    const recording = origin.from === "recording" ? Number(origin.link.split("/")[1]) : null;
    const source = origin.from === "recording" ? origin.link : row.source.replace(/^(sosia:document\/\d+)#(?:line|slide)=\d+$/, "$1");
    const date = recording === null ? null : (dates.get(recording) ?? null);
    const link = `sosia:evidence/${row.id}`;
    const owner = row.target.startsWith("node:") ? Number(row.target.slice(5)) : row.skill_id;
    // The owner said no: it did not come up as theirs.
    const onFact = owner !== null && nodes.has(owner) && row.stance !== "denies";
    if (onFact) add({ theme: owner!, source, link, date, onFact: true, place: { evidence: row.id } }, 1, row.source_kind);
    if (row.stance === "denies") continue;
    for (const [theme, times] of matcher.find(row.passage)) {
      if (onFact && theme === owner) continue;
      add({ theme, source, link, date, onFact: false, place: { evidence: row.id } }, times, row.source_kind);
    }
  }

  if (opts.until !== undefined) {
    const until = endOfPeriod(opts.until);
    if (Number.isNaN(until)) throw new Error(`Not a date: ${opts.until}`);
    const kept = mentions.filter((m) => m.date !== null && startOf(m.date) <= until);
    return { nodes, mentions: kept, counts: recount(kept, counts), holds, states, told };
  }
  return { nodes, mentions, counts, holds, states, told };
}

/** Counts again, for the mentions an `until` kept. */
function recount(kept: Mention[], all: Map<string, number>): Map<string, number> {
  const keys = new Set(kept.map((m) => `${m.theme}\u0000${m.identity}`));
  return new Map([...all].filter(([key]) => keys.has(key)));
}

/** Folds mentions into moments: one per source. */
function momentsOf(mentions: Mention[], counts: Map<string, number>): Map<number, Moment[]> {
  const byTheme = new Map<number, Map<string, Moment>>();
  for (const mention of mentions) {
    const moments = byTheme.get(mention.theme) ?? new Map<string, Moment>();
    byTheme.set(mention.theme, moments);
    const moment = moments.get(mention.identity!);
    if (!moment) {
      moments.set(mention.identity!, {
        source: mention.source,
        link: mention.link,
        date: mention.date,
        mentions: counts.get(`${mention.theme}\u0000${mention.identity}`) ?? 1,
        found: mention.onFact ? "on the fact" : "by name",
      });
    } else if (mention.onFact && moment.found === "by name") {
      // Evidence on the fact is the better link to open.
      moment.found = "on the fact";
      moment.link = mention.link;
      moment.source = mention.source;
    }
  }
  const sorted = new Map<number, Moment[]>();
  for (const [theme, moments] of byTheme) sorted.set(theme, [...moments.values()].sort(byDate));
  return sorted;
}

/** Plain order for dates and links; names sort the way people read them. */
const plain = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const byName = new Intl.Collator().compare;

const byDate = (a: Moment, b: Moment): number => {
  if (a.date === null || b.date === null) return a.date === b.date ? plain(a.source, b.source) : a.date === null ? 1 : -1;
  return plain(a.date, b.date) || plain(a.source, b.source);
};

/** Moments by year, and the undated ones apart: a moment without a date is never put in a year. */
export function byYear(moments: readonly Moment[]): { years: Array<{ year: string; moments: Moment[] }>; undated: Moment[] } {
  const years = new Map<string, Moment[]>();
  const undated: Moment[] = [];
  for (const moment of moments) {
    if (moment.date === null) {
      undated.push(moment);
      continue;
    }
    const list = years.get(yearOf(moment.date)) ?? [];
    list.push(moment);
    years.set(yearOf(moment.date), list);
  }
  return { years: [...years].sort(([a], [b]) => plain(a, b)).map(([year, list]) => ({ year, moments: list })), undated };
}

const KINDS_ORDER: ThemeKind[] = ["skill", "role", "subject", "project"];

/** Every current skill, role, subject and project, with its moments. Most often first. */
export function themes(db: DatabaseSync, opts: Options = {}): Theme[] {
  const { nodes, mentions, counts, holds, told } = gather(db, opts);
  const moments = momentsOf(mentions, counts);
  const stood = standings(db, nodes.values(), holds);
  const list = [...nodes.values()].map((node): Theme => {
    const own = moments.get(node.id) ?? [];
    const { years, undated } = byYear(own);
    const dated = own.filter((m) => m.date !== null);
    const peak = years.reduce<{ year: string; moments: number } | null>((best, y) => (best === null || y.moments.length > best.moments ? { year: y.year, moments: y.moments.length } : best), null);
    const stands = stood.get(node.id)!;
    const sources = own.length;
    return {
      link: `sosia:fact/${node.id}`,
      kind: THEME_OF[node.kind]!,
      factKind: node.kind,
      name: node.name,
      moments: own,
      sources,
      first: dated[0]?.date ?? null,
      last: dated[dated.length - 1]?.date ?? null,
      peak,
      undated: undated.length,
      level: stands.level,
      proof: stands.proof,
      lastUsed: node.lastPracticedAt ?? node.validTo ?? null,
      confirmed: stands.confirmed,
      answer: stands.answer,
      ...told.hides(node.id),
      strong: isStrong({ ...stands, sources }),
    };
  });
  return list.sort((a, b) => b.sources - a.sources || KINDS_ORDER.indexOf(a.kind) - KINDS_ORDER.indexOf(b.kind) || byName(a.name, b.name));
}

const idOfFact = (link: string): number => {
  const match = /^sosia:fact\/(\d+)$/.exec(link.trim());
  if (!match) throw new Error(`Not a fact link: ${link}`);
  return Number(match[1]);
};

/** Lower is closer: the same passage (0), then fewer turns apart, then only the same document. */
const DOCUMENT_RANK = 100;

/**
 * Pairs of themes and why they belong together. Words alone give three
 * reasons: in the same passage or within 10 turns of one recording, or in
 * the same document. The graph gives the fourth: an edge between them. A
 * pair needs two moments together, or an edge, so one shared word joins
 * nothing. Every reason carries a link that opens.
 */
export function connections(db: DatabaseSync, opts: Options & { of?: string } = {}): Connection[] {
  const of = opts.of === undefined ? null : idOfFact(opts.of);
  const { nodes, mentions, counts, holds: source, states } = gather(db, opts);
  // Pairs are counted in plain numbers, and reasons are made only for the pairs that are kept:
  // a twin can hold hundreds of thousands of pairs that came up together once.
  const ids = [...nodes.keys()];
  const slot = new Map(ids.map((id, i) => [id, i]));
  const n = ids.length;
  const ofSlot = of === null ? null : (slot.get(of) ?? -1);
  const themeSlot = mentions.map((m) => slot.get(m.theme)!);
  const keyOf = (x: number, y: number): number => (x < y ? x * n + y : y * n + x);

  // A theme in one source only joins a pair through an edge, so it is left out of the counting otherwise.
  const sourcesOf = new Map<number, number>();
  for (const key of counts.keys()) {
    const theme = Number(key.slice(0, key.indexOf("\u0000")));
    sourcesOf.set(theme, (sourcesOf.get(theme) ?? 0) + 1);
  }
  const shows = edgesShown(db, "owner", undefined, states);
  const edges = (
    db.prepare("SELECT id, from_id, to_id, relation, rationale, confirmation_state, valid_from FROM career_edges WHERE invalidated_at IS NULL ORDER BY id").all() as Array<{
      id: number;
      from_id: number;
      to_id: number;
      relation: CareerEdgeRelation;
      rationale: string | null;
      confirmation_state: ConfirmationState;
      valid_from: string | null;
    }>
  ).filter((edge) => shows(edge.id));
  const onEdge = new Set<number>();
  for (const row of edges) {
    onEdge.add(row.from_id);
    onEdge.add(row.to_id);
  }
  const counted = (theme: number): boolean => (sourcesOf.get(theme) ?? 0) >= 2 || onEdge.has(theme);

  // Group mentions by source, as indexes into `mentions`.
  const sources: string[] = [];
  const bySource = new Map<string, number[]>();
  mentions.forEach((m, at) => {
    if (!counted(m.theme)) return;
    const list = bySource.get(m.identity!);
    if (list) list.push(at);
    else {
      bySource.set(m.identity!, [at]);
      sources.push(m.identity!);
    }
  });

  // The closest place each pair came up in each source: [key, source, mention, other mention, rank], flat.
  const won: number[] = [];
  /** How many sources each pair came up together in. */
  const shared = new Map<number, number>();
  sources.forEach((source, sourceAt) => {
    const list = bySource.get(source)!;
    const best = new Map<number, number>();
    const rank: number[] = [];
    const xs: number[] = [];
    const ys: number[] = [];
    const offer = (x: number, y: number, r: number) => {
      const [sx, sy] = [themeSlot[x]!, themeSlot[y]!];
      if (sx === sy || (ofSlot !== null && sx !== ofSlot && sy !== ofSlot)) return;
      const key = keyOf(sx, sy);
      const at = best.get(key);
      if (at === undefined) {
        best.set(key, rank.length);
        rank.push(r);
        xs.push(x);
        ys.push(y);
      } else if (r < rank[at]!) {
        rank[at] = r;
        xs[at] = x;
        ys[at] = y;
      }
    };
    const turnOf = (at: number): number | null => {
      const place = mentions[at]!.place;
      return "turn" in place ? place.turn : null;
    };
    const turns = list.filter((at) => turnOf(at) !== null).sort((a, b) => turnOf(a)! - turnOf(b)!);
    for (let i = 0; i < turns.length; i += 1) {
      const ti = turnOf(turns[i]!)!;
      for (let j = i + 1; j < turns.length && turnOf(turns[j]!)! - ti <= TURNS_APART; j += 1) offer(turns[i]!, turns[j]!, turnOf(turns[j]!)! - ti);
    }
    const pieces = new Map<number, number[]>();
    const first = new Map<number, number>();
    for (const at of list) {
      const place = mentions[at]!.place;
      if (!("evidence" in place)) continue;
      const piece = pieces.get(place.evidence);
      if (piece) piece.push(at);
      else pieces.set(place.evidence, [at]);
      if (!first.has(themeSlot[at]!)) first.set(themeSlot[at]!, at);
    }
    for (const piece of pieces.values()) for (let i = 0; i < piece.length; i += 1) for (let j = i + 1; j < piece.length; j += 1) offer(piece[i]!, piece[j]!, 0);
    // A document holds them together even in different passages, unless it is only a list.
    if (!source.startsWith("sosia:recording/") && first.size <= DOCUMENT_THEMES_MAX) {
      const seen = [...first.values()];
      for (let i = 0; i < seen.length; i += 1) for (let j = i + 1; j < seen.length; j += 1) offer(seen[i]!, seen[j]!, DOCUMENT_RANK);
    }
    for (const [key, at] of best) {
      won.push(key, sourceAt, xs[at]!, ys[at]!, rank[at]!);
      shared.set(key, (shared.get(key) ?? 0) + 1);
    }
  });

  const reasonOf = (sourceAt: number, x: number, y: number, r: number): Reason => {
    const [mx, my] = [mentions[x]!, mentions[y]!];
    const source = mx.source;
    if (r === 0) return { why: "same passage", source, link: mx.link, date: mx.date };
    if (r === DOCUMENT_RANK) return { why: "same document", source, link: mx.link, other: my.link, date: null };
    return { why: "within 10 turns", source, link: mx.link, date: mx.date, turns: r };
  };

  // Edges between two current themes. An edge that needs a rationale shows it.
  const until = opts.until === undefined ? null : endOfPeriod(opts.until), told = factsShown(db);
  const eligible = edges.map((edge) => ({ ...edge, ...(({ rationale, validFrom }) => ({ rationale, valid_from: validFrom }))(told.edge({ id: edge.id, rationale: edge.rationale, validFrom: edge.valid_from })) })).filter((edge) => {
    if (!nodes.has(edge.from_id) || !nodes.has(edge.to_id) || edge.from_id === edge.to_id) return false;
    if (of !== null && edge.from_id !== of && edge.to_id !== of) return false;
    // Unknown is never "no": an edge without a readable date stays.
    if (until !== null && edge.valid_from && startOf(edge.valid_from) > until) return false;
    return true;
  });
  const holds = evidenceHolds(db, source);
  const rationaleTargets = eligible.filter((edge) => RATIONALE_RELATIONS.includes(edge.relation)).map((edge) => `edge:${edge.id}`);
  const proofsByTarget = new Map<string, Array<{ id: number; source: string }>>();
  if (rationaleTargets.length) {
    for (const row of db.prepare("SELECT id, target, source FROM career_evidence WHERE target IN (SELECT value FROM json_each(?))").all(JSON.stringify(rationaleTargets)) as Array<{ id: number; target: string; source: string }>) {
      const list = proofsByTarget.get(row.target);
      if (list) list.push(row);
      else proofsByTarget.set(row.target, [row]);
    }
  }
  const edgeReasons = new Map<number, Reason[]>();
  for (const edge of eligible) {
    const key = keyOf(slot.get(edge.from_id)!, slot.get(edge.to_id)!);
    const list = edgeReasons.get(key) ?? [];
    const state = states({ edgeId: edge.id }).state;
    const confirmation: ConfirmationState = state === "yes" ? "owner_confirmed" : edge.confirmation_state === "owner_confirmed" ? "proposed" : edge.confirmation_state;
    list.push({
      why: "edge",
      relation: edge.relation,
      rationale: RATIONALE_RELATIONS.includes(edge.relation) ? reasonShown(edge.rationale, proofsByTarget.get(`edge:${edge.id}`) ?? [], holds) : null,
      confirmation,
      state,
      link: `sosia:fact/${edge.from_id}`,
    });
    edgeReasons.set(key, list);
  }

  // Keep a pair with an edge, or one that came up together in two sources or more.
  const kept = new Map<number, Reason[]>();
  for (let at = 0; at < won.length; at += 5) {
    const key = won[at]!;
    if (!edgeReasons.has(key) && shared.get(key)! < 2) continue;
    const list = kept.get(key) ?? [];
    list.push(reasonOf(won[at + 1]!, won[at + 2]!, won[at + 3]!, won[at + 4]!));
    kept.set(key, list);
  }
  for (const [key, list] of edgeReasons) kept.set(key, [...(kept.get(key) ?? []), ...list]);

  // One side object per theme, and names put in order once.
  const sides = ids.map((id) => {
    const node = nodes.get(id)!;
    return { link: `sosia:fact/${id}`, name: node.name, kind: THEME_OF[node.kind]! };
  });
  const order = new Array<number>(n);
  ids.map((_, i) => i).sort((x, y) => byName(sides[x]!.name, sides[y]!.name)).forEach((i, place) => (order[i] = place));
  const result = [...kept].map(([key, reasons]) => ({ a: Math.floor(key / n), b: key % n, reasons }));
  result.sort((x, y) => y.reasons.length - x.reasons.length || order[x.a]! - order[y.a]! || order[x.b]! - order[y.b]!);
  return result.map(({ a, b, reasons }): Connection => ({ a: sides[a]!, b: sides[b]!, reasons }));
}

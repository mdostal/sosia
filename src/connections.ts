// What comes up, how often, and with what. Plain reads of twin.db: nothing
// here writes, and nothing becomes true by being counted.
//
// A moment is one source at one time: one recording, or one document.
// Ten mentions in one call are one moment. A mention is the owner's own
// turn in a recording that is not held, or a piece of evidence that is not
// held, naming a fact by its whole name. A mention found by name is a
// mention, never proof: proof stays what the evidence says (src/twin.ts).
import type { DatabaseSync } from "node:sqlite";

import { endOfPeriod, listCareerNodes, RATIONALE_RELATIONS, type CareerEdgeRelation, type CareerNode, type CareerNodeKind, type ConfirmationState } from "./graph/index.ts";
import { foldText, keyTokens } from "./graph/text-key.ts";
import { originOf } from "./held.ts";
import { standing, type Level, type Proof } from "./twin.ts";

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
  confirmed: boolean;
  answer: ReturnType<typeof standing>["answer"];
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
  | { why: "edge"; relation: CareerEdgeRelation; rationale: string | null; confirmation: ConfirmationState; link: string }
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
}

interface Mention {
  theme: number;
  source: string;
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

/** Every mention of every current theme, from what may be shown. */
function gather(db: DatabaseSync, opts: Options): { nodes: Map<number, CareerNode>; mentions: Mention[]; counts: Map<string, number> } {
  const nodes = new Map<number, CareerNode>();
  for (const node of listCareerNodes({}, { db })) if (!node.invalidatedAt && THEME_OF[node.kind]) nodes.set(node.id, node);
  const matcher = new NameMatcher(nodes.values());
  const mentions: Mention[] = [];
  /** How many mentions each (theme, source) holds. */
  const counts = new Map<string, number>();
  const add = (mention: Mention, times = 1) => {
    mentions.push(mention);
    const key = `${mention.theme}\u0000${mention.source}`;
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
       WHERE p.own = 1 AND p.recording_id NOT IN (SELECT recording_id FROM held_recordings)
       ORDER BY p.recording_id, p.seq`,
    );
    for (const row of turns.iterate() as Iterable<{ recording_id: number; seq: number; text: string }>) {
      const source = `sosia:recording/${row.recording_id}`;
      for (const [theme, times] of matcher.find(row.text)) {
        add({ theme, source, link: `${source}#turn=${row.seq}`, date: dates.get(row.recording_id) ?? null, onFact: false, place: { turn: row.seq } }, times);
      }
    }
  }

  // Evidence that is not held: on a theme itself (or a version of it), and any theme its words name.
  const evidence = db.prepare(
    `SELECT e.id, e.target, e.source, e.source_kind, e.passage, e.stance, v.skill_id
     FROM career_evidence e LEFT JOIN career_skill_versions v ON e.target = 'version:' || v.id
     WHERE e.id NOT IN (SELECT evidence_id FROM held_evidence) ORDER BY e.id`,
  );
  for (const row of evidence.iterate() as Iterable<{ id: number; target: string; source: string; source_kind: Parameters<typeof originOf>[1]["sourceKind"]; passage: string; stance: string | null; skill_id: number | null }>) {
    const origin = originOf(db, { source: row.source, sourceKind: row.source_kind });
    const recording = origin.from === "recording" ? Number(origin.link.split("/")[1]) : null;
    const source = origin.from === "recording" ? origin.link : row.source;
    const date = recording === null ? null : (dates.get(recording) ?? null);
    const link = `sosia:evidence/${row.id}`;
    const owner = row.target.startsWith("node:") ? Number(row.target.slice(5)) : row.skill_id;
    // The owner said no: it did not come up as theirs.
    const onFact = owner !== null && nodes.has(owner) && row.stance !== "denies";
    if (onFact) add({ theme: owner!, source, link, date, onFact: true, place: { evidence: row.id } });
    if (row.stance === "denies") continue;
    for (const [theme, times] of matcher.find(row.passage)) {
      if (onFact && theme === owner) continue;
      add({ theme, source, link, date, onFact: false, place: { evidence: row.id } }, times);
    }
  }

  if (opts.until !== undefined) {
    const until = endOfPeriod(opts.until);
    if (Number.isNaN(until)) throw new Error(`Not a date: ${opts.until}`);
    const kept = mentions.filter((m) => m.date !== null && startOf(m.date) <= until);
    return { nodes, mentions: kept, counts: recount(kept, counts) };
  }
  return { nodes, mentions, counts };
}

/** Counts again, for the mentions an `until` kept. */
function recount(kept: Mention[], all: Map<string, number>): Map<string, number> {
  const keys = new Set(kept.map((m) => `${m.theme}\u0000${m.source}`));
  return new Map([...all].filter(([key]) => keys.has(key)));
}

/** Folds mentions into moments: one per source. */
function momentsOf(mentions: Mention[], counts: Map<string, number>): Map<number, Moment[]> {
  const byTheme = new Map<number, Map<string, Moment>>();
  for (const mention of mentions) {
    const moments = byTheme.get(mention.theme) ?? new Map<string, Moment>();
    byTheme.set(mention.theme, moments);
    const moment = moments.get(mention.source);
    if (!moment) {
      moments.set(mention.source, {
        source: mention.source,
        link: mention.link,
        date: mention.date,
        mentions: counts.get(`${mention.theme}\u0000${mention.source}`) ?? 1,
        found: mention.onFact ? "on the fact" : "by name",
      });
    } else if (mention.onFact && moment.found === "by name") {
      // Evidence on the fact is the better link to open.
      moment.found = "on the fact";
      moment.link = mention.link;
    }
  }
  const sorted = new Map<number, Moment[]>();
  for (const [theme, moments] of byTheme) sorted.set(theme, [...moments.values()].sort(byDate));
  return sorted;
}

const byDate = (a: Moment, b: Moment): number => {
  if (a.date === null || b.date === null) return a.date === b.date ? a.source.localeCompare(b.source) : a.date === null ? 1 : -1;
  return a.date.localeCompare(b.date) || a.source.localeCompare(b.source);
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
  return { years: [...years].sort(([a], [b]) => a.localeCompare(b)).map(([year, list]) => ({ year, moments: list })), undated };
}

const KINDS_ORDER: ThemeKind[] = ["skill", "role", "subject", "project"];

/** Every current skill, role, subject and project, with its moments. Most often first. */
export function themes(db: DatabaseSync, opts: Options = {}): Theme[] {
  const { nodes, mentions, counts } = gather(db, opts);
  const moments = momentsOf(mentions, counts);
  const list = [...nodes.values()].map((node): Theme => {
    const own = moments.get(node.id) ?? [];
    const { years, undated } = byYear(own);
    const dated = own.filter((m) => m.date !== null);
    const peak = years.reduce<{ year: string; moments: number } | null>((best, y) => (best === null || y.moments.length > best.moments ? { year: y.year, moments: y.moments.length } : best), null);
    const stands = standing(db, node);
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
      strong: isStrong({ ...stands, sources }),
    };
  });
  return list.sort((a, b) => b.sources - a.sources || KINDS_ORDER.indexOf(a.kind) - KINDS_ORDER.indexOf(b.kind) || a.name.localeCompare(b.name));
}

const idOfFact = (link: string): number => {
  const match = /^sosia:fact\/(\d+)$/.exec(link.trim());
  if (!match) throw new Error(`Not a fact link: ${link}`);
  return Number(match[1]);
};

/**
 * Pairs of themes and why they belong together. Words alone give three
 * reasons: in the same passage or within 10 turns of one recording, or in
 * the same document. The graph gives the fourth: an edge between them. A
 * pair needs two moments together, or an edge, so one shared word joins
 * nothing. Every reason carries a link that opens.
 */
export function connections(db: DatabaseSync, opts: Options & { of?: string } = {}): Connection[] {
  const of = opts.of === undefined ? null : idOfFact(opts.of);
  const { nodes, mentions } = gather(db, opts);
  const pairs = new Map<string, { a: number; b: number; reasons: Reason[]; together: Set<string> }>();
  const pairOf = (x: number, y: number) => {
    const [a, b] = x < y ? [x, y] : [y, x];
    const key = `${a}:${b}`;
    let pair = pairs.get(key);
    if (!pair) pairs.set(key, (pair = { a, b, reasons: [], together: new Set() }));
    return pair;
  };

  // Group mentions by source.
  const bySource = new Map<string, Mention[]>();
  for (const mention of mentions) {
    const list = bySource.get(mention.source) ?? [];
    list.push(mention);
    bySource.set(mention.source, list);
  }

  for (const [source, list] of bySource) {
    const best = new Map<string, Reason>();
    const offer = (x: Mention, y: Mention, reason: Reason) => {
      if (x.theme === y.theme) return;
      const key = x.theme < y.theme ? `${x.theme}:${y.theme}` : `${y.theme}:${x.theme}`;
      const rank = (r: Reason) => (r.why === "same passage" ? 0 : r.why === "within 10 turns" ? 1 + r.turns : 100);
      const current = best.get(key);
      if (!current || rank(reason) < rank(current)) best.set(key, reason);
    };
    const turns = list.filter((m): m is Mention & { place: { turn: number } } => "turn" in m.place).sort((m, n) => m.place.turn - n.place.turn);
    for (let i = 0; i < turns.length; i += 1) {
      for (let j = i + 1; j < turns.length && turns[j]!.place.turn - turns[i]!.place.turn <= TURNS_APART; j += 1) {
        const [x, y] = [turns[i]!, turns[j]!];
        const apart = y.place.turn - x.place.turn;
        offer(x, y, apart === 0 ? { why: "same passage", source, link: x.link, date: x.date } : { why: "within 10 turns", source, link: x.link, date: x.date, turns: apart });
      }
    }
    const pieces = new Map<number, Mention[]>();
    for (const m of list) if ("evidence" in m.place) pieces.set(m.place.evidence, [...(pieces.get(m.place.evidence) ?? []), m]);
    for (const piece of pieces.values()) {
      for (let i = 0; i < piece.length; i += 1) for (let j = i + 1; j < piece.length; j += 1) offer(piece[i]!, piece[j]!, { why: "same passage", source, link: piece[i]!.link, date: piece[i]!.date });
    }
    // A document holds them together even in different passages, unless it is only a list.
    if (!source.startsWith("sosia:recording/")) {
      const first = new Map<number, Mention>();
      for (const m of list) if ("evidence" in m.place && !first.has(m.theme)) first.set(m.theme, m);
      if (first.size <= DOCUMENT_THEMES_MAX) {
        const seen = [...first.values()];
        for (let i = 0; i < seen.length; i += 1) {
          for (let j = i + 1; j < seen.length; j += 1) offer(seen[i]!, seen[j]!, { why: "same document", source, link: seen[i]!.link, other: seen[j]!.link, date: null });
        }
      }
    }
    for (const [key, reason] of best) {
      const [a, b] = key.split(":").map(Number) as [number, number];
      const pair = pairOf(a, b);
      pair.reasons.push(reason);
      pair.together.add(source);
    }
  }

  // Edges between two current themes. An edge that needs a rationale shows it.
  const until = opts.until === undefined ? null : endOfPeriod(opts.until);
  const edges = db.prepare("SELECT id, from_id, to_id, relation, rationale, confirmation_state, valid_from FROM career_edges WHERE invalidated_at IS NULL ORDER BY id").all() as Array<{
    id: number;
    from_id: number;
    to_id: number;
    relation: CareerEdgeRelation;
    rationale: string | null;
    confirmation_state: ConfirmationState;
    valid_from: string | null;
  }>;
  const withEdge = new Set<string>();
  for (const edge of edges) {
    if (!nodes.has(edge.from_id) || !nodes.has(edge.to_id)) continue;
    // Unknown is never "no": an edge without a readable date stays.
    if (until !== null && edge.valid_from && startOf(edge.valid_from) > until) continue;
    const pair = pairOf(edge.from_id, edge.to_id);
    pair.reasons.push({
      why: "edge",
      relation: edge.relation,
      rationale: RATIONALE_RELATIONS.includes(edge.relation) ? edge.rationale : null,
      confirmation: edge.confirmation_state,
      link: `sosia:fact/${edge.from_id}`,
    });
    withEdge.add(`${pair.a}:${pair.b}`);
  }

  const result: Connection[] = [];
  for (const [key, pair] of pairs) {
    if (!withEdge.has(key) && pair.together.size < 2) continue;
    if (of !== null && pair.a !== of && pair.b !== of) continue;
    const side = (id: number) => {
      const node = nodes.get(id)!;
      return { link: `sosia:fact/${id}`, name: node.name, kind: THEME_OF[node.kind]! };
    };
    result.push({ a: side(pair.a), b: side(pair.b), reasons: pair.reasons });
  }
  return result.sort((x, y) => y.reasons.length - x.reasons.length || x.a.name.localeCompare(y.a.name) || x.b.name.localeCompare(y.b.name));
}

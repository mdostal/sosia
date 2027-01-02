// What may be shown of a fact while one of its papers is held (PANT-5088): one rule for every reader and every kind of
// fact. A detail (giver, number, dates, summary, an attribute, a version's years, the reason of a tie) is shown only
// when a source that may be shown says it of this very fact, or the owner did. Certificates keep their own rule
// (certificate-shown.ts) and so do summaries (summary-shown.ts); this file adds the rest and puts them in one answer.
// A reader passes what it is about to show through here and shows what comes back. What is taken away is "not shown",
// never "not on file": `touched` tells. Who matches, joins or writes reads the record itself, and says none of it.
import type { DatabaseSync } from "node:sqlite";

import { agreed, certificatesShown, entrySays, saidBy, type ShownReading, without } from "./certificate-shown.ts";
import { type EvidenceHolds, evidenceHolds, evidenceSetAside, heldOnRecord, targetsHeld } from "./evidence-held.ts";
import { datesOf, type FactDates, readWrittenDate } from "./graph/dates.ts";
import { type CareerNode, type CareerNodeKind, getCareerNode, getCareerNodes } from "./graph/index.ts";
import { foldText } from "./graph/text-key.ts";
import { activeJoinedSources, joinedAway, originalPieces } from "./joined.ts";
import { ownerNames } from "./recording-hold.ts";
import { summaryShown } from "./summary-shown.ts";

interface Piece { id: number; source: string; passage: string; stance: string | null }
interface Dates { from?: string | null | undefined; to?: string | null | undefined; ongoing?: boolean }

/** What Sosia wrote down about a yes: it repeats the words of every source of that yes, held ones too. */
const OWN_NOTE = /^sosia:(?:suggestion|fact)\//;
/** What the owner marked on the fact itself, and what Sosia keeps of how it was made: no paper's words. */
const OWNERS: ReadonlySet<string> = new Set(["life", "since", "sinceOwn", "how", "autoMadeEmployer", "suggestionEmployerId"]);
const DATE = /\d{4}-\d{2}-\d{2}|\d{4}-\d{2}|\d{1,2}\/\d{4}|(?:\d{1,2} )?[a-z]{3,9}\.?,? (?:\d{1,2},? )?\d{4}|\d{4}/iu;
/** The first date or span of dates in a line: "Mar 2019 – Present". */
const SPAN = new RegExp(`(?<![\\p{L}\\p{N}])(?:${DATE.source})(?:\\s*(?:[–—-]|to|until|through)\\s*(?:${DATE.source}|present|current|now|today))?(?![\\p{L}\\p{N}])`, "iu");
const GOES_ON = /(?:[–—-]|to|until|through)\s*(?:present|current|now|today)(?![\p{L}\p{N}])/iu;
/** Words that may stand between a name and its years, beside those of a certificate's entry. */
const BESIDE = /(?<![\p{L}\p{N}])(?:at|as|role|position|job|project|client|employer|present|current|now|today|since|started|ended|began|worked)(?![\p{L}\p{N}])/giu;

/** What a passage says of when this fact was: only from a line, or the beginning of one, that names it and nothing else but what it is tied to. */
function datesSaid(passage: string, name: string, beside: () => readonly string[], owners: readonly string[]): Dates[] {
  return passage.split(/[\r\n;•|]+/).flatMap((line): Dates[] => {
    const span = SPAN.exec(line);
    if (!span) return [];
    // "Deck planner, 2019 – 2023: planned the decks" says it before the rest, "2019 – 2023 Deck planner" after.
    const head = line.slice(0, span.index + span[0].length), after = line.slice(head.length), at = foldText(after).indexOf(foldText(name).trim());
    const parts = [line, head, ...(!head.slice(0, span.index).trim() && at >= 0 && !/[\p{L}\p{N}]/u.test(after.slice(0, at)) ? [`${head} ; ${name}`] : [])];
    return parts.flatMap((part) => {
      let rest = part;
      for (const other of beside()) rest = without(rest, other) ?? rest;
      const says = entrySays(rest.replace(BESIDE, " "), { id: 0, name, issuer: null, credentialId: null, from: null, to: null }, owners);
      return says.map(({ from, to }) => (GOES_ON.test(part) ? { from: from ?? to, ongoing: true } : { from, to }));
    });
  });
}

/** Every text in a change or an attribute, however deep. */
function texts(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (value === null || typeof value !== "object") return [];
  return Object.values(value).flatMap(texts);
}
const same = (a: string, b: string): boolean => foldText(a).trim() === foldText(b).trim();

/** Whether a date in a source's own words ("Mar 2019") is this one. */
const writtenAs = (value: unknown, date: string | null): boolean => { const read = readWrittenDate(value); return date !== null && read !== null && "at" in read && read.at === date; };

/** What those who may speak say of one piece. */
interface Spoken {
  passages: string[];
  /** What the shown sources were read to say. */
  changes: unknown[];
  says(text: string): boolean;
}
function spokenOf(passages: string[], changes: unknown[]): Spoken {
  const folded = passages.map((one) => foldText(one)), said = changes.flatMap(texts);
  return { passages, changes, says: (text) => { const these = foldText(text).trim(); return !these || folded.some((one) => one.includes(these)) || said.some((one) => same(one, text)); } };
}

/** The attributes that may be shown: what the owner marked, and words a shown source has. An empty list or object goes too. */
function attributesSaid(attributes: Record<string, unknown>, allowed: (text: string) => boolean): Record<string, unknown> {
  const clean = (value: unknown, key: string): unknown => {
    if (OWNERS.has(key) || value === null || typeof value === "boolean") return value;
    if (typeof value === "string" || typeof value === "number") return allowed(String(value)) ? value : undefined;
    if (Array.isArray(value)) { const left = value.map((item) => clean(item, "")).filter((item) => item !== undefined); return left.length || !value.length ? left : undefined; }
    if (typeof value !== "object") return undefined;
    const left = Object.entries(value).map(([k, v]) => [k, allowed(k) ? clean(v, k) : undefined] as const).filter(([, v]) => v !== undefined);
    return left.length || !Object.keys(value).length ? Object.fromEntries(left) : undefined;
  };
  return Object.fromEntries(Object.entries(attributes).map(([k, v]) => [k, clean(v, k)] as const).filter(([, v]) => v !== undefined));
}

/** A row of career_nodes, as much of it as a reader asked for. */
export interface FactRowPart {
  id: number;
  summary?: string | null;
  valid_from?: string | null;
  valid_to?: string | null;
  last_practiced_at?: string | null;
  attributes?: string | null;
}
/** `summary` is worked out when somebody asks for it: a list only needs the dates. */
type Shown = Pick<CareerNode, "validFrom" | "validTo" | "lastPracticedAt" | "attributes"> & { readonly summary: string | null };

export interface FactsShown {
  /** Whether a paper of this fact (or of this version or tie) is held, so that a detail that is missing is "not shown". */
  touched(id: number): boolean;
  /** The fact as it may be shown. The very same object when nothing of it is held. */
  node<T extends CareerNode>(node: T): T;
  row<T extends FactRowPart>(row: T): T;
  /** Only its dates, for a reader that still has to match it by the names in its attributes, and says none of them. */
  dates<T extends FactRowPart & { attributes: string }>(row: T): T;
  /** Which of its dates on file are not shown, so that nobody says they are not on file. */
  datesHeld<T extends FactRowPart & { kind: CareerNodeKind; attributes: string }>(row: T): { from: boolean; to: boolean };
  /** The employer a reader found for this fact, unless only a held paper ties the two. */
  employer(id: number, name: string | null): string | null;
  /** The years and the note of a skill's version. */
  version<T extends { id: number; start: string | null; end: string | null; note?: string | null }>(version: T): T;
  /** The reason and the years of a tie. */
  edge<T extends { id: number; rationale?: string | null; validFrom?: string | null; validTo?: string | null }>(edge: T): T;
}

/** From this many facts on, all that have a held paper are read at once. */
const FEW = 20;

/** For one read, as `evidenceHolds`: never keep it longer. */
export function factsShown(db: DatabaseSync, given: Partial<ShownReading> = {}): FactsShown {
  const evHolds: EvidenceHolds = given.evHolds ?? evidenceHolds(db);
  let targets: Set<string> | undefined, aside = given.aside, owners: string[] | undefined, certificate: ReturnType<typeof certificatesShown> | undefined;
  let pieceIds: ReturnType<typeof originalPieces> | undefined;
  /** A fact that was joined into another one left its papers there. It is judged by what was its own. */
  let away: ReadonlySet<number> | undefined;
  const moved = new Map<number, number[]>();
  const movedFrom = (target: string): number[] | null => {
    if (!target.startsWith("node:")) return null;
    const id = Number(target.slice(5));
    if (!(away ??= joinedAway(db)).has(id)) return null;
    if (!moved.has(id)) moved.set(id, (pieceIds ??= originalPieces(db))("fact", id).map((one) => Number(one.id)));
    return moved.get(id)!;
  };
  const held = (target: string): boolean => {
    targets ??= targetsHeld(db, evHolds);
    if (!targets.size) return false;
    return targets.has(target) || (movedFrom(target) !== null && evidence(target).some((e) => heldOnRecord(evHolds, e)));
  };
  const read = (): ShownReading => ({ evHolds, aside: (aside ??= evidenceSetAside(db)) });
  let onTarget: ReturnType<DatabaseSync["prepare"]> | undefined, tied: ReturnType<DatabaseSync["prepare"]> | undefined, said: ReturnType<typeof saidBy> | undefined, nodes: Map<number, CareerNode> | undefined;
  function evidence(target: string): Piece[] {
    const own = movedFrom(target);
    return (own === null
      ? (onTarget ??= db.prepare("SELECT id, source, passage, stance FROM career_evidence WHERE target = ? ORDER BY id")).all(target)
      : db.prepare("SELECT id, source, passage, stance FROM career_evidence WHERE id IN (SELECT value FROM json_each(?)) AND target LIKE 'node:%' ORDER BY id").all(JSON.stringify(own))) as unknown as Piece[];
  }
  const open = (pieces: readonly Piece[]): Piece[] => pieces.filter((e) => evHolds(e) === null && !read().aside.has(Number(e.id)) && e.stance !== "denies" && !OWN_NOTE.test(e.source));
  const known = new Map<number, Shown | null>();

  /** The names of what a fact is tied to: a line may name its employer beside it. */
  const beside = (id: number): string[] =>
    ((tied ??= db.prepare("SELECT n.name FROM career_edges e JOIN career_nodes n ON n.id = CASE WHEN e.from_id = ?1 THEN e.to_id ELSE e.from_id END WHERE (e.from_id = ?1 OR e.to_id = ?1) AND e.invalidated_at IS NULL AND n.kind IN ('employer', 'client')")).all(id) as Array<{ name: string }>).map((row) => row.name);

  function look(id: number): Shown | null {
    if (!held(`node:${id}`)) return null;
    const before = known.get(id);
    if (before !== undefined) return before;
    // A list asks about all of them, a page about one.
    if (known.size >= FEW) nodes ??= new Map(getCareerNodes([...targets!].flatMap((one) => (one.startsWith("node:") ? [Number(one.slice(5))] : [])), { db }).map((one) => [one.id, one]));
    const node = nodes?.get(id) ?? getCareerNode(id, { db });
    if (!node) return null;
    const shown = lookAt(node);
    known.set(id, shown);
    return shown;
  }
  function lookAt(node: CareerNode): Shown {
    const pieces = evidence(`node:${node.id}`), free = open(pieces), sources = new Set(free.map((e) => e.source)), joined = (away ??= joinedAway(db)).size ? activeJoinedSources(db, node.id) : [];
    const yeses = (said ??= saidBy(db))([node.id, ...joined]);
    const ofKind = (change: unknown): boolean => (change as { do?: string } | undefined)?.do === "fact" && (change as { kind?: string }).kind === node.kind;
    const changes = yeses.flatMap(({ each }) => each.filter((one) => sources.has(one.source)).map((one) => one.change)).filter(Boolean);
    const spoken = spokenOf(free.map((e) => e.passage), changes);
    // A name the owner put together with this one is theirs to see; the fact's own name is what the page is called.
    const names = [node.name, ...joined.flatMap((id) => { const one = getCareerNode(id, { db }); return one?.confirmationState === "owner_confirmed" ? [one.name] : []; })];
    const allowed = (text: string): boolean => names.some((name) => same(name, text)) || spoken.says(text);
    let words: ReturnType<typeof summaryShown> | undefined;
    const withSummary = (rest: Omit<Shown, "summary">): Shown => ({ ...rest, get summary() { return typeof (words ??= summaryShown(db, node, read(), { pieces, yeses })) === "object" && words !== null ? node.summary : null; } });

    if (node.kind === "certification") {
      const { issuer, credentialId, from, to } = (certificate ??= certificatesShown(db, read()))(node);
      const { issuer: _giver, credentialId: _number, start, end, ownerSaw: _saw, ...rest } = node.attributes;
      return withSummary({ validFrom: from, validTo: to, lastPracticedAt: null, attributes: { ...attributesSaid(rest, allowed), ...(writtenAs(start, from) ? { start } : {}), ...(writtenAs(end, to) ? { end } : {}), ...("issuer" in node.attributes ? { issuer } : {}), ...("credentialId" in node.attributes ? { credentialId } : {}) } as CareerNode["attributes"] });
    }

    let near: string[] | undefined;
    const from: Dates[] = [
      ...changes.filter(ofKind).map((change) => ({ from: (change as Dates).from, to: (change as Dates).to })),
      ...free.flatMap((e) => datesSaid(e.passage, node.name, () => (near ??= beside(node.id)), (owners ??= ownerNames(db)))),
    ];
    // What the owner typed with a yes: no source of it has it, it was not on file before, and nothing was filled up from the record.
    for (const { undo, each, auto } of yeses) {
      const change = undo.change as Record<string, unknown> | undefined, filed = Array.isArray(undo.filed) ? undo.filed : [];
      if (auto || !ofKind(change) || !each.every((one) => Boolean(one.change))) continue;
      const had = undo.node as Record<string, unknown> | null | undefined;
      const typed = (field: "from" | "to", column: string): string | null =>
        typeof change![field] === "string" && !filed.includes(field) && had?.[column] !== change![field] && each.every((one) => (one.change as Record<string, unknown>)[field] !== change![field]) ? (change![field] as string) : null;
      from.push({ from: typed("from", "valid_from"), to: typed("to", "valid_to") });
    }
    // Every held paper was read, and none gave this date: then somebody else did.
    const heldSources = [...new Set(pieces.filter((e) => heldOnRecord(evHolds, e) && !OWN_NOTE.test(e.source)).map((e) => e.source))];
    const gaveNone = (field: "from" | "to"): boolean =>
      heldSources.length > 0 &&
      heldSources.every((source) => {
        const read = yeses.flatMap(({ each }) => each.filter((one) => one.source === source).map((one) => one.change));
        return read.length > 0 && read.every((change) => Boolean(change) && !(change as Dates)[field]);
      });
    const best = (field: "from" | "to", onFile: string | null): string | null =>
      onFile === null ? null : gaveNone(field) ? onFile : from.map((one) => agreed(field, onFile, one[field])).reduce((a, b) => (b !== null && b.length > (a?.length ?? 0) ? b : a), null);

    const raw = datesOf({ kind: node.kind, validFrom: node.validFrom, validTo: node.validTo, attributes: node.attributes });
    const validFrom = best("from", raw.from), validTo = best("to", raw.to), goesOn = raw.end === "ongoing" && from.some((one) => one.ongoing);
    const { start, end, ownerSaw: _saw, ...rest } = node.attributes;
    const attributes = {
      ...attributesSaid(rest, allowed),
      ...(writtenAs(start, validFrom) ? { start } : {}),
      ...(writtenAs(end, validTo) || goesOn ? { end } : {}),
    } as CareerNode["attributes"];
    const practiced = node.lastPracticedAt, last = practiced === null ? null : [...from.flatMap((one) => [agreed("from", practiced, one.from), agreed("to", practiced, one.to)]), changes.flatMap(texts).some((one) => one === practiced) ? practiced : null].find((one) => one === practiced) ?? null;
    return withSummary({ validFrom, validTo, lastPracticedAt: last, attributes });
  }

  const partOf = (target: string): Spoken => {
    const free = open(evidence(target));
    return spokenOf(free.map((e) => e.passage), []);
  };
  return {
    touched: (id) => held(`node:${id}`),
    node(node) {
      const shown = look(node.id);
      if (!shown) return node;
      // The store reads a written date only where it may (datesOf); what it left out stays out.
      const validFrom = node.validFrom === null ? null : shown.validFrom, validTo = node.validTo === null ? null : shown.validTo;
      const end = validTo !== null ? "known" : node.end === "ongoing" && shown.attributes.end !== undefined ? "ongoing" : "unknown";
      return { ...node, ...shown, validFrom, validTo, end, datesRead: node.datesRead && (validFrom !== null || validTo !== null || end === "ongoing") };
    },
    row(row) {
      const shown = look(Number(row.id));
      if (!shown) return row;
      const back = { ...row };
      if (row.summary !== undefined) back.summary = shown.summary;
      if (row.attributes !== undefined) back.attributes = JSON.stringify(shown.attributes);
      // A date that was only written in the words stays there, so that a role's is still asked about (severalEmployers).
      if (row.valid_from !== undefined) back.valid_from = row.valid_from === null ? null : shown.validFrom;
      if (row.valid_to !== undefined) back.valid_to = row.valid_to === null ? null : shown.validTo;
      if (row.last_practiced_at !== undefined) back.last_practiced_at = shown.lastPracticedAt;
      return back;
    },
    dates(row) {
      const shown = look(Number(row.id));
      if (!shown) return row;
      const { start: _start, end: _end, ...rest } = JSON.parse(row.attributes) as Record<string, unknown>, { start, end } = shown.attributes;
      return { ...this.row({ ...row, attributes: undefined as never }), ...(row.summary === undefined ? {} : { summary: row.summary }), attributes: JSON.stringify({ ...rest, ...(start === undefined ? {} : { start }), ...(end === undefined ? {} : { end }) }) };
    },
    datesHeld(row) {
      if (!look(Number(row.id))) return { from: false, to: false };
      const [onFile, shown] = [row, this.dates(row)].map((one) => datesOf({ kind: one.kind, validFrom: one.valid_from ?? null, validTo: one.valid_to ?? null, attributes: JSON.parse(one.attributes) as Record<string, unknown> })) as [FactDates, FactDates];
      return { from: onFile.from !== null && shown.from === null, to: (onFile.to !== null || onFile.end === "ongoing") && shown.to === null && shown.end !== "ongoing" };
    },
    employer(id, name) {
      const shown = name === null ? null : look(id);
      if (!shown || name === null) return name;
      const said = shown.attributes.suggestionEmployer;
      if (typeof said === "string" && same(said, name)) return name;
      const ties = db.prepare("SELECT e.id, e.confirmation_state AS state FROM career_edges e JOIN career_nodes n ON n.id = e.to_id WHERE e.from_id = ? AND n.kind = 'employer' AND n.name = ? AND e.invalidated_at IS NULL").all(id, name) as Array<{ id: number; state: string }>;
      return ties.some((tie) => !held(`edge:${tie.id}`) || tie.state === "owner_confirmed" || open(evidence(`edge:${tie.id}`)).length > 0) ? name : null;
    },
    version(version) {
      if (!held(`version:${version.id}`)) return version;
      const { says } = partOf(`version:${version.id}`), keep = (value: string | null | undefined) => (value && says(value) ? value : null);
      return { ...version, start: keep(version.start), end: keep(version.end), ...(version.note === undefined ? {} : { note: keep(version.note) }) };
    },
    edge(edge) {
      if (!held(`edge:${edge.id}`)) return edge;
      const { says } = partOf(`edge:${edge.id}`), keep = (value: string | null | undefined) => (value && says(value) ? value : null);
      return {
        ...edge,
        ...(edge.rationale === undefined ? {} : { rationale: keep(edge.rationale) }),
        ...(edge.validFrom === undefined ? {} : { validFrom: keep(edge.validFrom) }),
        ...(edge.validTo === undefined ? {} : { validTo: keep(edge.validTo) }),
      };
    },
  };
}

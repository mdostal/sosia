// What may be shown of a fact while one of its papers is held (PANT-5088): one place for every reader and every kind of
// fact. detail-shown.ts says which details may be shown, and why; this file asks it for a whole fact, a row, a version or
// a tie, and gives it back without the rest.
// A reader passes what it is about to show through here and shows what comes back. What is taken away is "not shown",
// never "not on file": `touched` tells. Who matches, joins or writes reads the record itself, and says none of it.
import type { DatabaseSync } from "node:sqlite";

import { judgeOf } from "./certificate-shown.ts";
import { heldTexts, type Judged, judging, oneWrite, type Piece, type ShownReading, wasThere } from "./detail-shown.ts";
import { type EvidenceHolds, evidenceHolds, evidenceSetAside, heldOnRecord, targetsHeld } from "./evidence-held.ts";
import { datesOf, type FactDates, readWrittenDate } from "./graph/dates.ts";
import { type CareerNode, type CareerNodeKind, type FluencyTier, getCareerNode, getCareerNodes } from "./graph/index.ts";
import { foldText } from "./graph/text-key.ts";
import { activeJoinedSources, hasTable, joinedAway, originalPieces } from "./joined.ts";
import { OWNER_SAW, OWNERS } from "./owner-saw.ts";
import { containsText, datesIn, summaryFrom } from "./said-in.ts";
import { partWritten } from "./written.ts";

/** What Sosia wrote down about a yes: it repeats the words of every source of that yes, held ones too. */
const OWN_NOTE = /^sosia:(?:suggestion|fact)\//;

/** Every text in a change or an attribute, however deep. */
function texts(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (value === null || typeof value !== "object") return [];
  return Object.values(value).flatMap(texts);
}
const same = (a: string, b: string): boolean => foldText(a).trim() === foldText(b).trim();

/** Whether a date in a source's own words ("Mar 2019") is this one. */
const writtenAs = (value: unknown, date: string | null): boolean => { const read = readWrittenDate(value); return date !== null && read !== null && "at" in read && read.at === date; };

/** Whether these passages and readings of open sources have a text. */
const saysIn = (passages: readonly string[], changes: readonly unknown[]): ((text: string) => boolean) => {
  const said = changes.flatMap(texts);
  return (text) => !foldText(text).trim() || passages.some((one) => containsText(one, text)) || said.some((one) => same(one, text));
};

/** An attribute that nobody saw as a whole: what the open sources have of it. An empty list or object goes too. */
function attributeSaid(attribute: unknown, allowed: (text: string) => boolean): unknown {
  const clean = (value: unknown): unknown => {
    if (value === null || typeof value === "boolean") return value;
    if (typeof value === "string" || typeof value === "number") return allowed(String(value)) ? value : undefined;
    if (Array.isArray(value)) { const left = value.map(clean).filter((item) => item !== undefined); return left.length || !value.length ? left : undefined; }
    if (typeof value !== "object") return undefined;
    const left = Object.entries(value).map(([k, v]) => [k, allowed(k) ? clean(v) : undefined] as const).filter(([, v]) => v !== undefined);
    return left.length || !Object.keys(value).length ? Object.fromEntries(left) : undefined;
  };
  return clean(attribute);
}

/** A row of career_nodes, as much of it as a reader asked for. */
export interface FactRowPart {
  id: number;
  summary?: string | null;
  valid_from?: string | null;
  valid_to?: string | null;
  last_practiced_at?: string | null;
  fluency_tier?: FluencyTier | null;
  attributes?: string | null;
}
/** `summary` is worked out when somebody asks for it: a list only needs the dates. */
type Shown = Pick<CareerNode, "validFrom" | "validTo" | "lastPracticedAt" | "attributes"> & { readonly summary: string | null; level(tier: FluencyTier | null): FluencyTier | null; judged: Judged };

export interface FactsShown {
  /** Whether any fact, tie or version has a held paper at all. */
  some(): boolean;
  /** Whether a paper of this fact (or of this version or tie) is held, so that a detail that is missing is "not shown". */
  touched(id: number): boolean;
  /** The fact as it may be shown. The very same object when nothing of it is held. */
  node<T extends CareerNode>(node: T): T;
  row<T extends FactRowPart>(row: T): T;
  /** Only its dates, for a reader that still has to match it by the names in its attributes, and says none of them. */
  dates<T extends FactRowPart & { attributes: string }>(row: T): T;
  /** Which of its dates on file are not shown, so that nobody says they are not on file. */
  datesHeld<T extends FactRowPart & { kind: CareerNodeKind; attributes: string }>(row: T): { from: boolean; to: boolean };
  /** The level a reader found for this fact, its own or the one the owner said yes to, unless only a held paper says it. */
  level(id: number, tier: FluencyTier | null): FluencyTier | null;
  /** Whether a level, or when it was last used, is on file and not shown, so that nobody says there is none. */
  hides(id: number): { levelNotShown?: true; lastUsedNotShown?: true };
  /** The employer a reader found for this fact, unless only a held paper ties the two. */
  employer(id: number, name: string | null): string | null;
  /** The years and the note of a skill's version. */
  version<T extends { id: number; start: string | null; end: string | null; note?: string | null }>(version: T): T;
  /** The reason and the years of a tie. */
  edge<T extends { id: number; rationale?: string | null; validFrom?: string | null; validTo?: string | null; bridgeRef?: string | null; evidenceRefs?: string[]; confidence?: number | null }>(edge: T): T;
}

/** From this many facts on, all that have a held paper are read at once. */
const FEW = 20;

/** For one read, as `evidenceHolds`: never keep it longer. */
export function factsShown(db: DatabaseSync, given: Partial<ShownReading> = {}): FactsShown {
  const evHolds: EvidenceHolds = given.evHolds ?? evidenceHolds(db);
  let targets: Set<string> | undefined, aside = given.aside;
  let pieceIds: ReturnType<typeof originalPieces> | undefined;
  /** A fact that was joined into another one left its papers there. It is judged by all it had then: a join before that one filled it from papers it brought. */
  let away: ReadonlySet<number> | undefined;
  const moved = new Map<number, number[]>();
  const movedFrom = (target: string): number[] | null => {
    if (!target.startsWith("node:")) return null;
    const id = Number(target.slice(5));
    if (!(away ??= joinedAway(db)).has(id)) return null;
    if (!moved.has(id)) moved.set(id, (pieceIds ??= originalPieces(db, undefined, true))("fact", id).map((one) => Number(one.id)));
    return moved.get(id)!;
  };
  const held = (target: string): boolean => {
    targets ??= targetsHeld(db, evHolds);
    if (!targets.size) return false;
    return targets.has(target) || (movedFrom(target) !== null && evidence(target).some((e) => heldOnRecord(evHolds, e)));
  };
  const read = (): ShownReading => ({ evHolds, aside: (aside ??= evidenceSetAside(db)) });
  let onTarget: ReturnType<DatabaseSync["prepare"]> | undefined, nodes: Map<number, CareerNode> | undefined, all: Map<string, Piece[]> | undefined, asked = 0;
  function evidence(target: string): Piece[] {
    const own = movedFrom(target);
    if (own === null && (asked += 1) > FEW && targets) {
      if (!all) {
        all = new Map();
        for (const { target: on, ...piece } of db.prepare("SELECT target, id, source, passage, stance, created_at FROM career_evidence WHERE target IN (SELECT value FROM json_each(?)) ORDER BY id").iterate(JSON.stringify([...targets])) as Iterable<Piece & { target: string }>) {
          const there = all.get(on);
          if (there) there.push(piece); else all.set(on, [piece]);
        }
      }
      const found = all.get(target);
      if (found) return found;
    }
    return (own === null
      ? (onTarget ??= db.prepare("SELECT id, source, passage, stance, created_at FROM career_evidence WHERE target = ? ORDER BY id")).all(target)
      : db.prepare("SELECT id, source, passage, stance, created_at FROM career_evidence WHERE id IN (SELECT value FROM json_each(?)) AND target LIKE 'node:%' ORDER BY id").all(JSON.stringify(own))) as unknown as Piece[];
  }
  const open = (pieces: readonly Piece[]): Piece[] => pieces.filter((e) => evHolds(e) === null && !read().aside.has(Number(e.id)) && e.stance !== "denies" && !OWN_NOTE.test(e.source));
  const known = new Map<number, Shown | null>();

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
    const reading = read(), judged = (given.evHolds ? judgeOf(db, reading) : (own ??= judging(db, read)))(node, [], evidence(`node:${node.id}`));
    // A name the owner put together with this one is theirs to see; the fact's own name is what the page is called.
    const joined = (away ??= joinedAway(db)).size ? activeJoinedSources(db, node.id) : [];
    const names = [node.name, ...joined.flatMap((id) => { const one = getCareerNode(id, { db }); return one?.confirmationState === "owner_confirmed" ? [one.name] : []; }), ...judged.spellings()];
    const said = saysIn(judged.free.map((e) => e.passage), judged.changes), allowed = (text: string): boolean => names.some((name) => same(name, text)) || said(text);

    const raw = datesOf({ kind: node.kind, validFrom: node.validFrom, validTo: node.validTo, attributes: node.attributes });
    let validFrom = judged.detail("from", raw.from), validTo = judged.detail("to", raw.to);
    // Another end by an open source, which the start on file does not fit: then neither is known together.
    if (validFrom && validTo && validFrom.slice(0, validTo.length) > validTo.slice(0, validFrom.length)) { if (raw.from?.startsWith(validFrom)) validTo = null; else validFrom = null; }
    const goesOn = raw.end === "ongoing" && judged.detail("going", "1") !== null;
    const attributes: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(node.attributes)) {
      if (key === OWNER_SAW) continue;
      let kept: unknown;
      if (OWNERS.has(key)) kept = value;
      else if (key === "start") kept = writtenAs(value, validFrom) ? value : undefined;
      else if (key === "end") kept = writtenAs(value, validTo) || goesOn ? value : undefined;
      else if (node.kind === "certification" && (key === "issuer" || key === "credentialId")) kept = typeof value === "string" ? judged.detail(key, value) : value;
      else kept = judged.seen(`attr.${key}`, JSON.stringify(value)) ? value : attributeSaid(value, allowed);
      if (kept !== undefined) attributes[key] = kept;
    }
    return {
      validFrom, validTo, lastPracticedAt: judged.detail("last", node.lastPracticedAt), attributes: attributes as CareerNode["attributes"], judged,
      get summary() { return judged.detail("summary", node.summary); },
      level: (tier) => judged.detail("level", tier) as FluencyTier | null,
    };
  }
  /** Which papers a fact was made from: the open ones by name, and all of them when it was so before a paper of it was held. */
  const refsOf = (refs: readonly string[], judged: Judged): string[] => (judged.before("refs", JSON.stringify(refs)) ? [...refs] : refs.filter((ref) => judged.free.some((e) => e.source === ref || e.source.startsWith(`${ref}#`) || containsText(e.passage, ref))));
  let tiesTo: ReturnType<DatabaseSync["prepare"]> | undefined, own: ReturnType<typeof judging> | undefined, inPapers: ReturnType<typeof heldTexts> | undefined;

  /** What may be shown of a tie or a version: an open passage of it has it, or it was there before every held paper of it. */
  const partOf = (target: string, table: "career_edges" | "career_skill_versions", yes: (value: string) => boolean, ref = false): ((value: string | null | undefined, column?: string) => string | null) => {
    const pieces = evidence(target), free = open(pieces).map((e) => e.passage), heldPieces = pieces.filter((e) => heldOnRecord(evHolds, e) && !OWN_NOTE.test(e.source));
    const written = partWritten(db, table, Number(target.split(":")[1])), opened = open(pieces);
    const before = (value: string, column: string): boolean => (heldPieces.length > 0 && (heldPieces.every((e) => wasThere(written(column, false), e.created_at)) || heldPieces.every((e) => wasThere(written(column), e.created_at)))) || (!ref && heldPieces.length > 0 && heldPieces.every((e) => { const field = /^\d{4}(?:-\d\d){0,2}$/.test(value) ? "from" : value.trim().split(/\s+/).length > 2 ? "summary" : "issuer"; return !(field === "summary" && oneWrite(written(column), e.created_at)) && opened.some((one) => wasThere(one.created_at, e.created_at)) && !(inPapers ??= heldTexts(db))(e)(field, value, { names: [], open: free }); }));
    const dates = (): string[] => free.flatMap((passage) => datesIn(passage).dates);
    return (value, column = "") => (value && (before(value, column) || yes(value) || (/^\d{4}(?:-\d\d){0,2}$/.test(value) ? dates().some((one) => one.startsWith(value)) : free.some((passage) => containsText(passage, value) || value.trim().split(/\s+/).length > 2 && summaryFrom(passage, value))) || (/^\d{4}$/.test(value) && dates().some((one) => one.slice(0, 4) === value))) ? value : null);
  };
  /** The owner's yes to a tie covers the reason that stood on its card; one that came without a card is an older yes, and covers what there is. */
  const tieYes = (id: number): ((value: string) => boolean) => {
    const edge = db.prepare("SELECT confirmation_state AS state FROM career_edges WHERE id = ?").get(id) as { state: string } | undefined;
    if (edge?.state !== "owner_confirmed") return () => false;
    const rows = hasTable(db, "suggestions") ? (db.prepare("SELECT * FROM suggestions WHERE state = 'yes' AND json_extract(undo, '$.edge.id') = ?").all(id) as Array<{ undo: string; accepted_by?: string | null }>) : [];
    if (rows.length) return (value) => rows.some((row) => row.accepted_by !== "auto" && texts((JSON.parse(row.undo) as { change?: unknown }).change).some((one) => same(one, value)));
    return () => !evidence(`edge:${id}`).some((e) => OWN_NOTE.test(e.source));
  };
  return {
    some: () => (held("") || targets!.size > 0),
    touched: (id) => held(`node:${id}`),
    node(node) {
      const shown = look(node.id);
      if (!shown) return node;
      // The store reads a written date only where it may (datesOf); what it left out stays out.
      const validFrom = node.validFrom === null ? null : shown.validFrom, validTo = node.validTo === null ? null : shown.validTo;
      const end = validTo !== null ? "known" : node.end === "ongoing" && shown.attributes.end !== undefined ? "ongoing" : "unknown";
      const { lastPracticedAt, attributes, judged } = shown, fluencyTier = shown.level(node.fluencyTier), { confidence } = node;
      return { ...node, summary: shown.summary, lastPracticedAt, attributes, fluencyTier, evidenceRefs: refsOf(node.evidenceRefs, judged), confidence: confidence === null || judged.before("confidence", String(confidence)) ? confidence : null, validFrom, validTo, end, datesRead: node.datesRead && (validFrom !== null || validTo !== null || end === "ongoing") };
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
      if (row.fluency_tier !== undefined) back.fluency_tier = shown.level(row.fluency_tier);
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
      const ties = (tiesTo ??= db.prepare("SELECT e.id, e.confirmation_state AS state FROM career_edges e JOIN career_nodes n ON n.id = e.to_id WHERE e.from_id = ? AND n.kind = 'employer' AND n.name = ? AND e.invalidated_at IS NULL")).all(id, name) as Array<{ id: number; state: string }>;
      return ties.some((tie) => !held(`edge:${tie.id}`) || tie.state === "owner_confirmed" || open(evidence(`edge:${tie.id}`)).length > 0) ? name : null;
    },
    hides(id) {
      const shown = look(id), node = shown && getCareerNode(id, { db });
      if (!node) return {};
      const last = node.lastPracticedAt ?? node.validTo;
      return { ...(node.fluencyTier !== null && shown.level(node.fluencyTier) === null ? { levelNotShown: true } : {}), ...(last !== null && (shown.lastPracticedAt ?? shown.validTo) === null ? { lastUsedNotShown: true } : {}) };
    },
    level: (id, tier) => (tier === null ? null : (look(id)?.level(tier) ?? (held(`node:${id}`) ? null : tier))),
    version(version) {
      if (!held(`version:${version.id}`)) return version;
      const keep = partOf(`version:${version.id}`, "career_skill_versions", () => {
        // An older yes to the skill covers the versions it had by then.
        const on = db.prepare("SELECT v.updated_at AS at, v.skill_id AS skill FROM career_skill_versions v WHERE v.id = ?").get(version.id) as { at: string; skill: number }, skill = getCareerNode(Number(on.skill), { db });
        const said = (db.prepare("SELECT said_at FROM owner_yes WHERE node_id = ?").get(Number(on.skill)) as { said_at: string } | undefined)?.said_at;
        return skill?.confirmationState === "owner_confirmed" && skill.attributes[OWNER_SAW] === undefined && (said === undefined || on.at <= said);
      });
      return { ...version, start: keep(version.start, "start"), end: keep(version.end, "end"), ...(version.note === undefined ? {} : { note: keep(version.note, "note") }) };
    },
    edge(edge) {
      if (!held(`edge:${edge.id}`)) return edge;
      const keep = partOf(`edge:${edge.id}`, "career_edges", tieYes(edge.id)), ref = partOf(`edge:${edge.id}`, "career_edges", () => false, true);
      return {
        ...edge,
        ...(edge.rationale === undefined ? {} : { rationale: keep(edge.rationale) }),
        ...(edge.validFrom === undefined ? {} : { validFrom: keep(edge.validFrom) }),
        ...(edge.validTo === undefined ? {} : { validTo: keep(edge.validTo) }),
        ...(edge.bridgeRef === undefined ? {} : { bridgeRef: ref(edge.bridgeRef) }),
        ...(edge.evidenceRefs === undefined ? {} : { evidenceRefs: edge.evidenceRefs.filter((one) => ref(one) !== null || open(evidence(`edge:${edge.id}`)).some((e) => e.source === one)) }),
        // A number nobody reads: how sure the import was, of what all its papers say.
        ...(edge.confidence === undefined ? {} : { confidence: edge.confidence === null || ref(String(edge.confidence)) === null ? null : edge.confidence }),
      };
    },
  };
}

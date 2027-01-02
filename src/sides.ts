// Sides of one life (so-17). Work, a hobby and private life are sides of one
// twin, never twins of their own. A skill belongs to every side; a piece
// (evidence, a recording, a fact that is not a skill) belongs to one, and is
// seen from another only with the owner's yes. A piece takes its side from
// its own choice, or else from its source's. A piece with no side waits and
// stays out of every side: unknown is never "no", and never "yes" either.
//
// Choices are kept by link with a print of the piece's words. When an import
// changes the words behind a link, the stricter choice wins: the piece's own
// side and crossings stop counting until the owner looks at it again.
//
// A skill or a project may be marked work or outside work (rt-21). Marked, it
// and everything said of it stay out of a side that is about the other, and
// nothing there says so, unless the owner lets that skill or project in.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { factsShown } from "./fact-shown.ts";
import { choicesPath, crossing, crossings, getSide, listSides, openChoices, pieceSide, pieceSides, setCrossing, setPieceSide, sourceSides, ChoiceError, type Side } from "./choices.ts";
import { lifeOf, shownOn, type LifeMark } from "./graph/life.ts";
import { evidenceHolds, evidenceSetAside, originalOf, originOf } from "./held.ts";
import { CHECKED_SQL } from "./index-recordings.ts";
import { saidFreely, type SuggestionRow } from "./record.ts";
import { sourceHolds } from "./recording-hold.ts";
import { edgesShown, fromGigradar, factHidden, statesFor } from "./state.ts";
import type { SideOf } from "./model/for-model.ts";

/** Where pieces come from, from the widest to the narrowest. The narrowest source with a side wins. */
export const SOURCES = {
  gigradar: "Everything from GigRadar",
  recordings: "Recordings",
  facts: "Facts: employers, roles, projects",
  linkedin: "LinkedIn",
  document: "Documents",
  answer: "Interview answers",
  owner: "What you told Sosia",
  site: "Websites",
  repo: "Repositories",
  test: "Test results",
} as const;
export type Source = keyof typeof SOURCES;
export const isSource = (value: string): value is Source => Object.hasOwn(SOURCES, value);

export const SKILL_KINDS = new Set(["skill", "methodology", "concept"]);

const PIECE = /^sosia:(fact|evidence|recording|document|suggestion)\/(\d+)(?:#(?:turn|t|line|slide)=\d+)?$/;

/** The piece a link points into: a recording's turn belongs to its recording. Null for anything that is not a twin link. */
export function pieceOf(link: string): string | null {
  const match = PIECE.exec(link.trim());
  return match ? `sosia:${match[1]}/${match[2]}` : null;
}

export interface PieceInfo {
  /** Originals and undecided claims belong only to the owner, regardless of source visibility. */
  ownerOnly?: boolean;
  /** Skills cross into every side, unless a life mark says otherwise. */
  skill: boolean;
  /** The owner's mark on a fact, or null when not said. It is no part of `print`: a mark changes no words. */
  life?: LifeMark | null;
  /** Widest first. */
  sources: Source[];
  print: string;
  title: string;
  text: string;
}

const printOf = (...parts: Array<string | null>): string => createHash("sha256").update(parts.map((part) => part ?? "").join("\u0000")).digest("hex");
const clip = (text: string, max = 160): string => (text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`);

/** The print of a fact, from its words alone. */
export const factPrint = (kind: string, name: string, summary: string | null): string => printOf(kind, name, summary);

// infoOf also checks each own piece’s retained origin.
export { fromGigradar };

export function infoOf(db: DatabaseSync, piece: string, mirror: boolean): PieceInfo | null {
  const match = PIECE.exec(piece);
  if (!match) return null;
  const [, kind, raw] = match;
  const id = Number(raw);
  const imported = mirror || db.prepare("SELECT 1 FROM piece_origin WHERE piece = ? AND program = 'gigradar'").get(piece) !== undefined;
  const wide: Source[] = imported ? ["gigradar"] : [];
  if (kind === "document") {
    const row = db.prepare("SELECT name, text FROM documents WHERE id = ?").get(id) as { name: string; text: string } | undefined;
    return row ? { ownerOnly: true, skill: false, sources: [...wide, "document"], print: printOf(row.name, row.text), title: row.name, text: clip(row.text) } : null;
  }
  if (kind === "suggestion") {
    const row = db.prepare("SELECT * FROM suggestions WHERE id = ?").get(id) as SuggestionRow | undefined;
    // Its words are those of a source that is free, as on Waiting; its print is of the whole row, so a choice about it stands.
    return row ? { ownerOnly: true, skill: false, sources: wide.length ? wide : ["document"], print: printOf(row.what, row.passage), title: "Suggestion", text: clip(saidFreely(row, sourceHolds(db))?.from.passage ?? "") } : null;
  }
  if (kind === "fact") {
    const row = db.prepare("SELECT kind, name, summary, attributes FROM career_nodes WHERE id = ?").get(id) as { kind: string; name: string; summary: string | null; attributes: string } | undefined;
    if (!row) return null;
    return { skill: SKILL_KINDS.has(row.kind), life: lifeOf(JSON.parse(row.attributes) as Record<string, unknown>), sources: [...wide, "facts"], print: factPrint(row.kind, row.name, row.summary), title: `${row.kind}: ${row.name}`, text: clip(row.summary ?? "") };
  }
  if (kind === "evidence") {
    const row = db.prepare("SELECT source, source_kind, passage FROM career_evidence WHERE id = ?").get(id) as { source: string; source_kind: Source & string; passage: string } | undefined;
    if (!row) return null;
    const origin = originOf(db, { source: row.source, sourceKind: row.source_kind as never });
    const narrow: Source = origin.from === "recording" || origin.from === "recording that cannot be found" ? "recordings" : isSource(row.source_kind) ? row.source_kind : "document";
    return { skill: false, sources: [...wide, narrow], print: printOf(row.source, row.passage), title: evidenceName(db, row.source, origin), text: clip(row.passage) };
  }
  const row = db.prepare(`SELECT title, occurred_at, body FROM episodes WHERE id = ? AND ${CHECKED_SQL}`).get(id) as { title: string; occurred_at: string; body: string } | undefined;
  if (!row) return null;
  return { skill: false, sources: [...wide, "recordings"], print: printOf(row.title, row.body), title: recordingName(row), text: "" };
}

/**
 * What a piece says, for a list the owner reads: a held one keeps its title and its words back. Its
 * print stays, so a choice about it still counts once it is let go. For one read, as `sourceHolds`.
 */
export function heldBack(db: DatabaseSync): (piece: string, info: PieceInfo) => PieceInfo {
  const held = pieceHeld(db);
  let told: ReturnType<typeof factsShown> | undefined;
  /** What only a held paper says of a fact that is shown for another reason is kept back too. */
  const words = (piece: string, info: PieceInfo): PieceInfo => {
    const id = Number(/^sosia:fact\/(\d+)$/.exec(piece)?.[1] ?? 0);
    if (!id || !(told ??= factsShown(db)).touched(id)) return info;
    const row = db.prepare("SELECT id, summary FROM career_nodes WHERE id = ?").get(id) as { id: number; summary: string | null };
    return { ...info, text: clip(told.row(row).summary ?? "") };
  };
  return (piece, info) => (held(piece) ? { ...info, title: "Held until you let it in", text: "" } : words(piece, info));
}
/** Whether a fact, evidence, recording, paper or suggestion waits (or hangs on a held, denied, or set-aside edge). */
function pieceHeld(db: DatabaseSync): (piece: string) => boolean {
  const holds = sourceHolds(db), evidence = evidenceHolds(db, holds);
  const evStmt = db.prepare("SELECT source, target FROM career_evidence WHERE id = ?");
  let states: ReturnType<typeof statesFor> | undefined;
  let edgeShows: ((edgeId: number) => boolean) | undefined;
  let aside: Set<number> | undefined;
  return (piece) => {
    const [, kind, raw] = PIECE.exec(piece) ?? [], id = Number(raw);
    if (kind === "recording" || kind === "document") return holds(`sosia:${kind}/${id}`) !== null;
    if (kind === "fact") return factHidden(states ??= statesFor(db, holds), id);
    if (kind === "evidence") {
      const row = evStmt.get(id) as { source: string; target: string } | undefined;
      if (!row) return false;
      if (evidence({ id, source: row.source }) !== null) return true;
      if (row.target.startsWith("edge:")) {
        aside ??= evidenceSetAside(db);
        edgeShows ??= edgesShown(db, "owner", undefined, (states ??= statesFor(db, holds)));
        return aside.has(id) || !edgeShows(Number(row.target.slice(5)));
      }
      return false;
    }
    if (kind !== "suggestion") return false;
    const row = db.prepare("SELECT * FROM suggestions WHERE id = ?").get(id) as SuggestionRow | undefined;
    return row !== undefined && saidFreely(row, holds) === null;
  };
}

/** What a yes to let a marked skill or project in is kept with: its words and the mark, so a yes from before the mark lets nothing in. */
const markedPrint = (info: PieceInfo, life: LifeMark): string => printOf(info.print, "marked", life);
/** Every form a choice about these words is kept with, in one order. */
export const printsOf = (print: string): string[] => [print, ...(["outside", "work"] as const).map((life) => printOf(print, "marked", life))];
/** A yes for the words as they are now, whatever the mark was. */
const sameWords = (info: PieceInfo, print: string): boolean => print === info.print || print === markedPrint(info, "outside") || print === markedPrint(info, "work");
/** Its mark keeps it out of a side that is about `asks`, unless the owner lets it in. */
const keptOut = (info: PieceInfo, asks: Side["asks"]): boolean => !shownOn(info.life ?? null, asks);
/** Whether a yes counts for a side now. */
const yesHolds = (info: PieceInfo, asks: Side["asks"], print: string): boolean => (keptOut(info, asks) ? print === markedPrint(info, info.life!) : sameWords(info, print));

/** The marked facts a piece is, or says something of: evidence is said of a fact, of one version of it, or of a link between two. */
function markedSubjects(db: DatabaseSync, piece: string): Array<{ piece: string; info: PieceInfo }> {
  const [, kind, raw] = PIECE.exec(piece) ?? [];
  const ids = new Set<number>();
  if (kind === "fact") ids.add(Number(raw));
  if (kind === "evidence") {
    const evidIds = new Set<number>([Number(raw)]);
    const orig = originalOf(db, piece);
    const origMatch = /^sosia:evidence\/(\d+)$/.exec(orig);
    if (origMatch) evidIds.add(Number(origMatch[1]));
    for (const evidId of evidIds) {
      const { target } = (db.prepare("SELECT target FROM career_evidence WHERE id = ?").get(evidId) as { target: string } | undefined) ?? { target: "" };
      const [on, id] = [target.split(":")[0], Number(target.split(":")[1])];
      if (on === "node") ids.add(id);
      if (on === "version") for (const row of db.prepare("SELECT skill_id AS id FROM career_skill_versions WHERE id = ?").all(id) as Array<{ id: number }>) ids.add(Number(row.id));
      // Every edge, also a held one: this only keeps more from a side, and gives nothing out.
      if (on === "edge") for (const row of db.prepare("SELECT from_id AS id FROM career_edges WHERE id = ? UNION SELECT to_id FROM career_edges WHERE id = ?").all(id, id) as Array<{ id: number }>) ids.add(Number(row.id));
    }
  }
  return [...ids].flatMap((id) => {
    const link = `sosia:fact/${id}`;
    const info = infoOf(db, link, false);
    return info?.life && info.life !== "both" ? [{ piece: link, info }] : [];
  });
}

/** A recording's title, or its day when it has none. */
const recordingName = (row: { title: string | null; occurred_at: string | null }): string =>
  row.title?.trim() || (/^\d{4}-\d{2}-\d{2}/.test(row.occurred_at ?? "") ? `Recording from ${row.occurred_at!.slice(0, 10)}` : "A recording with no title");

/** Evidence from a recording is named after the recording, never by its raw link. */
function evidenceName(db: DatabaseSync, source: string, origin: ReturnType<typeof originOf>): string {
  if (origin.from === "recording that cannot be found") return "From a recording that is not here";
  if (origin.from !== "recording") return source;
  const row = db.prepare("SELECT title, occurred_at FROM episodes WHERE id = ?").get(Number(origin.link.split("/")[1])) as { title: string; occurred_at: string } | undefined;
  return row ? `From ${recordingName(row)}` : "From a recording that is not here";
}

export interface SideAnswer {
  /** The side it belongs to; null while it waits. */
  side: number | null;
  /** Where the side came from: the piece's own choice or its source. */
  from: "piece" | "source" | null;
  /** The piece changed behind its link since the owner chose; it waits for another look. */
  again: boolean;
  /** A skill: it belongs to every side. */
  crosses: boolean;
}
const NONE: SideAnswer = { side: null, from: null, again: false, crosses: false };

function resolve(info: PieceInfo | null, own: { side: number; print: string } | null, bySource: Map<string, number>): SideAnswer {
  if (!info) return NONE;
  if (info.skill) return { ...NONE, crosses: true };
  if (own) return own.print === info.print ? { ...NONE, side: own.side, from: "piece" } : { ...NONE, again: true };
  for (const source of [...info.sources].reverse()) {
    const side = bySource.get(source);
    if (side !== undefined) return { ...NONE, side, from: "source" };
  }
  return NONE;
}

/** Which side one link belongs to. */
export function sideOf(db: DatabaseSync, choices: DatabaseSync, link: string): SideAnswer {
  const piece = pieceOf(link);
  if (!piece) return NONE;
  const orig = originalOf(db, piece);
  return resolve(infoOf(db, orig, fromGigradar(db)), pieceSide(choices, orig), sourceSides(choices));
}

/**
 * The limit forModel() takes for one side: is this link here, in another
 * side, or waiting for one. Read once per call of the door; a chat makes a
 * new one for every turn, so a choice made meanwhile counts at once.
 */
export function sideLimit(db: DatabaseSync, choices: DatabaseSync, sideId: number): SideOf {
  const mirror = fromGigradar(db);
  const bySource = sourceSides(choices);
  const asks = getSide(choices, sideId)?.asks ?? null;
  const aside = evidenceSetAside(db);
  const known = new Map<string, ReturnType<SideOf>>();
  let states: ReturnType<typeof statesFor> | undefined;
  return (link) => {
    const piece = pieceOf(link);
    if (!piece) return "unsided";
    const cached = known.get(piece);
    if (cached) return cached;
    const ev = /^sosia:evidence\/(\d+)$/.exec(piece);
    if (ev && aside.has(Number(ev[1]))) {
      known.set(piece, "hidden");
      return "hidden";
    }
    const orig = originalOf(db, piece);
    const fact = /^sosia:fact\/(\d+)$/.exec(piece);
    const origFact = orig !== piece ? /^sosia:fact\/(\d+)$/.exec(orig) : null;
    if ((fact && factHidden(states ??= statesFor(db), Number(fact[1]))) || (origFact && factHidden(states ??= statesFor(db), Number(origFact[1])))) {
      known.set(piece, "hidden");
      return "hidden";
    }
    const info = infoOf(db, orig, mirror);
    if (orig !== piece && !info) {
      known.set(piece, "hidden");
      return "hidden";
    }
    const answer = resolve(info, pieceSide(choices, orig), bySource);
    let where: ReturnType<SideOf>;
    const letIn = (target: string, of: PieceInfo): boolean => {
      const yes = crossing(choices, target, sideId);
      return yes !== null && yesHolds(of, asks, yes.print);
    };
    if (markedSubjects(db, piece).some((subject) => keptOut(subject.info, asks) && !letIn(subject.piece, subject.info))) where = "hidden";
    else if (answer.crosses || answer.side === sideId || (info && keptOut(info, asks) && letIn(orig, info))) where = "here";
    else if (answer.side === null) where = "unsided";
    else where = letIn(orig, info!) ? "here" : "elsewhere";
    known.set(piece, where);
    return where;
  };
}

/** Every piece a side could hold: evidence, recordings and papers that are not held, and facts that are not skills or withdrawn. */
export function* pieces(db: DatabaseSync): Generator<string> {
  const held = pieceHeld(db);
  for (const row of db.prepare("SELECT d.id FROM documents d JOIN piece_origin o ON o.piece = 'sosia:document/' || d.id WHERE o.program = 'gigradar' ORDER BY d.id").iterate() as Iterable<{ id: number }>) if (!held(`sosia:document/${row.id}`)) yield `sosia:document/${row.id}`;
  for (const row of db.prepare("SELECT s.id FROM suggestions s JOIN piece_origin o ON o.piece = 'sosia:suggestion/' || s.id WHERE o.program = 'gigradar' AND s.state = 'waiting' ORDER BY s.id").iterate() as Iterable<{ id: number }>) if (!held(`sosia:suggestion/${row.id}`)) yield `sosia:suggestion/${row.id}`;

  for (const row of db.prepare("SELECT id FROM career_evidence ORDER BY id").iterate() as Iterable<{ id: number }>) if (!held(`sosia:evidence/${row.id}`)) yield `sosia:evidence/${row.id}`;
  for (const row of db.prepare(`SELECT id FROM episodes WHERE ${CHECKED_SQL} ORDER BY id`).iterate() as Iterable<{ id: number }>) if (!held(`sosia:recording/${row.id}`)) yield `sosia:recording/${row.id}`;
  for (const row of db.prepare(`SELECT id FROM career_nodes WHERE invalidated_at IS NULL AND kind NOT IN (${[...SKILL_KINDS].map((kind) => `'${kind}'`).join(", ")}) ORDER BY id`).iterate() as Iterable<{ id: number }>) if (!held(`sosia:fact/${row.id}`)) yield `sosia:fact/${row.id}`;
}

/** How many pieces wait for a side. */
export function waitingForSide(db: DatabaseSync, choices: DatabaseSync): number {
  return sidesView(db, choices, { list: 0 }).waiting;
}

export interface SidesView {
  sides: Side[];
  sources: { source: Source; label: string; side: number | null; count: number }[];
  /** How many pieces wait for a side. */
  waiting: number;
  /** The first of them, for the owner to give a side one by one. */
  waitingPieces: { link: string; title: string; text: string; source: string }[];
  /** Pieces with a side of their own, or with a yes to be seen from another side, and the sides each may be seen from. */
  pieces: { link: string; title: string; side: number; from: "piece" | "source"; crosses: number[] }[];
  /** Marked skills and projects the owner let into a side their mark keeps them out of, when they are not among `pieces`. */
  letIn: { link: string; title: string; life: LifeMark; crosses: number[] }[];
  /** Choices that stopped counting because the piece changed behind its link. */
  again: { link: string; title: string; side: number; what: "side" | "crossing" }[];
}

/** The sides that see a piece by the owner's yes: other sides than its own, and those its mark would keep it out of. */
function crossesOf(sides: Side[], piece: string, info: PieceInfo, own: number | null, crossed: ReturnType<typeof crossings>): number[] {
  const asksOf = new Map(sides.map((side) => [side.id, side.asks]));
  return crossed
    .filter((c) => c.link === piece && asksOf.has(c.side) && yesHolds(info, asksOf.get(c.side)!, c.print))
    .filter((c) => keptOut(info, asksOf.get(c.side)!) || (own !== null && c.side !== own && !info.skill))
    .map((c) => c.side);
}

/** Everything the Sides screen shows. */
export function sidesView(db: DatabaseSync, choices: DatabaseSync, opts: { list?: number } = {}): SidesView {
  const list = opts.list ?? 50;
  const mirror = fromGigradar(db);
  const bySource = sourceSides(choices);
  const counts = new Map<Source, number>();
  const waitingPieces: SidesView["waitingPieces"] = [];
  let waiting = 0;
  let gigradarCount = 0;
  const info = new Map<string, PieceInfo | null>(), back = heldBack(db);
  const infoFor = (piece: string) => {
    if (!info.has(piece)) {
      const found = infoOf(db, piece, mirror);
      info.set(piece, found && back(piece, found));
    }
    return info.get(piece)!;
  };
  for (const piece of pieces(db)) {
    const found = infoOf(db, piece, mirror);
    if (!found) continue;
    if (found.sources.includes("gigradar")) gigradarCount += 1;
    const narrow = found.sources.at(-1)!;
    counts.set(narrow, (counts.get(narrow) ?? 0) + 1);
    const orig = originalOf(db, piece);
    const origInfo = orig === piece ? found : infoOf(db, orig, mirror);
    const answer = resolve(origInfo, pieceSide(choices, orig), bySource);
    if (answer.side !== null || answer.crosses) continue;
    waiting += 1;
    if (waitingPieces.length < list) {
      const { title, text } = back(piece, found);
      waitingPieces.push({ link: piece, title, text, source: SOURCES[narrow] });
    }
  }
  if (gigradarCount > 0) counts.set("gigradar", gigradarCount);
  const sources = (Object.keys(SOURCES) as Source[]).filter((source) => counts.get(source)).map((source) => ({ source, label: SOURCES[source], side: bySource.get(source) ?? null, count: counts.get(source)! }));

  const sides = listSides(choices);
  const crossed = crossings(choices);
  const again: SidesView["again"] = [];
  const own: SidesView["pieces"] = [];
  for (const choice of pieceSides(choices)) {
    const found = infoFor(choice.link);
    if (!found) continue;
    if (found.print !== choice.print) again.push({ link: choice.link, title: found.title, side: choice.side, what: "side" });
    else own.push({ link: choice.link, title: found.title, side: choice.side, from: "piece", crosses: crossesOf(sides, choice.link, found, choice.side, crossed) });
  }
  for (const choice of crossed) {
    const found = infoFor(choice.link);
    // A skill that is not marked needs no yes, so an old one is nothing to look at again.
    if (found && !(found.skill && !sides.some((side) => keptOut(found, side.asks))) && !sameWords(found, choice.print) && !again.some((item) => item.link === choice.link)) again.push({ link: choice.link, title: found.title, side: choice.side, what: "crossing" });
  }
  // A piece that takes its source's side, with a yes to be seen from another: the owner sees that yes here, and can take it back.
  for (const choice of crossed) {
    if (own.some((item) => item.link === choice.link) || again.some((item) => item.link === choice.link)) continue;
    const found = infoFor(choice.link);
    if (!found || !sameWords(found, choice.print)) continue;
    const answer = resolve(found, pieceSide(choices, choice.link), bySource);
    if (answer.side === null || answer.from !== "source") continue;
    const crosses = crossesOf(sides, choice.link, found, answer.side, crossed);
    if (crosses.length) own.push({ link: choice.link, title: found.title, side: answer.side, from: "source", crosses });
  }
  // A marked skill, or a marked project with no side of its own yet: its yes can be taken back here too.
  const letIn: SidesView["letIn"] = [];
  for (const link of new Set(crossed.map((choice) => choice.link))) {
    const found = infoFor(link);
    if (!found?.life || own.some((item) => item.link === link)) continue;
    const crosses = crossesOf(sides, link, found, null, crossed);
    if (crosses.length) letIn.push({ link, title: found.title, life: found.life, crosses });
  }
  return { sides, sources, waiting, waitingPieces, pieces: own, letIn, again };
}

/** One piece as the owner chooses its side: where it is, why, and the sides that may see it. */
export interface PieceSide {
  link: string;
  title: string;
  text: string;
  /** The side it is in now; null while it waits. */
  side: number | null;
  from: "piece" | "source" | null;
  /** The side its source gives it, which it follows unless it has its own. */
  sourceSide: number | null;
  again: boolean;
  /** A skill: it belongs to every side, and nothing here is chosen. */
  skill: boolean;
  /** The sides the owner said may see it, for its words as they are now. */
  crosses: number[];
  /** The owner's mark on a skill or a project. */
  life: LifeMark | null;
  /** The sides its mark keeps it out of, unless the owner lets it in. */
  keptOutOf: number[];
}

function pieceSideOf(
  choices: DatabaseSync,
  piece: string,
  info: PieceInfo,
  bySource: Map<string, number>,
  crossed = crossings(choices),
  sides = listSides(choices),
  orig = piece,
  origInfo: PieceInfo | null = info,
): PieceSide {
  const answer = resolve(origInfo, pieceSide(choices, orig), bySource);
  const sourceSide = origInfo ? [...origInfo.sources].reverse().map((source) => bySource.get(source)).find((side) => side !== undefined) ?? null : null;
  const crosses = origInfo ? crossesOf(sides, orig, origInfo, answer.side, crossed) : [];
  const keptOutOf = origInfo ? sides.filter((side) => keptOut(origInfo, side.asks)).map((side) => side.id) : [];
  return { link: piece, title: info.title, text: info.text, side: answer.side, from: answer.from, sourceSide, again: answer.again, skill: info.skill, crosses, life: origInfo?.life ?? null, keptOutOf };
}

/** The side of the piece a link points into, for its source panel. */
export function pieceSideView(db: DatabaseSync, choices: DatabaseSync, link: string): PieceSide {
  const piece = pieceOf(link);
  const mirror = fromGigradar(db);
  const info = piece ? infoOf(db, piece, mirror) : null;
  if (!piece || !info) throw new ChoiceError("Nothing is stored under that link.");
  const orig = originalOf(db, piece);
  const origInfo = orig === piece ? info : infoOf(db, orig, mirror);
  return pieceSideOf(choices, piece, heldBack(db)(piece, info), sourceSides(choices), undefined, undefined, orig, origInfo);
}

export interface SourcePieces {
  source: Source;
  label: string;
  side: number | null;
  /** How many pieces the source holds. */
  count: number;
  /** Where this page starts. */
  from: number;
  pieces: PieceSide[];
}

/** The pieces of one source, a page at a time, so each can get its own side or be let into another. */
export function sourcePieces(db: DatabaseSync, choices: DatabaseSync, source: Source, opts: { from?: number; list?: number } = {}): SourcePieces {
  const from = Math.max(0, opts.from ?? 0);
  const list = Math.max(0, opts.list ?? 50);
  const mirror = fromGigradar(db);
  const bySource = sourceSides(choices);
  const crossed = crossings(choices);
  const sides = listSides(choices), back = heldBack(db);
  const page: PieceSide[] = [];
  let count = 0;
  for (const piece of pieces(db)) {
    const found = infoOf(db, piece, mirror);
    // Counted as the Sides screen counts them: by the narrowest source, and every piece of a mirror under GigRadar.
    if (!found || !(source === "gigradar" ? found.sources.includes(source) : found.sources.at(-1) === source)) continue;
    if (count >= from && page.length < list) {
      const orig = originalOf(db, piece);
      const origInfo = orig === piece ? found : infoOf(db, orig, mirror);
      page.push(pieceSideOf(choices, piece, back(piece, found), bySource, crossed, sides, orig, origInfo));
    }
    count += 1;
  }
  return { source, label: SOURCES[source], side: bySource.get(source) ?? null, count, from, pieces: page };
}

function pieceFor(db: DatabaseSync, link: string): { piece: string; info: PieceInfo } {
  const piece = pieceOf(link);
  const mirror = fromGigradar(db);
  const own = piece ? infoOf(db, piece, mirror) : null;
  if (!piece || !own) throw new ChoiceError("Nothing is stored under that link.");
  const original = originalOf(db, piece);
  const info = original === piece ? own : infoOf(db, original, mirror);
  if (!info) throw new ChoiceError("Nothing is stored under that link.");
  return { piece: original, info };
}

/**
 * True when a reader that asks for work (a resume, a job answer, the public
 * copy) must leave this out: it is, or is said of, something marked outside
 * work that the owner let into no side about work. With no choices kept yet
 * there is no yes.
 */
export function hiddenFromWork(db: DatabaseSync, choices: DatabaseSync | null, link: string): boolean {
  const piece = pieceOf(link);
  const subjects = piece ? markedSubjects(db, piece).filter(({ info }) => keptOut(info, "work")) : [];
  if (!subjects.length) return false;
  const work = choices ? listSides(choices).filter((side) => side.asks === "work") : [];
  return subjects.some(({ piece: subject, info }) => !work.some((side) => crossing(choices!, subject, side.id)?.print === markedPrint(info, "outside")));
}

/** Every fact a reader that asks for work leaves out (hiddenFromWork). Opens the choices beside the twin only to read, and makes none. */
export function factsHiddenFromWork(db: DatabaseSync): Set<number> {
  const marked = (db.prepare("SELECT id, attributes FROM career_nodes WHERE attributes LIKE '%\"life\"%'").all() as Array<{ id: number; attributes: string }>).filter((row) => lifeOf(JSON.parse(row.attributes) as Record<string, unknown>) === "outside").map((row) => Number(row.id));
  if (!marked.length) return new Set();
  const file = (db.prepare("PRAGMA database_list").all() as Array<{ name: string; file: string }>).find((one) => one.name === "main")?.file;
  const home = file ? path.dirname(file) : null;
  const choices = home && fs.existsSync(choicesPath(home)) ? openChoices(home, { readOnly: true }) : null;
  try {
    return new Set(marked.filter((id) => hiddenFromWork(db, choices, `sosia:fact/${id}`)));
  } finally {
    choices?.close();
  }
}

/** Gives one piece its own side, as its words are now; null lets it follow its source again. */
export function chooseSide(db: DatabaseSync, choices: DatabaseSync, link: string, sideId: number | null): void {
  const { piece, info } = pieceFor(db, link);
  if (info.skill) throw new ChoiceError("A skill belongs to every side.");
  setPieceSide(choices, piece, sideId, info.print);
  // A yes given for older words does not carry over: the owner says it again if it still holds.
  for (const old of crossings(choices)) if (old.link === piece && !sameWords(info, old.print)) setCrossing(choices, piece, old.side, false, old.print);
}

/** The owner's yes, or no, for one piece to be seen from another side; for a marked skill or project, also from a side its mark keeps it out of. */
export function letCross(db: DatabaseSync, choices: DatabaseSync, link: string, sideId: number, yes: boolean): void {
  const { piece, info } = pieceFor(db, link);
  const side = getSide(choices, sideId);
  if (yes && !side) throw new ChoiceError("That side is not there any more.");
  const marked = side !== null && keptOut(info, side.asks);
  if (yes && info.skill && !marked) throw new ChoiceError("A skill belongs to every side.");
  setCrossing(choices, piece, sideId, yes, marked ? markedPrint(info, info.life!) : info.print);
}

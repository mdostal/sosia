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
import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

import { crossing, crossings, getSide, listSides, pieceSide, pieceSides, setCrossing, setPieceSide, sideAsks, sourceSides, ChoiceError, type Side } from "./choices.ts";
import { lifeOf, shownOn } from "./graph/life.ts";
import { getMeta } from "./home.ts";
import { originOf } from "./held.ts";
import { CHECKED_SQL } from "./index-recordings.ts";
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

const SKILL_KINDS = new Set(["skill", "methodology", "concept"]);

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
  /** The owner's mark, or null when not said. Never guessed. */
  life?: "work" | "outside" | "both" | null;
  /** A skill or project the life mark applies to, or evidence of one. */
  marked?: boolean;
  /** Widest first. */
  sources: Source[];
  print: string;
  title: string;
  text: string;
}

const printOf = (...parts: Array<string | null>): string => createHash("sha256").update(parts.map((part) => part ?? "").join("\u0000")).digest("hex");
const clip = (text: string, max = 160): string => (text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`);

/** A mirror holds only what came from GigRadar. infoOf also checks each own piece’s retained origin. */
export const fromGigradar = (db: DatabaseSync): boolean => getMeta(db, "mode") === "mirror";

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
    const row = db.prepare("SELECT what, passage, from_source FROM suggestions WHERE id = ?").get(id) as { what: string; passage: string; from_source: string } | undefined;
    return row ? { ownerOnly: true, skill: false, sources: wide.length ? wide : ["document"], print: printOf(row.what, row.passage), title: "Suggestion", text: clip(row.passage) } : null;
  }
  if (kind === "fact") {
    const row = db.prepare("SELECT kind, name, summary FROM career_nodes WHERE id = ?").get(id) as { kind: string; name: string; summary: string | null } | undefined;
    if (!row) return null;
    const attrs = db.prepare("SELECT attributes FROM career_nodes WHERE id = ?").get(id) as { attributes: string } | undefined;
    let life = null;
    try { life = lifeOf(JSON.parse(attrs?.attributes ?? "{}") as Record<string, unknown>); } catch { life = null; }
    return { skill: SKILL_KINDS.has(row.kind), life, marked: SKILL_KINDS.has(row.kind) || row.kind === "project", sources: [...wide, "facts"], print: printOf(row.kind, row.name, row.summary, life), title: `${row.kind}: ${row.name}`, text: clip(row.summary ?? "") };
  }
  if (kind === "evidence") {
    const row = db.prepare("SELECT source, source_kind, passage FROM career_evidence WHERE id = ?").get(id) as { source: string; source_kind: Source & string; passage: string } | undefined;
    if (!row) return null;
    const origin = originOf(db, { source: row.source, sourceKind: row.source_kind as never });
    const narrow: Source = origin.from === "recording" || origin.from === "recording that cannot be found" ? "recordings" : isSource(row.source_kind) ? row.source_kind : "document";
    const target = db.prepare("SELECT target FROM career_evidence WHERE id = ?").get(id) as { target: string } | undefined;
    const nodeId = /^node:(\d+)$/.exec(target?.target ?? "");
    const subject = nodeId ? infoOf(db, `sosia:fact/${nodeId[1]}`, mirror) : null;
    return { skill: false, life: subject?.life ?? null, marked: Boolean(subject?.marked && subject.life), sources: [...wide, narrow], print: printOf(row.source, row.passage, subject?.life ?? null), title: evidenceName(db, row.source, origin), text: clip(row.passage) };
  }
  const row = db.prepare(`SELECT title, occurred_at, body FROM episodes WHERE id = ? AND ${CHECKED_SQL}`).get(id) as { title: string; occurred_at: string; body: string } | undefined;
  if (!row) return null;
  return { skill: false, sources: [...wide, "recordings"], print: printOf(row.title, row.body), title: recordingName(row), text: "" };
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
  return resolve(infoOf(db, piece, fromGigradar(db)), pieceSide(choices, piece), sourceSides(choices));
}

/**
 * The limit forModel() takes for one side: is this link here, in another
 * side, or waiting for one. Read once per call of the door; a chat makes a
 * new one for every turn, so a choice made meanwhile counts at once.
 */
export function sideLimit(db: DatabaseSync, choices: DatabaseSync, sideId: number): SideOf {
  const mirror = fromGigradar(db);
  const bySource = sourceSides(choices);
  const known = new Map<string, ReturnType<SideOf>>();
  return (link) => {
    const piece = pieceOf(link);
    if (!piece) return "unsided";
    const cached = known.get(piece);
    if (cached) return cached;
    const info = infoOf(db, piece, mirror);
    const answer = resolve(info, pieceSide(choices, piece), bySource);
    let where: ReturnType<SideOf>;
    const asks = sideAsks(choices, sideId);
    const crossed = info ? crossing(choices, piece, sideId)?.print === info.print : false;
    const blocked = Boolean(info?.marked && info.life && !shownOn(info.life, asks) && !crossed);
    if (blocked) where = "elsewhere";
    else if (answer.crosses || answer.side === sideId) where = "here";
    else if (answer.side === null) where = "unsided";
    else where = crossed ? "here" : "elsewhere";
    known.set(piece, where);
    return where;
  };
}

/** Every piece a side could hold: evidence and recordings that are not held, and facts that are not skills or withdrawn. */
export function* pieces(db: DatabaseSync): Generator<string> {
  for (const row of db.prepare("SELECT d.id FROM documents d JOIN piece_origin o ON o.piece = 'sosia:document/' || d.id WHERE o.program = 'gigradar' ORDER BY d.id").iterate() as Iterable<{ id: number }>) yield `sosia:document/${row.id}`;
  for (const row of db.prepare("SELECT s.id FROM suggestions s JOIN piece_origin o ON o.piece = 'sosia:suggestion/' || s.id WHERE o.program = 'gigradar' AND s.state = 'waiting' ORDER BY s.id").iterate() as Iterable<{ id: number }>) yield `sosia:suggestion/${row.id}`;

  for (const row of db.prepare("SELECT id FROM career_evidence WHERE id NOT IN (SELECT evidence_id FROM held_evidence) ORDER BY id").iterate() as Iterable<{ id: number }>) yield `sosia:evidence/${row.id}`;
  for (const row of db.prepare(`SELECT id FROM episodes WHERE ${CHECKED_SQL} AND id NOT IN (SELECT recording_id FROM held_recordings) ORDER BY id`).iterate() as Iterable<{ id: number }>) yield `sosia:recording/${row.id}`;
  for (const row of db.prepare(`SELECT id FROM career_nodes WHERE invalidated_at IS NULL AND kind NOT IN (${[...SKILL_KINDS].map((kind) => `'${kind}'`).join(", ")}) ORDER BY id`).iterate() as Iterable<{ id: number }>) yield `sosia:fact/${row.id}`;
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
  /** Choices that stopped counting because the piece changed behind its link. */
  again: { link: string; title: string; side: number; what: "side" | "crossing" }[];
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
  const info = new Map<string, PieceInfo | null>();
  const infoFor = (piece: string) => {
    if (!info.has(piece)) info.set(piece, infoOf(db, piece, mirror));
    return info.get(piece)!;
  };
  for (const piece of pieces(db)) {
    const found = infoOf(db, piece, mirror);
    if (!found) continue;
    if (found.sources.includes("gigradar")) gigradarCount += 1;
    const narrow = found.sources.at(-1)!;
    counts.set(narrow, (counts.get(narrow) ?? 0) + 1);
    const answer = resolve(found, pieceSide(choices, piece), bySource);
    if (answer.side !== null || answer.crosses) continue;
    waiting += 1;
    if (waitingPieces.length < list) waitingPieces.push({ link: piece, title: found.title, text: found.text, source: SOURCES[narrow] });
  }
  if (gigradarCount > 0) counts.set("gigradar", gigradarCount);
  const sources = (Object.keys(SOURCES) as Source[]).filter((source) => counts.get(source)).map((source) => ({ source, label: SOURCES[source], side: bySource.get(source) ?? null, count: counts.get(source)! }));

  const crossed = crossings(choices);
  const again: SidesView["again"] = [];
  const own: SidesView["pieces"] = [];
  for (const choice of pieceSides(choices)) {
    const found = infoFor(choice.link);
    if (!found) continue;
    if (found.print !== choice.print) again.push({ link: choice.link, title: found.title, side: choice.side, what: "side" });
    else own.push({ link: choice.link, title: found.title, side: choice.side, from: "piece", crosses: crossed.filter((c) => c.link === choice.link && c.print === found.print).map((c) => c.side) });
  }
  for (const choice of crossed) {
    const found = infoFor(choice.link);
    if (found && found.print !== choice.print && !again.some((item) => item.link === choice.link)) again.push({ link: choice.link, title: found.title, side: choice.side, what: "crossing" });
  }
  // A piece that takes its source's side, with a yes to be seen from another: the owner sees that yes here, and can take it back.
  for (const choice of crossed) {
    if (own.some((item) => item.link === choice.link) || again.some((item) => item.link === choice.link)) continue;
    const found = infoFor(choice.link);
    if (!found || found.print !== choice.print) continue;
    const answer = resolve(found, pieceSide(choices, choice.link), bySource);
    if (answer.side === null || answer.from !== "source") continue;
    own.push({ link: choice.link, title: found.title, side: answer.side, from: "source", crosses: crossed.filter((c) => c.link === choice.link && c.print === found.print && c.side !== answer.side).map((c) => c.side) });
  }
  return { sides: listSides(choices), sources, waiting, waitingPieces, pieces: own, again };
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
  /** The other sides the owner said may see it, for its words as they are now. */
  crosses: number[];
}

function pieceSideOf(choices: DatabaseSync, piece: string, info: PieceInfo, bySource: Map<string, number>, crossed = crossings(choices)): PieceSide {
  const answer = resolve(info, pieceSide(choices, piece), bySource);
  const sourceSide = [...info.sources].reverse().map((source) => bySource.get(source)).find((side) => side !== undefined) ?? null;
  const crosses = answer.side === null || info.skill ? [] : crossed.filter((c) => c.link === piece && c.print === info.print && c.side !== answer.side).map((c) => c.side);
  return { link: piece, title: info.title, text: info.text, side: answer.side, from: answer.from, sourceSide, again: answer.again, skill: info.skill, crosses };
}

/** The side of the piece a link points into, for its source panel. */
export function pieceSideView(db: DatabaseSync, choices: DatabaseSync, link: string): PieceSide {
  const piece = pieceOf(link);
  const info = piece ? infoOf(db, piece, fromGigradar(db)) : null;
  if (!piece || !info) throw new ChoiceError("Nothing is stored under that link.");
  return pieceSideOf(choices, piece, info, sourceSides(choices));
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
  const page: PieceSide[] = [];
  let count = 0;
  for (const piece of pieces(db)) {
    const found = infoOf(db, piece, mirror);
    // Counted as the Sides screen counts them: by the narrowest source, and every piece of a mirror under GigRadar.
    if (!found || !(source === "gigradar" ? found.sources.includes(source) : found.sources.at(-1) === source)) continue;
    if (count >= from && page.length < list) page.push(pieceSideOf(choices, piece, found, bySource, crossed));
    count += 1;
  }
  return { source, label: SOURCES[source], side: bySource.get(source) ?? null, count, from, pieces: page };
}

function pieceFor(db: DatabaseSync, link: string, allowMarked = false): { piece: string; info: PieceInfo } {
  const piece = pieceOf(link);
  const info = piece ? infoOf(db, piece, fromGigradar(db)) : null;
  if (!piece || !info) throw new ChoiceError("Nothing is stored under that link.");
  if (info.skill && !(allowMarked && info.life)) throw new ChoiceError("A skill belongs to every side.");
  return { piece, info };
}

/** True when a work reader must leave this out: marked outside work, and the owner has not let it cross onto a work side. */
export function hiddenFromWork(db: DatabaseSync, choices: DatabaseSync, link: string): boolean {
  const piece = pieceOf(link);
  const info = piece ? infoOf(db, piece, fromGigradar(db)) : null;
  if (!piece || !info?.life || info.life !== "outside") return false;
  for (const side of listSides(choices)) {
    if (sideAsks(choices, side.id) !== "work") continue;
    if (crossing(choices, piece, side.id)?.print === info.print) return false;
  }
  return true;
}

/** Gives one piece its own side, as its words are now; null lets it follow its source again. */
export function chooseSide(db: DatabaseSync, choices: DatabaseSync, link: string, sideId: number | null): void {
  const { piece, info } = pieceFor(db, link);
  setPieceSide(choices, piece, sideId, info.print);
  // A yes given for older words does not carry over: the owner says it again if it still holds.
  for (const old of crossings(choices)) if (old.link === piece && old.print !== info.print) setCrossing(choices, piece, old.side, false, old.print);
}

/** The owner's yes, or no, for one piece to be seen from another side. */
export function letCross(db: DatabaseSync, choices: DatabaseSync, link: string, sideId: number, yes: boolean): void {
  const { piece, info } = pieceFor(db, link, true);
  if (yes && !getSide(choices, sideId)) throw new ChoiceError("That side is not there any more.");
  setCrossing(choices, piece, sideId, yes, info.print);
}

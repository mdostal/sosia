// The one rule for a detail of a fact (giver, number, dates, summary, level, an attribute) while one of its papers is
// held (PANT-5088). It is shown when one of these holds:
//   a. a passage of an open source of this fact, or of one joined into it, contains it, or that source was read to say it;
//   b. the owner typed it, or said yes while it stood there (owner-saw.ts);
//   c. it was on file before the held paper was attached, as far as the record tells, or that paper was read and gave none.
// When only the held paper says it, it is "not shown", and where an open source says another one, that one is shown.
// Hiding too much is as wrong as leaking. Only a hold on record takes anything away: gone is not held.
import type { DatabaseSync } from "node:sqlite";

import { datesSaid, entrySays, without } from "./entry-says.ts";
import { type EvidenceHolds, heldOnRecord } from "./evidence-held.ts";
import { type CareerNode, type CareerNodeKind, getCareerNode } from "./graph/index.ts";
import { activeJoinedSources, hasTable, joinedAway, keyPrint } from "./joined.ts";
import { agreed, type Brought, detailsOf, type Details, filledBy, hadBefore, isDate, ownerCovers, type Said, saidBy, type Says } from "./owner-saw.ts";
import { DOCUMENT_SOURCE } from "./paper-held.ts";
import { episodeIdOf, ownerNames } from "./recording-hold.ts";
import { containsText, datesIn, type Known, levelIn, levelWords, paperText, summaryFrom } from "./said-in.ts";
import { type AnsweredFact, answersOn, spellingsAnswered, stepsOfAnswers, stepsOfJoins, type WrittenStep, writtenAt, yearsAnswered } from "./written.ts";

export interface ShownReading {
  evHolds: EvidenceHolds;
  aside: ReadonlySet<number>;
}
export interface Piece { id: number; source: string; passage: string; stance: string | null; created_at: string }

/** What Sosia wrote down about a yes: it repeats the words of every source of that yes, held ones too. */
const OWN_NOTE = /^sosia:(?:suggestion|fact)\//;
/** What a change of a fact can give, so that a paper that was read and gave none did not say it. */
const GIVEN: ReadonlySet<string> = new Set(["from", "to", "summary", "issuer", "credentialId"]);
const TIER: Record<string, string> = { entry: "exposure", intermediate: "working", advanced: "proficient", expert: "architect" };
/** One write takes less than this: what it wrote together was not there before. */
const ONE_WRITE = 60_000;
const day = (value: unknown): number => Date.parse(typeof value === "string" && !/[zZ]|[+-]\d{2}:?\d{2}$/.test(value) ? `${value.replace(" ", "T")}Z` : String(value));
/** Whether what was written at `then` was there before a piece came at `came`. Unknown is no. */
export const wasThere = (then: unknown, came: unknown): boolean => day(then) + ONE_WRITE < day(came);

/** Whether the last writing of a fact and the coming of a piece were one write: then nothing tells that what was written was there before. */
export const oneWrite = (then: unknown, came: unknown): boolean => Math.abs(day(then) - day(came)) <= ONE_WRITE;

/** What a change says of one detail. */
function inChange(change: unknown, field: string, kind: CareerNodeKind): string | null {
  const said = (change ?? {}) as Record<string, unknown>, value = (name: string): string | null => (typeof said[name] === "string" && (said[name] as string).trim() ? (said[name] as string) : null);
  if (said.kind !== undefined && said.kind !== kind) return null;
  if (field === "level") return said.do === "level" || said.do === "test" ? (TIER[String(said.level)] ?? null) : null;
  if (field === "attr.suggestionEmployer") return value("employer");
  return said.do === "fact" && GIVEN.has(field) ? value(field) : null;
}
/** What is on file of a detail, as far as a passage contains it. */
function inPassage(passage: string, field: string, onFile: string, of: Details, names: readonly string[], read: (passage: string) => ReturnType<typeof datesIn>): string | null {
  if (isDate(field)) return longest(read(passage).dates.map((one) => agreed(field, onFile, one)));
  if (field === "going") { const { dates, ongoing } = read(passage); return ongoing && (!of.from || dates.some((one) => agreed("from", of.from!, one) !== null)) ? onFile : null; }
  if (field === "summary") return summaryFrom(passage, onFile) ? onFile : null;
  if (field === "level") return levelIn(passage, onFile, names) ? onFile : null;
  // "Not given by the Kiln Guild" is no word for the Kiln Guild.
  passage = passage.replace(/(?<![\p{L}\p{N}])(?:not|never)(?![\p{L}\p{N}])[^.;\r\n]*/giu, " ");
  return containsText(passage, onFile) || (field === "issuer" && without(passage, onFile) !== null) ? onFile : null;
}
const longest = (all: ReadonlyArray<string | null>): string | null => all.reduce((best, one) => (one !== null && one.length > (best?.length ?? 0) ? one : best), null);

/** Whether the held papers themselves have a detail anywhere. Told from the whole paper where Sosia has it, else from the passage. */
export function heldTexts(db: DatabaseSync): (piece: Piece) => (field: string, onFile: string, known?: Known) => boolean {
  const papers = new Map<string, ReturnType<typeof paperText>[]>();
  const body = (source: string): string => {
    const document = DOCUMENT_SOURCE.exec(source);
    if (document) return hasTable(db, "documents") ? ((db.prepare("SELECT text FROM documents WHERE id = ?").get(Number(document[1])) as { text: string } | undefined)?.text ?? "") : "";
    const episode = hasTable(db, "episodes") ? episodeIdOf(db, source) : null;
    return episode === null ? "" : ((db.prepare("SELECT title || char(10) || body AS text FROM episodes WHERE id = ?").get(episode) as { text: string } | undefined)?.text ?? "");
  };
  // What a passage quotes, when it is held for that.
  const quotes = hasTable(db, "held_evidence") ? db.prepare("SELECT * FROM held_evidence WHERE evidence_id = ?") : null;
  return (piece) => {
    const row = quotes?.get(piece.id) as { source?: string | null; recording_id: number | null } | undefined, whole = [piece.source.split("#")[0]!, ...(row?.source ? [row.source] : []), ...(row?.recording_id ? [`sosia:recording/${row.recording_id}`] : [])];
    const read = (key: string, text: () => string): ReturnType<typeof paperText>[] => { let found = papers.get(key); if (!found) { const words = text(); papers.set(key, (found = words ? [paperText(words)] : [])); } return found; };
    const all = [...read(` ${piece.passage}`, () => piece.passage), ...whole.flatMap((one) => read(one, () => body(one)))];
    // Which papers a fact was made from, and how sure that was, is said by no paper itself: nobody can tell.
    return (field, onFile, known = { names: [], open: [] }) => field === "refs" || field === "confidence" || all.some((paper) => {
      if (isDate(field)) return paper.dates.dates.some((one) => agreed(field, onFile, one) !== null);
      if (field === "going") return paper.dates.ongoing;
      if (field === "summary") return paper.muchOf(onFile, known);
      if (field === "level") return levelWords(onFile).some((word) => paper.has(word));
      if (field.startsWith("attr.")) return textsIn(onFile).some((one) => paper.has(one));
      return paper.has(onFile);
    });
  };
}
const textsIn = (raw: string): string[] => { const all = (value: unknown): string[] => (value !== null && typeof value === "object" ? Object.entries(value).flatMap(([key, one]) => [...(Array.isArray(value) ? [] : [key]), ...all(one)]) : typeof value === "string" || typeof value === "number" ? [String(value)] : []); return all(JSON.parse(raw)); };

/** One fact, judged. */
export interface Judged {
  /** A source of it is held, so a detail that is missing is "not shown", never "not on file". */
  held: boolean;
  /** Its sources that may be shown, and what they were read to say. */
  free: Piece[];
  changes: unknown[];
  /** What may be shown of one detail that is on file. */
  detail(field: string, onFile: string | null): string | null;
  /** Whether the owner saw this very detail with a yes, or it was there before the held paper. */
  seen(field: string, onFile: string): boolean;
  /** Whether it was there before every held paper: of what no owner ever reads, as the sources a fact was made from. */
  before(field: string, onFile: string): boolean;
  /** Other names of it that the owner said are one firm with it. */
  spellings(): string[];
}
export type Judge = (node: CareerNode, also?: readonly Says[], pieces?: readonly Piece[]) => Judged;

/** For one read, as `evidenceHolds`: never keep it longer. */
export function judging(db: DatabaseSync, read: () => ShownReading): Judge {
  const evHolds = read().evHolds, onNode = db.prepare("SELECT id, source, passage, stance, created_at FROM career_evidence WHERE target = ? ORDER BY id"), yesesOf = saidBy(db), answered = answersOn(db);
  const brought = hasTable(db, "joins") ? db.prepare("SELECT joined_at AS at, moved FROM joins WHERE keep_id = ? AND undone_at IS NULL ORDER BY id") : null;
  let owners: string[] | undefined, tied: ReturnType<DatabaseSync["prepare"]> | undefined;
  const besides = (id: number): string[] =>
    ((tied ??= db.prepare("SELECT n.name FROM career_edges e JOIN career_nodes n ON n.id = CASE WHEN e.from_id = ?1 THEN e.to_id ELSE e.from_id END WHERE (e.from_id = ?1 OR e.to_id = ?1) AND e.invalidated_at IS NULL AND n.kind IN ('employer', 'client')")).all(id) as Array<{ name: string }>).map((row) => row.name);
  let says: ReturnType<typeof heldTexts> | undefined;
  let away: ReadonlySet<number> | undefined, rowOf: ReturnType<DatabaseSync["prepare"]> | undefined;
  const dates = new Map<string, ReturnType<typeof datesIn>>(), datesOfPassage = (passage: string): ReturnType<typeof datesIn> => { let found = dates.get(passage); if (!found) dates.set(passage, (found = datesIn(passage))); return found; };

  return (node, also = [], given) => {
    const pieces = given ?? (onNode.all(`node:${node.id}`) as unknown as Piece[]), heldPieces = pieces.filter((e) => heldOnRecord(evHolds, e));
    if (!heldPieces.length) return { held: false, free: [...pieces], changes: [], detail: (_field, onFile) => onFile, seen: () => true, before: () => true, spellings: () => [] };
    const of = detailsOf(node), free = pieces.filter((e) => evHolds(e) === null && !read().aside.has(Number(e.id)) && e.stance !== "denies" && !OWN_NOTE.test(e.source)), sources = new Set(free.map((e) => e.source));
    const joined = (away ??= joinedAway(db)).size ? activeJoinedSources(db, node.id) : [], yeses = yesesOf([node.id, ...joined]);
    const joinsOf = (id: number): Brought[] => (!joined.length || !brought ? [] : (brought.all(id) as Array<{ at: string; moved: string }>).map((row) => ({ at: row.at, moved: JSON.parse(row.moved) as Brought["moved"] })));
    const changes = yeses.flatMap(({ each }) => each.filter((one) => sources.has(one.source)).map((one) => one.change)).filter(Boolean);
    let called: string[] | undefined;
    /** Its own name, and those of the facts joined into it. */
    const names = (): string[] => (called ??= [node.name, ...joined.flatMap((id) => getCareerNode(id, { db })?.name ?? [])]);
    const papers = heldPieces.filter((e) => !OWN_NOTE.test(e.source));

    const rows = new Map<number, AnsweredFact | undefined>();
    const row = (id: number): AnsweredFact | undefined => { if (!rows.has(id)) rows.set(id, (rowOf ??= db.prepare("SELECT id, created_at, updated_at FROM career_nodes WHERE id = ?")).get(id) as AnsweredFact | undefined); return rows.get(id); };
    /** What an answer of the owner's to a question of Home or of a card gave this fact. */
    const answersOf = (id: number): ReturnType<typeof answered> => { const on = row(id); return on ? answered(on) : []; };

    let saw: Says[] | undefined;
    /** b. A fact that was joined into this one brought its sources along, and a yes of its own. */
    const covers = (): Says[] => (saw ??= [...also, ...[node, ...joined.flatMap((id) => getCareerNode(id, { db }) ?? [])].flatMap((one) => ownerCovers(db, one, () => ({ yeses, joins: joinsOf(one.id), keyPrint })).concat(yearsAnswered(answersOf(one.id), row(one.id)!, detailsOf(one)))), ...typed()]);
    /** What the owner typed with a yes: no source of it has it, it was not on file before, and nothing was filled up from the record. */
    const typed = (): Says[] => yeses.flatMap((one) => {
      const change = one.undo.change as Record<string, unknown> | undefined, filed = Array.isArray(one.undo.filed) ? one.undo.filed : [], had = hadBefore(one, node.kind);
      if (one.auto || !change || had === undefined || !one.each.every((each) => Boolean(each.change))) return [];
      return [Object.fromEntries(["from", "to", "summary"].map((field) => { const value = inChange(change, field, node.kind); return [field, value && !filed.includes(field) && had[field] !== value && one.each.every((each) => inChange(each.change, field, node.kind) !== value) ? value : null]; }))];
    });
    let joins: Brought[] | undefined, steps: WrittenStep[] | undefined;
    /** When this detail was written: an answer or a join after it that wrote another one does not count. */
    const writtenOf = (field: string): string | undefined => writtenAt(row(node.id)?.updated_at, (steps ??= [...stepsOfAnswers(answersOf(node.id), node.id), ...stepsOfJoins((joins ??= joinsOf(node.id)), node.id)]), field);
    /** c. It was on file before each of the held papers was attached. */
    const before = (field: string, onFile: string): boolean => papers.length > 0 && papers.every((paper) => {
      const join = (joins ??= joinsOf(node.id)).find((one) => one.moved.some((entry) => entry.t === "ev_node" && Number(entry.id) === Number(paper.id)));
      if (join) return !filledBy(join, field, keyPrint);
      const mine = yeses.filter((one) => Number(one.undo.nodeId) === node.id), by = mine.find((one) => Array.isArray(one.undo.added) && one.undo.added.some((id) => Number(id) === Number(paper.id))) ?? mine.find((one) => !Array.isArray(one.undo.added) && one.each.some((each) => each.source === paper.source));
      if (by) return hadBefore(by, node.kind)?.[field] === onFile;
      const written = writtenOf(field);
      if (wasThere(written, paper.created_at)) return true;
      // An import keeps no order of its details, only of the papers: an open one came first, and the held one has nothing of it.
      if ((field === "summary" || field === "level") && oneWrite(written, paper.created_at)) return false;
      return free.some((e) => wasThere(e.created_at, paper.created_at)) && !(says ??= heldTexts(db))(paper)(field, onFile, { names: names(), open: free.map((e) => e.passage) });
    });
    /** Every held paper was read, and none gave this detail: then somebody else did. */
    const gaveNone = (field: string): boolean => GIVEN.has(field) && papers.length > 0 && papers.every(({ source }) => {
      const readings = yeses.flatMap(({ each }) => each.filter((one) => one.source === source).map((one) => one.change));
      return readings.length > 0 && readings.every((change) => Boolean(change) && inChange(change, field, node.kind) === null);
    });
    const seen = (field: string, onFile: string): boolean => covers().some((one) => agreed(field, onFile, one[field]) === onFile) || before(field, onFile) || gaveNone(field);
    let near: string[] | undefined;
    /** What a line that is about this fact alone says of when it was. A line may name its employer beside it. */
    const strict = (passage: string): Array<{ from?: string | null | undefined; to?: string | null | undefined }> =>
      node.kind === "certification" ? entrySays(passage, { name: node.name, issuer: of.issuer ?? null, credentialId: of.credentialId ?? null }, (owners ??= ownerNames(db)))
        : datesSaid(passage, node.name, () => (near ??= besides(node.id)), (owners ??= ownerNames(db)));
    /** Where the open sources say another one than is on file, and all the same: theirs. */
    const another = (field: string): string | null => {
      const said = [...changes.flatMap((change) => inChange(change, field, node.kind) ?? []), ...(field === "from" || field === "to" ? free.flatMap((e) => strict(e.passage).flatMap((one) => one[field] ?? [])) : [])]
        // A year alone may be the other end, which is on file.
        .filter((one) => !isDate(field) || agreed(field, of[field === "from" ? "to" : "from"] ?? "", one) === null);
      const fullest = longest(said);
      return fullest !== null && said.every((one) => agreed(field, fullest, one) !== null) ? fullest : null;
    };
    const known = new Map<string, string | null>();
    return {
      held: true, free, changes, seen, before,
      spellings: () => [node, ...joined.flatMap((id) => getCareerNode(id, { db }) ?? [])].flatMap((one) => spellingsAnswered(answersOf(one.id), one.attributes.aliases)),
      detail(field, onFile) {
        if (onFile === null) return null;
        const key = `${field} ${onFile}`, was = known.get(key);
        if (was !== undefined) return was;
        // The open sources first: mostly one has it whole, and then nobody has to read a held paper.
        let open: string | null = null;
        for (const e of free) if ((open = longest([open, inPassage(e.passage, field, onFile, of, field === "level" ? names() : [], datesOfPassage)])) === onFile) break;
        const shown = open === onFile || seen(field, onFile) ? onFile
          : longest([open, ...covers().map((one) => agreed(field, onFile, one[field])), ...changes.map((change) => agreed(field, onFile, inChange(change, field, node.kind)))]) ?? another(field);
        known.set(key, shown);
        return shown;
      },
    };
  };
}

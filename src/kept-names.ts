// What the owner made private stays private when its paper is forgotten, until the owner takes that away. The thing itself
// is gone then, so what is kept is the least that knows it again: prints of its kind and each name it has had, never what
// else was said of it. They stand in choices.db beside the marks on what is on file, under `sosia:name/<print>`, and count
// for every fact that has one of those names and no mark of its own, whichever way it came: as a paper wrote it, as it
// stood on file, before and after a join or an answer that renamed it. When it is not sure, it is private. A name can be
// checked against a guess this way; it cannot be read out. `print` of such a row holds numbers only, as `<beside>~<of>`:
// those it does not hold for (jobs of that title at another employer, and what was joined into the thing), and the facts it was kept for.
import type { DatabaseSync } from "node:sqlite";

import { certificateNameKey } from "./certificates.ts";
import { attachChoices, pieceSeen, type Seen } from "./choices.ts";
import { goneYeses } from "./gone-pieces.ts";
import { careerNodeKey, type CareerNodeKind } from "./graph/index.ts";
import { changesIn, employersIn, factsOfSuggestions, hasTable, suggestions } from "./kept-prints.ts";
import type { Change } from "./record.ts";
import { factPrint, printsOf, SKILL_KINDS } from "./sides.ts";
import { splitGluedRole } from "./suggestion-identity.ts";

const NAME = "sosia:name/", FACT = /^sosia:fact\/(\d+)$/;
export const isNameLink = (link: string): boolean => link.startsWith(NAME);
/** A job title without the employer that an older paper glued to it: both writings are one job. */
const titleOf = (kind: string, name: string): string => (kind === "role" ? splitGluedRole(name)?.title ?? name : name);
export const nameLink = (kind: string, name: string): string => `${NAME}${factPrint(kind, careerNodeKey(kind as CareerNodeKind, titleOf(kind, name)), null)}`;
/** Every way a name is compared elsewhere: a certificate has a reading of its own. */
export const nameLinks = (kind: string, name: string): string[] => [...new Set([nameLink(kind, name), ...(kind === "certification" && certificateNameKey(name) ? [`${NAME}${factPrint(kind, certificateNameKey(name), null)}`] : [])])];

interface Node { id: number; kind: string; name: string; attributes: string }
/** For one read: many facts are asked for. */
function nodesIn(db: DatabaseSync): (id: number) => Node | undefined {
  const node = db.prepare("SELECT id, kind, name, attributes FROM career_nodes WHERE id = ?");
  return (id) => node.get(id) as Node | undefined;
}

interface Row { link: string; seen: Seen; beside: number[]; of: number[] }
const numbers = (list = ""): number[] => list.split(",").filter(Boolean).map(Number);
const rowIn = ({ link, seen, print }: { link: string; seen: Seen; print: string }): Row => { const [beside, of] = print.split("~"); return { link, seen, beside: numbers(beside), of: numbers(of) }; };
const rowsIn = (choices: DatabaseSync): Row[] => (choices.prepare(`SELECT link, seen, print FROM piece_seen WHERE link >= '${NAME}' AND link < 'sosia:name0'`).all() as Array<{ link: string; seen: Seen; print: string }>).map(rowIn);

type Names = (id: number) => ReadonlySet<string>;
/** For one read: every name a fact is known by, as links: on file, in what is joined into it, and as its papers and its jobs said it. */
function namesIn(db: DatabaseSync): Names {
  const nodeOf = nodesIn(db), known = new Map<number, Set<string>>();
  const drops = hasTable(db, "joins") ? db.prepare("SELECT drop_id AS id FROM joins WHERE keep_id = ? AND undone_at IS NULL") : null;
  let said: Map<number, Set<string>> | undefined;
  const readAll = (): Map<number, Set<string>> => {
    const found = new Map<number, Set<string>>(), by = factsOfSuggestions(db), at = new Map<number, number[]>();
    const say = (id: number, links: readonly string[]): void => { let has = found.get(id); if (!has) found.set(id, (has = new Set())); for (const link of links) has.add(link); };
    for (const yes of goneYeses(db)) if (yes.fact !== undefined && yes.name) say(yes.fact, yes.name.split(",").map((print) => `${NAME}${print}`));
    for (const edge of db.prepare("SELECT e.from_id AS job, e.to_id AS employer FROM career_edges e JOIN career_nodes n ON n.id = e.to_id WHERE n.kind = 'employer' AND e.invalidated_at IS NULL").all() as Array<{ job: number; employer: number }>) at.set(Number(edge.job), [...(at.get(Number(edge.job)) ?? []), Number(edge.employer)]);
    for (const row of suggestions(db)) {
      const fact = row.undo?.includes('"nodeId"') ? (JSON.parse(row.undo) as { nodeId?: number }).nodeId : undefined, ids = new Set([...(by.get(Number(row.id)) ?? []), ...(fact === undefined ? [] : [fact])]);
      if (ids.size) for (const change of changesIn(row)) for (const id of ids) {
        if (change.do !== "tie" && change.name.trim()) say(id, nameLinks(change.kind, change.name));
        // The one employer of a job has the name its papers gave it, also when it went on file under another spelling.
        const employers = at.get(id);
        if (employers?.length === 1) for (const name of employersOfWords(change)) say(employers[0]!, nameLinks("employer", name));
      }
    }
    return found;
  };
  return (id) => {
    let names = known.get(id);
    if (names) return names;
    known.set(id, (names = new Set()));
    said ??= readAll();
    const seen = new Set([id]);
    for (const one of seen) {
      const node = nodeOf(one);
      if (node) { const { aliases, otherNames } = JSON.parse(node.attributes) as Record<string, unknown>; for (const name of [node.name, aliases, otherNames].flat()) if (typeof name === "string" && name.trim()) for (const link of nameLinks(node.kind, name)) names.add(link); }
      for (const link of said.get(one) ?? []) names.add(link);
      for (const drop of (drops?.all(one) ?? []) as Array<{ id: number }>) seen.add(Number(drop.id));
    }
    return names;
  };
}
/** The rows that hold for a fact without a mark of its own. */
function matches(rows: readonly Row[], names: Names): (id: number) => Row[] {
  const byLink = new Map(rows.map((row) => [row.link, row])), byFact = new Map<number, Row[]>();
  for (const row of rows) for (const id of row.of) byFact.set(id, [...(byFact.get(id) ?? []), row]);
  return (id) => [...new Set([...(byFact.get(id) ?? []), ...[...names(id)].flatMap((link) => byLink.get(link) ?? [])])].filter((row) => !row.beside.includes(id));
}

/** The owner's own word on who may see a piece: on the piece itself, or on a thing of that name that was forgotten. For one read. */
export function ownSeen(db: DatabaseSync, choices: DatabaseSync): (piece: string, print: string) => { seen: Seen; print: string } | null {
  let match: ReturnType<typeof matches> | undefined;
  return (piece, print) => {
    const own = pieceSeen(choices, piece), id = FACT.exec(piece)?.[1];
    if (own || id === undefined) return own;
    if (!match) { const rows = rowsIn(choices); match = rows.length ? matches(rows, namesIn(db)) : () => []; }
    const kept = match(Number(id)), closed = kept.some((row) => row.seen === "private");
    // Less than private was said of other words: it waits for another look, as after any change of them.
    return !kept.length ? null : { seen: closed ? "private" : kept[0]!.seen, print: closed ? print : "" };
  };
}

/** The facts that are private by their name alone, for the list where the owner takes such a mark away. */
export function keptByName(db: DatabaseSync, choices: DatabaseSync, names?: Names): Array<{ link: string; seen: Seen; rows: Row[] }> {
  const rows = rowsIn(choices);
  if (!rows.length) return [];
  const match = matches(rows, names ?? namesIn(db));
  return (db.prepare("SELECT id FROM career_nodes WHERE invalidated_at IS NULL ORDER BY id").all() as Array<{ id: number }>).flatMap(({ id }) => {
    const link = `sosia:fact/${id}`, kept = pieceSeen(choices, link) ? [] : match(Number(id));
    return kept.length ? [{ link, seen: kept.some((row) => row.seen === "private") ? "private" as const : kept[0]!.seen, rows: kept }] : [];
  });
}

const employersOfWords = (change: Change): string[] => [...new Set([...employersIn(change), ...(change.kind === "role" ? [splitGluedRole(change.name)?.employer ?? []].flat() : [])])];
const wordsIn = (change: Change): Array<[string, string, string | null]> => [
  ...(change.do === "tie" ? [] : [null, (change as { summary?: string }).summary ?? null].map((summary): [string, string, string | null] => [change.kind, change.name, summary])),
  ...employersOfWords(change).map((name): [string, string, null] => ["employer", name, null]),
];
/** The names of the things a paper says, as links. */
export const thingsIn = (change: Change): string[] => wordsIn(change).flatMap(([kind, name]) => nameLinks(kind, name));
/** A fact that is off file is known by what remembers it; one from before anything did, by the print of its words. */
function namesOffFile(db: DatabaseSync, marks: readonly NarrowMark[]): Map<number, string[]> {
  const nodeOf = nodesIn(db), off = new Map<string, number[]>(), found = new Map<number, string[]>();
  for (const { id, print } of marks) if (print && !nodeOf(id)) off.set(print, [...(off.get(print) ?? []), id]);
  if (off.size) for (const row of suggestions(db)) for (const [kind, name, summary] of changesIn(row).flatMap(wordsIn)) for (const print of printsOf(factPrint(kind, name, summary))) for (const id of off.get(print) ?? []) found.set(id, [...(found.get(id) ?? []), ...nameLinks(kind, name)]);
  return found;
}

const employersOf = (db: DatabaseSync, job: Node): string[] => [
  ...(db.prepare("SELECT n.name FROM career_edges e JOIN career_nodes n ON n.id = e.to_id WHERE e.from_id = ? AND e.relation = 'role_at' AND e.invalidated_at IS NULL").all(job.id) as Array<{ name: string }>).map((row) => row.name),
  ...[(JSON.parse(job.attributes) as { suggestionEmployer?: unknown }).suggestionEmployer, splitGluedRole(job.name)?.employer].filter((name): name is string => typeof name === "string"),
].map((name) => careerNodeKey("employer", name));
/** The jobs of the same title that are known to be at another employer. */
function jobsBeside(db: DatabaseSync, id: number): number[] {
  const job = nodesIn(db)(id), at = job?.kind === "role" ? employersOf(db, job) : [];
  if (!job || !at.length) return [];
  const title = nameLink("role", job.name);
  return (db.prepare("SELECT id, kind, name, attributes FROM career_nodes WHERE kind = 'role' AND id <> ? AND invalidated_at IS NULL").all(id) as unknown as Node[])
    .filter((one) => nameLink("role", one.name) === title).filter((one) => { const its = employersOf(db, one); return its.length > 0 && !its.some((name) => at.includes(name)); }).map((one) => Number(one.id));
}

/** A mark of the owner that lets less out, on one fact, with what will know that fact again. `loose`: also when nothing of the fact goes. `heir`: the facts off file that this one is the return of. */
export interface KeptName { fact: number; seen: Seen; links: string[]; beside: string; loose?: true; heir?: number[] }
export interface NarrowMark { id: number; seen: Seen; print: string }
export const narrowMarks = (choices: DatabaseSync): NarrowMark[] =>
  !choices.prepare("PRAGMA table_info(piece_seen)").all().length ? [] : (choices.prepare("SELECT link, seen, print FROM piece_seen WHERE seen <> 'public' AND link GLOB 'sosia:fact/[0-9]*'").all() as Array<{ link: string; seen: Seen; print: string }>).flatMap(({ link, ...row }) => { const id = FACT.exec(link)?.[1]; return id ? [{ id: Number(id), ...row }] : []; });
/** Before anything goes: what each mark would be kept by, those that hold by a name included. A skill is described without any mark. `only`: of these facts; `touched`: those that lose something, when it is known, and then only what is needed is read. */
export function namesToKeep(db: DatabaseSync, choices: DatabaseSync, { only, touched }: { only?: ReadonlySet<number>; touched?: ReadonlySet<number> } = {}): KeptName[] {
  const nodeOf = nodesIn(db), needed = (id: number): boolean => { if (!touched || touched.has(id)) return true; const node = nodeOf(id); return !node || node.kind === "employer"; };
  const own = narrowMarks(choices).filter((mark) => (!only || only.has(mark.id)) && needed(mark.id)), rows = rowsIn(choices);
  if (!own.length && !rows.length) return [];
  const names = namesIn(db), off = namesOffFile(db, own), byName = rows.length ? keptByName(db, choices, names).map(({ link, ...one }) => ({ ...one, id: Number(FACT.exec(link)![1]) })).filter((one) => !only || only.has(one.id)) : [];
  const byLink = new Map(rows.map((row) => [row.link, row])), returned = (row: Row | undefined): number[] => (row?.of.length === 1 && !nodeOf(row.of[0]!) ? row.of : []);
  // Its names hold for what comes back, and not for that fact itself once the join is undone.
  const drops = hasTable(db, "joins") ? db.prepare("SELECT drop_id AS id FROM joins WHERE keep_id = ? AND undone_at IS NULL") : null;
  const joinedInto = (id: number): number[] => { const all = new Set([id]); for (const one of all) for (const drop of (drops?.all(one) ?? []) as Array<{ id: number }>) all.add(Number(drop.id)); return [...all].slice(1); };
  return [...own.map((one) => ({ ...one, loose: false, rows: undefined })), ...byName.map((one) => ({ ...one, loose: true }))].flatMap(({ id, seen, loose, rows: held }) => {
    const node = nodeOf(id);
    if (seen === "described" && node && SKILL_KINDS.has(node.kind)) return [];
    const now = [...new Set([...names(id), ...(off.get(id) ?? [])])], heir = [...new Set((held ?? now.map((link) => byLink.get(link))).flatMap(returned))].filter((one) => one !== id);
    // What is back takes over every name the mark had, also those that nothing on file gives it any more.
    const links = [...new Set([...now, ...(heir.length ? rows.filter((row) => row.of.length === 1 && heir.includes(row.of[0]!)).map((row) => row.link) : [])])];
    // The names of an employer come from papers that are not about it too.
    return links.length ? [{ fact: id, seen, links, beside: [...(node?.kind === "role" ? jobsBeside(db, id) : []), ...joinedInto(id)].join(), ...(loose || node?.kind === "employer" ? { loose: true as const } : {}), heir }] : [];
  });
}
/** Those that are needed once `touched` has lost something and what is not `there` is gone. */
export const namesThatGo = (kept: readonly KeptName[], touched: ReadonlySet<number>, there: (id: number) => boolean): KeptName[] => kept.filter((one) => one.loose || touched.has(one.fact) || !there(one.fact));
/** Keeps them. Where two differ the narrower one holds, and a job is let past only when both let it. */
export function keepNames(choices: DatabaseSync, kept: readonly KeptName[], at: string): boolean {
  if (!kept.length) return false;
  const had = choices.prepare("SELECT link, seen, print FROM piece_seen WHERE link = ?");
  const put = choices.prepare("INSERT INTO piece_seen (link, seen, print, set_at) VALUES (?, ?, ?, ?) ON CONFLICT (link) DO UPDATE SET seen = excluded.seen, print = excluded.print");
  let changed = false;
  const own = !choices.isTransaction;
  if (own) choices.exec("BEGIN IMMEDIATE");
  try {
    for (const one of kept) for (const link of one.links) {
      const row = had.get(link) as { link: string; seen: Seen; print: string } | undefined, was = row && rowIn(row), seen = was?.seen === "private" ? "private" : one.seen;
      const beside = numbers(one.beside).filter((id) => id !== one.fact && (!was || was.beside.includes(id)));
      const of = [...new Set([...(was?.of ?? []).filter((id) => !one.heir?.includes(id)), one.fact])].sort((a, b) => a - b), print = `${beside.join(",")}~${of.join(",")}`;
      if (row?.seen === seen && row.print === print) continue;
      put.run(link, seen, print, at);
      changed = true;
    }
    if (own) choices.exec("COMMIT");
  } catch (error) {
    if (own) choices.exec("ROLLBACK");
    throw error;
  }
  return changed;
}
/** The same for one fact, inside a write and before it gets another name. */
export function keepName(db: DatabaseSync, id: number, at: string): void {
  if (attachChoices(db)) keepNames(db, namesToKeep(db, db, { only: new Set([id]) }), at);
}
/** And before facts go without a forget, as with a yes that is taken back: they can come back under another name they had. */
export function keepNamesOf(db: DatabaseSync, ids: readonly number[], at: string): void {
  if (!ids.length || !attachChoices(db)) return;
  const own = db.prepare("SELECT 1 FROM choices.piece_seen WHERE link = ? AND seen <> 'public'"), going = new Set(ids), marked = new Set(ids.filter((id) => own.get(`sosia:fact/${id}`)));
  if (!marked.size) return;
  // Beside a held fact of that name the mark came along from there, and stands there still.
  const nodeOf = nodesIn(db), nameOf = (id: number): string => { const node = nodeOf(id); return node ? nameLink(node.kind, node.name) : ""; }, elsewhere = new Set(narrowMarks(db).filter((mark) => !going.has(mark.id)).map((mark) => nameOf(mark.id)));
  for (const id of marked) if (elsewhere.has(nameOf(id))) marked.delete(id);
  if (marked.size) keepNames(db, namesToKeep(db, db, { only: marked }), at);
}
/** The owner chose something else for a fact that was private by its name: that takes the mark away, and only for this one where it may stand for others too. */
export function dropNames(db: DatabaseSync, choices: DatabaseSync, piece: string): void {
  const id = Number(FACT.exec(piece)?.[1] ?? Number.NaN), rows = Number.isNaN(id) ? [] : rowsIn(choices);
  if (!rows.length) return;
  const names = namesIn(db), there = nodesIn(db), held = matches(rows, names)(id), others = new Set(keptByName(db, choices, names).filter(({ link }) => link !== piece).flatMap((one) => one.rows.map((row) => row.link)));
  /** Whose mark it is: this fact's, or that of the one thing off file it is the return of. */
  const whose = (row: Row): number[] => row.of.filter((one) => one !== id), alone = (row: Row): boolean => !others.has(row.link) && (!whose(row).length || (row.of.length === 1 && !there(whose(row)[0]!)));
  const same = new Set([id, ...held.filter(alone).flatMap((row) => row.of)]);
  const drop = choices.prepare("DELETE FROM piece_seen WHERE link = ?"), past = choices.prepare("UPDATE piece_seen SET print = ? WHERE link = ?");
  // With the other names that only this thing had.
  for (const row of new Set([...held, ...rows.filter((row) => row.of.length && row.of.every((one) => same.has(one)))])) {
    if (!others.has(row.link) && (alone(row) || (row.of.length && row.of.every((one) => same.has(one))))) drop.run(row.link);
    else past.run(`${[...new Set([...row.beside, id])].join(",")}~${whose(row).join(",")}`, row.link);
  }
}

/** How many of the owner's marks outlive a forget: on what goes, and on what these papers said and is off file already. `goes`: facts; `things`: links of names. */
export function marksThatStay(db: DatabaseSync, choices: DatabaseSync, goes: ReadonlySet<number>, things: ReadonlySet<string>, kept = namesToKeep(db, choices)): number {
  const there = db.prepare("SELECT 1 FROM career_nodes WHERE id = ?"), rows = rowsIn(choices), counted = kept.filter((one) => goes.has(one.fact) || (!there.get(one.fact) && one.links.some((link) => things.has(link))));
  // A name that stands for what is still on file is not one that stays for what went. Several names of one thing are one mark.
  const known = new Set([...counted.flatMap((one) => one.links), ...kept.filter((one) => one.loose && !goes.has(one.fact)).flatMap((one) => one.links)]);
  const left = rows.filter((row) => things.has(row.link) && !known.has(row.link));
  return counted.length + new Set(left.map((row) => (row.of.length ? row.of.join() : row.link))).size;
}

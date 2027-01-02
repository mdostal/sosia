// What the owner made private stays private when its paper is forgotten, until the owner takes that away. The thing itself
// is gone then, so what is kept is the least that knows it again: a print of its kind and its name, never what else was
// said of it. It stands in choices.db beside the marks on what is on file, under `sosia:name/<print>`, and counts for
// every fact of that kind and name that has no mark of its own, whichever way it came. A name can be checked against a
// guess this way; it cannot be read out. For the same title at two employers it holds for both, except a job that was on
// file beside the marked one: `print` lists those by number.
import type { DatabaseSync } from "node:sqlite";

import { attachChoices, pieceSeen, type Seen } from "./choices.ts";
import { goneYeses } from "./gone-pieces.ts";
import { careerNodeKey, type CareerNodeKind } from "./graph/index.ts";
import { changesIn, employersIn, factsOfSuggestions, hasTable, suggestions } from "./kept-prints.ts";
import type { Change } from "./record.ts";
import { factPrint, printsOf, SKILL_KINDS } from "./sides.ts";

const NAME = "sosia:name/", FACT = /^sosia:fact\/(\d+)$/;
export const isNameLink = (link: string): boolean => link.startsWith(NAME);
export const nameLink = (kind: string, name: string): string => `${NAME}${factPrint(kind, careerNodeKey(kind as CareerNodeKind, name), null)}`;

interface Node { id: number; kind: string; name: string; attributes: string }
/** For one read: many facts are asked for. */
function nodesIn(db: DatabaseSync): (id: number) => Node | undefined {
  const node = db.prepare("SELECT id, kind, name, attributes FROM career_nodes WHERE id = ?");
  return (id) => node.get(id) as Node | undefined;
}
const besideIn = (print: string): number[] => print.split(",").filter(Boolean).map(Number);

/** The owner's own word on who may see a piece: on the piece itself, or on a thing of that name that was forgotten. For one read. */
export function ownSeen(db: DatabaseSync, choices: DatabaseSync): (piece: string, print: string) => { seen: Seen; print: string } | null {
  let names: Map<string, { seen: Seen; print: string }> | undefined, nodeOf: ReturnType<typeof nodesIn> | undefined;
  return (piece, print) => {
    const own = pieceSeen(choices, piece), id = FACT.exec(piece)?.[1];
    if (own || id === undefined) return own;
    names ??= new Map((choices.prepare(`SELECT link, seen, print FROM piece_seen WHERE link >= '${NAME}' AND link < 'sosia:name0'`).all() as Array<{ link: string; seen: Seen; print: string }>).map((row) => [row.link, row]));
    const node = names.size ? (nodeOf ??= nodesIn(db))(Number(id)) : undefined, kept = node && names.get(nameLink(node.kind, node.name));
    // Less than private was said of other words: it waits for another look, as after any change of them.
    return !kept || besideIn(kept.print).includes(Number(id)) ? null : { seen: kept.seen, print: kept.seen === "private" ? print : "" };
  };
}

/** The facts that are private by their name alone, for the list where the owner takes such a mark away. */
export function keptByName(db: DatabaseSync, choices: DatabaseSync): Array<{ link: string; seen: Seen }> {
  if (!choices.prepare(`SELECT 1 FROM piece_seen WHERE link >= '${NAME}' AND link < 'sosia:name0' LIMIT 1`).get()) return [];
  const own = ownSeen(db, choices);
  return (db.prepare("SELECT id FROM career_nodes WHERE invalidated_at IS NULL ORDER BY id").all() as Array<{ id: number }>).flatMap(({ id }) => {
    const link = `sosia:fact/${id}`, kept = pieceSeen(choices, link) ? null : own(link, "-");
    return kept ? [{ link, seen: kept.seen }] : [];
  });
}

/** Every name each of these facts is known by, as links: on file, joined into it, and as its papers said it. One that is off file is known by what remembers it. */
function namesOf(db: DatabaseSync, marks: ReadonlyArray<{ id: number; print?: string }>): Map<number, Set<string>> {
  const found = new Map(marks.map(({ id }) => [id, new Set<string>()])), say = (id: number, kind: string, name: string): void => { if (name.trim()) found.get(id)?.add(nameLink(kind, name)); };
  const by = factsOfSuggestions(db), nodeOf = nodesIn(db);
  for (const yes of goneYeses(db)) if (yes.fact !== undefined && yes.name) found.get(yes.fact)?.add(`${NAME}${yes.name}`);
  const drops = hasTable(db, "joins") ? db.prepare("SELECT drop_id AS id FROM joins WHERE keep_id = ? AND undone_at IS NULL") : null, off = new Map<string, number[]>();
  for (const { id, print } of marks) {
    const seen = new Set([id]);
    for (const one of seen) {
      const node = nodeOf(one);
      if (node) for (const name of [node.name, ...((JSON.parse(node.attributes) as { aliases?: unknown[] }).aliases ?? [])]) if (typeof name === "string") say(id, node.kind, name);
      for (const drop of (drops?.all(one) ?? []) as Array<{ id: number }>) seen.add(Number(drop.id));
    }
    if (print && !nodeOf(id)) off.set(print, [...(off.get(print) ?? []), id]);
  }
  for (const row of suggestions(db)) {
    const changes = changesIn(row), fact = row.undo?.includes('"nodeId"') ? (JSON.parse(row.undo) as { nodeId?: number }).nodeId : undefined;
    for (const id of new Set([...(by.get(Number(row.id)) ?? []), ...(fact === undefined ? [] : [fact])])) for (const change of changes) if (change.do !== "tie") say(id, change.kind, change.name);
    // One from before anything remembered it is told by the print of its words.
    if (off.size) for (const [kind, name, summary] of changes.flatMap(wordsIn)) for (const print of printsOf(factPrint(kind, name, summary))) for (const id of off.get(print) ?? []) say(id, kind, name);
  }
  return found;
}
const wordsIn = (change: Change): Array<[string, string, string | null]> => [
  ...(change.do === "tie" ? [] : [null, (change as { summary?: string }).summary ?? null].map((summary): [string, string, string | null] => [change.kind, change.name, summary])),
  ...employersIn(change).map((name): [string, string, null] => ["employer", name, null]),
];
/** The names of the things a paper says, as links. */
export const thingsIn = (change: Change): string[] => wordsIn(change).map(([kind, name]) => nameLink(kind, name));

const employersOf = (db: DatabaseSync, job: Node): string[] => [
  ...(db.prepare("SELECT n.name FROM career_edges e JOIN career_nodes n ON n.id = e.to_id WHERE e.from_id = ? AND e.relation = 'role_at' AND e.invalidated_at IS NULL").all(job.id) as Array<{ name: string }>).map((row) => row.name),
  ...[(JSON.parse(job.attributes) as { suggestionEmployer?: unknown }).suggestionEmployer].filter((name): name is string => typeof name === "string"),
].map((name) => careerNodeKey("employer", name));
/** The jobs of the same title that are known to be at another employer. */
function jobsBeside(db: DatabaseSync, id: number): string {
  const job = nodesIn(db)(id), at = job?.kind === "role" ? employersOf(db, job) : [];
  if (!job || !at.length) return "";
  const title = careerNodeKey("role", job.name);
  return (db.prepare("SELECT id, kind, name, attributes FROM career_nodes WHERE kind = 'role' AND id <> ? AND invalidated_at IS NULL").all(id) as unknown as Node[])
    .filter((one) => careerNodeKey("role", one.name) === title).filter((one) => { const its = employersOf(db, one); return its.length > 0 && !its.some((name) => at.includes(name)); }).map((one) => one.id).join(",");
}

/** A mark of the owner that lets less out, on one fact, with what will know that fact again. */
export interface KeptName { fact: number; seen: Seen; links: string[]; beside: string }
export interface NarrowMark { id: number; seen: Seen; print: string }
export const narrowMarks = (choices: DatabaseSync): NarrowMark[] =>
  !choices.prepare("PRAGMA table_info(piece_seen)").all().length ? [] : (choices.prepare("SELECT link, seen, print FROM piece_seen WHERE seen <> 'public' AND link GLOB 'sosia:fact/[0-9]*'").all() as Array<{ link: string; seen: Seen; print: string }>).flatMap(({ link, ...row }) => { const id = FACT.exec(link)?.[1]; return id ? [{ id: Number(id), ...row }] : []; });
/** Before anything goes: what each mark would be kept by. A skill is described without any mark. */
export function namesToKeep(db: DatabaseSync, marks: readonly NarrowMark[]): KeptName[] {
  if (!marks.length) return [];
  const names = namesOf(db, marks), nodeOf = nodesIn(db);
  return marks.flatMap(({ id, seen }) => {
    const node = nodeOf(id);
    if (seen === "described" && node && SKILL_KINDS.has(node.kind)) return [];
    return names.get(id)!.size ? [{ fact: id, seen, links: [...names.get(id)!], beside: node?.kind === "role" ? jobsBeside(db, id) : "" }] : [];
  });
}
/** Keeps them. Where two differ the narrower one holds, and a job is let past only when both let it. */
export function keepNames(choices: DatabaseSync, kept: readonly KeptName[], at: string): boolean {
  if (!kept.length) return false;
  const had = choices.prepare("SELECT seen, print FROM piece_seen WHERE link = ?");
  const put = choices.prepare("INSERT INTO piece_seen (link, seen, print, set_at) VALUES (?, ?, ?, ?) ON CONFLICT (link) DO UPDATE SET seen = excluded.seen, print = excluded.print");
  let changed = false;
  const own = !choices.isTransaction;
  if (own) choices.exec("BEGIN IMMEDIATE");
  try {
    for (const one of kept) for (const link of one.links) {
      const was = had.get(link) as { seen: Seen; print: string } | undefined, seen = was?.seen === "private" ? "private" : one.seen;
      const beside = was ? besideIn(was.print).filter((id) => besideIn(one.beside).includes(id)).join(",") : one.beside;
      if (was?.seen === seen && was.print === beside) continue;
      put.run(link, seen, beside, at);
      changed = true;
    }
    if (own) choices.exec("COMMIT");
  } catch (error) {
    if (own) choices.exec("ROLLBACK");
    throw error;
  }
  return changed;
}
/** The same for one fact that goes for good, inside a write and before it goes. */
export function keepName(db: DatabaseSync, id: number, at: string): void {
  if (attachChoices(db)) keepNames(db, namesToKeep(db, narrowMarks(db).filter((mark) => mark.id === id)), at);
}
/** The owner chose something else for a fact that was private by its name: that takes the mark away. */
export function dropNames(db: DatabaseSync, choices: DatabaseSync, piece: string): void {
  const id = Number(FACT.exec(piece)?.[1] ?? Number.NaN);
  if (Number.isNaN(id) || !choices.prepare(`SELECT 1 FROM piece_seen WHERE link >= '${NAME}' AND link < 'sosia:name0' LIMIT 1`).get()) return;
  for (const link of namesOf(db, [{ id }]).get(id)!) {
    const row = choices.prepare("SELECT print FROM piece_seen WHERE link = ?").get(link) as { print: string } | undefined;
    if (row && !besideIn(row.print).includes(id)) choices.prepare("DELETE FROM piece_seen WHERE link = ?").run(link);
  }
}

/** How many of the owner's marks outlive a forget: on what goes, and on what these papers said and is off file already. `goes`: facts; `things`: links of names. */
export function marksThatStay(db: DatabaseSync, choices: DatabaseSync, goes: ReadonlySet<number>, things: ReadonlySet<string>): number {
  const there = db.prepare("SELECT 1 FROM career_nodes WHERE id = ?"), marks = namesToKeep(db, narrowMarks(choices).filter((mark) => goes.has(mark.id) || !there.get(mark.id)));
  const nodeOf = nodesIn(db), counted = marks.filter((one) => goes.has(one.fact) || one.links.some((link) => things.has(link))), known = new Set(counted.flatMap((one) => one.links));
  const onFile = new Set(keptByName(db, choices).filter(({ link }) => !goes.has(Number(FACT.exec(link)![1]))).map(({ link }) => { const node = nodeOf(Number(FACT.exec(link)![1]))!; return nameLink(node.kind, node.name); }));
  return counted.length + [...things].filter((link) => !known.has(link) && !onFile.has(link) && choices.prepare("SELECT 1 FROM piece_seen WHERE link = ?").get(link)).length;
}

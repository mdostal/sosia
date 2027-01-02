// Story ap-29: strong, but hardly shown. Two lists, read from the twin and never written to it:
// - skills that meet the rule for strong (isStrong) and that a public source on file does not name;
// - words that come up in at least WORD_SOURCES_MIN of the owner's own sources and are not on file.
// "Shown" means named in the newest LinkedIn export, in a document the owner marks as a resume or a website, or in
// evidence of kind linkedin or site. With none of those on file it cannot know, and says so: unknown is never "no".
// A frequent word only becomes a suggestion (record.ts) when the owner asks for one, and a fact only on their yes.
// The owner's choices here (which documents are public, which skills are named in other words, which words
// are refused) sit beside the twin in HARDLY_SHOWN_FILE, never in twin.db.
// Somebody else (GigRadar through the door) gets othersHardlyShown(): held pieces never, private ones not
// even by name, the words list only with the "words" read, and counted from public pieces only.
import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { themes, type Moment } from "./connections.ts";
import { sourceKeyOf } from "./distinct-sources.ts";
import { evidenceHolds, evidenceSetAside } from "./held.ts";
import { getMeta } from "./home.ts";
import { foldText, keyTokens } from "./graph/text-key.ts";
import { isSlideMark, slideNumbers } from "./material/slides.ts";
import { LINKEDIN_TEXT } from "./material/linkedin.ts";
import { documentCopyOf, documentPageUrl, ownDocumentText } from "./material/text-identity.ts";
import { listSuggestions, suggest } from "./record.ts";
import { documentHolds } from "./paper-held.ts";
import { MARKS_FILE } from "./paper-marks.ts";
import { sourceHolds } from "./recording-hold.ts";
import { edgesShown, factHidden, statesFor } from "./state.ts";
import type { SeenLimit } from "./for-others.ts";
import type { SideOf } from "./model/for-model.ts";

export const HARDLY_SHOWN_FILE = MARKS_FILE;
/** A word must come up in this many of the owner's sources before it is offered, so everyday words stay out. */
export const WORD_SOURCES_MIN = 5;
/** Shorter words are left out: they are rarely a skill and often noise. */
export const WORD_LENGTH_MIN = 4;
/** The most words one read offers. */
export const WORDS_MAX = 30;
export const CANNOT_KNOW = "Sosia cannot know yet what your public profiles leave out: no LinkedIn export, website or resume is on file.";
export const ADD_ONE = { label: "Add your LinkedIn export, a website or a resume", to: "#/add" } as const;

export type PublicKind = "linkedin" | "site" | "resume";
export const PUBLIC_KINDS: Readonly<Record<PublicKind, string>> = { linkedin: "LinkedIn", site: "a website", resume: "a resume" };

export interface HardlyShownChoices {
  /** Documents the owner says are public: `sosia:document/<id>` -> what it is. */
  public: Record<string, "site" | "resume">;
  /** Skills the owner says a public source names in other words. They leave the list and stay away. */
  shown: string[];
  /** Words the owner does not want offered. They never come back. */
  refused: string[];
}

const EMPTY: HardlyShownChoices = { public: {}, shown: [], refused: [] };
const DOCUMENT_LINK = /^sosia:document\/(\d+)$/;
const FACT_LINK = /^sosia:fact\/(\d+)$/;
export { LINKEDIN_TEXT };

/** A word as the lists keep it: folded, one token. Null when it is not one word. */
export function wordKey(word: string): string | null {
  const tokens = keyTokens(foldText(word.trim()));
  return tokens.length === 1 ? tokens[0]! : null;
}

/** The owner's choices. Empty, and nothing written, until the owner makes one. */
export function readHardlyShown(home: string): HardlyShownChoices {
  let raw: Partial<HardlyShownChoices> | null;
  try {
    raw = JSON.parse(fs.readFileSync(path.join(home, HARDLY_SHOWN_FILE), "utf8")) as Partial<HardlyShownChoices>;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { ...EMPTY, public: {}, shown: [], refused: [] };
    throw new Error(`${HARDLY_SHOWN_FILE} cannot be read: ${(error as Error).message}`);
  }
  const pub: HardlyShownChoices["public"] = {};
  if (raw?.public && typeof raw.public === "object") {
    for (const [link, as] of Object.entries(raw.public)) if (DOCUMENT_LINK.test(link) && (as === "site" || as === "resume")) pub[link] = as;
  }
  const strings = (list: unknown): string[] => (Array.isArray(list) ? list.filter((s): s is string => typeof s === "string") : []);
  return { public: pub, shown: strings(raw?.shown).filter((l) => FACT_LINK.test(l)), refused: strings(raw?.refused) };
}

/** Writes beside the file and moves it into place, readable by the owner only. */
function put(home: string, text: string): void {
  const file = path.join(home, HARDLY_SHOWN_FILE);
  fs.mkdirSync(home, { recursive: true, mode: 0o700 });
  const part = `${file}.${process.pid}.part`;
  fs.writeFileSync(part, text, { mode: 0o600 });
  fs.renameSync(part, file);
}
function save(home: string, choices: HardlyShownChoices): HardlyShownChoices {
  put(home, `${JSON.stringify(choices, null, 2)}\n`);
  return choices;
}
/** For a change that goes with a write of the twin: call what it gives when that write failed, and the file is what it is now. */
export function marksBack(home: string): () => void {
  const file = path.join(home, HARDLY_SHOWN_FILE), read = (): string | null => (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null), was = read();
  return () => {
    if (read() === was) return;
    if (was === null) fs.rmSync(file, { force: true });
    else put(home, was);
  };
}

export class HardlyShownError extends Error {}

/** Says a document is public (a resume or a website), or null to take that back. A LinkedIn export is public already. */
export function markPublic(home: string, db: DatabaseSync, link: string, as: "site" | "resume" | null): HardlyShownChoices {
  const match = DOCUMENT_LINK.exec(link.trim());
  const row = match ? (db.prepare("SELECT hash FROM documents WHERE id = ?").get(Number(match[1])) as { hash: string } | undefined) : undefined;
  if (!row || row.hash.startsWith("commit:")) throw new HardlyShownError("There is no such document.");
  const choices = readHardlyShown(home);
  // What is said of a web page holds for the page, whichever version it was said of.
  for (const version of pageVersions(db).get(Number(match![1])) ?? [Number(match![1])]) delete choices.public[`sosia:document/${version}`];
  if (as) choices.public[link.trim()] = as;
  return save(home, choices);
}

/**
 * Before documents are forgotten: what the owner said of them goes with them. Said of a web page, it holds
 * for the page, so the versions that stay keep it.
 */
export function letGoOfMarks(home: string, db: DatabaseSync, links: readonly string[]): void {
  const choices = readHardlyShown(home);
  const gone = new Set(links.map((link) => DOCUMENT_LINK.exec(link)?.[1]).filter((id) => id !== undefined).map(Number));
  const marked = [...gone].filter((id) => choices.public[`sosia:document/${id}`]);
  if (!marked.length) return;
  const pages = pageVersions(db);
  for (const id of marked) {
    const versions = pages.get(id) ?? [id];
    const mark = markOf(choices, id, versions);
    const stays = versions.filter((version) => !gone.has(version)).at(-1);
    if (stays !== undefined && mark) choices.public[`sosia:document/${stays}`] = mark;
  }
  for (const id of marked) delete choices.public[`sosia:document/${id}`];
  save(home, choices);
}

/** The owner says a public source names this skill in other words: it leaves the list and stays away. */
export function sayNamedOtherwise(home: string, db: DatabaseSync, link: string): HardlyShownChoices {
  const match = FACT_LINK.exec(link.trim());
  if (!match || !db.prepare("SELECT 1 FROM career_nodes WHERE id = ?").get(Number(match[1]))) throw new HardlyShownError("There is no such skill.");
  const choices = readHardlyShown(home);
  if (!choices.shown.includes(link.trim())) choices.shown.push(link.trim());
  return save(home, choices);
}

/** The owner does not want this word offered. It never comes back. */
export function refuseWord(home: string, word: string): HardlyShownChoices {
  const key = wordKey(word);
  if (!key) throw new HardlyShownError("Give one word.");
  const choices = readHardlyShown(home);
  if (!choices.refused.includes(key)) choices.refused.push(key);
  return save(home, choices);
}

/** The fetched versions of each web page, oldest first, by the id of every version. Documents that are no web page are not in it. */
function pageVersions(db: DatabaseSync): Map<number, number[]> {
  const byUrl = new Map<string, number[]>();
  const out = new Map<number, number[]>();
  for (const row of db.prepare("SELECT id, hash FROM documents ORDER BY added_at, id").all() as Array<{ id: number; hash: string }>) {
    const url = documentPageUrl(db, row.hash);
    if (!url) continue;
    const versions = byUrl.get(url) ?? [];
    byUrl.set(url, versions);
    versions.push(Number(row.id));
    out.set(Number(row.id), versions);
  }
  return out;
}

/** What the owner said a document is. A page keeps what was said of an earlier version of it. */
function markOf(choices: HardlyShownChoices, id: number, versions: readonly number[] = [id]): "site" | "resume" | undefined {
  return versions.map((version) => choices.public[`sosia:document/${version}`]).findLast((mark) => mark !== undefined);
}

/** A piece that waits for a side still counts here, as only its link and date are told; one of another side, or a hidden one, does not. */
const inSight = (where: ReturnType<SideOf>): boolean => where === "here" || where === "unsided";

interface PublicSource {
  link: string;
  kind: PublicKind;
  name: string;
  /** Facts that hang evidence from this source. */
  nodes: Set<number>;
  text: string;
}

const hasTable = (db: DatabaseSync, name: string): boolean => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name));
const ownerOf = (target: string, skill: number | null): number | null => (target.startsWith("node:") ? Number(target.slice(5)) : skill);

interface EdgeEvidenceFilter {
  allowed: (evidenceId: number) => boolean;
  takenIn: (evidenceId: number) => boolean;
}

/** Filters out set-aside evidence and edge evidence whose edge may not be shown to this reader, and identifies taken-in edge evidence. */
function edgeEvidenceFilter(
  db: DatabaseSync,
  reader: "model" | "neighbour",
  sees: ((link: string) => boolean) | undefined,
  states: ReturnType<typeof statesFor>,
): EdgeEvidenceFilter {
  const aside = evidenceSetAside(db);
  const edgeTargets = new Map<number, number>();
  for (const row of db.prepare("SELECT id, target FROM career_evidence WHERE target >= 'edge:' AND target < 'edge;'").all() as Array<{ id: number; target: string }>) {
    const edgeId = Number(row.target.slice(5));
    if (Number.isInteger(edgeId)) edgeTargets.set(Number(row.id), edgeId);
  }
  let shows: ((edgeId: number) => boolean) | undefined;
  const edgeOk = (edgeId: number): boolean => (shows ??= edgesShown(db, reader, sees, states))(edgeId);
  return {
    allowed(id) {
      if (aside.has(id)) return false;
      const edgeId = edgeTargets.get(id);
      return edgeId === undefined ? true : edgeOk(edgeId);
    },
    takenIn(id) {
      const edgeId = edgeTargets.get(id);
      return edgeId !== undefined && states({ edgeId }).state === "taken_in";
    },
  };
}

const evidenceIdOf = (link: string): number | null => {
  const match = /^sosia:evidence\/(\d+)$/.exec(link);
  return match ? Number(match[1]) : null;
};

/**
 * The public sources on file: the newest LinkedIn export, documents the owner marked, and linkedin or site
 * evidence that is not held. An older export, or an older version of a web page, is what it said then, not a
 * second place to be shown.
 */
function publicSources(db: DatabaseSync, choices: HardlyShownChoices, opts: { side?: SideOf; seen?: SeenLimit; edgeFilter: EdgeEvidenceFilter }): PublicSource[] {
  const { side, seen, edgeFilter } = opts;
  const found: PublicSource[] = [];
  const byDocument = new Map<number, PublicSource>();
  const olderExports = new Set<number>();
  /** An older version of a page, and the newest one that stands for it. */
  const olderPages = new Map<number, number>();
  let newest: { id: number; source: PublicSource } | undefined;
  if (hasTable(db, "documents")) {
    const pages = pageVersions(db), held = documentHolds(db);
    for (const row of db.prepare("SELECT id, name, hash, text, added_at FROM documents ORDER BY added_at, id").all() as Array<{ id: number; name: string; hash: string; text: string; added_at: string }>) {
      if (row.hash.startsWith("commit:") || documentCopyOf(db, row.hash)) continue;
      const link = `sosia:document/${row.id}`;
      const versions = pages.get(row.id);
      if (versions && versions.at(-1) !== row.id) {
        olderPages.set(row.id, versions.at(-1)!);
        continue;
      }
      const kind: PublicKind | undefined = !versions && LINKEDIN_TEXT.test(row.text) ? "linkedin" : markOf(choices, row.id, versions);
      if (!kind) continue;
      // A held one shows nothing, and no older export stands in for it. An older version of a page never does.
      const waits = held(row.id) !== null;
      if (waits && kind !== "linkedin") continue;
      const text = waits ? "" : ownDocumentText(row.text);
      // An export holding only other people's words shows nothing of the owner's, and takes no export's place.
      if (kind === "linkedin" && !text && !waits) continue;
      const source = { link, kind, name: row.name, nodes: new Set<number>(), text };
      if (!waits) byDocument.set(row.id, source);
      if (kind === "linkedin") {
        // Oldest first: each export takes the place of the one before.
        if (newest) {
          olderExports.add(newest.id);
          byDocument.delete(newest.id);
          if (found.includes(newest.source)) found.splice(found.indexOf(newest.source), 1);
        }
        newest = { id: row.id, source };
      }
      if (!waits) found.push(source);
    }
  }
  const words = new Map<PublicSource, string[]>();
  const wordsOf = (source: PublicSource): string[] => {
    if (!words.has(source)) words.set(source, keyTokens(foldText(source.text)));
    return words.get(source)!;
  };
  const holds = evidenceHolds(db);
  const rows = db
    .prepare(
      `SELECT e.id, e.target, e.source, e.source_kind, e.passage, v.skill_id
       FROM career_evidence e LEFT JOIN career_skill_versions v ON e.target = 'version:' || v.id
       WHERE (e.stance IS NULL OR e.stance != 'denies') ORDER BY e.id`,
    )
    .all() as Array<{ id: number; target: string; source: string; source_kind: string; passage: string; skill_id: number | null }>;
  const byEvidence = new Map<string, PublicSource>();
  for (const row of rows) {
    if (holds(row) !== null || !edgeFilter.allowed(row.id) || side?.(`sosia:evidence/${row.id}`) === "hidden") continue;
    const owner = ownerOf(row.target, row.skill_id);
    // Evidence read from a public document is shown there.
    const doc = /^sosia:document\/(\d+)/.exec(row.source);
    const inDocument = doc ? byDocument.get(Number(doc[1])) : undefined;
    if (inDocument) {
      if (owner !== null) inDocument.nodes.add(owner);
      continue;
    }
    const older = doc ? Number(doc[1]) : NaN;
    if (olderExports.has(older) || olderPages.has(older)) {
      // A newer export does not suggest the same row again, so its evidence stays with the older one:
      // it counts while the row's words still stand in the newest, and is no source of its own. A page is the same.
      const now = olderExports.has(older) ? newest!.source : byDocument.get(olderPages.get(older)!);
      if (now && owner !== null && names(wordsOf(now), keyTokens(foldText(row.passage)))) now.nodes.add(owner);
      continue;
    }
    if (row.source_kind !== "linkedin" && row.source_kind !== "site") continue;
    if (seen && seen(`sosia:evidence/${row.id}`) === "private") continue;
    const key = `${row.source_kind}\u0000${row.source}`;
    let source = byEvidence.get(key);
    if (!source) {
      source = { link: `sosia:evidence/${row.id}`, kind: row.source_kind, name: row.source, nodes: new Set(), text: "" };
      byEvidence.set(key, source);
      found.push(source);
    }
    if (owner !== null) source.nodes.add(owner);
    source.text += `\n${row.passage}`;
  }
  return found;
}

/** The owner's documents that could be a resume or a website, and what each is marked as. A LinkedIn export is public already. */
export interface MarkableDocument {
  link: string;
  name: string;
  as: "site" | "resume" | null;
}

export function markableDocuments(db: DatabaseSync, choices: HardlyShownChoices): MarkableDocument[] {
  if (!hasTable(db, "documents")) return [];
  const pages = pageVersions(db), held = documentHolds(db);
  return (db.prepare("SELECT id, name, hash, text FROM documents ORDER BY id").all() as Array<{ id: number; name: string; hash: string; text: string }>)
    .filter((row) => !row.hash.startsWith("commit:") && held(row.id) === null && !documentCopyOf(db, row.hash) && (pages.has(row.id) ? pages.get(row.id)!.at(-1) === row.id : !LINKEDIN_TEXT.test(row.text)))
    .map((row) => ({ link: `sosia:document/${row.id}`, name: row.name, as: markOf(choices, row.id, pages.get(row.id)) ?? null }));
}

/** Whether the words of `name` stand whole, in order, in `text`. */
function names(text: string[], name: string[]): boolean {
  if (!name.length) return false;
  for (let at = 0; at + name.length <= text.length; at += 1) if (name.every((w, i) => text[at + i] === w)) return true;
  return false;
}

export interface SourceRef {
  /** Opens with the door's `open`. */
  link: string;
  kind: PublicKind;
  name: string;
}

export interface HardlyShownSkill {
  link: string;
  name: string;
  proof: number;
  level: string | null;
  /** What makes it strong: the moments behind it, each with a link that opens. */
  moments: Array<Moment & { takenIn?: true }>;
  sources: number;
  shownIn: SourceRef[];
  missingFrom: SourceRef[];
}

export interface HardlyShown {
  /** False when no public source is on file: it cannot know yet, and offers to add one. */
  known: boolean;
  say: string | null;
  offer: typeof ADD_ONE | null;
  rule: string;
  publicSources: SourceRef[];
  skills: HardlyShownSkill[];
  words: FrequentWord[];
}

/** Strong skills that a public source on file does not name. With no public source, it says it cannot know yet. */
export function strongButHidden(
  db: DatabaseSync,
  choices: HardlyShownChoices,
  visible?: (link: string) => boolean,
  side?: SideOf,
  opts?: { seen?: SeenLimit; states?: ReturnType<typeof statesFor> },
): Pick<HardlyShown, "known" | "say" | "offer" | "publicSources" | "skills"> {
  const states = opts?.states ?? statesFor(db);
  const seen = opts?.seen;
  const reader = seen ? "neighbour" : "model";
  const edgeSees = seen
    ? (link: string) => seen(link) !== "private" && (!side || inSight(side(link)))
    : side
      ? (link: string) => side(link) !== "hidden"
      : undefined;
  const edgeFilter = edgeEvidenceFilter(db, reader, edgeSees, states);
  const sources = publicSources(db, choices, { ...(side && { side }), ...(seen && { seen }), edgeFilter });
  if (!sources.length) return { known: false, say: CANNOT_KNOW, offer: ADD_ONE, publicSources: [], skills: [] };
  const ref = (s: PublicSource): SourceRef => ({ link: s.link, kind: s.kind, name: s.name });
  const words = sources.map((s) => keyTokens(foldText(s.text)));
  const away = new Set(choices.shown);
  const skills: HardlyShownSkill[] = [];
  const evAllowed = (filter: EdgeEvidenceFilter) => (link: string): boolean => {
    const id = evidenceIdOf(link);
    return id === null ? true : filter.allowed(id);
  };
  const baseAllowed = evAllowed(edgeFilter);
  const momentFilter = !seen && side && visible ? edgeEvidenceFilter(db, "model", (link) => inSight(side(link)), states) : edgeFilter;
  const momentAllowed = evAllowed(momentFilter);
  const visibleMoments = visible ? new Map(themes(db, { ownWord: true, visible: (link) => momentAllowed(link) && visible(link) }).map((t) => [t.link, t.moments])) : null;
  const markMoment = (m: Moment): Moment & { takenIn?: true } => {
    const id = evidenceIdOf(m.link);
    return id !== null && edgeFilter.takenIn(id) ? { ...m, takenIn: true } : m;
  };
  // What is hidden from this side counts for nothing here, not even to make a skill strong.
  for (const theme of themes(db, { ownWord: true, visible: side ? (link) => baseAllowed(link) && side(link) !== "hidden" : baseAllowed })) {
    if (theme.kind !== "skill" || !theme.strong || away.has(theme.link)) continue;
    const id = Number(theme.link.split("/")[1]);
    const name = keyTokens(foldText(theme.name));
    const shownIn: SourceRef[] = [];
    const missingFrom: SourceRef[] = [];
    sources.forEach((s, i) => (s.nodes.has(id) || names(words[i]!, name) ? shownIn : missingFrom).push(ref(s)));
    if (!missingFrom.length) continue;
    const moments = (visibleMoments?.get(theme.link) ?? theme.moments).map(markMoment);
    skills.push({ link: theme.link, name: theme.name, proof: theme.proof, level: theme.level, moments, sources: theme.sources, shownIn, missingFrom });
  }
  skills.sort((a, b) => b.missingFrom.length - a.missingFrom.length || b.sources - a.sources || a.name.localeCompare(b.name));
  return { known: true, say: null, offer: null, publicSources: sources.map(ref), skills };
}

export interface FrequentWord {
  word: string;
  /** How many of the owner's sources it comes up in. */
  sources: number;
  /** Where it first came up, so a suggestion carries the exact words it was read from. */
  from: { link: string; passage: string };
  /** "waiting" once suggested: it is still no fact until the yes. */
  state: "new" | "waiting";
}

// Everyday words that are never a skill. Five sources keep most of them out too.
const COMMON = new Set(
  (
    "about above after again against also although always among another anyone anything around because been before being below between both bring came cannot could does doing done down during each either else enough even ever every everyone everything fine first from getting give going good gonna great have having hello here himself however into itself just keep know last later least less like little look looking made make making many maybe mean might more most much must myself need never next nothing okay only other ours over perhaps please pretty quite rather really right said same saying says should since some something sometimes still such sure take talk than thank thanks that their them themselves then there these they thing things think this those though thought through time today together told took toward under until upon used using very want wanted wasn week well went were what whatever when where whether which while whom whose will with within without would yeah year years your yours yourself actually basically probably definitely kind sort stuff work worked working people point part back come comes coming find found getting goes gone guess help lets live long lot lots means move moved need needs nice once open place play put said says seem seems show side small start started tell tried trying turn use way ways yes year"
  )
    .toLowerCase()
    .split(/\s+/),
);

interface WordSource {
  key: string;
  link: string;
  text: string;
}

const BYLINE_HEAD = /^(?:#+\s*)?(?:written\s+by\s*:?|by\s*:?|author\s*:)\s+(.+)$/iu;
const BYLINE_WORD = String.raw`\p{Lu}(?:['’]\p{Lu})?\p{Ll}+(?:\p{Lu}\p{Ll}+)?`;
const BYLINE_TOKEN = String.raw`${BYLINE_WORD}(?:[-–]${BYLINE_WORD})?`;
const BYLINE_MIDDLE = String.raw`(?:${BYLINE_TOKEN}|\p{Lu}\.?)`;
// Standalone short person-name byline (2–4 capitalized name tokens, optional honorific, no digits or prose punctuation).
const PERSON_BYLINE_NAME = new RegExp(
  String.raw`^(?:(?:Dr|Mr|Mrs|Ms|Mx|Prof)\.?\s+)?${BYLINE_TOKEN}(?:\s+${BYLINE_MIDDLE}){0,2}\s+${BYLINE_TOKEN}$`,
  "u",
);

/** Whether the top lines carry an explicit short person-name byline naming somebody other than the owner. */
export function bylinedBySomeoneElse(text: string, ownerWords: ReadonlySet<string>): boolean {
  if (ownerWords.size === 0) return false;
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 6);
  for (const line of lines) {
    const match = BYLINE_HEAD.exec(line);
    if (!match) continue;
    const raw = match[1]!.trim();
    const cut = raw.search(/[|—–]| - /);
    const candidate = (cut < 0 ? raw : raw.slice(0, cut)).trim().replace(/\.$/, "");
    if (!PERSON_BYLINE_NAME.test(candidate)) continue;
    const words = keyTokens(foldText(candidate));
    if (words.length >= 2 && !words.some((w) => ownerWords.has(w))) return true;
  }
  return false;
}

/** The owner's own sources: their turns in recordings that are not held, and their own documents that are not held (not commits). */
function* ownSources(db: DatabaseSync, choices: HardlyShownChoices, opts: { seen?: SeenLimit; side?: SideOf }): Generator<WordSource> {
  const ok = (link: string) => (!opts.seen || opts.seen(link) === "public") && (!opts.side || inSight(opts.side(link)));
  if (hasTable(db, "passages")) {
    const holds = sourceHolds(db);
    for (const row of db.prepare(`SELECT recording_id, seq, text FROM passages WHERE own = 1 ORDER BY recording_id, seq`).iterate() as Iterable<{ recording_id: number; seq: number; text: string }>) {
      const link = `sosia:recording/${row.recording_id}#turn=${row.seq}`;
      if (holds(link) === null && ok(link)) yield { key: `sosia:recording/${row.recording_id}`, link, text: row.text };
    }
  }
  // A document is never a piece another may see: it counts for the owner only.
  if (!opts.seen && hasTable(db, "documents")) {
    const held = documentHolds(db);
    const pages = pageVersions(db);
    const sourceKey = sourceKeyOf(db);
    const ownerWords = new Set<string>();
    try {
      for (const name of JSON.parse(getMeta(db, "owner_names") ?? "[]") as string[]) {
        for (const token of keyTokens(foldText(name))) ownerWords.add(token);
      }
    } catch {
      // No owner names recorded.
    }
    for (const row of db.prepare("SELECT id, name, hash, text FROM documents ORDER BY id").iterate() as Iterable<{ id: number; name: string; hash: string; text: string }>) {
      if (row.hash.startsWith("commit:") || held(row.id) !== null) continue;
      // A fetched web page written by somebody else (not marked by the owner as their site/resume, or bylined by another) never counts as the owner's own word.
      const versions = pages.get(row.id);
      if (versions && !markOf(choices, row.id, versions)) continue;
      const ownText = ownDocumentText(row.text);
      if (!ownText.trim() || bylinedBySomeoneElse(ownText, ownerWords)) continue;
      const key = sourceKey(`sosia:document/${row.id}`);
      const lines = ownText.split("\n");
      // "Slide 2" and "Speaker notes:" are Sosia's words, not the owner's.
      const slides = slideNumbers(row.name, lines);
      for (let i = 0; i < lines.length; i += 1) {
        const link = `sosia:document/${row.id}#${slides ? `slide=${slides[i]}` : `line=${i + 1}`}`;
        if (lines[i]!.trim() && !(slides && isSlideMark(lines[i]!)) && ok(link)) yield { key, link, text: lines[i]! };
      }
    }
  }
}

/** Words that are on file, or that name a person: never offered. */
function notOffered(db: DatabaseSync, choices: HardlyShownChoices, more: readonly string[], side?: SideOf, states?: ReturnType<typeof statesFor>): Set<string> {
  const out = new Set<string>(choices.refused);
  const add = (text: string) => keyTokens(foldText(text)).forEach((t) => out.add(t));
  const stateOf = states ?? statesFor(db);
  // A word left out because of something held or something this side may not see would say that it is there.
  for (const row of db.prepare("SELECT id, name FROM career_nodes").all() as Array<{ id: number; name: string }>) {
    if (side?.(`sosia:fact/${row.id}`) === "hidden" || factHidden(stateOf, Number(row.id))) continue;
    add(row.name);
  }
  try {
    for (const name of JSON.parse(getMeta(db, "owner_names") ?? "[]") as string[]) add(name);
  } catch {
    // No owner names: nothing to leave out.
  }
  if (hasTable(db, "passages")) for (const row of db.prepare("SELECT DISTINCT speaker FROM passages").all() as Array<{ speaker: string }>) add(row.speaker);
  for (const name of more) add(name);
  return out;
}

/** The word as it was written where it came up, or the key. */
function asWritten(text: string, key: string): string {
  for (const token of text.match(/\.?[\p{L}\p{N}][\p{L}\p{N}\p{M}+#.]*/gu) ?? []) {
    const clean = token.replace(/\.+$/, "");
    if (foldText(clean) === key) return clean;
  }
  return key;
}

/**
 * Words that come up in at least WORD_SOURCES_MIN of the owner's sources and are not on file. A word
 * refused here, or a suggestion of it the owner said no to, never comes back. Nothing here writes.
 */
export function frequentWords(db: DatabaseSync, choices: HardlyShownChoices, opts: { seen?: SeenLimit; side?: SideOf; leaveOut?: readonly string[]; limit?: number } = {}): FrequentWord[] {
  const skip = notOffered(db, choices, opts.leaveOut ?? [], opts.side);
  const said = new Map<string, "waiting" | "yes" | "no">();
  for (const s of listSuggestions(db)) {
    if (s.change.do !== "fact" || !["skill", "methodology", "concept"].includes(s.change.kind)) continue;
    const key = wordKey(s.change.name);
    if (!key) continue;
    // A no anywhere keeps it away; a yes made it a fact; a waiting one is shown as waiting.
    const rank = { waiting: 0, yes: 1, no: 2 } as const;
    const before = said.get(key);
    if (before === undefined || rank[s.state] > rank[before]) said.set(key, s.state);
  }
  const counts = new Map<string, { sources: Set<string>; first: { link: string; passage: string } }>();
  for (const source of ownSources(db, choices, opts)) {
    for (const token of new Set(keyTokens(foldText(source.text)))) {
      if (token.length < WORD_LENGTH_MIN || COMMON.has(token) || skip.has(token) || !/\p{L}/u.test(token)) continue;
      let entry = counts.get(token);
      if (!entry) counts.set(token, (entry = { sources: new Set(), first: { link: source.link, passage: source.text.trim() } }));
      entry.sources.add(source.key);
    }
  }
  const words: FrequentWord[] = [];
  for (const [key, { sources, first }] of counts) {
    if (sources.size < WORD_SOURCES_MIN) continue;
    const state = said.get(key);
    // What a yes made is in `skip` by its name, unless this side may not see it.
    if (state === "no" || (state === "yes" && !opts.side)) continue;
    words.push({ word: asWritten(first.passage, key), sources: sources.size, from: first, state: state === "waiting" ? "waiting" : "new" });
  }
  words.sort((a, b) => b.sources - a.sources || a.word.localeCompare(b.word));
  return words.slice(0, opts.limit ?? WORDS_MAX);
}

/** Both lists, for the owner. In a chat fixed to one side, moments and words from another side stay out. */
export function hardlyShown(db: DatabaseSync, choices: HardlyShownChoices, opts: { side?: SideOf } = {}): HardlyShown {
  const { side } = opts;
  const strong = strongButHidden(db, choices, side ? (link) => inSight(side(link)) : undefined, side);
  if (side) strong.skills = strong.skills.filter((s) => side(s.link) === "here").map((s) => ({ ...s, moments: s.moments.filter((m) => inSight(side(m.link))) }));
  return { ...strong, rule: `Strong, and not named in a public source on file. A word needs ${WORD_SOURCES_MIN} of your sources.`, words: frequentWords(db, choices, side ? { side } : {}) };
}

/**
 * Suggests a frequent word as a skill, from the exact words it came up in. It waits for the owner's yes
 * like any suggestion: until then it is in no fact, no search and no proof.
 */
export function suggestWord(home: string, db: DatabaseSync, word: string): "added" | "seen" | "refused" {
  const key = wordKey(word);
  if (!key) throw new HardlyShownError("Give one word.");
  const choices = readHardlyShown(home);
  const found = frequentWords(db, choices, { limit: Number.MAX_SAFE_INTEGER }).find((w) => wordKey(w.word) === key);
  if (!found) throw new HardlyShownError("That word is not on the list.");
  const recording = /^(sosia:recording\/\d+)#turn=(\d+)$/.exec(found.from.link);
  const document = /^(sosia:document\/\d+)#(line|slide)=(\d+)$/.exec(found.from.link);
  const place = recording ? `turn ${recording[2]}` : document ? `${document[2]} ${document[3]}` : undefined;
  return suggest(home, { source: found.from.link, change: { do: "fact", kind: "skill", name: found.word }, passage: found.from.passage, ...(place && { place }) });
}

/** What somebody else gets: kinds of public source by kind, never a private name or a held piece's words. */
export interface OthersHardlyShown {
  known: boolean;
  say: string | null;
  skills: Array<{ link: string; name: string; proof: number; shownIn: PublicKind[]; missingFrom: PublicKind[]; moments: Array<{ link: string; date: string | null; takenIn?: true }> }>;
  /** Only with the "words" read; counted from public pieces only. */
  words?: Array<{ word: string; sources: number; from: string }>;
}

/**
 * Both lists for somebody else, as far as the owner lets them see. Skill names may always be told;
 * moments come out only when their piece is public (and in the caller's side); public sources come out
 * by kind only ("a resume"), never by a document's name. Client names the owner has not let out are left out.
 */
export function othersHardlyShown(
  db: DatabaseSync,
  choices: HardlyShownChoices,
  look: { seen: SeenLimit; side?: SideOf; states?: ReturnType<typeof statesFor>; words: boolean; clients: readonly string[]; scrub: (text: string) => string },
): OthersHardlyShown {
  const mine = strongButHidden(
    db,
    choices,
    (link) => look.seen(link) === "public" && (!look.side || inSight(look.side(link))),
    look.side,
    { seen: look.seen, ...(look.states && { states: look.states }) },
  );
  if (!mine.known) return { known: false, say: CANNOT_KNOW, skills: [] };
  const clientWords = new Set(look.clients.flatMap((c) => keyTokens(foldText(c))));
  const kinds = (refs: SourceRef[]) => [...new Set(refs.map((r) => r.kind))];
  const skills = mine.skills
    .filter(s => look.seen(s.link) !== "private" && (!look.side || look.side(s.link) === "here"))
    .filter((s) => !keyTokens(foldText(s.name)).some((t) => clientWords.has(t)))
    .map((s) => ({
      link: s.link,
      name: look.scrub(s.name),
      proof: s.proof,
      shownIn: kinds(s.shownIn),
      missingFrom: kinds(s.missingFrom),
      moments: s.moments
        .filter((m) => look.seen(m.link) === "public" && (!look.side || inSight(look.side(m.link))))
        .map((m) => ({ link: m.link, date: m.date, ...(m.takenIn ? { takenIn: true as const } : {}) })),
    }));
  const out: OthersHardlyShown = { known: true, say: null, skills };
  if (look.words) {
    out.words = frequentWords(db, choices, { seen: look.seen, ...(look.side && { side: look.side }), leaveOut: look.clients }).map((w) => ({ word: w.word, sources: w.sources, from: w.from.link }));
  }
  return out;
}

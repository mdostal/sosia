// Whether a paper waits (rt-54a), the one question `sourceHolds` asks for every `sosia:document/<id>` link. A paper
// waits when the owner had it held, or when its words say that it may be private (rt-54b), and so does every copy of it
// that can be told today: the same words apart from the spaces, and a copy the GigRadar import marked as one. No row in
// `paper_holds` means that nobody looked, which hides nothing.
import type { DatabaseSync } from "node:sqlite";

import type { Hold, HoldBy, HoldReason } from "../web/src/api/papers.ts";
import { documentCopyOf, documentTextIdentity } from "./material/text-identity.ts";

/** A document, or a line or a slide of it. */
export const DOCUMENT_SOURCE = /^sosia:document\/(\d+)(?:#|$)/;

/** File-name rules shared by bulk load (`src/load.ts`) and the words check (`src/paper-hold.ts`). */
export const HEALTH_PATTERN = /(^|[\s._-])(health|medical|patient|diagnosis|prescription|bloodwork|lab[-_ ]?results?|doctor|clinic|hospital|therapy|vaccine|immunization|dental|hipaa)([\s._-]|$)/i;
export const TRANSCRIPT_NAME_PATTERN = /(^|[\s._-])transcripts?([\s._-]|$)/i;

const hasTable = (db: DatabaseSync, table: string): boolean => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);
const formatOf = (db: DatabaseSync): number => (db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version;
/** Never what it is about: the reason itself (health, tax) would say too much. */
const why = (by: string): string => (by === "owner" ? "held by the owner" : "may be private");
const HOLD_REASONS: ReadonlySet<string> = new Set<HoldReason>(["owner", "health", "legal", "tax", "someone_else", "unsure"]);
const byOf = (by: string): HoldBy => (by === "owner" ? "owner" : "words");
const reasonOf = (by: HoldBy, reason: string | null): HoldReason =>
  reason && HOLD_REASONS.has(reason) ? (reason as HoldReason) : by === "owner" ? "owner" : "unsure";

interface HoldDetail {
  label: string;
  by: HoldBy;
  reason: HoldReason;
}

/** How a text starts, whatever the spaces: two texts that start differently are not the same, and only few start alike. */
function startOf(text: string): string {
  const words: string[] = [];
  for (const [word] of text.matchAll(/\S+/g)) if (words.push(word) === 6) break;
  return words.join(" ").normalize("NFC");
}

interface Asked {
  held: (id: number) => string | null;
  detail: (id: number) => HoldDetail | null;
  /** The papers that are held, with every marked copy and same-words duplicate of them. */
  papers: ReadonlyArray<{ id: number; text: string }>;
}
const NONE: Asked = { held: () => null, detail: () => null, papers: [] };

function ask(db: DatabaseSync): Asked {
  if (!hasTable(db, "paper_holds")) {
    if (formatOf(db) < 10) return NONE;
    throw new Error("paper_holds table is missing");
  }
  const hasMeta = hasTable(db, "twin_meta");
  if (!hasMeta && formatOf(db) >= 10) throw new Error("twin_meta table is missing");
  const papers = db
    .prepare(`SELECT d.id, d.hash, d.text, h."by", h.reason FROM paper_holds h JOIN documents d ON d.id = h.document_id WHERE h.state <> 'free' ORDER BY d.id`)
    .all() as Array<{ id: number; hash: string; text: string; by: string; reason: string | null }>;
  if (!papers.length) return NONE;
  const known = new Map<number, HoldDetail | null>(
    papers.map((paper) => {
      const by = byOf(paper.by);
      return [paper.id, { label: why(paper.by), by, reason: reasonOf(by, paper.reason) }];
    }),
  );
  const starts = new Map<string, typeof papers>();
  const index = (paper: (typeof papers)[number]) => {
    const key = startOf(paper.text), list = starts.get(key);
    if (list) list.push(paper); else starts.set(key, [paper]);
  };
  for (const paper of papers) index(paper);
  // A copy of a copy is a copy, and a copy of another file with the same words is too: the list grows while it is walked.
  const copies = hasMeta ? db.prepare("SELECT d.id, d.hash, d.text FROM twin_meta m JOIN documents d ON d.hash = substr(m.key, length('gigradar-copy:') + 1) WHERE m.value = ? AND m.key LIKE 'gigradar-copy:%'") : null;
  const byStart = new Map<string, Array<{ id: number; hash: string; text: string }>>();
  for (const doc of db.prepare("SELECT id, hash, text FROM documents ORDER BY id").iterate() as Iterable<{ id: number; hash: string; text: string }>) {
    if (known.has(doc.id)) continue;
    const key = startOf(doc.text), list = byStart.get(key);
    if (list) list.push(doc); else byStart.set(key, [doc]);
  }
  for (let i = 0; i < papers.length; i += 1) {
    const paper = papers[i]!;
    for (const copy of (copies?.all(paper.hash) ?? []) as Array<{ id: number; hash: string; text: string }>) if (!known.has(copy.id)) {
      known.set(copy.id, known.get(paper.id)!);
      const next = { ...copy, by: paper.by, reason: paper.reason };
      papers.push(next);
      index(next);
    }
    const candidates = byStart.get(startOf(paper.text));
    const identity = candidates?.length ? documentTextIdentity(paper.text) : null;
    if (identity) for (const doc of candidates!) if (!known.has(doc.id) && documentTextIdentity(doc.text) === identity) {
      known.set(doc.id, known.get(paper.id)!);
      const next = { ...doc, by: paper.by, reason: paper.reason };
      papers.push(next);
      index(next);
    }
  }
  const read = db.prepare("SELECT hash, text FROM documents WHERE id = ?"), byHash = db.prepare("SELECT id FROM documents WHERE hash = ?");
  const detail = (id: number): HoldDetail | null => {
    const answer = known.get(id);
    if (answer !== undefined) return answer;
    known.set(id, null); // a copy that names itself in a ring ends here
    const row = read.get(id) as { hash: string; text: string } | undefined;
    if (!row) return null;
    const original = documentCopyOf(db, row.hash), first = original === null ? undefined : (byHash.get(original) as { id: number } | undefined);
    const alike = starts.get(startOf(row.text)), identity = alike && documentTextIdentity(row.text);
    const same = identity ? alike.find((paper) => documentTextIdentity(paper.text) === identity) : undefined;
    const found = same ? known.get(same.id)! : first ? detail(first.id) : null;
    known.set(id, found);
    return found;
  };
  return { held: (id) => detail(id)?.label ?? null, detail, papers };
}

/**
 * Asked again only after something was written: a search asks once per hit, each time anew. Not kept inside a
 * transaction, because what it undoes is not told by either number.
 */
const kept = new WeakMap<DatabaseSync, { print: string; asked: Asked }>();
function askedOf(db: DatabaseSync): Asked {
  if (db.isTransaction) return ask(db);
  const { version } = db.prepare("SELECT data_version AS version FROM pragma_data_version").get() as { version: number };
  const print = `${version}:${(db.prepare("SELECT total_changes() AS n").get() as { n: number }).n}`;
  const last = kept.get(db);
  if (last?.print === print) return last.asked;
  const asked = ask(db);
  kept.set(db, { print, asked });
  return asked;
}

/** The question for one read or one transaction, as `sourceHolds`: nothing is read until the first paper is asked about. */
export function documentHolds(db: DatabaseSync): (id: number) => string | null {
  let asked: Asked | undefined;
  return (id) => (asked ??= askedOf(db)).held(id);
}
/** Why a paper is held, or null when it may be read and shown. For more than one, ask `documentHolds` once. */
export const documentHeld = (db: DatabaseSync, id: number): string | null => documentHolds(db)(id);
/** The words that wait, for finding who quotes them. */
export const heldPapers = (db: DatabaseSync): Asked["papers"] => askedOf(db).papers;

function computeLooked(db: DatabaseSync): Set<number> {
  if (!hasTable(db, "paper_holds")) {
    if (formatOf(db) < 10) return new Set();
    throw new Error("paper_holds table is missing");
  }
  const hasMeta = hasTable(db, "twin_meta");
  if (!hasMeta && formatOf(db) >= 10) throw new Error("twin_meta table is missing");
  const looked = new Set(
    (db.prepare("SELECT document_id FROM paper_holds").all() as Array<{ document_id: number }>).map((row) => Number(row.document_id)),
  );
  if (!looked.size) return looked;
  const unlooked = db
    .prepare(
      `SELECT d.id, d.hash, d.text
       FROM documents d
       LEFT JOIN paper_holds h ON h.document_id = d.id
       WHERE d.hash NOT LIKE 'commit:%' AND h.document_id IS NULL
       ORDER BY d.id`,
    )
    .all() as Array<{ id: number; hash: string; text: string }>;
  if (!unlooked.length) return looked;

  // Fail closed: any paper whose hold state depends on an unlooked-at paper (via gigradar-copy ancestry or same-words
  // duplicates, transitively) is treated as not looked at yet until that original/peer has been checked.
  const blocked = new Set<number>(unlooked.map((doc) => Number(doc.id)));
  const copies = hasMeta
    ? db.prepare(
        "SELECT d.id, d.hash, d.text FROM twin_meta m JOIN documents d ON d.hash = substr(m.key, length('gigradar-copy:') + 1) WHERE m.value = ? AND m.key LIKE 'gigradar-copy:%' AND d.hash NOT LIKE 'commit:%'",
      )
    : null;
  const byStart = new Map<string, Array<{ id: number; hash: string; text: string }>>();
  for (const doc of db.prepare("SELECT id, hash, text FROM documents WHERE hash NOT LIKE 'commit:%' ORDER BY id").iterate() as Iterable<{ id: number; hash: string; text: string }>) {
    if (blocked.has(Number(doc.id))) continue;
    const key = startOf(doc.text), list = byStart.get(key);
    if (list) list.push(doc); else byStart.set(key, [doc]);
  }
  for (let i = 0; i < unlooked.length; i += 1) {
    const paper = unlooked[i]!;
    for (const copy of (copies?.all(paper.hash) ?? []) as Array<{ id: number; hash: string; text: string }>) {
      const copyId = Number(copy.id);
      if (!blocked.has(copyId)) {
        blocked.add(copyId);
        unlooked.push(copy);
      }
    }
    const candidates = byStart.get(startOf(paper.text));
    const identity = candidates?.length ? documentTextIdentity(paper.text) : null;
    if (identity) {
      for (const doc of candidates!) {
        const docId = Number(doc.id);
        if (!blocked.has(docId) && documentTextIdentity(doc.text) === identity) {
          blocked.add(docId);
          unlooked.push(doc);
        }
      }
    }
  }
  for (const id of blocked) looked.delete(id);
  return looked;
}

const keptLooked = new WeakMap<DatabaseSync, { print: string; looked: Set<number> }>();
function lookedOf(db: DatabaseSync): Set<number> {
  if (db.isTransaction) return computeLooked(db);
  const { version } = db.prepare("SELECT data_version AS version FROM pragma_data_version").get() as { version: number };
  const print = `${version}:${(db.prepare("SELECT total_changes() AS n").get() as { n: number }).n}`;
  const last = keptLooked.get(db);
  if (last?.print === print) return last.looked;
  const looked = computeLooked(db);
  keptLooked.set(db, { print, looked });
  return looked;
}

/**
 * Whether a paper has a row in `paper_holds` AND none of its `gigradar-copy` ancestry or same-words peers lacks one.
 * Fails closed: without `paper_holds` (or `twin_meta`) on a format-10 twin this throws, and on an older twin returns false.
 */
export function documentLookedAt(db: DatabaseSync, id: number): boolean {
  return lookedOf(db).has(Number(id));
}

/** Ids of every paper that is safely looked at (it and all its copy ancestry / same-words peers have `paper_holds` rows). */
export function lookedAtDocuments(db: DatabaseSync): Set<number> {
  return new Set(lookedOf(db));
}

/**
 * Full hold code (`{ state, by, reason }`) for the owner's window (rt-55), following copy propagation and
 * fail-closed look checks without changing what holding does.
 */
export function paperHolds(db: DatabaseSync): (id: number) => Hold {
  let asked: Asked | undefined;
  let looked: Set<number> | undefined;
  let directBy: Map<number, HoldBy> | undefined;
  const loadDirectBy = (): Map<number, HoldBy> => {
    if (!hasTable(db, "paper_holds")) {
      if (formatOf(db) < 10) return new Map();
      throw new Error("paper_holds table is missing");
    }
    const rows = db.prepare(`SELECT document_id, "by" FROM paper_holds`).all() as Array<{ document_id: number; by: string }>;
    return new Map(rows.map((row) => [Number(row.document_id), byOf(row.by)]));
  };
  return (id: number): Hold => {
    const docId = Number(id);
    const found = (asked ??= askedOf(db)).detail(docId);
    if (found) return { state: "held", by: found.by, reason: found.reason };
    if (!(looked ??= lookedOf(db)).has(docId)) return { state: "not_looked_at", by: null, reason: null };
    const by = (directBy ??= loadDirectBy()).get(docId) ?? "words";
    return { state: "free", by, reason: null };
  };
}

/** Full hold code for one paper (rt-55). For more than one, ask `paperHolds` once. */
export const paperHold = (db: DatabaseSync, id: number): Hold => paperHolds(db)(id);

/** Every held non-commit paper with its name and hold code (for the owner's window, rt-55). */
export function heldPaperDetails(db: DatabaseSync): Array<{ id: number; name: string } & Hold> {
  const asked = askedOf(db);
  const rows = db
    .prepare("SELECT id, name FROM documents WHERE hash NOT LIKE 'commit:%' ORDER BY id")
    .all() as Array<{ id: number; name: string }>;
  const out: Array<{ id: number; name: string } & Hold> = [];
  for (const row of rows) {
    const id = Number(row.id);
    const found = asked.detail(id);
    if (found) out.push({ id, name: row.name, state: "held", by: found.by, reason: found.reason });
  }
  return out;
}

// Distinct sources, one function (rt-62, PANT-4855).
// Says with one rule how many sources really are different across job cards, the map,
// "hardly shown", and spans. Families are held in memory only (never on disk), keyed
// by the twin's id and a print of all document hashes, so adding or forgetting a paper
// invalidates the cache immediately and no paper text is ever kept in memory.
import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

import { evidenceHolds, evidenceSetAside } from "./evidence-held.ts";
import { foldText, keyTokens } from "./graph/text-key.ts";
import { getMeta } from "./home.ts";
import { LINKEDIN_TEXT } from "./material/linkedin.ts";
import { documentTextIdentity } from "./material/text-identity.ts";
import { originOf, sourceHolds, type Origin } from "./recording-hold.ts";

/** Number of consecutive words in each run (shingle) compared for near-identical papers. */
export const RUN_WORDS = 5;

/**
 * Starting value (D67): two papers count as one source when shared 5-word runs divided by
 * the shorter paper's runs is at least 0.5. A normal tailored version of a resume measured
 * 0.73 shared runs, while two freshly written papers about the same job measured ~0.20,
 * so 0.5 catches tailored versions while keeping independent writing apart.
 */
export const MIN_SHARED_RUNS = 0.5;

/**
 * Starting value (D67): papers with fewer than 40 five-word runs (~44 words) are only
 * counted as the same source when their normalized text is equal, so short cover letters
 * or brief notes sharing common phrasing do not collapse into one source.
 */
export const MIN_RUNS_FOR_SIMILARITY = 40;

/**
 * Template guard: a 5-word run appearing in more than this many distinct unmerged families
 * is treated as shared boilerplate/template text (e.g. invoices, letterheads) rather than
 * evidence of a single source, preventing both O(n^2) blowups and giant template families
 * while allowing arbitrarily many tailored versions of one paper to stay in one family.
 */
export const MAX_SHINGLE_DOCS = 20;

const MAX_CACHED_TWINS = 32;
const DOCUMENT_LINK = /^sosia:document\/(\d+)$/;
const INTERNAL_SOURCE = /^sosia:(?:suggestion|fact)\//;
/** What the owner typed or said by hand (`addOwnFact`, `sayWhere`): their own word. */
export const OWN_TYPING = /^sosia:owner\//;
/** No source to count or to list: the note of a yes, and the owner's own word. The owner is no paper. */
export const NO_PAPER = /^sosia:(?:suggestion|fact|owner)\//;
const HTTP_URL = /^https?:\/\//i;
const ASCII_ONLY = /^[\x00-\x7f]*$/;
const ASCII_TOKEN = /\.?[a-z0-9][a-z0-9+#.]*/g;

interface CachedFamilies {
  readonly print: string;
  readonly families: ReadonlyMap<string, number>;
  readonly docIdToFamily: ReadonlyMap<number, number>;
  readonly linkedinFamily: number | null;
  readonly pageUrlToFamily: ReadonlyMap<string, number>;
}

const EMPTY_CACHED: CachedFamilies = {
  print: "empty",
  families: new Map(),
  docIdToFamily: new Map(),
  linkedinFamily: null,
  pageUrlToFamily: new Map(),
};

const cacheByTwin = new Map<string, CachedFamilies>();
const cacheByDb = new WeakMap<DatabaseSync, CachedFamilies>();
let computes = 0;
let hits = 0;

/** Read-only counters for verifying cache hits without recomputation in tests. */
export function distinctSourcesStats(): { computes: number; hits: number } {
  return { computes, hits };
}

/** Drops any cached source-family map for this twin so nothing (not even page URLs) lingers after forget(). */
export function clearDistinctSourcesCache(db: DatabaseSync): void {
  cacheByDb.delete(db);
  if (hasTable(db, "twin_meta")) {
    const twinId = getMeta(db, "twin_id");
    if (twinId) cacheByTwin.delete(twinId);
  }
}

const hasTable = (db: DatabaseSync, table: string): boolean =>
  Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table));

function normalizePageUrl(raw: string): string {
  const cut = raw.indexOf("#");
  const plain = (cut < 0 ? raw : raw.slice(0, cut)).trim();
  try {
    const parsed = new URL(plain);
    parsed.hash = "";
    return parsed.href;
  } catch {
    return plain;
  }
}

/** Fast tokenizer matching `keyTokens(foldText(text))`, skipping NFKD/NFC for pure ASCII text. */
function wordsOf(text: string): string[] {
  if (ASCII_ONLY.test(text)) {
    const matches = text.toLowerCase().match(ASCII_TOKEN);
    if (!matches) return [];
    const out: string[] = [];
    for (let i = 0; i < matches.length; i += 1) {
      let tok = matches[i]!;
      while (tok.length > 0 && tok.charCodeAt(tok.length - 1) === 46) tok = tok.slice(0, -1);
      if (tok.length > 0) out.push(tok);
    }
    return out;
  }
  return keyTokens(foldText(text));
}

/** Two independent 32-bit mixers combined into a 53-bit integer key for a 5-word window. */
function hashRun5(w0: number, w1: number, w2: number, w3: number, w4: number): number {
  let h1 = 0x811c9dc5;
  h1 = Math.imul(h1 ^ w0, 0x01000193);
  h1 = Math.imul(h1 ^ w1, 0x01000193);
  h1 = Math.imul(h1 ^ w2, 0x01000193);
  h1 = Math.imul(h1 ^ w3, 0x01000193);
  h1 = Math.imul(h1 ^ w4, 0x01000193);
  h1 ^= h1 >>> 16;
  h1 = Math.imul(h1, 0x85ebca6b);
  h1 ^= h1 >>> 13;

  let h2 = 0x9e3779b1;
  h2 = Math.imul(h2 ^ w0, 0x85ebca6b);
  h2 = Math.imul(h2 ^ w1, 0xc2b2ae35);
  h2 = Math.imul(h2 ^ w2, 0x27d4eb2f);
  h2 = Math.imul(h2 ^ w3, 0x165667b1);
  h2 = Math.imul(h2 ^ w4, 0x9e3779b1);
  h2 ^= h2 >>> 15;
  h2 = Math.imul(h2, 0x2c1b3c6d);
  h2 ^= h2 >>> 12;

  // 21 high bits from h2 + 32 bits from h1 = 53-bit exact JS integer.
  return (h2 & 0x1fffff) * 4294967296 + (h1 >>> 0);
}

interface DocIdHash {
  id: number;
  hash: string;
}

interface MetaRow {
  key: string;
  value: string;
}

function fingerprintOf(docs: readonly DocIdHash[], meta: readonly MetaRow[]): string {
  const hash = createHash("sha256");
  for (let i = 0; i < docs.length; i += 1) {
    const row = docs[i]!;
    hash.update(String(row.id));
    hash.update("\0");
    hash.update(row.hash);
    hash.update("\n");
  }
  hash.update("--meta--\n");
  for (let i = 0; i < meta.length; i += 1) {
    const row = meta[i]!;
    hash.update(row.key);
    hash.update("\0");
    hash.update(row.value);
    hash.update("\n");
  }
  return hash.digest("hex");
}

function computeFamilies(db: DatabaseSync, print: string, metaRows: readonly MetaRow[]): CachedFamilies {
  const docs = db.prepare("SELECT id, hash, text FROM documents ORDER BY id").all() as Array<{
    id: number;
    hash: string;
    text: string;
  }>;
  const n = docs.length;
  if (n === 0) {
    return { print, families: new Map(), docIdToFamily: new Map(), linkedinFamily: null, pageUrlToFamily: new Map() };
  }

  // Union-Find over document array indices 0..n-1.
  const parent = new Int32Array(n);
  for (let i = 0; i < n; i += 1) parent[i] = i;
  const find = (x: number): number => {
    let r = x;
    while (parent[r] !== r) r = parent[r]!;
    let cur = x;
    while (parent[cur] !== r) {
      const next = parent[cur]!;
      parent[cur] = r;
      cur = next;
    }
    return r;
  };
  const union = (a: number, b: number): void => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) {
      if (ra < rb) parent[rb] = ra;
      else parent[ra] = rb;
    }
  };

  const hashToIndex = new Map<string, number>();
  for (let i = 0; i < n; i += 1) hashToIndex.set(docs[i]!.hash, i);

  const copies = new Map<string, string>();
  const pageUrls = new Map<string, string>();
  for (let i = 0; i < metaRows.length; i += 1) {
    const row = metaRows[i]!;
    if (row.key.startsWith("gigradar-copy:")) copies.set(row.key.slice(14), row.value);
    else if (row.key.startsWith("page-url:")) pageUrls.set(row.key.slice(9), row.value);
  }

  // Rule 1a: a copy and its original (following chains; grouping copies whose original is absent).
  const missingOriginRep = new Map<string, number>();
  for (let i = 0; i < n; i += 1) {
    const startHash = docs[i]!.hash;
    if (!copies.has(startHash)) continue;
    let cur = startHash;
    const visited = new Set<string>();
    while (!visited.has(cur)) {
      visited.add(cur);
      const orig = copies.get(cur);
      if (!orig) break;
      cur = orig;
    }
    if (cur === startHash) continue;
    const origIdx = hashToIndex.get(cur);
    if (origIdx !== undefined) {
      union(i, origIdx);
    } else {
      const prev = missingOriginRep.get(cur);
      if (prev === undefined) missingOriginRep.set(cur, i);
      else union(i, prev);
    }
  }

  // Rule 1b: a LinkedIn export and all its parts.
  // Rule 1c: the same normalized text.
  // Rule 2: versions of the same web page (and its download unites via exact text or 5-word runs).
  let firstLinkedinIdx: number | null = null;
  const byExactText = new Map<string, number>();
  const byPageUrl = new Map<string, number>();
  const uniqueTextDocs: number[] = [];

  for (let i = 0; i < n; i += 1) {
    const doc = docs[i]!;
    const rawPageUrl = pageUrls.get(doc.hash);
    if (rawPageUrl) {
      const normUrl = normalizePageUrl(rawPageUrl);
      const prev = byPageUrl.get(normUrl);
      if (prev === undefined) byPageUrl.set(normUrl, i);
      else union(i, prev);
    }
    if (doc.hash.startsWith("commit:")) continue;
    if (LINKEDIN_TEXT.test(doc.text)) {
      if (firstLinkedinIdx === null) firstLinkedinIdx = i;
      else union(i, firstLinkedinIdx);
    }
    const exact = documentTextIdentity(doc.text);
    if (exact !== null) {
      const prev = byExactText.get(exact);
      if (prev === undefined) {
        byExactText.set(exact, i);
        uniqueTextDocs.push(i);
      } else {
        union(i, prev);
      }
    }
  }

  // Rule 3: near-identical text via 5-word runs (shingles) and an inverted index
  // keyed by union-find family representatives (at most one posting per family per run,
  // pruning runs appearing in more than MAX_SHINGLE_DOCS distinct unmerged families).
  // Exact-text duplicates were already deduplicated into `uniqueTextDocs`.
  if (uniqueTextDocs.length >= 2) {
    const wordIds = new Map<string, number>();
    let nextWordId = 1;
    const eligibleDocIdx: number[] = [];
    const eligibleShingles: Float64Array[] = [];
    const eligibleRawRuns: number[] = [];

    for (let u = 0; u < uniqueTextDocs.length; u += 1) {
      const docIdx = uniqueTextDocs[u]!;
      const words = wordsOf(docs[docIdx]!.text);
      if (words.length < MIN_RUNS_FOR_SIMILARITY + RUN_WORDS - 1) continue;

      const wIds = new Int32Array(words.length);
      for (let k = 0; k < words.length; k += 1) {
        const w = words[k]!;
        let id = wordIds.get(w);
        if (id === undefined) {
          id = nextWordId++;
          wordIds.set(w, id);
        }
        wIds[k] = id;
      }

      const runs = new Set<number>();
      const limit = wIds.length - RUN_WORDS + 1;
      for (let k = 0; k < limit; k += 1) {
        runs.add(hashRun5(wIds[k]!, wIds[k + 1]!, wIds[k + 2]!, wIds[k + 3]!, wIds[k + 4]!));
      }
      if (runs.size < MIN_RUNS_FOR_SIMILARITY) continue;

      eligibleDocIdx.push(docIdx);
      eligibleRawRuns.push(runs.size);
      const arr = new Float64Array(runs.size);
      let pos = 0;
      for (const h of runs) arr[pos++] = h;
      eligibleShingles.push(arr);
    }

    const m = eligibleDocIdx.length;
    if (m >= 2) {
      // Process longer papers first (tie-broken by ascending docIdx) so distinct template docs
      // prune shared boilerplate before shorter docs are compared, and long containers become
      // initial representatives for shorter excerpts.
      const order = new Int32Array(m);
      for (let s = 0; s < m; s += 1) order[s] = s;
      order.sort((a, b) => eligibleRawRuns[b]! - eligibleRawRuns[a]! || eligibleDocIdx[a]! - eligibleDocIdx[b]!);

      // Posting list encoding per shingle hash: single family root -> number,
      // 2..MAX_SHINGLE_DOCS distinct unmerged families -> number[],
      // >MAX_SHINGLE_DOCS distinct unmerged families -> null (shared template boilerplate).
      const inverted = new Map<number, number | number[] | null>();
      const familyMembers = new Map<number, number[]>();
      const familyMinRuns = new Int32Array(n);
      familyMinRuns.fill(0x7fffffff);
      const seenRunStamp = new Int32Array(n);
      let stamp = 0;
      let hasPruned = false;

      const addMemberToFamily = (root: number, slot: number): void => {
        let members = familyMembers.get(root);
        if (!members) {
          members = [slot];
          familyMembers.set(root, members);
        } else {
          members.push(slot);
        }
        const raw = eligibleRawRuns[slot]!;
        if (raw < familyMinRuns[root]!) familyMinRuns[root] = raw;
      };

      const mergeFamilyLists = (oldRoot: number, newRoot: number): void => {
        if (oldRoot === newRoot) return;
        const oldMembers = familyMembers.get(oldRoot);
        if (oldMembers) {
          const target = familyMembers.get(newRoot);
          if (!target) {
            familyMembers.set(newRoot, oldMembers);
          } else {
            for (let k = 0; k < oldMembers.length; k += 1) target.push(oldMembers[k]!);
          }
          familyMembers.delete(oldRoot);
        }
        if (familyMinRuns[oldRoot]! < familyMinRuns[newRoot]!) {
          familyMinRuns[newRoot] = familyMinRuns[oldRoot]!;
        }
      };

      const indexDocUnderFamily = (arr: Float64Array, famRoot: number): void => {
        for (let k = 0; k < arr.length; k += 1) {
          const h = arr[k]!;
          const existing = inverted.get(h);
          if (existing === undefined) {
            inverted.set(h, famRoot);
          } else if (existing === null) {
            // Already marked as cross-family template boilerplate.
          } else if (typeof existing === "number") {
            const rp = find(existing);
            if (rp === famRoot) {
              if (existing !== rp) inverted.set(h, rp);
            } else {
              inverted.set(h, [rp, famRoot]);
            }
          } else {
            let alreadyPresent = false;
            for (let p = 0; p < existing.length; p += 1) {
              const rp = find(existing[p]!);
              existing[p] = rp;
              if (rp === famRoot) {
                alreadyPresent = true;
                break;
              }
            }
            if (alreadyPresent) continue;
            if (existing.length < MAX_SHINGLE_DOCS) {
              existing.push(famRoot);
            } else {
              // Compact duplicates created by earlier family merges before deciding to prune.
              const compacted: number[] = [];
              for (let p = 0; p < existing.length; p += 1) {
                const rp = find(existing[p]!);
                if (!compacted.includes(rp)) compacted.push(rp);
              }
              if (compacted.includes(famRoot)) {
                inverted.set(h, compacted.length === 1 ? compacted[0]! : compacted);
              } else if (compacted.length < MAX_SHINGLE_DOCS) {
                compacted.push(famRoot);
                inverted.set(h, compacted);
              } else {
                inverted.set(h, null);
                hasPruned = true;
              }
            }
          }
        }
      };

      for (let idx = 0; idx < m; idx += 1) {
        const slot = order[idx]!;
        const docIdx = eligibleDocIdx[slot]!;
        const arr = eligibleShingles[slot]!;
        let myRoot = find(docIdx);

        // Tally shared non-pruned runs against existing families.
        const familyShared = new Map<number, number>();
        let effRuns = 0;
        for (let k = 0; k < arr.length; k += 1) {
          const posting = inverted.get(arr[k]!);
          if (posting === null) continue;
          effRuns += 1;
          if (posting === undefined) continue;
          if (typeof posting === "number") {
            const rf = find(posting);
            if (rf !== myRoot) familyShared.set(rf, (familyShared.get(rf) ?? 0) + 1);
          } else {
            stamp += 1;
            if (stamp === 0x7fffffff) {
              seenRunStamp.fill(0);
              stamp = 1;
            }
            for (let p = 0; p < posting.length; p += 1) {
              const rf = find(posting[p]!);
              if (rf === myRoot || seenRunStamp[rf] === stamp) continue;
              seenRunStamp[rf] = stamp;
              familyShared.set(rf, (familyShared.get(rf) ?? 0) + 1);
            }
          }
        }

        if (effRuns < MIN_RUNS_FOR_SIMILARITY) continue;

        // Verify candidate families with exact per-document non-pruned overlap so
        // split overlap across different members of a family never causes a false merge.
        let iSet: Set<number> | null = null;
        const matchedRoots: number[] = [];
        for (const [candRoot, upperBound] of familyShared) {
          const minShorter = hasPruned ? MIN_RUNS_FOR_SIMILARITY : Math.min(effRuns, familyMinRuns[candRoot]!);
          if (upperBound < MIN_SHARED_RUNS * minShorter) continue;
          const members = familyMembers.get(candRoot);
          if (!members) continue;
          if (iSet === null) {
            iSet = new Set<number>();
            for (let k = 0; k < arr.length; k += 1) {
              const h = arr[k]!;
              if (!hasPruned || inverted.get(h) !== null) iSet.add(h);
            }
          }
          for (let j = 0; j < members.length; j += 1) {
            const memberSlot = members[j]!;
            const mArr = eligibleShingles[memberSlot]!;
            let sharedCount = 0;
            let effM = 0;
            if (hasPruned) {
              for (let k = 0; k < mArr.length; k += 1) {
                const h = mArr[k]!;
                if (inverted.get(h) === null) continue;
                effM += 1;
                if (iSet.has(h)) sharedCount += 1;
              }
            } else {
              effM = mArr.length;
              for (let k = 0; k < mArr.length; k += 1) {
                if (iSet.has(mArr[k]!)) sharedCount += 1;
              }
            }
            const shorter = Math.min(effRuns, effM);
            if (shorter >= MIN_RUNS_FOR_SIMILARITY && sharedCount / shorter >= MIN_SHARED_RUNS) {
              matchedRoots.push(candRoot);
              break;
            }
          }
        }

        if (matchedRoots.length > 0) {
          for (let j = 0; j < matchedRoots.length; j += 1) {
            const prevMy = find(docIdx);
            const prevCand = find(matchedRoots[j]!);
            if (prevMy === prevCand) continue;
            union(prevMy, prevCand);
            const nextRoot = find(docIdx);
            mergeFamilyLists(prevMy, nextRoot);
            mergeFamilyLists(prevCand, nextRoot);
          }
          myRoot = find(docIdx);
        }

        addMemberToFamily(myRoot, slot);
        // Index only runs not already present for this family (shared runs stay at 1 posting).
        indexDocUnderFamily(arr, myRoot);
      }
    }
  }

  // Assign deterministic 1-based family numbers in ascending document id order.
  // Keep ONLY lightweight id/hash/url -> family maps in memory; zero document texts or shingles.
  const rootToFamily = new Map<number, number>();
  let nextFamily = 1;
  const families = new Map<string, number>();
  const docIdToFamily = new Map<number, number>();
  for (let i = 0; i < n; i += 1) {
    const root = find(i);
    let fam = rootToFamily.get(root);
    if (fam === undefined) {
      fam = nextFamily++;
      rootToFamily.set(root, fam);
    }
    const doc = docs[i]!;
    families.set(doc.hash, fam);
    docIdToFamily.set(Number(doc.id), fam);
  }

  const linkedinFamily = firstLinkedinIdx === null ? null : rootToFamily.get(find(firstLinkedinIdx))!;
  const pageUrlToFamily = new Map<string, number>();
  for (const [url, idx] of byPageUrl) {
    pageUrlToFamily.set(url, rootToFamily.get(find(idx))!);
  }

  return { print, families, docIdToFamily, linkedinFamily, pageUrlToFamily };
}

function cachedFamiliesOf(db: DatabaseSync): CachedFamilies {
  if (!hasTable(db, "documents")) return EMPTY_CACHED;
  const hasMeta = hasTable(db, "twin_meta");
  const twinId = hasMeta ? getMeta(db, "twin_id") : null;
  const docRows = db.prepare("SELECT id, hash FROM documents ORDER BY id").all() as unknown as DocIdHash[];
  const metaRows = hasMeta
    ? (db
        .prepare(
          "SELECT key, value FROM twin_meta WHERE (key >= 'gigradar-copy:' AND key < 'gigradar-copy;') OR (key >= 'page-url:' AND key < 'page-url;') ORDER BY key",
        )
        .all() as unknown as MetaRow[])
    : [];
  const print = fingerprintOf(docRows, metaRows);

  if (twinId) {
    const existing = cacheByTwin.get(twinId);
    if (existing && existing.print === print) {
      // Refresh LRU position.
      cacheByTwin.delete(twinId);
      cacheByTwin.set(twinId, existing);
      hits += 1;
      return existing;
    }
  } else {
    const existing = cacheByDb.get(db);
    if (existing && existing.print === print) {
      hits += 1;
      return existing;
    }
  }

  computes += 1;
  const computed = computeFamilies(db, print, metaRows);
  if (!db.isTransaction) {
    if (twinId) {
      cacheByTwin.delete(twinId);
      cacheByTwin.set(twinId, computed);
      if (cacheByTwin.size > MAX_CACHED_TWINS) {
        const oldestKey = cacheByTwin.keys().next().value;
        if (oldestKey !== undefined) cacheByTwin.delete(oldestKey);
      }
    } else {
      cacheByDb.set(db, computed);
    }
  }
  return computed;
}

/**
 * Each document hash with the number of its source family. A family is every paper
 * that is a copy, LinkedIn export part, same web page / download, exact match, or
 * near-identical text to another in it (connected components). Held in memory only.
 */
export function familiesOf(db: DatabaseSync): Map<string, number> {
  return new Map(cachedFamiliesOf(db).families);
}

/**
 * Resolves any source link (and optional `source_kind`) to its canonical source identity
 * for one read, reusing the cached document families and memoizing non-document origins.
 */
export function sourceKeyOf(db: DatabaseSync): (source: string, sourceKind?: string) => string {
  let cached: CachedFamilies | undefined;
  const getCached = (): CachedFamilies => (cached ??= cachedFamiliesOf(db));
  const origins = new Map<string, Origin>();

  return (source: string, sourceKind?: string): string => {
    if (sourceKind === "linkedin") {
      const fam = getCached().linkedinFamily;
      return fam !== null ? `family:${fam}` : "linkedin";
    }
    const cut = source.indexOf("#");
    const plain = (cut < 0 ? source : source.slice(0, cut)).trim();
    if (plain === "linkedin" || plain.startsWith("linkedin:")) {
      const fam = getCached().linkedinFamily;
      return fam !== null ? `family:${fam}` : "linkedin";
    }
    const doc = DOCUMENT_LINK.exec(plain);
    if (doc) {
      const fam = getCached().docIdToFamily.get(Number(doc[1]));
      return fam !== undefined ? `family:${fam}` : plain;
    }
    if (HTTP_URL.test(plain)) {
      const norm = normalizePageUrl(plain);
      const fam = getCached().pageUrlToFamily.get(norm);
      return fam !== undefined ? `family:${fam}` : norm;
    }
    const kind = (sourceKind ?? "document") as Parameters<typeof originOf>[1]["sourceKind"];
    const originKey = `${kind}\0${plain}`;
    let origin = origins.get(originKey);
    if (!origin) {
      origin = originOf(db, { source: plain, sourceKind: kind });
      origins.set(originKey, origin);
    }
    return origin.from === "recording" ? origin.link : plain;
  };
}

/** How many distinct families and other sources a list of links comes from. */
export function distinctSources(db: DatabaseSync, sources: readonly string[]): number {
  if (sources.length === 0) return 0;
  const keyOf = sourceKeyOf(db);
  const seen = new Set<string>();
  for (let i = 0; i < sources.length; i += 1) {
    seen.add(keyOf(sources[i]!));
  }
  return seen.size;
}

/**
 * Ids of active `auto_accepts` rows whose standing sources belong to only one family now.
 * Strictly read-only: withdraws nothing and writes nothing to the database.
 */
export function onOneSource(db: DatabaseSync): number[] {
  if (!hasTable(db, "auto_accepts")) return [];
  const accepts = db
    .prepare("SELECT id, target, added FROM auto_accepts WHERE state = 'active' ORDER BY id")
    .all() as Array<{ id: number; target: string; added: string }>;
  if (accepts.length === 0) return [];

  const keyOf = sourceKeyOf(db);
  const holds = sourceHolds(db);
  const evHolds = evidenceHolds(db, holds);
  const aside = evidenceSetAside(db);

  // Linked suggestions per active auto_accept row.
  const suggSourcesByAccept = new Map<number, string[]>();
  if (hasTable(db, "auto_accept_suggestions") && hasTable(db, "suggestions")) {
    const acceptIds = accepts.map((a) => Number(a.id));
    const rows = db
      .prepare(
        `SELECT a.accept_id, s.from_source, s.sources
         FROM auto_accept_suggestions a
         JOIN suggestions s ON s.id = a.suggestion_id
         WHERE a.accept_id IN (SELECT value FROM json_each(?))
         ORDER BY a.accept_id, s.id`,
      )
      .all(JSON.stringify(acceptIds)) as Array<{ accept_id: number; from_source: string; sources: string }>;
    for (const row of rows) {
      const aid = Number(row.accept_id);
      let list = suggSourcesByAccept.get(aid);
      if (!list) suggSourcesByAccept.set(aid, (list = []));
      let parsed: unknown = null;
      try {
        parsed = JSON.parse(row.sources);
      } catch {
        parsed = null;
      }
      if (Array.isArray(parsed) && parsed.length > 0) {
        for (const item of parsed) {
          if (item && typeof item === "object" && typeof (item as { source?: unknown }).source === "string") {
            list.push((item as { source: string }).source);
          }
        }
      } else {
        list.push(row.from_source);
      }
    }
  }

  // Evidence on active targets and any evidence ids listed in `added`.
  const evidenceByTarget = new Map<string, Array<{ id: number; source: string; source_kind: string; stance: string | null }>>();
  const evidenceById = new Map<number, { id: number; source: string; source_kind: string; stance: string | null }>();
  if (hasTable(db, "career_evidence")) {
    const targets = [...new Set(accepts.map((a) => a.target))];
    for (const row of db
      .prepare("SELECT id, target, source, source_kind, stance FROM career_evidence WHERE target IN (SELECT value FROM json_each(?)) ORDER BY id")
      .all(JSON.stringify(targets)) as Array<{ id: number; target: string; source: string; source_kind: string; stance: string | null }>) {
      const item = { id: Number(row.id), source: row.source, source_kind: row.source_kind, stance: row.stance };
      evidenceById.set(item.id, item);
      let list = evidenceByTarget.get(row.target);
      if (!list) evidenceByTarget.set(row.target, (list = []));
      list.push(item);
    }
    const extraIds = new Set<number>();
    for (const row of accepts) {
      try {
        const parsed = JSON.parse(row.added);
        if (Array.isArray(parsed)) {
          for (const id of parsed) {
            const num = Number(id);
            if (Number.isInteger(num) && !evidenceById.has(num)) extraIds.add(num);
          }
        }
      } catch {
        // Ignore malformed added list.
      }
    }
    if (extraIds.size > 0) {
      for (const row of db
        .prepare("SELECT id, source, source_kind, stance FROM career_evidence WHERE id IN (SELECT value FROM json_each(?))")
        .all(JSON.stringify([...extraIds])) as Array<{ id: number; source: string; source_kind: string; stance: string | null }>) {
        evidenceById.set(Number(row.id), { id: Number(row.id), source: row.source, source_kind: row.source_kind, stance: row.stance });
      }
    }
  }

  const result: number[] = [];
  for (const row of accepts) {
    const id = Number(row.id);
    const keys = new Set<string>();

    for (const source of suggSourcesByAccept.get(id) ?? []) {
      if (INTERNAL_SOURCE.test(source) || holds(source) !== null) continue;
      keys.add(keyOf(source));
    }

    const seenEv = new Set<number>();
    const addEv = (ev: { id: number; source: string; source_kind: string; stance: string | null }) => {
      if (seenEv.has(ev.id)) return;
      seenEv.add(ev.id);
      if (ev.stance === "denies" || aside.has(ev.id) || INTERNAL_SOURCE.test(ev.source) || evHolds(ev) !== null) return;
      keys.add(keyOf(ev.source, ev.source_kind));
    };
    for (const ev of evidenceByTarget.get(row.target) ?? []) addEv(ev);
    try {
      const parsed = JSON.parse(row.added);
      if (Array.isArray(parsed)) {
        for (const evId of parsed) {
          const ev = evidenceById.get(Number(evId));
          if (ev) addEv(ev);
        }
      }
    } catch {
      // Ignore malformed added list.
    }

    if (keys.size === 1) result.push(id);
  }
  return result;
}

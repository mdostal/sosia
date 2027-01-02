// Search by meaning, through a Mnemosyne instance of Sosia's own on this
// computer (story so-04). This file is the adapter: nothing else in Sosia
// talks to the instance.
//
// Four levels. quick: the word index in twin.db, which answers with or
// without the instance. subject: the instance's `twin` layer, meaning plus
// words, one entry per searchable piece keyed by its sosia: link. links: the
// graph's edges, which stay in twin.db. record: twin.db, from which every
// hit is read again, so the index says where and the record says what.
//
// The instance is optional. Not set, not answering, slow, without a layer
// file or with an embedder that is not on this computer: word search answers
// alone and says why. Nothing here writes to twin.db.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { type FactsShown, factsShown } from "./fact-shown.ts";
import { find, readHit, type FindKind, type Hit } from "./twin.ts";

export const WRITER = "sosia";
export const LAYER = "twin";
const SETTINGS_FILE = "meaning.json";
const SENT_FILE = "meaning-sent.json";
const TIMEOUT_MS = 2000;
const BATCH = 500;
const LINK = /^sosia:(fact|evidence|recording)\/(\d+)(?:#turn=(\d+))?$/;

/** The layer file to install the instance with: `mnemosyne install --home <folder> --local-only --layer-file <file>`. */
export function layerFile() {
  return {
    owner: "owner",
    programs: [WRITER],
    layers: [
      { name: LAYER, level: "subject", writers: [WRITER], link_kinds: ["fact", "evidence", "recording"] },
      { name: "record", level: "record", store: "program" },
    ],
  };
}

/** Why an address is refused, or null when it is on this computer. */
export function checkAddress(address: string): string | null {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return `${JSON.stringify(address)} is not an address`;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return `${url.protocol} is not an address Sosia sends to; use http://127.0.0.1:<port>`;
  if (url.username || url.password) return "An address with a name or password in it is not one Sosia sends to";
  const host = url.hostname;
  if (host === "localhost" || host === "[::1]" || /^127(\.\d{1,3}){3}$/.test(host)) return null;
  return `${host} is not on this computer; the instance must listen on 127.0.0.1`;
}

export interface MeaningSettings {
  address: string;
  /** A file with the instance's admin token, when it needs one. */
  tokenFile?: string;
}

export function readMeaning(home: string): MeaningSettings | null {
  const file = path.join(home, SETTINGS_FILE);
  if (!fs.existsSync(file)) return null;
  let raw: Partial<MeaningSettings> | null;
  try {
    raw = JSON.parse(fs.readFileSync(file, "utf8")) as Partial<MeaningSettings> | null;
  } catch {
    throw new MeaningError(`${SETTINGS_FILE} cannot be read; set it again with: sosia meaning use <address>`);
  }
  if (typeof raw?.address !== "string") throw new MeaningError(`${SETTINGS_FILE} has no address; set it again with: sosia meaning use <address>`);
  return { address: raw.address, ...(typeof raw.tokenFile === "string" ? { tokenFile: raw.tokenFile } : {}) };
}

/** Keeps the instance's address in <home>/meaning.json. Refuses one that is not on this computer. */
export function useMeaning(home: string, address: string, opts: { tokenFile?: string } = {}): MeaningSettings {
  const refused = checkAddress(address);
  if (refused) throw new Error(refused);
  const settings: MeaningSettings = { address, ...(opts.tokenFile ? { tokenFile: path.resolve(opts.tokenFile) } : {}) };
  if (settings.tokenFile && !fs.existsSync(settings.tokenFile)) throw new Error("There is no file at the token file's place");
  writeFile(path.join(home, SETTINGS_FILE), settings);
  return settings;
}

/** Search by meaning off: word search alone. What the instance holds stays there until it is removed. */
export function meaningOff(home: string): void {
  fs.rmSync(path.join(home, SETTINGS_FILE), { force: true });
}

function writeFile(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const building = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(building, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(building, file);
}

/** Says why meaning search could not answer. Never carries the owner's words. */
export class MeaningError extends Error {}

export interface LookupHit {
  layer: string;
  link?: string | null;
  writer?: { name?: string; kind?: string } | null;
  match_type?: string;
  score?: number;
}
export interface LookupAnswer {
  meaning?: { on?: boolean; embedder?: string | null; reason?: string | null };
  hits?: LookupHit[];
}
export interface BatchAnswer {
  saved: number;
  replaced: number;
  failed: number;
  errors?: Array<{ index: number; link?: string; error?: string }>;
}

export interface MeaningClient {
  address: string;
  /** Refuses an instance whose embedder is not on this computer. */
  check(): Promise<void>;
  lookup(query: string, hits: number): Promise<LookupAnswer>;
  save(entries: Array<{ link: string; text: string }>): Promise<BatchAnswer>;
  forget(link: string): Promise<boolean>;
}

/** An embedder that runs here: none, or Ollama. */
const localEmbedder = (embedder: unknown): boolean =>
  embedder === null || embedder === undefined || embedder === "" || (typeof embedder === "string" && /^(none|ollama)(:|$)/.test(embedder));

export function meaningClient(settings: MeaningSettings, opts: { timeoutMs?: number } = {}): MeaningClient {
  const timeoutMs = opts.timeoutMs ?? TIMEOUT_MS;
  const request = async <T>(method: "GET" | "POST", route: string, body?: unknown): Promise<T> => {
    const refused = checkAddress(settings.address);
    if (refused) throw new MeaningError(refused);
    const headers: Record<string, string> = { "Content-Type": "application/json", "X-Mnemosyne-Writer": WRITER };
    if (settings.tokenFile) {
      let token: string;
      try {
        token = fs.readFileSync(settings.tokenFile, "utf8").trim();
      } catch {
        throw new MeaningError("the token file cannot be read");
      }
      headers.Authorization = `Bearer ${token}`;
    }
    let res: Response;
    try {
      res = await fetch(new URL(route, settings.address), {
        method,
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        // A redirect could point anywhere; the address is the only place.
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
      throw new MeaningError(timedOut ? `the instance did not answer within ${timeoutMs / 1000} seconds` : `the instance did not answer at ${settings.address}`);
    }
    const text = await res.text();
    let value: unknown = null;
    try {
      value = text ? JSON.parse(text) : null;
    } catch {
      throw new MeaningError("the instance answered something that is not JSON");
    }
    if (!res.ok) {
      const code = JSON.stringify(value ?? "");
      if (res.status === 409 && code.includes("no_layer_file")) throw new MeaningError("the instance has no layer file; install it with the one `sosia meaning layers` prints");
      if (res.status === 403 && code.includes("writer")) throw new MeaningError("the instance's layer file does not let sosia write; use the one `sosia meaning layers` prints");
      throw new MeaningError(`the instance answered ${res.status}`);
    }
    return value as T;
  };
  const check = async () => {
    const config = await request<{ embedder?: unknown } | null>("GET", "/config");
    const embedder = config?.embedder;
    if (!localEmbedder(embedder)) throw new MeaningError(`the instance's embedder (${String(embedder).split(":")[0]}) is not on this computer; use none or ollama`);
  };
  return {
    address: settings.address,
    check,
    async lookup(query, hits) {
      await check();
      return request<LookupAnswer>("POST", "/lookup", { query, hits });
    },
    save: (entries) => request<BatchAnswer>("POST", "/remember/batch", { entries: entries.map((entry) => ({ ...entry, scope: LAYER })), scope: LAYER, writer: WRITER }),
    forget: async (link) => (await request<{ forgotten?: boolean }>("POST", "/forget", { link, writer: WRITER }))?.forgotten === true,
  };
}

/** The client for the instance kept in <home>/meaning.json, or null when none is set. */
export function meaningFor(home: string): MeaningClient | null {
  let settings: MeaningSettings | null;
  try {
    settings = readMeaning(home);
  } catch (error) {
    // Words still answer; the reason says what to fix.
    const broken = () => Promise.reject(error);
    return { address: "", check: broken, lookup: broken, save: broken, forget: broken };
  }
  return settings && meaningClient(settings);
}

function parseLink(link: unknown): { kind: FindKind; id: number; turn: number | null } | null {
  if (typeof link !== "string") return null;
  const match = LINK.exec(link);
  if (!match) return null;
  const kind = match[1] as FindKind;
  const turn = match[3] === undefined ? null : Number(match[3]);
  // A recording is searched by the owner's turns, so its link names one.
  if ((kind === "recording") !== (turn !== null)) return null;
  return { kind, id: Number(match[2]), turn };
}

/** The words of one piece as the record has them now, or null when it may not be searched. `told` null: as they are on file, for nobody to read. */
function pieceText(db: DatabaseSync, link: string, told: FactsShown | null): string | null {
  const piece = parseLink(link);
  if (!piece || !readHit(db, link, piece.kind)) return null;
  if (piece.kind === "fact") {
    const onFile = db.prepare("SELECT id, name, summary FROM career_nodes WHERE id = ?").get(piece.id) as { id: number; name: string; summary: string | null } | undefined, row = onFile && (told?.row(onFile) ?? onFile);
    return row ? `${row.name} ${row.summary ?? ""}`.trim() : null;
  }
  if (piece.kind === "evidence") {
    const row = db.prepare("SELECT passage, target FROM career_evidence WHERE id = ?").get(piece.id) as { passage: string; target: string } | undefined;
    if (!row) return null;
    // Evidence of a withdrawn fact is not searched (indexFacts), even when the fact was withdrawn later.
    const node = /^node:(\d+)$/.exec(row.target);
    if (node && db.prepare("SELECT 1 FROM career_nodes WHERE id = ? AND invalidated_at IS NOT NULL").get(Number(node[1]))) return null;
    return row.passage;
  }
  const row = db.prepare("SELECT text FROM passages WHERE recording_id = ? AND seq = ? AND own = 1").get(piece.id, piece.turn) as { text: string } | undefined;
  return row?.text ?? null;
}

export interface Piece {
  link: string;
  kind: FindKind;
  text: string;
}

/** What may be searched now: what the word index holds, read again from the record. Nothing held or withdrawn. */
export function searchablePieces(db: DatabaseSync): Piece[] {
  const rows = db.prepare("SELECT DISTINCT link, kind FROM find_index ORDER BY link").all() as Array<{ link: string; kind: FindKind }>;
  const told = factsShown(db);
  return rows.flatMap((row) => {
    const text = pieceText(db, row.link, told);
    return text ? [{ link: row.link, kind: row.kind, text }] : [];
  });
}

export type Found = Hit & { found: "words" | "meaning" };
export interface SearchAnswer {
  hits: Found[];
  meaning: { on: boolean; reason: string | null };
}

const NOT_SET = "search by meaning is not set up; set it with: sosia meaning use <address>";

/** Words first, from twin.db; then what the instance finds by meaning. Every hit is read from the record. */
export async function search(db: DatabaseSync, query: string, opts: { limit?: number; kind?: FindKind; meaning?: MeaningClient | null; home?: string } = {}): Promise<SearchAnswer> {
  const limit = Math.min(Math.max(Math.trunc(opts.limit ?? 10), 1), 50);
  const hits: Found[] = find(db, query, { limit, ...(opts.kind ? { kind: opts.kind } : {}) }).map((hit) => ({ ...hit, found: "words" }));
  if (!opts.meaning) return { hits, meaning: { on: false, reason: NOT_SET } };
  if (!query.trim()) return { hits, meaning: { on: false, reason: "there was nothing to search for" } };
  let answer: LookupAnswer;
  try {
    answer = await opts.meaning.lookup(query, limit * 2);
  } catch (error) {
    return { hits, meaning: { on: false, reason: error instanceof MeaningError ? error.message : "the instance's answer could not be read" } };
  }
  const seen = new Set(hits.map((hit) => hit.link)), told = factsShown(db);
  let sent: Record<string, string> | undefined;
  // The instance still has what was sent before a paper was held. Until the next sync a fact it finds may be found by
  // words that are not shown any more, so a fact with a held paper counts only when what was sent is what is shown now.
  const asSent = (link: string, id: number, text: string): boolean =>
    !told.touched(id) || (opts.home === undefined ? text === pieceText(db, link, null) : (sent ??= readSent(opts.home, opts.meaning!.address))[link] === hashOf(text));
  for (const found of Array.isArray(answer?.hits) ? answer.hits : []) {
    if (hits.length >= limit) break;
    // Text another program wrote into the instance is not the twin's.
    if (found?.writer?.name !== WRITER || found.writer.kind !== "program") continue;
    const piece = parseLink(found.link);
    if (!piece || seen.has(found.link!) || (opts.kind && piece.kind !== opts.kind)) continue;
    const text = pieceText(db, found.link!, told);
    if (text === null || (piece.kind === "fact" && !asSent(found.link!, piece.id, text))) continue;
    const hit = readHit(db, found.link!, piece.kind);
    if (!hit) continue;
    seen.add(hit.link);
    hits.push({ ...hit, found: typeof found.match_type === "string" && found.match_type.includes("meaning") ? "meaning" : "words" });
  }
  if (answer?.meaning?.on) return { hits, meaning: { on: true, reason: null } };
  const why = typeof answer?.meaning?.reason === "string" && answer.meaning.reason ? ` (${answer.meaning.reason})` : "";
  return { hits, meaning: { on: false, reason: `the instance has no embedder on, so it searched by words only${why}` } };
}

export interface SyncReport {
  saved: number;
  replaced: number;
  forgotten: number;
  failed: number;
}

const hashOf = (text: string): string => createHash("sha256").update(text).digest("hex");

function readSent(home: string, address: string): Record<string, string> {
  const file = path.join(home, SENT_FILE);
  if (!fs.existsSync(file)) return {};
  const raw = JSON.parse(fs.readFileSync(file, "utf8")) as { address?: string; links?: Record<string, string> } | null;
  // Another instance holds none of it.
  return raw?.address === address && raw.links && typeof raw.links === "object" ? { ...raw.links } : {};
}

/**
 * Sends the instance what is searchable now. A piece whose text changed is
 * saved again under its link (the instance replaces it); a piece that went
 * away, was held or withdrawn is forgotten. <home>/meaning-sent.json keeps
 * each link with a hash of what was sent, never the text.
 */
export async function syncMeaning(db: DatabaseSync, home: string, client: MeaningClient): Promise<SyncReport> {
  await client.check();
  const sent = readSent(home, client.address);
  const pieces = searchablePieces(db);
  const report: SyncReport = { saved: 0, replaced: 0, forgotten: 0, failed: 0 };
  const changed = pieces.map((piece) => ({ ...piece, hash: hashOf(piece.text) })).filter((piece) => sent[piece.link] !== piece.hash);
  const live = new Set(pieces.map((piece) => piece.link));
  try {
    for (let start = 0; start < changed.length; start += BATCH) {
      const batch = changed.slice(start, start + BATCH);
      const answer = await client.save(batch.map(({ link, text }) => ({ link, text })));
      report.saved += answer.saved ?? 0;
      report.replaced += answer.replaced ?? 0;
      report.failed += answer.failed ?? 0;
      const failed = new Set((answer.errors ?? []).map((error) => error.index));
      batch.forEach((piece, index) => {
        if (!failed.has(index)) sent[piece.link] = piece.hash;
      });
    }
    for (const link of Object.keys(sent)) {
      if (live.has(link)) continue;
      if (await client.forget(link)) report.forgotten += 1;
      delete sent[link];
    }
  } finally {
    writeFile(path.join(home, SENT_FILE), { address: client.address, links: sent });
  }
  return report;
}

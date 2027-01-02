import type { OwnInput, OwnLine } from "./api/own.ts";
import type { Hold } from "./api/papers.ts";

// Talking to the local server. The key lives for this tab only (sessionStorage).

const KEY = "sosia-key";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly body?: unknown,
  ) {
    super(message);
  }
}

/** True when opened from another device (e.g. a tailnet HTTPS address), not this computer. */
export function isRemoteOrigin(): boolean {
  if (typeof location === "undefined") return false;
  const host = location.hostname.toLowerCase();
  return host !== "127.0.0.1" && host !== "localhost" && !host.endsWith(".localhost") && host !== "[::1]";
}

const storage = (): Storage => (isRemoteOrigin() ? localStorage : sessionStorage);

export const getKey = (): string | null => storage().getItem(KEY);
export const dropKey = (): void => storage().removeItem(KEY);
export const storeSessionKey = (key: string): void => storage().setItem(KEY, key);

/** Told when the server says the owner took the update back (rt-44): the whole window is one page then. */
let goneBack: (() => void) | null = null;
export function onGoneBack(tell: () => void): () => void {
  goneBack = tell;
  return () => {
    if (goneBack === tell) goneBack = null;
  };
}

async function answer<T>(res: Response): Promise<T> {
  const body = (await res.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null;
  if (body?.error?.code === "gone_back") goneBack?.();
  if (!res.ok) throw new ApiError(res.status, body?.error?.code ?? "internal", body?.error?.message ?? "Something went wrong in Sosia.", body);
  return body as T;
}

/** Trades a code (from the address or typed) for the key, and keeps it. */
export async function start(code: string): Promise<void> {
  const res = await fetch("/api/start", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }) });
  const { key } = await answer<{ key?: string }>(res);
  if (!key) throw new ApiError(403, "forbidden", "That code is not right.");
  storeSessionKey(key);
}

/** Pairs another device with a short code shown on the owner's computer. */
export async function pairDevice(code: string, name?: string): Promise<void> {
  const res = await fetch("/api/devices/pair", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code, ...(name?.trim() ? { name: name.trim() } : {}) }),
  });
  const { key } = await answer<{ key?: string }>(res);
  if (!key) throw new ApiError(403, "forbidden", "That pairing code is not right.");
  storeSessionKey(key);
}

/** A read. A key the server no longer takes is dropped, and the error says session_ended. */
export async function get<T>(route: string, params: Record<string, string | number | undefined> = {}): Promise<T> {
  const query = new URLSearchParams(Object.entries(params).flatMap(([k, v]) => (v === undefined ? [] : [[k, String(v)]])));
  const url = query.size ? `${route}?${query}` : route;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${getKey() ?? ""}` } });
  if (res.status === 401) {
    dropKey();
    throw new ApiError(401, "session_ended", "This window was closed from another place.");
  }
  return answer<T>(res);
}

/** A change: PUT, POST or DELETE, with a JSON body or none. Like get, a key the server no longer takes is dropped. */
export async function send<T>(method: "PUT" | "POST" | "DELETE", route: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(route, {
    method,
    ...(signal ? { signal } : {}),
    headers: { Authorization: `Bearer ${getKey() ?? ""}`, "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (res.status === 401) {
    dropKey();
    throw new ApiError(401, "session_ended", "This window was closed from another place.");
  }
  return answer<T>(res);
}

/** POST /api/backup: the backup's bytes, and the name the server gave it. */
export async function backUp(): Promise<{ blob: Blob; name: string }> {
  const res = await fetch("/api/backup", { method: "POST", headers: { Authorization: `Bearer ${getKey() ?? ""}` } });
  if (res.status === 401) {
    dropKey();
    throw new ApiError(401, "session_ended", "This window was closed from another place.");
  }
  if (!res.ok) return answer(res);
  const name = /filename="([\w.-]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? "sosia-backup.sosia";
  return { blob: await res.blob(), name };
}

export interface Restored {
  files: number;
  /** The name of the folder the twin that was here was moved to, whole; null when there was none. */
  aside: string | null;
  /** The backup holds no model key: true when this computer has none for the model it names. */
  keyNeeded: boolean;
  /** A new owner token was made, since a backup holds none: the old one no longer works. */
  newOwnerToken?: boolean;
}

/** POST /api/restore: the backup file as it is. */
export async function restore(file: Blob, replace: boolean): Promise<Restored> {
  const res = await fetch(replace ? "/api/restore?replace=1" : "/api/restore", { method: "POST", headers: { Authorization: `Bearer ${getKey() ?? ""}`, "Content-Type": "application/octet-stream" }, body: file });
  if (res.status === 401) {
    dropKey();
    throw new ApiError(401, "session_ended", "This window was closed from another place.");
  }
  return answer<Restored>(res);
}

/** What holds the twin's folder right now (ap-10), from /api/status. */
export type BusyWhat = "import" | "restore" | "upgrade" | "switch" | "backup";
export interface Busy {
  what: BusyWhat;
  since: string;
}

/** The code the start page put in the address, taken out of it at once. */
export function takeCodeFromAddress(): string | null {
  const hash = location.hash.slice(1);
  if (!hash || hash.startsWith("/")) return null;
  history.replaceState(null, "", location.pathname + location.search);
  return decodeURIComponent(hash);
}

export interface Status {
  skills: number;
  skillsWithLevel: number;
  /** Skills whose level is on file and not shown, because only a held paper says it. */
  levelsNotShown?: number;
  facts: number;
  factsConfirmed: number;
  /** Suggestions and import proposals that wait for the owner's yes: Waiting lists them besides the facts. */
  suggestionsWaiting: number;
  /** Current facts the owner denied: answered with a no, so they wait for no yes. */
  factsDenied: number;
  evidence: number;
  ownPassages: number;
  heldEvidence: number;
  held: Record<string, number>;
  /** Facts that show nowhere because of what is held: a number, never a name. */
  hiddenFacts?: number;
  mode: "own" | "mirror";
  importedAt: string | null;
  twinId?: string;
}

export interface Freshness {
  /** 0..1; null when no date says when it was last used: unknown, never forgotten. */
  score: number | null;
  rusty: boolean | null;
  basis: "last_practiced_at" | "valid_to" | null;
  daysSince: number | null;
}

export type Answer = "proven" | "not proven yet" | "disputed" | "denied by the owner" | "withdrawn";

export type PieceState = "held" | "denied" | "yes" | "gigradar" | "taken_in" | "waits";

export interface LinkedCertificate { link: string; name: string; issuer: string | null; validFrom: string | null; validTo: string | null; datesHeld?: boolean }
export interface FactRow {
  certificates?: LinkedCertificate[];
  /** Present only for a certificate; missing metadata remains unknown. */
  certificate?: { issuer: string | null; credentialId: string | null };
  /** Only on a certificate (rt-104): the version in its name, its giver, and its own paper at its line. */
  version?: string | null;
  issuer?: string | null;
  paper?: Place | null;
  /** Why one of those is null: nothing on file, or held. */
  certificateSeen?: Record<"version" | "issuer" | "number" | "paper", "there" | "waiting" | "not_shown" | "none">;
  /** Its sources say two versions: which, and a waiting suggestion whose card asks it. */
  whichVersion?: { versions: string[]; card: number | null };
  link: string;
  kind: string;
  name: string;
  summary: string | null;
  level: string | null;
  /** There is a level, and only a held paper says it. */
  levelNotShown?: true;
  /** A level from another fact the owner said is this one. Their yes did not name it. */
  levelNotConfirmed?: string;
  confirmation: string;
  confirmed: boolean;
  /** Imported confirmation awaiting the owner’s yes in Sosia. */
  saidByGigradar?: boolean;
  withdrawn: boolean;
  validFrom: string | null;
  validTo: string | null;
  /** "ongoing" only when the source says so; "unknown": no end is on file. */
  end: "known" | "ongoing" | "unknown";
  /** A date here was read from the source's own words, not stored. */
  datesRead: boolean;
  /** The employers it was at or belongs to. */
  employers: string[];
  /** The state of each employer link, beside `employers`. */
  employerStates?: PieceState[];
  /** Roles and projects: their employers by id. Absent on a server before this field. */
  employerRefs?: Array<{ link: string; name: string }>;
  lastPracticedAt: string | null;
  proof: 0 | 1 | 2 | 3;
  proofMeans: string;
  answer: Answer;
  fresh: Freshness;
  evidence: number;
  held: number;
  life?: "work" | "outside" | "both" | null;
  lifeWords?: string;
  years?: number | null;
  practiceWords?: string | null;
  /** Distinct sources (rt-62). */
  sources?: number;
  /** Piece state from src/state.ts (rt-51). */
  state?: PieceState;
  /** Whether an automatic acceptance rests on this fact. */
  takenIn?: boolean;
  /** Start date on file, or earliest tied work year for a technology. */
  from?: string | null;
  /** End date on file, "going" when ongoing, or latest tied work year for a technology. */
  to?: string | null;
  /** Merged year spans of tied work for a technology. */
  useSpans?: Array<{ from: string | null; to: string | null }>;
  /** Some of that work has a date on file that is not shown. */
  useDatesHeld?: { from: boolean; to: boolean };
  /** How many different things wait for the owner's yes around this row. Absent where nothing does. */
  waiting?: Record<"technology" | "client" | "used", number>;
  /** Of an employer with roles on file: how many, the latest one's name, and the least sure state of it and all of them. */
  roles?: { count: number; latest: string; state: PieceState; takenIn: boolean };
  /** Number of distinct visible projects under this role or employer. */
  projects?: number;
  /** Number of distinct visible clients under this role, employer or its projects. */
  clients?: number;
  /** Number of distinct visible technologies under this role, employer or project. */
  technologies?: number;
  /** Visible employer and client names for a project. */
  forWhom?: string[];
  /** Visible jobs where a technology was used (up to 3 names, plus how many more). */
  where?: { names: string[]; more: number };
  /** Visible technologies under a job or project (up to 3 names, most used first then by name, plus how many more). */
  technologyList?: { names: string[]; more: number; kinds?: Array<string | null> };
  /** Shown, held, or nothing on file, for each thing the row can speak of (src/presence.ts). */
  presence?: Record<"sources" | "employer" | "project" | "client" | "technology" | "used" | "under" | "start" | "end", "there" | "waiting" | "not_shown" | "none">;
}

/** One source at one time: one recording, or one document. A null date is undated, never guessed. */
export interface Moment {
  source: string;
  sourceName?: string | null;
  link: string;
  date: string | null;
  mentions: number;
  found: "on the fact" | "by name";
}

/** What came up, and when. Moments come dated first, then undated. */
export interface Theme {
  link: string;
  kind: "skill" | "role" | "subject" | "project";
  factKind: string;
  name: string;
  moments: Moment[];
  sources: number;
  first: string | null;
  last: string | null;
  peak: { year: string; moments: number } | null;
  undated: number;
  level: string | null;
  proof: 0 | 1 | 2 | 3;
  lastUsed: string | null;
  confirmed: boolean;
  answer: Answer;
  strong: boolean;
}

export interface Page<T> {
  items: T[];
  next: string | null;
}

/** One of two facts of one name. */
export interface SameSide {
  id: number;
  link: string;
  name: string;
  employer: string | null;
  from: string | null;
  to: string | null;
  sources: number;
}
/** Two facts of one name that the owner is asked about (src/same-name.ts). `denied`: the first has the owner's no. */
export interface SameName {
  kind: string;
  own: SameSide;
  other: SameSide;
  /** The owner said no to the name: "one" is then a second no, to the other one. */
  denied: boolean;
  /** They said no to the name and yes to the other one: the two cannot become one. */
  onlyTwo?: boolean;
  /** What the kept one gets from the other, since it has none. */
  takes?: Told[];
  /** What the other one says differently. It is not taken. */
  differs?: Told[];
}
/** One value: `what` is the name of a column, an attribute or a side of it. */
export interface Told {
  what: string;
  value: string;
  /** What the kept one says. */
  yours?: string;
}

export interface Hit {
  link: string;
  kind: "fact" | "evidence" | "recording";
  title: string;
  text: string;
  date: string | null;
  standing: string;
}

export interface Found {
  hits: Hit[];
  meaning: { on: boolean; reason: string | null };
}

export interface EvidenceRow {
  link: string;
  fact: string;
  from: string;
  date: string;
  held: string | null;
  source: string | null;
  /** What the owner calls that source; null where it has no name. */
  sourceName?: string | null;
  says: string | null;
  stance: string;
  ownerConfirmed: boolean;
}

export type RecordingRow =
  | { link: string; source: string; date: string; held: string; /** Facts that show nowhere while it is held. */ hiddenFacts?: number }
  | { link: string; source: string; date: string; held: null; title: string; url: string | null; turns: number; ownTurns: number };

export interface RecordingTurn {
  link: string;
  at: string | null;
  speaker: string | null;
  owner: boolean;
  text: string;
}

/** A whole recording. A held one gives no title or words until it is asked for with show. */
export type Recording = RecordingChoice & (
  | { link: string; source: string; date: string; held: string; turns: null }
  | { link: string; source: string; date: string; held: string | null; title: string; url: string | null; turns: RecordingTurn[]; text?: string; localMedia?: boolean; speakers?: Array<{ name: string; owner: boolean; said?: boolean }> }
);
/** What the owner can decide about it, and what hangs on that. A copy of another program's twin decides nothing here. */
export interface RecordingChoice {
  hiddenFacts?: number;
  canChange?: boolean;
  released?: boolean;
  heldByOwner?: boolean;
  /** Whether the twin searches recordings from this program at all. */
  searched?: boolean;
}

export type Level = "entry" | "intermediate" | "advanced" | "expert";
/** What a yes writes (record.ts ChangeSchema). */
export type Change =
  | { do: "fact"; kind: string; name: string; employer?: string | null; summary?: string; from?: string; to?: string; issuer?: string; credentialId?: string; skills?: string[] }
  | { do: "level"; kind: string; name: string; level: Level }
  | { do: "test"; kind: string; name: string; level: Level; test: string }
  | { do: "evidence"; kind: string; name: string; stance: "affirms" | "denies" }
  /** The owner's own words from an interview, for one side of a thing. */
  | { do: "facet"; kind: string; name: string; facet: string; value: string };

/** Something that says the opposite of a suggestion: evidence on file, or another waiting suggestion. */
export interface AgainstRow {
  link: string;
  suggestion: number | null;
  source: string | null;
  /** That source as the owner reads it: a document's name and line. */
  sourceName: string | null;
  says: string | null;
  held: string | null;
  stance: "affirms" | "denies";
}

export interface WaitingRow {
  matches?: Array<{link:string;name:string;employer:string|null;from:string|null;to:string|null;summary?:string|null;confirmed?:boolean;notShown?:true}>;
  /** `notShown`: a paper of it is held, so a detail that is null is not shown, which is not the same as not on file. */
  existing?: { confirmed?: boolean; name: string; employer?: string | null; summary: string | null; from: string | null; to: string | null; notShown?: true };
  sources?: Array<{ change?: Change; source: string; passage: string | null; place: string | null; held: string | null; sourceName: string | null }>;
  id: number;
  /** "suggestion": the owner says yes or no here. "proposal": it came with an import and only waits. */
  type: "suggestion" | "proposal";
  link: string;
  kind: string;
  label: string | null;
  date: string;
  from: string | null;
  /** Where it came from as the owner reads it: a document's name and line ("notes.txt, line 1"). */
  fromName: string | null;
  held: string | null;
  passage: string | null;
  place: string | null;
  change: Change | null;
  against: AgainstRow[];
}

/** GET /api/review (story so-05): one short talk over what waits. */
export interface ReviewTalk {
  asks: "level" | "yes";
  question: string;
  items: Array<{ kind: string; name: string; ids: number[]; suggested: Level[]; passages: Array<{ source: string; passage: string }> }>;
  skip: number;
  talks: number;
  left: number;
}

/** POST /api/review {answer}: what the answer would store, and what stays waiting. Nothing is written yet. */
export interface ReviewReadBack {
  answer: string;
  store: Array<{ kind: string; name: string; ids: number[]; level?: Level; told?: Level; answer?: "yes" | "no" }>;
  unclear: Array<{ kind: string; name: string; ids: number[]; reason: string }>;
  said: string;
  token: string;
}

/** POST /api/suggestions/accept */
export interface Accepted {
  id: number;
  state: "yes";
  fact: string;
  refused: number[];
}

/** Where a piece of evidence came from: a recording it repeats, an episode, or its own kind. */
export type Origin = { from: "recording"; link: string } | { from: "episode"; source: string } | { from: string; link?: undefined; source?: undefined };

export interface Opened {
  context?: string[];
  link: string;
  withdrawn?: boolean;
  /** A fact's answer, the same as prove()'s. */
  answer?: Answer;
  held?: string | null;
  fact?: {
    /** A paper of it is held: what is missing is not shown, which is not the same as not on file. */
    notShown?: true;
    certificate?: { issuer: string | null; credentialId: string | null };
    node: { id: number; kind: string; name: string; summary: string | null; validFrom?: string | null; validTo?: string | null; attributes?: Record<string, unknown> };
    certificates?: LinkedCertificate[];
    evidence: Array<{ context?: string[]; id: number; sourceKind: string; source: string; passage: string; stance?: "affirms" | "denies" | "transferable" | "unclear" | null; createdAt: string }>;
  };
  evidence?: { source: string; source_kind: string; passage: string } | null;
  /** What the owner calls the source of that piece of evidence. */
  sourceName?: string | null;
  origin?: Origin | null;
  title?: string;
  date?: string;
  url?: string | null;
  turns?: Array<{ at: string | null; speaker: string | null; owner: boolean; here: boolean; text: string }>;
  /** A document (ap-09): its name, and the lines around the one asked for. */
  name?: string;
  note?: string | null;
  lineCount?: number;
  lines?: Array<{ link: string; line: number; slide?: number; here: boolean; text: string }>;
}

/** What forgetting a source takes with it (so-16), shown before anything goes. */
export interface WhatGoes {
  link: string;
  kind: "document" | "recording" | "writing";
  name: string;
  /** In a mirror: forgetting hides it here, and it is still in that program. */
  stillIn: "GigRadar" | null;
  evidence: number;
  facts: { gone: string[]; weaker: string[] };
  suggestions: number;
  files: number;
  chats: number;
  writing: number;
  snapshots: number;
  backups: number;
  outOfReach: string;
  /** Public copies elsewhere that hold it and must be replaced. */
  publicCopies?: Array<{ file: string }>;
  /** Copies in the folder that are damaged and were left: they may hold words of it. */
  copiesLeft?: string[];
  /** That the owner's private marks outlive it, as a sentence. */
  marksStay?: string;
}

export type Provider = "ollama" | "anthropic" | "openai" | "google" | "address" | "heimdall" | "claude";

/** Heimdall on this computer (ap-25). Offered only when it has an OpenAI-format chat address. */
export interface HeimdallHere {
  running: boolean;
  offered: boolean;
  available: boolean;
  tokenRequired: boolean;
  address: string | null;
}

/** The chosen model as the server shows it: never the key. */
export interface ModelView {
  provider: Provider;
  model: string;
  address: string | null;
  hasKey: boolean;
  /** The key's name in Portunus, when it comes from there. */
  keyFrom?: string | null;
  online: boolean;
  to: string;
  sends: string | null;
}

export interface ModelAnswer {
  model: ModelView | null;
  /** heimdall is missing from an older Sosia server: then it is not offered. */
  here: { ollama: { running: boolean; address: string; models: string[] }; claude: { installed: boolean; signedIn: boolean }; heimdall?: HeimdallHere; portunus?: boolean };
  problem?: string;
}

export type TryAnswer = { ok: true; model: string } | { ok: false; error: { code: string; message: string } };

/** One time a theme came up: a recording turn or a piece of evidence. */
export interface Moment {
  source: string;
  link: string;
  /** null: undated, never guessed. */
  date: string | null;
  mentions: number;
  /** "by name" is a mention, never proof. */
  found: "on the fact" | "by name";
}

/** A skill, role, subject or project, with how often and where it came up (connections.ts). */
export interface Theme {
  link: string;
  kind: "skill" | "role" | "subject" | "project";
  factKind: string;
  name: string;
  moments: Moment[];
  sources: number;
  first: string | null;
  last: string | null;
  peak: { year: string; moments: number } | null;
  undated: number;
  level: string | null;
  proof: 0 | 1 | 2 | 3;
  lastUsed: string | null;
  /** On file, and only a held paper says it. */
  levelNotShown?: true;
  lastUsedNotShown?: true;
  confirmed: boolean;
  answer: "proven" | "not proven yet" | "disputed" | "denied by the owner" | "withdrawn";
  strong: boolean;
}

/** Why two themes are joined. Every reason has a link that opens. */
export type Reason =
  | { why: "same passage"; source: string; sourceName?: string | null; link: string; date: string | null }
  | { why: "within 10 turns"; source: string; sourceName?: string | null; link: string; date: string | null; turns: number }
  | { why: "same document"; source: string; sourceName?: string | null; link: string; other: string; date: null }
  | { why: "edge"; relation: string; rationale: string | null; confirmation: string; state?: PieceState; link: string }
  | { why: "close in meaning"; link: string; marked: "by meaning, not by words" };

export interface Connection {
  a: { link: string; name: string; kind: Theme["kind"] };
  b: { link: string; name: string; kind: Theme["kind"] };
  reasons: Reason[];
}

/** A passage the model was sent: one piece of the twin with its own link. */
export interface Passage {
  link: string;
  text: string;
  date: string | null;
  who: "owner" | "other" | "document";
}

/** One sentence of an answer, checked by Sosia: good only when every link it has was sent in this chat. */
export interface Claim {
  text: string;
  links: string[];
  good: boolean;
  why?: string;
}

/** One line of POST /api/chat (src/model/chat.ts). */
export type ChatEvent =
  | { kind: "text"; text: string }
  | { kind: "looked"; tool: "find" | "open" | "prove" | "status"; passages: Passage[] }
  | { kind: "claims"; claims: Claim[] }
  /** Which model answered, by name: Heimdall picks one of the owner's plans (ap-25). Never a key. */
  | { kind: "model"; model: string }
  | { kind: "done" }
  | { kind: "stopped" }
  | { kind: "error"; code: string; message: string };

/** Reads an answer that comes as one JSON value per line, until it ends. */
async function eachLine<T>(body: NonNullable<Response["body"]>, onLine: (line: T) => void): Promise<void> {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  let rest = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (value) rest += value;
    const lines = rest.split("\n");
    rest = done ? "" : (lines.pop() ?? "");
    for (const line of lines) if (line.trim()) onLine(JSON.parse(line) as T);
    if (done) return;
  }
}

/** POST /api/own (rt-87): a line per check as it passes, and one at the end. */
export async function makeOwn(input: OwnInput, onLine: (line: OwnLine) => void): Promise<void> {
  const res = await fetch("/api/own", { method: "POST", headers: { Authorization: `Bearer ${getKey() ?? ""}`, "Content-Type": "application/json" }, body: JSON.stringify(input) });
  if (res.status === 401) {
    dropKey();
    throw new ApiError(401, "session_ended", "This window was closed from another place.");
  }
  if (!res.ok || !res.body) return answer<never>(res);
  await eachLine<OwnLine>(res.body, onLine);
}

/**
 * Asks in one chat: the owner's turn goes up, the answer comes back one
 * ChatEvent per line. Returns the chat's id, for the next question.
 */
/** Asks in a chat. `onId` hears the chat's id as soon as the answer starts, so a stopped answer keeps its chat. */
export async function talk(body: { id?: string; text: string; pasted?: boolean; side?: number; draft?: boolean }, signal: AbortSignal, onEvent: (event: ChatEvent) => void, onId: (id: string) => void = () => {}): Promise<string | null> {
  const res = await fetch("/api/chat", {
    method: "POST",
    headers: { Authorization: `Bearer ${getKey() ?? ""}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (res.status === 401) {
    dropKey();
    throw new ApiError(401, "session_ended", "This window was closed from another place.");
  }
  if (!res.ok || !res.body) return answer<never>(res);
  const id = res.headers.get("Sosia-Chat-Id");
  if (id) onId(id);
  await eachLine<ChatEvent>(res.body, onEvent);
  return id;
}

/** A kept chat in the list (ap-18). */
export interface ChatSummary {
  id: string;
  title: string;
  startedAt: string;
  updatedAt: string;
  turns: number;
  /** The side the chat is in (so-17), or null for all of the owner's life. */
  side: number | null;
}

/** One turn of a kept chat. A model turn carries the links first sent in it, and its claims checked again. */
export interface KeptTurn {
  by: "owner" | "model";
  text: string;
  pasted?: boolean;
  at: string;
  sent?: string[];
  claims?: Claim[];
  /** A model turn: the model that answered, when it said so. */
  answeredBy?: string;
  /** A model turn: where it was sent, as it was then. Absent in a chat kept by an older Sosia. */
  sentTo?: SentTo;
}

/** Where a model turn was sent: a company, a host, or "this computer", and the model chosen. */
export type SentTo = Pick<ModelView, "to" | "online" | "model">;

export interface KeptChat {
  id: string;
  title: string;
  startedAt: string;
  updatedAt: string;
  side: number | null;
  turns: KeptTurn[];
}

/** A side of the owner's life: a name and its own tone rules (src/choices.ts). */
export interface Side {
  id: number;
  name: string;
  tone: string;
  /** What the owner said the side is about; null or left out while not said. */
  asks?: "work" | "outside" | null;
}

/** GET /api/sides (src/sides.ts): the sides, whole sources, pieces waiting for a side, and choices to look at again. */
/** Who may see a piece, for anybody but the owner (so-03). */
export type Seen = "private" | "described" | "public";

export interface SeenAnswer {
  link: string;
  seen: Seen;
  from: "piece" | "source" | "first read" | "skill";
  again: boolean;
  skill: boolean;
  client?: { named: boolean };
}

export interface SeenView {
  sources: Array<{ source: string; label: string; seen: Seen; from: "you" | "first read"; count: number }>;
  pieces: Array<{ link: string; title: string; seen: Seen }>;
  again: Array<{ link: string; title: string; seen: Seen }>;
  clients: Array<{ link: string; name: string; named: boolean }>;
}

/** What a neighbour may ask for (src/neighbours.ts). */
export type NeighbourRead = "find" | "open" | "prove" | "status" | "words" | "suggest" | "draft" | "skills";

/** A program that may ask the twin through sosia mcp --as (ap-07). The token is never in here. */
export interface Neighbour {
  paired?: boolean;
  id: number;
  name: string;
  reads: NeighbourRead[];
  on: boolean;
  /** The one side it answers from, in that side's tone (so-13), or null for everything others may see. */
  side: number | null;
  madeAt: string;
  lastAskedAt: string | null;
  lastAnswer: string | null;
}

/** GET /api/neighbours: whether a caller must give a name, and every neighbour. */
export interface NeighboursView {
  names: boolean;
  neighbours: Neighbour[];
}

export interface SidesView {
  sides: Side[];
  sources: Array<{ source: string; label: string; side: number | null; count: number }>;
  waiting: number;
  waitingPieces: Array<{ link: string; title: string; text: string; source: string }>;
  pieces: Array<{ link: string; title: string; side: number; from: "piece" | "source"; crosses: number[] }>;
  /** Marked skills and projects let into a side their mark keeps them out of. */
  letIn?: Array<{ link: string; title: string; life: "work" | "outside" | "both"; crosses: number[] }>;
  again: Array<{ link: string; title: string; side: number; what: "side" | "crossing" }>;
}

/** One piece as the owner chooses its side (src/sides.ts): where it is now, why, and who else may see it. */
export interface PieceSide {
  link: string;
  title: string;
  text: string;
  side: number | null;
  from: "piece" | "source" | null;
  sourceSide: number | null;
  again: boolean;
  skill: boolean;
  crosses: number[];
  life?: "work" | "outside" | "both" | null;
  /** The sides its mark keeps it out of, unless the owner lets it in. */
  keptOutOf?: number[];
}

/** GET /api/sides/sources/:source: a page of one source's pieces. */
export interface SourcePieces {
  source: string;
  label: string;
  side: number | null;
  count: number;
  from: number;
  pieces: PieceSide[];
}

/** One thing about a draft that does not fit its side (src/draft/tone.ts). */
export interface Remark {
  kind: "word" | "length" | "sentence" | "reading";
  sentence: string | null;
  why: string;
}

/** The tone check: at most three remarks, one per sentence, worst first; `more` says how many were left out. */
export interface ToneResult {
  passed: boolean;
  meantIt: boolean;
  remarks: Remark[];
  more: number;
  reading: "done" | "no_model" | "off" | "failed" | "no_rules";
  readingMessage?: string;
}

/** One sentence of a draft as Sosia checked its links (src/draft/claims.ts). */
export interface DraftClaim extends Claim {
  needs: Array<"number" | "name" | "claim">;
  numbers?: string[];
}

/** POST /api/drafts/check: the draft comes back as it went, never changed. */
export interface DraftCheck {
  draft: string;
  claims: DraftClaim[];
  tone: ToneResult;
}

/** Checks a draft for its side: links always, tone unless the owner means it. Nothing is sent anywhere else. */
export function checkDraft(body: { text: string; side?: number; meanIt?: boolean }): Promise<DraftCheck> {
  return send<DraftCheck>("POST", "/api/drafts/check", body);
}

/** What the owner added lately (ap-09), from GET /api/added. */
export interface AddedDocument {
  kind: "document";
  link: string;
  id: number;
  /** Null while it is held: its name can be the private part. */
  name: string | null;
  url?: string | null;
  addedAt: string;
  note: "no text" | "pictures only" | null;
  lineCount: number;
  held?: string | null;
  hold?: Hold;
  hiddenFacts?: number;
  suggestions: { waiting: number; kept: number };
  onTheMap: string[];
}
export interface AddedRecording {
  kind: "recording";
  link: string;
  id: number;
  /** Null while it is held: its title can be the private part. */
  name: string | null;
  addedAt: string;
  held: string | null;
  speakers: Array<{ name: string; owner: boolean; atSeconds?: number }>;
  released: boolean;
  heldByOwner: boolean;
  hiddenFacts?: number;
  onTheMap: string[];
}
export type AddedItem = AddedDocument | AddedRecording;

export type AddedPage = {
  as: "document";
  link: string;
  id: number;
  name: string;
  url: string;
  fetchedAt: string;
  added: boolean;
  lines: number;
  pages: null;
  note: null;
  text: string;
};

/** What adding one file or one paste gave back. */
export type Added =
  | { as: "document"; link: string; id: number; name: string; added: boolean; lines: number; pages: number | null; note: string | null }
  | { as: "recording"; link: string; id: number; name: string; added: boolean; turns: number; held: string | null; searchable: number }
  /** A LinkedIn export (ap-22): its roles, skills, education and publications, suggested; what an earlier export suggested is `seen`. */
  | { as: "linkedin"; link: string; id: number; name: string; added: boolean; lines: number; suggested: number; seen: number };

export type AddAs = "document" | "transcript";

/** POST /api/documents: one file as it is. Each file is sent on its own, so one that fails leaves the others. */
export async function addFile(file: Blob, name: string, as?: AddAs): Promise<Added> {
  const query = new URLSearchParams({ name, ...(as ? { as } : {}) });
  const res = await fetch(`/api/documents?${query}`, { method: "POST", headers: { Authorization: `Bearer ${getKey() ?? ""}`, "Content-Type": "application/octet-stream" }, body: file });
  if (res.status === 401) {
    dropKey();
    throw new ApiError(401, "session_ended", "This window was closed from another place.");
  }
  return answer<Added>(res);
}

/** What the owner's model made of a document (POST /api/documents/<id>/read, ap-21). Every suggestion waits for the owner's yes. */
export type ReadByModel =
  | { ok: true; document: number; suggestions: Array<{ source: string; passage: string; place: string }>; ties: number; dropped: number; repeats: number; unreadable: number; asked: number }
  | { ok: false; error: { code: string; message: string } };

/** An opened document (GET /api/documents/<id> or GET /api/open with a sosia:document link). */
export interface OpenedDocument {
  link: string;
  name: string | null;
  date: string;
  held?: string | null;
  note: string | null;
  lineCount: number;
  lines: Array<{ link: string; line: number; slide?: number; here: boolean; text: string }>;
}

/** The folders Sosia reads new material from, and the folders it never opens (so-09). */
export type FolderKind = "any" | "recordings" | "archive" | "documents" | "mail";
export interface IntakeLists {
  folders: Array<{ path: string; as: FolderKind }>;
  refuse: string[];
}
/** What one "Read now" came to (POST /api/intake/sync). */
export interface SyncReport {
  added: Array<{ name: string; as: "recording" | "document" | "mail"; link: string | null; id: number | null; added: boolean; held: string | null; state: string | null; note?: "no text" | "pictures only" | null }>;
  unchanged: number;
  refused: number;
  links: number;
  notFromOwner: number;
  skipped: number;
  failed: Array<{ name: string; why: string }>;
  missing: number;
}

/** Notes from another program (story rt-20): opaque IDs, titles and dates only until ticked. */
export interface NoteListing {
  id: string;
  title: string;
  date: string;
}
export interface NotesFolderList {
  notes: NoteListing[];
}
export interface ReadNotesOutcome {
  program: string;
  read: Array<{ id: string; title: string; link: string; documentId: number; added: boolean; suggested: number; seen: number }>;
  skipped: Array<{ id: string; title: string; reason: string }>;
  suggested: number;
  seen: number;
}

/** GET /api/public (src/public-copy.ts): what a public copy would hold, what stays out, and the copies already made (ap-30). */
export interface PublicAbout {
  name: string;
  offers: string;
  reach: string;
}

export interface PublicPiece {
  link: string;
  kind: "evidence" | "recording" | "fact";
  title: string;
  words: string;
  date: string | null;
  from: string;
  where: string | null;
  skills: string[];
  people: string[];
}

export interface PublicSkill {
  name: string;
  link: string;
  kind: string;
  answer: "proven" | "not proven yet";
  level: string | null;
  proof: string;
  proofMeans: string;
  confirmed: boolean;
  pieces: string[];
}

export interface PublicCopyState {
  file: string;
  madeAt: string;
  state: "current" | "behind" | "replace";
  goes: number;
  new: number;
  missing: boolean;
}

/** One piece in a list of changes: enough to tell it from the others. */
export interface PublicItem {
  link: string;
  title: string | null;
  words: string | null;
  from: string | null;
}

export interface PublicPlan {
  print: string;
  about: PublicAbout;
  skills: PublicSkill[];
  pieces: PublicPiece[];
  out: { private: number; described: number; unmarked: number; changed: number; held: number; unnamedClient: number; unconfirmed: number; outsideWork?: number };
  /** Skills and facts that would go once the owner says yes to them. */
  waiting: PublicItem[];
  changes: {
    added: PublicItem[];
    removed: PublicItem[];
    changed: PublicItem[];
    skillsAdded: string[];
    skillsRemoved: string[];
    about: boolean;
  } | null;
  copies: PublicCopyState[];
}

/** Who a voice card version fits: work or friends (rt-06, rt-07). */
export type VoiceAudience = "work" | "friends";
export interface VoiceFits {
  first: VoiceAudience[];
  second: VoiceAudience[];
}

/** A card in the hand of How you sound (src/voice/cards.ts OpenCard). */
export interface VoiceCard {
  /** Owner marks per displayed version: empty means not said, never "not good". */
  fits?: VoiceFits;
  /** Missing or null on old decks means unknown. */
  audience?: VoiceAudience | null;
  card: number;
  to: string;
  about: string;
  plain: string;
  first: string;
  second: string;
  later: boolean;
  typing: string | null;
  /** In a round dealt the one way: the version this card asks about (0 the first, 1 the second). */
  half?: 0 | 1;
  /** In a round dealt the one way: whether the other version is still open, so it may be turned to. */
  otherOpen?: boolean;
}

/** How a round shows its cards (vt-06): a hand of two, both on one card, or one version yes or no. */
export type VoiceWay = "hand" | "both" | "one";
/** The owner's choice in Settings: a way, or mix (a different way each round). */
export type VoiceStyle = VoiceWay | "mix";

/** An answered card: the answer that counts now. */
export interface VoiceAnswered extends Omit<VoiceCard, "later" | "typing"> {
  answer: "first" | "second" | "neither" | "fixed";
  words: string | null;
  round: number;
  at: string;
  changed: number;
  test?: boolean;
}

export interface VoiceSummary {
  picks: number;
  fixes: number;
  neither: number;
  later: number;
  test: { picks: number };
  /** One true thing counted from this round's answers, or null when nothing true can be said. */
  lesson: { says: string; twin: string } | null;
}

/** A round of five as the window sees it. */
export interface VoiceRound {
  round: number;
  way: VoiceWay;
  ended: boolean;
  hand: VoiceCard[];
  answered: VoiceAnswered[];
  undo: boolean;
  waiting: number;
  summary?: VoiceSummary;
}

/** The hardly-shown types (story rt-101). */
export type { FrequentWord, HardlyShown, HiddenSkill, PublicSourceRef } from "./api/hardly-shown.ts";

/** The owner's website (ap-31): its address, never the token, and what waits there. */
export type SiteView = { address: string; token: true } | null;
export type SiteQuestion = { id: string; chat: string | null; question: string; at: string };
export type SiteMessage = { id: string; chat: string | null; name: string | null; reach: string; text: string; at: string };
export type SiteWaiting = { questions: SiteQuestion[]; messages: SiteMessage[] };

export interface IntakeStatus {
  running: boolean;
  file: string | null;
  at: number;
  report: SyncReport | null;
  error: string | null;
}

export interface SpeechSetupItem {
  id: "whisper" | "model" | "ffmpeg";
  name: string;
  url: string;
  source: string;
  sizeBytes: number;
  licence: string;
  sha256: string;
  installed: boolean;
}

export interface SpeechSetupStatus {
  ready: boolean;
  platform: string;
  arch: string;
  toolsDir: string;
  items: SpeechSetupItem[];
  totalBytes: number;
  manualSteps: string[];
  notTried: string | null;
  running: boolean;
  stage: string | null;
  error: string | null;
}

import type { Question } from "./api/card-questions.ts";
export type { Question, QuestionChoice, QuestionKind } from "./api/card-questions.ts";

/** Career cards (rt-25, rt-63, rt-18): employers, certificate givers, and "No employer named". */
export type CardOf = "employer" | "giver" | "none";
export type LineKind = "employer" | "role" | "project" | "outcome" | "client" | "certification" | "tie";
export interface DateCount { at: string; sources: number }
export interface Place { link: string; name: string | null; passage: string; against?: true }
/** A certificate on file that a waiting line could be. */
export interface CertificateChoice { id: number; link: string; name: string; issuer: string | null; credentialId: string | null; from: string | null; to: string | null; /** A paper of it is held: what is null is not shown. */ notShown?: true }
export interface CareerLine {
  key: string;
  kind: LineKind;
  name: string;
  ids: number[];
  fact: { id: number; link: string; name: string; confirmed: boolean; from: string | null; to: string | null } | null;
  sources: number;
  ticked: boolean;
  against: boolean;
  unplaced: boolean;
  from: DateCount[];
  to: DateCount[];
  places: Place[];
  under?: string;
  needs?: string[];
  which?: CertificateChoice[];
  question?: string;
  questions?: Question[];
}
export interface CareerCard {
  of: CardOf;
  employer: string;
  spellings: string[];
  seen: string[];
  sources: number;
  lines: CareerLine[];
}
export interface CareerCards { cards: CareerCard[]; more: boolean; oneSource?: number }
export interface CareerCardOne { card: CareerCard }
export interface LineAnswer { key: string; yes: boolean; from?: string | null | undefined; to?: string | null | undefined; target?: number | "new" | undefined }
export interface LineResult {
  key: string;
  state: "saved" | "changed" | "conflict";
  message?: string;
  fact?: number;
  takeBack?: number[];
}

import { backupLetsGo, readAutomaticBackup, runAutomaticBackup, setAutomaticBackupDestination } from "../automatic-backup.ts";
import { updateSchedule } from "./update-schedule.ts";
// The local server behind the window. Node's own http, on 127.0.0.1 with a
// port the system picks. Every request passes the guard (guard.ts) first. The
// twin is opened read-only per request and closed again, so an import that
// renames a new file over the old one is seen at the next request. Only the
// owner's yes, no and taking a yes back (/api/suggestions/*, ap-23, and a line
// of a career card at /api/career-cards, rt-25) write to the twin, and only
// through src/record.ts. The owner's sides (so-17) are written to
// choices.db beside it, which an import never touches. Chats are kept in
// chats.db (chats.ts, ap-18), each with the links it sent to the model and the
// side it is in; the owner's typed words go to writing.db. The cards about how
// the owner sounds (vt-01) write voice.db only (src/voice/); which voice wrote
// a version is not sent before its round has ended.
import { randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

import { z } from "zod";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { draftPairs, decideDraftPair } from "../neighbour-drafts.ts";
import { buildServer } from "../mcp.ts";
import { neighbourForToken, noteAsked } from "../neighbours.ts";
import { findKeys, letKeyGo, portunusCommand, PortunusError } from "../portunus.ts";

import { connections, themes } from "../connections.ts";
import { checkedDate, LIFE_MARKS } from "../graph/life.ts";
import { CAREER_NODE_KINDS } from "../graph/schema.ts";
import { BACKUPS_DIR, makeBackup, restoreBackup, unfinishedRestores } from "../backup.ts";
import { demoHome } from "../demo.ts";
import { DamagedCopyError, prepareSoundForget, forget, ForgetError, ForgottenError, whatGoes } from "../forget.ts";
import { clearHalfMade, dropDemo, FirstRunError, makeOwnTwin, markOpeningSeen, openingSeen, readyDemo } from "../first-run.ts";
import { getMeta, isBusy, twinDbPath } from "../home.ts";
import { BusyError, lockHolder, type LockWhat } from "../lock.ts";
import { knownProblem } from "../twin-problem.ts";
import { twinUpgradeHeld } from "../upgrade.ts";
import { UpgradeHeldError } from "../upgrade-held.ts";
import { installRelease, installedVersion, look as lookForRelease, packageKindOf, readUpdateKey, setUpdates, updatesOn, UpdateError, RELEASES, type Get, type Look, type Offer } from "./update.ts";
import { setTheme, themeOf, THEMES } from "../theme.ts";
import { answerCard as answerCareerCard, careerCardForSuggestion, careerCards, careerDate, countOneSourceFacts, MAX_SEEN } from "../career-cards.ts";
import { hiddenFacts } from "../hidden-facts.ts";
import { countWaiting, openSource, listEvidence, listFacts, listRecordings, listWaiting, readRecording, sourceNames, waitingLabel } from "../owner.ts";
import { listNotesFolder, NotesError, readTickedNotes } from "../material/notes.ts";
import { isPaperLookReady, startPaperLook } from "../paper-hold.ts";
import { accept, addFile, addText, addTranscript, ChangeSchema, EditedChangeSchema, DecisionError, holdRecording, MirrorError, nameSpeaker, refuse, releaseRecording, sayNoToFact, sayOfFact, sayYesToFact, settleAtStart, suggestFromLines, takeBack, unnameSpeaker } from "../record.ts";
import { listAdded } from "../added.ts";
import { addLinkedIn, isZipNotWord } from "../material/linkedin.ts";
import { addPage, type PageRequest, type PageLookup } from "../material/page.ts";
import { needsResume, resumeReading, shutdownReading } from "../material/reading.ts";
import { stopSound } from "../material/sound-worker.ts";
import { speechSetupStatus, startSpeechSetup, stopSpeechSetup } from "../material/speech-setup.ts";
import { FOLDER_KINDS, readIntake, saveIntake, startIntakeRead, intakeStatus, finishIntakeRead, stopIntakeRead } from "../intake.ts";
import { MAX_FILE_BYTES, ReadError } from "../material/read.ts";
import { readAnswers } from "../interview/read.ts";
import { JoinError } from "../join.ts";
import { answerSameName, sameNames, takeBackSameName } from "../same-name.ts";
import { answerQuestion, ANSWER_MAX_CHARS, catchUp, keepGoing, openGigradarInterview, openInterview, pauseInterview, questionsView, resumeInterview, skipChapter, skipQuestion, startInterview, takeBackAnswer, viewInterview, wrapUp } from "../interview/session.ts";
import { readDocument as modelReads } from "../material/suggest.ts";
import { meaningFor, search } from "../meaning.ts";
import { ANSWER_MAX, ChangedError, nextTalk, readBack, storeAnswer } from "../review.ts";
import { find, levelsNotShown, prove, readDocument, status } from "../twin.ts";
import { checkDraftClaims, lookInTwin, type LinkLook } from "../draft/claims.ts";
import { checkTone } from "../draft/tone.ts";
import { ask, type ChatEvent, type Conversation, type Engine } from "../model/chat.ts";
import { claudeClient, type ClaudeCommand } from "../model/claude-here.ts";
import { explain, heimdallMessage, ModelError, modelClient, tryModel, type ModelClient, type ModelErrorCode } from "../model/client.ts";
import { engineFor } from "../model/engine.ts";
import { ModelSettingError, readModel, saveModel, SettingInput, viewOf, type ModelSetting } from "../model/config.ts";
import { chosenRuns, lookHere } from "../model/on-this-computer.ts";
import { followHolds } from "../writing-holds.ts";
import { closeStoppedPasses } from "../auto-accept.ts";
import { addWriting, dropWriting, openWriting, SOSIA_CHAT } from "../writing.ts";
import { AUDIENCES, markFit, answerCard, ANSWERS, CardError, cardCounts, CHANGES, changeAnswer, earlierAnswers, fixCard, HALF_ANSWERS, HALF_CHANGES, keepTyping, MAX_WORDS, roundNow, setStyle, startRound, STYLES, styleOf, undoStep } from "../voice/cards.ts";
import { openVoice, voicePath, VoiceStoreError } from "../voice/store.ts";
import { deleteChat, goOn, listChats, loadConversation, openChats, readChat, saveChat } from "./chats.ts";
import { addSide, changeSide, ChoiceError, getSide, listSides, openChoices, removeSide, setSourceSide } from "../choices.ts";
import { chooseSide, isSource, letCross, pieceSideView, sideLimit, sidesView, sourcePieces, SOURCES } from "../sides.ts";
import { makeCopy, planCopy, PublicCopyError, setAbout } from "../public-copy.ts";
import { chooseSeen, chooseSourceSeen, nameClient, othersView, seenOf } from "../for-others.ts";
import { addNeighbour, changeNeighbour, NeighbourError, neighboursPath, neighboursView, openNeighbours, READS as NEIGHBOUR_READS, removeNeighbour, setNames, type NeighboursView } from "../neighbours.ts";
import { dropSiteLink, fetchWaiting, readSiteLink, removeWaiting, saveSiteLink, SiteFetchError, SiteLinkError, SiteLinkInput, viewOfLink } from "../site-link.ts";
import { appConnections } from "./connections.ts";
import { installId } from "./connection-store.ts";
import {
  addDevice,
  PairingManager,
  forgetOldTailnet,
  oldNodeLeft,
  readDevices,
  removeDevice,
  renameDevice,
  setDevicesEnabled,
  toPublicDevice,
  verifyDeviceKey,
} from "./devices.ts";
import { checkKey, checkPlace, type TailnetPlace } from "./guard.ts";
import { AppError, badRequest, decisionError, fail, json, notFound, openForRequest, readBody, readJson, SAFETY_HEADERS, send, withTwin, type ErrorCode } from "./http.ts";
import { mcpCommand, type installed } from "./installed.ts";
import { Session } from "./launch.ts";
import { addressFor, pickName, register, registryDir, tailnetView, unregister, type LocalNameEntry } from "./local-names.ts";
import { cardQuestionsRoute, openQuestionsRoute } from "./routes/card-questions.ts";
import { certificateRoute } from "./routes/certificate.ts";
import { hardlyShownRoute } from "./routes/hardly-shown.ts";
import { joinRoute } from "./routes/join.ts";
import { openedRoute } from "./routes/opened.ts";
import { pagesRoute } from "./routes/pages.ts";
import { papersRoute } from "./routes/papers.ts";
import { passesRoute } from "./routes/passes.ts";
import { readingRoute } from "./routes/reading.ts";
import { sayWhereRoute } from "./routes/say-where.ts";
import { spansRoute } from "./routes/spans.ts";
import { upgradeRoute } from "./routes/upgrade.ts";
import { ownRoute } from "./routes/own.ts";

export const ADDRESS = "127.0.0.1";
/** The built window (ap-16). Until it exists, a page of the server's own. */
export const WINDOW_FILES = fileURLToPath(new URL("../../web/dist/", import.meta.url));

export { SAFETY_HEADERS };
export type { ErrorCode };

const NOT_HERE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Sosia</title></head>
<body><h1>Sosia</h1><p>The server runs. The window comes with a later version.</p></body></html>
`;

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

/** The same for a read that waits, as search does for the meaning instance. */
async function withTwinAsync<T>(home: string, read: (db: DatabaseSync) => Promise<T>): Promise<{ value: T; importedAt: string | null }> {
  const db = openForRequest(home);
  try {
    return { value: await read(db), importedAt: getMeta(db, "imported_at") };
  } finally {
    db.close();
  }
}

const cursor = z.string().regex(/^\d+$/).optional();
const limit = z.coerce.number().int().min(1).max(200).optional();
/** A year, a month or a day, as connections.ts reads them. */
const until = z.string().regex(/^\d{4}(-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?)?$/).optional();
const fact = z.string().regex(/^(\d+|sosia:fact\/\d+)$/);
const flag = z.enum(["1", "0", "true", "false"]).transform((v) => v === "1" || v === "true").optional();
const NOT_A_PLACE = "That is not a place in this list. Open the list again from the top.";
const QUERIES = {
  added: z.object({ limit }),
  find: z.object({ q: z.string().trim().min(1).max(500), kind: z.enum(["fact", "evidence", "recording"]).optional(), limit: z.coerce.number().int().min(1).max(50).optional() }),
  open: z.object({ link: z.string().trim().min(1).max(500) }),
  prove: z.object({ skill: z.string().trim().min(1).max(200) }),
  // kind=role, or kind=client,domain for several; group=jobs for Jobs; order=name; only=not-yet,taken-in,one-source.
  facts: z.object({
    kind: z.string().max(300).transform((v) => v.split(",")).pipe(z.array(z.enum(CAREER_NODE_KINDS)).min(1)).optional(),
    group: z.enum(["jobs"]).optional(),
    order: z.enum(["name"]).optional(),
    only: z.string().max(100).transform((v) => v.split(",")).pipe(z.array(z.enum(["not-yet", "taken-in", "one-source"])).min(1)).optional(),
    waiting: flag,
    text: z.string().max(200).optional(),
    // A link to one fact: the first page goes on until its row.
    upTo: fact.transform((v) => Number(v.replace("sosia:fact/", ""))).optional(),
    // By id; with order=name, the last id and name together.
    after: z.string().regex(/^\d+(~[A-Za-z0-9_-]*)?$/).optional(),
    limit,
    // A cursor by name belongs to order=name, a cursor by id to the other order.
  }).refine((q) => q.after === undefined || q.after.includes("~") === (q.order === "name"), { path: ["after"] }),
  evidence: z.object({ fact: z.string().regex(/^sosia:fact\/\d+$/).optional(), after: cursor, limit }),
  recordings: z.object({ held: flag, after: cursor, limit }),
  // Suggestions page as s<id>, then the import's proposals by their id.
  waiting: z.object({ after: z.string().regex(/^s?\d+$/).optional(), limit }),
  recording: z.object({ show: flag }),
  themes: z.object({ until }),
  connections: z.object({ of: fact.transform((v) => (v.startsWith("sosia:") ? v : `sosia:fact/${v}`)).optional(), until }),
};

function parse<T extends z.ZodType>(schema: T, params: URLSearchParams): z.infer<T> {
  const result = schema.safeParse(Object.fromEntries(params));
  // A cursor that does not fit its list is said as such.
  if (!result.success) throw result.error.issues.some((issue) => issue.path[0] === "after") ? badRequest(NOT_A_PLACE) : badRequest();
  return result.data;
}

/** Drops keys whose value is undefined, so optional options stay absent. */
const defined = <T extends object>(value: T): T => Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;

type Read = (db: DatabaseSync, params: URLSearchParams) => unknown;
const READS: Record<string, Read> = {
  "/api/find": (db, p) => {
    const { q, ...opts } = parse(QUERIES.find, p);
    return find(db, q, defined(opts));
  },
  "/api/open": (db, p) => {
    const { link } = parse(QUERIES.open, p);
    let found: unknown;
    try {
      found = openSource(db, link);
    } catch {
      throw badRequest("That is not a link to the twin.");
    }
    if (found === null || found === undefined) throw notFound();
    // The window names where a passage is from, and never shows its address.
    const { evidence } = found as { evidence?: { source: string } | null };
    return evidence ? { ...found, sourceName: sourceNames(db)(evidence.source) } : found;
  },
  "/api/prove": (db, p) => prove(db, parse(QUERIES.prove, p).skill),
  "/api/facts": (db, p) => listFacts(db, defined(parse(QUERIES.facts, p))),
  "/api/evidence": (db, p) => listEvidence(db, defined(parse(QUERIES.evidence, p))),
  "/api/recordings": (db, p) => listRecordings(db, defined(parse(QUERIES.recordings, p))),
  "/api/added": (db, p) => listAdded(db, defined(parse(QUERIES.added, p))),
  "/api/waiting": (db, p) => {
    const asked = defined(parse(QUERIES.waiting, p)), page = listWaiting(db, asked);
    // "Are these one?" comes with the first page, and only when there is one to ask.
    const same = "after" in asked ? [] : sameNames(db);
    return { ...page, ...(same.length ? { same } : {}) };
  },
  "/api/themes": (db, p) => {
    const nameOf = sourceNames(db);
    return themes(db, defined(parse(QUERIES.themes, p))).map((theme) => ({ ...theme, moments: theme.moments.map((moment) => ({ ...moment, sourceName: nameOf(moment.source) })) }));
  },
  "/api/connections": (db, p) => {
    const found = connections(db, defined(parse(QUERIES.connections, p))), nameOf = sourceNames(db);
    return found.map((one) => ({ ...one, reasons: one.reasons.map((reason) => ("source" in reason ? { ...reason, sourceName: nameOf(reason.source) } : reason)) }));
  },
};

function serveWindowFile(res: ServerResponse, files: string, pathname: string): void {
  if (pathname === "/" || pathname === "/index.html") {
    const index = path.join(files, "index.html");
    if (fs.existsSync(index)) return send(res, 200, fs.readFileSync(index), TYPES[".html"]!);
    return send(res, 200, NOT_HERE, TYPES[".html"]!);
  }
  if (!pathname.startsWith("/assets/")) return fail(res, 404, "not_found", "Nothing is here.");
  let rest: string;
  try {
    rest = decodeURIComponent(pathname.slice("/assets/".length));
  } catch {
    return fail(res, 404, "not_found", "Nothing is here.");
  }
  const assets = path.join(files, "assets");
  const file = path.resolve(assets, rest);
  if (rest.includes("\0") || rest.split(/[\\/]/).includes("..") || !file.startsWith(assets + path.sep)) return fail(res, 404, "not_found", "Nothing is here.");
  let real: string;
  try {
    real = fs.realpathSync(file);
    if (!real.startsWith(fs.realpathSync(assets) + path.sep) || !fs.statSync(real).isFile()) throw new Error("not a window file");
  } catch {
    return fail(res, 404, "not_found", "Nothing is here.");
  }
  send(res, 200, fs.readFileSync(real), TYPES[path.extname(real).toLowerCase()] ?? "application/octet-stream");
}

async function trade(req: IncomingMessage, res: ServerResponse, session: Session, onTraded?: (which: "page" | "typed") => void): Promise<void> {
  if (!/^application\/json\s*(;|$)/i.test(req.headers["content-type"] ?? "")) return fail(res, 415, "bad_request", "Send the code as JSON.");
  const body = await readBody(req, 1024);
  if (body === null) return fail(res, 413, "bad_request", "That is not a code.");
  let code: unknown;
  try {
    code = (JSON.parse(body) as { code?: unknown } | null)?.code;
  } catch {
    return fail(res, 400, "bad_request", "That is not a code.");
  }
  if (typeof code !== "string" || !code.trim()) return fail(res, 400, "bad_request", "That is not a code.");
  const traded = session.tradeFor(code);
  if (!traded) return fail(res, 401, "session_ended", "That code does not work, or was used already. Start Sosia again for a new one.");
  onTraded?.(traded.which);
  json(res, 200, { key: traded.key });
}

/** The saved setting, or null; a broken file is told as a problem, never thrown at the window. */
function savedModel(home: string): { setting: ModelSetting | null; problem: string | null } {
  try {
    return { setting: readModel(home), problem: null };
  } catch (error) {
    if (error instanceof ModelSettingError) return { setting: null, problem: error.message };
    throw error;
  }
}

const KEYS_HERE_ONLY = "A key from Portunus is chosen at the computer Sosia runs on.";

/** Looks for what runs on this computer, where the options say to look. */
const look = (opts: ServerOptions) =>
  lookHere({
    ...(opts.ollamaAddress ? { ollamaAddress: opts.ollamaAddress } : {}),
    ...(opts.claude ? { claude: opts.claude } : {}),
    ...(opts.heimdallAddress ? { heimdallAddress: opts.heimdallAddress } : {}),
    ...(opts.fetch ? { fetch: opts.fetch } : {}),
  });

/**
 * When Heimdall cannot answer, says so with what else can be chosen right
 * now: Ollama if it runs here, and always the owner's own key (ap-25).
 * Anything else is passed on as it is.
 */
async function heimdallElse<T extends { code: ModelErrorCode; message: string }>(error: T, setting: ModelSetting, opts: ServerOptions): Promise<T> {
  if (setting.provider !== "heimdall" || (error.code !== "too_many" && error.code !== "model_not_running")) return error;
  const { ollama } = await look(opts);
  const choices = ollama.running && ollama.models.length ? "Ollama, which runs here, or your own key" : "your own key";
  return { ...error, message: heimdallMessage(error.code, choices) };
}

/**
 * The model routes (story ap-04). GET says what is chosen and what is on this
 * computer; PUT saves a choice; POST /try makes one test call to the chosen
 * model. None of them works on the twin, and none ever answers with the key or
 * repeats what was sent.
 */
async function modelRoute(req: IncomingMessage, res: ServerResponse, opts: ServerOptions, url: URL, remote: boolean): Promise<void> {
  const { pathname } = url;
  if (pathname === "/api/model" && req.method === "GET") {
    const { setting, problem } = savedModel(opts.home);
    const here = await look(opts);
    return json(res, 200, { model: setting ? viewOf(setting) : null, here: { ...here, portunus: !remote && portunusCommand() !== null }, ...(problem ? { problem } : {}) });
  }
  // Names of keys in Portunus (PANT-4636). At this computer only: a lost phone must not look through them,
  // nor name one and send it to an address of its own.
  if (pathname === "/api/model/keys" && req.method === "GET") {
    if (remote) return fail(res, 403, "forbidden", KEYS_HERE_ONLY);
    try {
      return json(res, 200, { keys: await findKeys(url.searchParams.get("words") ?? "") });
    } catch (error) {
      if (error instanceof PortunusError) return fail(res, 409, "bad_request", error.message);
      throw error;
    }
  }
  if (pathname === "/api/model" && req.method === "PUT") {
    if (!/^application\/json\s*(;|$)/i.test(req.headers["content-type"] ?? "")) return fail(res, 415, "bad_request", "Send the setting as JSON.");
    const body = await readBody(req, 4096);
    if (body === null) return fail(res, 413, "bad_request", "That setting is too long.");
    let raw: unknown;
    try {
      raw = JSON.parse(body);
    } catch {
      return fail(res, 400, "bad_request", "That is not a model setting.");
    }
    const input = SettingInput.safeParse(raw);
    // zod's own message may repeat what was sent, the key included: say it in Sosia's words.
    if (!input.success) return fail(res, 400, "bad_request", "That is not a model setting. Choose a kind and say which model.");
    if (remote && input.data.keyFrom) return fail(res, 403, "forbidden", KEYS_HERE_ONLY);
    try {
      // Ollama is saved at the address it was found at.
      const chosen = input.data.provider === "ollama" && !input.data.address && opts.ollamaAddress ? { ...input.data, address: opts.ollamaAddress } : input.data;
      return json(res, 200, { model: viewOf(saveModel(opts.home, chosen)) });
    } catch (error) {
      if (error instanceof ModelSettingError) return fail(res, 400, "bad_request", error.message);
      throw error;
    }
  }
  // Whether the chosen model runs (PANT-4402): cheap enough for Home and Talk to ask each time, never a question to it.
  if (pathname === "/api/model/state" && req.method === "GET") {
    const { setting } = savedModel(opts.home);
    const running = setting ? await chosenRuns(setting, { ...(opts.ollamaAddress ? { ollamaAddress: opts.ollamaAddress } : {}), ...(opts.heimdallAddress ? { heimdallAddress: opts.heimdallAddress } : {}), ...(opts.fetch ? { fetch: opts.fetch } : {}) }) : null;
    return json(res, 200, { chosen: Boolean(setting), running });
  }
  if (pathname === "/api/model/try" && req.method === "POST") {
    const { setting, problem } = savedModel(opts.home);
    if (!setting) return json(res, 200, { ok: false, error: { code: "no_model", message: problem ?? "No model is chosen yet. Choose one first." } });
    const client = clientFor(opts, setting);
    const tried = await tryModel(client);
    return json(res, 200, tried.ok ? tried : { ...tried, error: await heimdallElse(tried.error, setting, opts) });
  }
  return fail(res, 404, "not_found", "Nothing is here.");
}

/** The client for one call to the owner's chosen model: the owner's claude command, or the `ai` package. */
const clientFor = (opts: ServerOptions, setting: ModelSetting): ModelClient =>
  (opts.modelClient ?? ((s: ModelSetting) => (s.provider === "claude" ? claudeClient(s, opts.claude ? { command: opts.claude } : {}) : modelClient(s, opts.fetch ? { fetch: opts.fetch } : {}))))(setting);

/** Opens choices.db for one request; a file Sosia cannot use is told, never thrown at the window with its path. */
function openChoicesForRequest(home: string): DatabaseSync {
  try {
    return openChoices(home);
  } catch (error) {
    if (error instanceof ChoiceError) throw new AppError(409, error.message.includes("newer Sosia") ? "newer_format" : "bad_request", error.message.includes("newer Sosia") ? "The sides were written by a newer Sosia. Update Sosia to use them." : "The sides file in the twin's folder is not one Sosia wrote.");
    throw error;
  }
}

const sideId = z.number().int().positive();
const SIDE_INPUT = {
  add: z.object({ name: z.string().max(200), tone: z.string().max(4000).optional() }),
  change: z.object({ name: z.string().max(200).optional(), tone: z.string().max(4000).optional(), asks: z.enum(["work", "outside"]).nullable().optional() }),
  source: z.object({ source: z.string().max(40), side: sideId.nullable() }),
  piece: z.object({ link: z.string().max(500), side: sideId.nullable() }),
  cross: z.object({ link: z.string().max(500), side: sideId, yes: z.boolean() }),
};

/**
 * The sides routes (story so-17). GET shows the sides, which source belongs
 * to which, what waits for a side and what changed since the owner chose;
 * the rest are the owner's own choices. They write choices.db only: the twin
 * is opened read-only, to know the pieces.
 */
async function sidesRoute(req: IncomingMessage, res: ServerResponse, opts: ServerOptions, pathname: string, searchParams: URLSearchParams): Promise<void> {
  if (fs.existsSync(twinDbPath(opts.home))) openForRequest(opts.home).close();
  const one = /^\/api\/sides\/(\d+)$/.exec(pathname);
  const ofSource = /^\/api\/sides\/sources\/([a-z]{1,40})$/.exec(pathname);
  const choices = openChoicesForRequest(opts.home);
  const twin = () => openForRequest(opts.home);
  const take = <T extends z.ZodType>(schema: T, raw: unknown, words: string): z.infer<T> => {
    const input = schema.safeParse(raw);
    if (!input.success) throw badRequest(words);
    return input.data;
  };
  const known = (id: number | null) => {
    if (id !== null && !getSide(choices, id)) throw notFound("That side is not there any more.");
  };
  const withTwin = <T>(work: (db: DatabaseSync) => T): T => {
    const db = twin();
    try {
      return work(db);
    } finally {
      db.close();
    }
  };
  const view = () => (fs.existsSync(twinDbPath(opts.home)) ? withTwin((db) => sidesView(db, choices)) : { sides: listSides(choices), sources: [], waiting: 0, waitingPieces: [], pieces: [], letIn: [], again: [] });
  try {
    if (pathname === "/api/sides" && req.method === "GET") return json(res, 200, view());
    if (pathname === "/api/sides/piece" && req.method === "GET") {
      const link = searchParams.get("link");
      if (!link || link.length > 500) throw badRequest("Say which piece.");
      if (!fs.existsSync(twinDbPath(opts.home))) throw notFound("The twin has nothing yet.");
      try {
        return json(res, 200, { ...withTwin((db) => pieceSideView(db, choices, link)), sides: listSides(choices) });
      } catch (error) {
        if (error instanceof ChoiceError) throw notFound(error.message);
        throw error;
      }
    }
    if (ofSource && req.method === "GET") {
      if (!isSource(ofSource[1]!)) throw notFound("Sosia does not know that source.");
      const source = ofSource[1];
      const number = (name: string, fallback: number, max: number) => {
        const raw = searchParams.get(name);
        const value = raw === null ? fallback : Number(raw);
        if (!Number.isInteger(value) || value < 0 || value > max) throw badRequest("That is not a page of pieces.");
        return value;
      };
      const from = number("from", 0, 1_000_000);
      const list = number("list", 50, 500);
      if (!fs.existsSync(twinDbPath(opts.home))) return json(res, 200, { source, label: SOURCES[source], side: null, count: 0, from, pieces: [] });
      return json(res, 200, withTwin((db) => sourcePieces(db, choices, source, { from, list })));
    }
    if (pathname === "/api/sides" && req.method === "POST") {
      const input = take(SIDE_INPUT.add, await readJson(req, 8192, "a side"), "That is not a side. Give it a name.");
      return json(res, 201, { side: addSide(choices, { name: input.name, tone: input.tone ?? "" }) });
    }
    if (one && (req.method === "PUT" || req.method === "DELETE")) {
      const id = Number(one[1]);
      if (req.method === "DELETE") {
        if (!removeSide(choices, id)) throw notFound("That side is not there any more.");
        return json(res, 200, view());
      }
      const input = take(SIDE_INPUT.change, await readJson(req, 8192, "a side"), "That is not a side. Give it a name.");
      const side = changeSide(choices, id, defined(input));
      if (!side) throw notFound("That side is not there any more.");
      return json(res, 200, { side });
    }
    if (pathname === "/api/sides/sources" && req.method === "PUT") {
      const input = take(SIDE_INPUT.source, await readJson(req, 1024, "a source's side"), "Say which source, and which side or none.");
      if (!isSource(input.source)) throw badRequest("Sosia does not know that source.");
      known(input.side);
      setSourceSide(choices, input.source, input.side);
      return json(res, 200, view());
    }
    if (pathname === "/api/sides/pieces" && req.method === "PUT") {
      const input = take(SIDE_INPUT.piece, await readJson(req, 2048, "a piece's side"), "Say which piece, and which side or none.");
      known(input.side);
      withTwin((db) => chooseSide(db, choices, input.link, input.side));
      return json(res, 200, view());
    }
    if (pathname === "/api/sides/cross" && req.method === "POST") {
      const input = take(SIDE_INPUT.cross, await readJson(req, 2048, "a yes or no"), "Say which piece, which side, and yes or no.");
      known(input.side);
      withTwin((db) => letCross(db, choices, input.link, input.side, input.yes));
      return json(res, 200, view());
    }
    return fail(res, 404, "not_found", "Nothing is here.");
  } catch (error) {
    if (error instanceof ChoiceError) return fail(res, 400, "bad_request", error.message);
    throw error;
  } finally {
    choices.close();
  }
}

const neighbourReads = z.array(z.enum(NEIGHBOUR_READS)).max(NEIGHBOUR_READS.length);
const NEIGHBOUR_INPUT = {
  add: z.object({ name: z.string().max(200), reads: neighbourReads }),
  change: z.object({ name: z.string().max(200).optional(), reads: neighbourReads.optional(), on: z.boolean().optional(), newToken: z.literal(true).optional(), side: z.number().int().positive().nullable().optional() }),
  names: z.object({ on: z.boolean() }),
};

/**
 * Other programs that ask the twin (story ap-07): a name, a token, what each
 * may read and a switch. GET never makes a file, so an owner with no
 * neighbour has nothing new in the folder. A token is in the answer once, when
 * it is made; after that only its print is kept. They write neighbours.db only.
 */
async function neighboursRoute(req: IncomingMessage, res: ServerResponse, opts: ServerOptions, pathname: string): Promise<void> {
  const one = /^\/api\/neighbours\/(\d+)$/.exec(pathname);
  const take = <T extends z.ZodType>(schema: T, raw: unknown, words: string): z.infer<T> => {
    const input = schema.safeParse(raw);
    if (!input.success) throw badRequest(words);
    return input.data;
  };
  const unusable = (error: unknown): never => {
    if (error instanceof NeighbourError) {
      if (error.message.includes("newer Sosia")) throw new AppError(409, "newer_format", "The neighbours were written by a newer Sosia. Update Sosia to use them.");
      if (error.message.includes("not a neighbours store")) throw new AppError(409, "bad_request", "The neighbours file in the twin's folder is not one Sosia wrote.");
      throw badRequest(error.message);
    }
    throw error;
  };
  const view = (): NeighboursView => {
    try {
      return neighboursView(opts.home);
    } catch (error) {
      return unusable(error);
    }
  };
  const write = <T>(work: (db: DatabaseSync) => T): T => {
    let db: DatabaseSync | undefined;
    try {
      db = openNeighbours(opts.home);
      return work(db);
    } catch (error) {
      return unusable(error);
    } finally {
      db?.close();
    }
  };
  if (pathname === "/api/neighbours" && req.method === "GET") return json(res, 200, view());
  if (pathname === "/api/neighbours" && req.method === "POST") {
    const input = take(NEIGHBOUR_INPUT.add, await readJson(req, 4096, "a neighbour"), "That is not a neighbour. Give it a name, and say what it may read.");
    return json(res, 201, write((db) => addNeighbour(db, input)));
  }
  if (pathname === "/api/neighbours/names" && req.method === "PUT") {
    const input = take(NEIGHBOUR_INPUT.names, await readJson(req, 1024, "names on or off"), "Say whether a caller must give a name.");
    write((db) => setNames(db, input.on));
    return json(res, 200, view());
  }
  if (one && (req.method === "PUT" || req.method === "DELETE")) {
    const id = Number(one[1]);
    if (req.method === "DELETE") {
      if (!fs.existsSync(neighboursPath(opts.home)) || !write((db) => removeNeighbour(db, id))) throw notFound("That neighbour is not there any more.");
      return json(res, 200, view());
    }
    const input = take(NEIGHBOUR_INPUT.change, await readJson(req, 4096, "a neighbour"), "That is not a change Sosia understands.");
    if (typeof input.side === "number") {
      // A neighbour's side is one the owner has (so-13): it answers from that side only.
      const choices = openChoicesForRequest(opts.home);
      try {
        if (!getSide(choices, input.side)) throw notFound("That side is not there any more.");
      } finally {
        choices.close();
      }
    }
    const changed = fs.existsSync(neighboursPath(opts.home)) ? write((db) => changeNeighbour(db, id, defined(input))) : null;
    if (!changed) throw notFound("That neighbour is not there any more.");
    return json(res, 200, changed);
  }
  return fail(res, 404, "not_found", "Nothing is here.");
}

const seenLevel = z.enum(["private", "described", "public"]);
const SEEN_INPUT = {
  piece: z.object({ link: z.string().max(500), seen: seenLevel.nullable() }),
  source: z.object({ source: z.string().max(40), seen: seenLevel.nullable() }),
  client: z.object({ link: z.string().max(500), yes: z.boolean() }),
};

/**
 * Who may see each piece (story so-03). GET shows one piece's level and where
 * it comes from, or every source's level, the pieces with a level of their own
 * and the clients; the rest are the owner's own choices. They write choices.db
 * only: the twin is opened read-only, to know the pieces.
 */
async function seenRoute(req: IncomingMessage, res: ServerResponse, opts: ServerOptions, pathname: string, searchParams: URLSearchParams): Promise<void> {
  if (!fs.existsSync(twinDbPath(opts.home))) {
    if (pathname === "/api/seen/sources" && req.method === "GET") return json(res, 200, { sources: [], pieces: [], again: [], clients: [] });
    return fail(res, 404, "not_found", "The twin has nothing yet.");
  }
  const db = openForRequest(opts.home);
  let choices: DatabaseSync;
  try {
    choices = openChoicesForRequest(opts.home);
  } catch (error) {
    db.close();
    throw error;
  }
  const take = <T extends z.ZodType>(schema: T, raw: unknown, words: string): z.infer<T> => {
    const input = schema.safeParse(raw);
    if (!input.success) throw badRequest(words);
    return input.data;
  };
  try {
    if (pathname === "/api/seen" && req.method === "GET") {
      const link = searchParams.get("link");
      if (!link || link.length > 500) throw badRequest("Say which piece.");
      try {
        return json(res, 200, seenOf(db, choices, link));
      } catch (error) {
        if (error instanceof ChoiceError) return fail(res, 404, "not_found", error.message);
        throw error;
      }
    }
    if (pathname === "/api/seen/sources" && req.method === "GET") return json(res, 200, othersView(db, choices));
    if (pathname === "/api/seen/sources" && req.method === "PUT") {
      const input = take(SEEN_INPUT.source, await readJson(req, 1024, "who may see a source"), "Say which source, and who may see it, or none.");
      if (!isSource(input.source)) throw badRequest("Sosia does not know that source.");
      chooseSourceSeen(choices, input.source, input.seen);
      return json(res, 200, othersView(db, choices));
    }
    if (pathname === "/api/seen/pieces" && req.method === "PUT") {
      const input = take(SEEN_INPUT.piece, await readJson(req, 2048, "who may see a piece"), "Say which piece, and who may see it, or none.");
      chooseSeen(db, choices, input.link, input.seen);
      return json(res, 200, seenOf(db, choices, input.link));
    }
    if (pathname === "/api/seen/clients" && req.method === "PUT") {
      const input = take(SEEN_INPUT.client, await readJson(req, 2048, "a yes or no"), "Say which client, and yes or no.");
      nameClient(db, choices, input.link, input.yes);
      return json(res, 200, seenOf(db, choices, input.link));
    }
    return fail(res, 404, "not_found", "Nothing is here.");
  } catch (error) {
    if (error instanceof ChoiceError) return fail(res, 400, "bad_request", error.message);
    throw error;
  } finally {
    db.close();
    choices.close();
  }
}

const PublicAboutInput = z.object({ name: z.string().max(120).optional(), offers: z.string().max(2000).optional(), reach: z.string().max(500).optional() }).strict();
const PublicYesInput = z.object({ print: z.string().regex(/^[0-9a-f]{64}$/) }).strict();

/**
 * Story ap-30, the public copy:
 * - GET /api/public: what a copy would hold, what stays out (numbers only), the other people
 *   its pieces seem to name, what changed since the last copy and how each copy made stands.
 * - PUT /api/public/about {name?, offers?, reach?}: what the copy says about the owner.
 * - POST /api/public {print}: writes <home>/public.db, only when print is the plan the owner saw.
 *   The window writes only into the twin's folder; nothing is ever sent anywhere.
 */
async function publicRoute(req: IncomingMessage, res: ServerResponse, opts: ServerOptions, pathname: string): Promise<void> {
  if (!fs.existsSync(twinDbPath(opts.home))) throw new AppError(409, "no_twin", "There is no twin yet.");
  try {
    if (pathname === "/api/public" && req.method === "GET") return json(res, 200, planCopy(opts.home));
    if (pathname === "/api/public/about" && req.method === "PUT") {
      const input = PublicAboutInput.safeParse(await readJson(req, 8192, "what the copy says about you"));
      if (!input.success) return fail(res, 400, "bad_request", "Say your name, what you offer or how to reach you, in fewer words.");
      openForRequest(opts.home).close();
      setAbout(opts.home, input.data);
      return json(res, 200, planCopy(opts.home));
    }
    if (pathname === "/api/public" && req.method === "POST") {
      const input = PublicYesInput.safeParse(await readJson(req, 1024, "a yes"));
      if (!input.success) return fail(res, 400, "bad_request", "Say yes to the copy you looked at.");
      const made = makeCopy(opts.home, { yes: input.data.print });
      return json(res, 200, { written: true, plan: made.plan });
    }
    return fail(res, 404, "not_found", "Nothing is here.");
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (error instanceof PublicCopyError) return fail(res, 409, error.code, error.message);
    if (error instanceof ChoiceError) return fail(res, 400, "bad_request", error.message);
    throw decisionError(error);
  }
}

/**
 * The website routes (story ap-31). The owner's site keeps what it could not
 * answer; the app fetches it, and the website never calls this computer.
 * - GET /api/site: the linked address, never the token.
 * - PUT /api/site {address, token?}: links the site; DELETE unlinks it.
 * - GET /api/site/waiting: the questions and messages waiting on the site.
 * - DELETE /api/site/waiting/(question|message)/<id>: deletes one on the site.
 */
async function siteRoute(req: IncomingMessage, res: ServerResponse, opts: ServerOptions, pathname: string): Promise<void> {
  try {
    if (pathname === "/api/site" && req.method === "GET") return json(res, 200, { site: viewOfLink(readSiteLink(opts.home)) });
    if (pathname === "/api/site" && req.method === "PUT") {
      const input = SiteLinkInput.safeParse(await readJson(req, 2048, "your website's address"));
      if (!input.success) return fail(res, 400, "bad_request", "Give your website's address and the owner token from site.json.");
      return json(res, 200, { site: viewOfLink(saveSiteLink(opts.home, input.data)) });
    }
    if (pathname === "/api/site" && req.method === "DELETE") {
      dropSiteLink(opts.home);
      return json(res, 200, { site: null });
    }
    const link = readSiteLink(opts.home);
    const fetchOpts = opts.siteFetch ? { fetch: opts.siteFetch } : {};
    if (pathname === "/api/site/waiting" && req.method === "GET") {
      if (!link) return fail(res, 409, "no_link", "Your website is not linked yet.");
      return json(res, 200, await fetchWaiting(link, fetchOpts));
    }
    const one = /^\/api\/site\/waiting\/(question|message)\/([0-9a-f-]{36})$/.exec(pathname);
    if (one && req.method === "DELETE") {
      if (!link) return fail(res, 409, "no_link", "Your website is not linked yet.");
      await removeWaiting(link, one[1] as "question" | "message", one[2]!, fetchOpts);
      return json(res, 200, { removed: true });
    }
    return fail(res, 404, "not_found", "Nothing is here.");
  } catch (error) {
    if (error instanceof SiteLinkError) return fail(res, 400, "bad_request", error.message);
    if (error instanceof SiteFetchError) return fail(res, 502, error.code === "no_link" ? "no_link" : "site", error.message);
    throw error;
  }
}

const ChatInput = z.object({ id: z.string().uuid().optional(), text: z.string().trim().min(1).max(8000), pasted: z.boolean().optional(), side: sideId.optional(), draft: z.boolean().optional() });
/** The chats answering right now, per server. Two answers never run in one chat. */
const busyOf = new WeakMap<ServerOptions, Set<string>>();
const busyFor = (opts: ServerOptions): Set<string> => {
  let busy = busyOf.get(opts);
  if (!busy) busyOf.set(opts, (busy = new Set()));
  return busy;
};

/** chats.db, or an answer that says why not. Null when no chat was ever kept and `make` is false. */
function chatsFor(home: string, make: boolean): DatabaseSync | null {
  if (!make && !fs.existsSync(path.join(home, "chats.db"))) return null;
  try {
    return openChats(home);
  } catch (error) {
    if (error instanceof Error && error.message.includes("newer Sosia")) throw new AppError(409, "newer_format", "Your chats were kept by a newer Sosia. Update Sosia to read them.");
    throw error;
  }
}
const ChatId = z.string().uuid();

/**
 * POST /api/chat (story ap-05): the owner's turn in, one ChatEvent per line
 * out. The conversation, with every link it sent to the model, stays with
 * the server in chats.db; the window sends only its id. A kept chat that
 * goes on has its links read again (goOn). Closing the request stops the
 * answer, and what came is still checked and kept. The owner's own words
 * go to writing.db; the model's never do.
 */
async function chatRoute(req: IncomingMessage, res: ServerResponse, opts: ServerOptions): Promise<void> {
  if (!/^application\/json\s*(;|$)/i.test(req.headers["content-type"] ?? "")) return fail(res, 415, "bad_request", "Send the question as JSON.");
  const body = await readBody(req, 64 * 1024);
  if (body === null) return fail(res, 413, "bad_request", "That question is too long.");
  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    return fail(res, 400, "bad_request", "That is not a question.");
  }
  const input = ChatInput.safeParse(raw);
  if (!input.success) return fail(res, 400, "bad_request", "That is not a question. Send its text, up to 8000 characters.");
  const { id, text, pasted } = input.data;
  const busy = busyFor(opts);
  if (id && busy.has(id)) return fail(res, 409, "busy", "That chat is still answering. Stop it first.");
  const db = openForRequest(opts.home);
  let chats: DatabaseSync | null = null;
  let choices: DatabaseSync | null = null;
  let answering: string | null = null;
  try {
    chats = chatsFor(opts.home, true)!;
    const kept: Conversation | null = id ? loadConversation(chats, id) : { id: randomUUID(), said: [], sent: [] };
    if (!kept) return fail(res, 404, "not_found", "That chat is not kept any more. Start a new one.");
    if (busy.has(kept.id)) return fail(res, 409, "busy", "That chat is still answering. Stop it first.");
    // A chat in one side (so-17), kept with it: going on with it reads its side again, under the same rules as a new chat, so a choice the owner made meanwhile counts at once.
    const asked = id ? kept.side : input.data.side;
    if (id && input.data.side !== undefined && input.data.side !== asked) return fail(res, 400, "bad_request", "A chat stays in the side it started in. Start a new chat for another side.");
    let side: { id: number; name: string; tone: string } | null = null;
    if (asked !== undefined) {
      choices = openChoicesForRequest(opts.home);
      side = getSide(choices, asked);
      if (!side) return fail(res, 404, "not_found", "That side is not there any more.");
      kept.side = side.id;
    }
    // Only what this chat sent, read again now; nothing of another chat.
    const conversation = goOn(db, kept);
    busy.add((answering = kept.id));
    const stop = new AbortController();
    res.on("close", () => stop.abort());
    res.writeHead(200, { ...SAFETY_HEADERS, "Content-Type": "application/x-ndjson; charset=utf-8", "Sosia-Chat-Id": kept.id });
    const write = (event: ChatEvent) => {
      if (!res.writableEnded && !res.destroyed) res.write(`${JSON.stringify(event)}\n`);
    };
    const said = conversation.said.length;
    const sentBefore = conversation.sent.length;
    conversation.said.push({ by: "owner", text, ...(pasted ? { pasted } : {}) });
    const { setting, problem } = savedModel(opts.home);
    if (!setting) {
      // Never asked, so not part of the chat, and nothing is kept.
      write({ kind: "claims", claims: [] });
      write({ kind: "error", code: "no_model", message: problem ?? "No model is chosen yet. Choose one first." });
      return;
    }
    let engine: Engine;
    try {
      // The window's chat is the owner's own question, so the owner's claude command may answer it.
      engine = (opts.chatEngine ?? ((s: ModelSetting) => engineFor(s, { home: opts.home, asker: "owner", ...(opts.claude ? { claude: opts.claude } : {}), ...(opts.fetch ? { fetch: opts.fetch } : {}) })))(setting);
    } catch (error) {
      const known = explain(error, setting);
      write({ kind: "claims", claims: [] });
      write({ kind: "error", code: known.code, message: known.message });
      return;
    }
    const limit = side && choices ? { side: { name: side.name, tone: side.tone }, limit: sideLimit(db, choices, side.id) } : {};
    let answeredBy: string | null = null;
    for await (const event of ask(db, engine, conversation, { signal: stop.signal, ...limit, ...(input.data.draft ? { draft: true } : {}) })) {
      if (event.kind === "model") answeredBy = event.model;
      write(event.kind === "error" ? await heimdallElse(event, setting, opts) : event);
    }
    // The kept chat as it was, and what came now: its turns, the links sent in them, who answered and where it went.
    const view = viewOf(setting);
    saveChat(
      chats,
      { id: kept.id, said: [...kept.said, ...conversation.said.slice(said)], sent: [...kept.sent, ...conversation.sent.slice(sentBefore)], ...(kept.side !== undefined ? { side: kept.side } : {}) },
      kept.said.length,
      { answeredBy, sentTo: { to: view.to, online: view.online, model: view.model } },
    );
    const writing = openWriting(opts.home);
    try {
      addWriting(writing, { source: SOSIA_CHAT, id: `${kept.id}/${said}`, kind: "chat", writtenAt: new Date().toISOString().slice(0, 10), title: null, text, thread: kept.id, ...(pasted ? { pasted } : {}) });
    } finally {
      writing.close();
    }
  } finally {
    if (answering) busy.delete(answering);
    chats?.close();
    choices?.close();
    db.close();
    if (answering) res.end();
  }
}

/** GET /api/chats, GET and DELETE /api/chats/:id (ap-18). */
function chatsRoute(req: IncomingMessage, res: ServerResponse, opts: ServerOptions, pathname: string, searchParams: URLSearchParams): void {
  if (pathname === "/api/chats") {
    if (req.method !== "GET") return fail(res, 404, "not_found", "Nothing is here.");
    const chats = chatsFor(opts.home, false);
    if (!chats) return json(res, 200, { items: [], next: null });
    try {
      const after = searchParams.get("after");
      return json(res, 200, listChats(chats, after ? { after } : {}));
    } finally {
      chats.close();
    }
  }
  const id = pathname.slice("/api/chats/".length);
  if (!ChatId.safeParse(id).success || (req.method !== "GET" && req.method !== "DELETE")) return fail(res, 404, "not_found", "Nothing is here.");
  const gone = () => fail(res, 404, "not_found", "That chat is not kept any more.");
  const chats = chatsFor(opts.home, false);
  if (!chats) return gone();
  try {
    if (req.method === "GET") {
      const chat = readChat(chats, id);
      return chat ? json(res, 200, chat) : gone();
    }
    if (busyFor(opts).has(id)) return fail(res, 409, "busy", "That chat is still answering. Stop it first.");
    if (!deleteChat(chats, id)) return gone();
    // The owner's words from it go too, from the voice model's writing.
    if (fs.existsSync(path.join(opts.home, "writing.db"))) {
      const writing = openWriting(opts.home);
      try {
        dropWriting(writing, SOSIA_CHAT, id);
      } finally {
        writing.close();
      }
    }
    res.writeHead(204, SAFETY_HEADERS);
    res.end();
  } finally {
    chats.close();
  }
}

const SuggestionId = z.number().int().positive();
const DECISIONS = {
  // `label`: the words the owner said yes to, as /api/waiting gave them; left out, they are not checked.
  // One yes at a time, and at most one other side refused with it: there is no yes to everything.
  accept: z.object({ id: SuggestionId, target: z.union([SuggestionId, z.literal("new")]).optional(), change: EditedChangeSchema.optional(), refuse: z.array(SuggestionId).max(20).optional(), label: z.string().max(2000).nullable().optional() }).strict(),
  refuse: z.object({ id: SuggestionId }).strict(),
  "take-back": z.object({ id: SuggestionId }).strict(),
} as const;

/** Stops a yes to words that no longer say what it does. One that does not wait any more is said by the yes itself. */
function sameWords(db: DatabaseSync, id: number, shown: string | null): void {
  const now = waitingLabel(db, id);
  if (now === undefined || now === shown) return;
  throw new AppError(409, "changed", `This changed since it was shown. Nothing was stored. ${now === null ? "Its recording is held now" : `It now says: ${now}`}.`);
}

/**
 * POST /api/suggestions/{accept,refuse,take-back} (story ap-23): the owner's
 * yes, no, and a yes taken back, one suggestion at a time, through record.ts
 * only. The answer says what changed. A mirror is never written to.
 */
async function suggestionsRoute(req: IncomingMessage, res: ServerResponse, opts: ServerOptions, pathname: string): Promise<void> {
  const which = pathname.slice("/api/suggestions/".length);
  if (req.method !== "POST" || !Object.hasOwn(DECISIONS, which)) return fail(res, 404, "not_found", "Nothing is here.");
  if (!fs.existsSync(twinDbPath(opts.home))) throw new AppError(409, "no_twin", "There is no twin yet.");
  const parsed = DECISIONS[which as keyof typeof DECISIONS].safeParse(await readJson(req, 16 * 1024, "a decision"));
  if (!parsed.success) return fail(res, 400, "bad_request", "That is not a decision on one suggestion.");
  const { id } = parsed.data;
  try {
    if (which === "accept") {
      const { change, target, refuse: others, label } = parsed.data as z.infer<typeof DECISIONS.accept>;
      const [done] = accept(opts.home, [id], { ...(target===undefined?{}:{target}), ...(change ? { change } : {}), ...(others?.length ? { refuse: others } : {}), ...(label === undefined ? {} : { check: (db: DatabaseSync) => sameWords(db, id, label) }) });
      return json(res, 200, { id, state: "yes", fact: done!.link, refused: others ?? [] });
    }
    if (which === "refuse") {
      refuse(opts.home, [id]);
      return json(res, 200, { id, state: "no" });
    }
    takeBack(opts.home, id);
    return json(res, 200, { id, state: "waiting" });
  } catch (error) {
    throw error instanceof AppError ? error : decisionError(error);
  }
}

const CareerDate = z.string().max(10).refine((text) => careerDate(text) === text).nullable().optional();
const CareerNext = z.object({ seen: z.array(z.string().min(1).max(200)).max(MAX_SEEN).optional() }).strict();
const CareerAnswer = z.object({
  lines: z.array(z.object({ key: z.string().regex(/^[0-9a-f]{32}$/), yes: z.boolean(), from: CareerDate, to: CareerDate, target: z.union([z.number().int().positive(), z.literal("new")]).optional() }).strict()).min(1).max(100)
    .refine((lines) => new Set(lines.map((line) => line.key)).size === lines.length),
}).strict();

/**
 * /api/career-cards (rt-25). GET: the first few cards, one per employer. POST /api/career-cards/next:
 * the next few cards whose spellings are not in `seen`. POST /api/career-cards: the owner's answers
 * to the lines they answered, each saved on its own. 409 when a line was not saved, with what became
 * of every line; a line that is not named stays waiting. A mirror is refused both ways.
 */
async function careerCardsRoute(req: IncomingMessage, res: ServerResponse, opts: ServerOptions, searchParams: URLSearchParams, next = false): Promise<void> {
  if (next ? req.method !== "POST" : req.method !== "GET" && req.method !== "POST") return fail(res, 404, "not_found", "Nothing is here.");
  if (!fs.existsSync(twinDbPath(opts.home))) throw new AppError(409, "no_twin", "There is no twin yet.");
  try {
    if (req.method === "GET") {
      const keys = [...searchParams.keys()];
      if (keys.length > 0) {
        if (keys.length !== 1 || keys[0] !== "suggestion") {
          return fail(res, 400, "bad_request", "Send seen cards to POST /api/career-cards/next.");
        }
        const raw = searchParams.get("suggestion") ?? "";
        const id = /^[1-9]\d*$/.test(raw) ? Number(raw) : NaN;
        if (!Number.isSafeInteger(id) || id <= 0) {
          return fail(res, 400, "bad_request", "Send seen cards to POST /api/career-cards/next.");
        }
        const db = openForRequest(opts.home);
        try {
          if (getMeta(db, "mode") !== "own") throw new MirrorError();
          const card = careerCardForSuggestion(db, id);
          if (!card) return fail(res, 404, "not_found", "That suggestion is no longer waiting on a career card.");
          return json(res, 200, { card });
        } finally {
          db.close();
        }
      }
      const db = openForRequest(opts.home);
      try {
        if (getMeta(db, "mode") !== "own") throw new MirrorError();
        const page = careerCards(db);
        const oneSource = page.cards.length === 0 ? countOneSourceFacts(db) : 0;
        return json(res, 200, oneSource > 0 ? { ...page, oneSource } : page);
      } finally {
        db.close();
      }
    }
    if (next) {
      const parsed = CareerNext.safeParse(await readJson(req, 16 * 1024, "seen career cards"));
      if (!parsed.success) return fail(res, 400, "bad_request", "seen must be a list of at most 300 employer keys.");
      const db = openForRequest(opts.home);
      try {
        if (getMeta(db, "mode") !== "own") throw new MirrorError();
        return json(res, 200, careerCards(db, { seen: parsed.data.seen ?? [] }));
      } finally {
        db.close();
      }
    }
    const parsed = CareerAnswer.safeParse(await readJson(req, 16 * 1024, "an answer to a career card"));
    if (!parsed.success) return fail(res, 400, "bad_request", "That is not an answer to the lines of a career card.");
    const { lines } = answerCareerCard(opts.home, parsed.data);
    if (lines.every((line) => line.state === "saved")) return json(res, 200, { lines });
    return json(res, 409, { error: { code: "changed", message: "Not every line was saved. Look at the ones that were not again." }, lines });
  } catch (error) {
    throw error instanceof AppError ? error : decisionError(error);
  }
}

const FactDecision = z.object({ id: z.number().int().positive() }).strict();
const SameNameAnswer = z.union([
  z.object({ own: z.number().int().positive(), other: z.number().int().positive(), same: z.boolean() }).strict(),
  z.object({ takeBack: z.union([z.object({ join: z.number().int().positive() }).strict(), z.object({ own: z.number().int().positive(), other: z.number().int().positive() }).strict()]) }).strict(),
]);

/** POST /api/same-name: the owner's answer to "are these one?" for two facts of one name (same-name.ts), or takes it back. */
async function sameNameRoute(req: IncomingMessage, res: ServerResponse, opts: ServerOptions): Promise<void> {
  if (req.method !== "POST") return fail(res, 404, "not_found", "Nothing is here.");
  if (!fs.existsSync(twinDbPath(opts.home))) throw new AppError(409, "no_twin", "There is no twin yet.");
  const parsed = SameNameAnswer.safeParse(await readJson(req, 4096, "an answer"));
  if (!parsed.success) return fail(res, 400, "bad_request", "Say which two, and whether they are the same.");
  try {
    if (!("takeBack" in parsed.data)) return json(res, 200, answerSameName(opts.home, parsed.data.own, parsed.data.other, parsed.data.same));
    takeBackSameName(opts.home, parsed.data.takeBack);
    return json(res, 200, {});
  } catch (error) {
    if (error instanceof JoinError) return fail(res, error.code === "not_found" ? 404 : 409, error.code === "not_found" ? "not_found" : "decided", error.message);
    throw decisionError(error);
  }
}

/** What is left out stays as it is; null takes it back to not said. */
const FactMark = z.object({ id: z.number().int().positive(), life: z.enum(LIFE_MARKS).nullable().optional(), since: z.string().trim().min(1).max(200).nullable().optional() }).strict();

/**
 * POST /api/facts/{yes,no} (PANT-4410): the owner's yes or no to one fact that
 * waits, through record.ts only. A yes confirms it as it stands; a no
 * withdraws it, and it never comes back. POST /api/facts/life (rt-21): the
 * owner's mark on a skill or a project, and since when they do it. A mirror is never written to.
 */
async function factsRoute(req: IncomingMessage, res: ServerResponse, opts: ServerOptions, pathname: string): Promise<void> {
  const which = pathname.slice("/api/facts/".length);
  if (req.method !== "POST" || (which !== "yes" && which !== "no" && which !== "life")) return fail(res, 404, "not_found", "Nothing is here.");
  if (!fs.existsSync(twinDbPath(opts.home))) throw new AppError(409, "no_twin", "There is no twin yet.");
  if (which === "life") {
    const said = FactMark.safeParse(await readJson(req, 4096, "a mark"));
    if (!said.success) return fail(res, 400, "bad_request", "That is not a mark.");
    const { id, ...says } = said.data;
    try {
      return json(res, 200, sayOfFact(opts.home, id, defined(says)));
    } catch (error) {
      throw decisionError(error);
    }
  }
  const parsed = FactDecision.safeParse(await readJson(req, 4096, "a decision"));
  if (!parsed.success) return fail(res, 400, "bad_request", "That is not a decision on one fact.");
  const { id } = parsed.data;
  try {
    if (which === "yes") return json(res, 200, { id, state: "yes", fact: sayYesToFact(opts.home, id).link });
    sayNoToFact(opts.home, id);
    return json(res, 200, { id, state: "no" });
  } catch (error) {
    throw decisionError(error);
  }
}

const ReviewInput = z.object({ answer: z.string().max(ANSWER_MAX), skip: z.number().int().min(0).max(10_000).optional(), yes: z.string().regex(/^[0-9a-f]{64}$/).optional() }).strict();

/**
 * Story so-05, review by talking:
 * - GET /api/review?skip=: the next short talk (about eight questions, levels first), or null.
 * - POST /api/review {answer, skip?}: the read-back, what the answer would store and what stays waiting. Writes nothing.
 * - POST /api/review {answer, skip?, yes: token}: the owner's yes to that read-back; stores it in one transaction,
 *   with the answer as the owner's evidence. Any other read-back than the one shown is 409 changed.
 * The only route that decides more than one suggestion, and only after the read-back.
 */
async function reviewRoute(req: IncomingMessage, res: ServerResponse, opts: ServerOptions, searchParams: URLSearchParams): Promise<void> {
  if (!fs.existsSync(twinDbPath(opts.home))) throw new AppError(409, "no_twin", "There is no twin yet.");
  const mirrored = (): boolean => {
    const db = openForRequest(opts.home);
    try {
      return getMeta(db, "mode") !== "own";
    } finally {
      db.close();
    }
  };
  if (req.method === "GET") {
    if (mirrored()) return json(res, 200, { talk: null, mirror: true });
    const skip = Number(searchParams.get("skip") ?? 0);
    if (!Number.isInteger(skip) || skip < 0) return fail(res, 400, "bad_request", "skip is a whole number from 0.");
    const db = openForRequest(opts.home);
    try {
      return json(res, 200, { talk: nextTalk(db, { skip }) });
    } finally {
      db.close();
    }
  }
  if (req.method !== "POST") return fail(res, 404, "not_found", "Nothing is here.");
  const parsed = ReviewInput.safeParse(await readJson(req, 32 * 1024, "an answer"));
  if (!parsed.success) return fail(res, 400, "bad_request", `That is not an answer: an answer is at most ${ANSWER_MAX} characters.`);
  if (mirrored()) throw decisionError(new MirrorError());
  const { answer, skip = 0, yes } = parsed.data;
  if (yes === undefined) {
    const db = openForRequest(opts.home);
    try {
      return json(res, 200, { readBack: readBack(db, answer, { skip }) });
    } finally {
      db.close();
    }
  }
  let stored;
  try {
    stored = storeAnswer(opts.home, answer, yes, { skip });
  } catch (error) {
    if (error instanceof ChangedError) throw new AppError(409, "changed", error.message);
    throw decisionError(error);
  }
  const db = openForRequest(opts.home);
  try {
    return json(res, 200, { stored, talk: nextTalk(db, { skip }) });
  } finally {
    db.close();
  }
}

/** Copies that are damaged and that the owner leaves as they are, as the refusal names them. */
const LeaveCopies = z.array(z.string().min(1).max(400)).max(200);
const ForgetInput = z.object({ link: z.string().trim().min(1).max(200), leave: LeaveCopies.optional() }).strict();
const damagedCopy = (res: ServerResponse, error: DamagedCopyError): void => json(res, 409, { error: { code: "damaged_copy", message: error.message }, files: error.files });

/**
 * Story so-16, forget by link:
 * - GET /api/forget?link=: what goes with it, said before anything is removed.
 * - POST /api/forget {link, leave?}: removes it from the record, the index, the files, the chats,
 *   the training set and this folder's backups, and keeps it out. A mirror hides it here; GigRadar keeps it.
 */
async function forgetRoute(req: IncomingMessage, res: ServerResponse, opts: ServerOptions, searchParams: URLSearchParams): Promise<void> {
  if (!fs.existsSync(twinDbPath(opts.home))) throw new AppError(409, "no_twin", "There is no twin yet.");
  const input = ForgetInput.safeParse(req.method === "POST" ? await readJson(req, 100_000, "a link") : { link: searchParams.get("link") ?? "" });
  if (!input.success) return fail(res, 400, "bad_request", "Say which document, recording or piece of writing to forget.");
  try {
    if (req.method === "POST") {
      await prepareSoundForget(opts.home, input.data.link);
      return json(res, 200, { forgotten: true, goes: forget(opts.home, input.data.link, { leave: input.data.leave ?? [] }) });
    }
    return json(res, 200, whatGoes(opts.home, input.data.link));
  } catch (error) {
    if (error instanceof ForgetError) return error.code === "not_found" ? fail(res, 404, "not_found", `${error.message}.`) : fail(res, 400, "bad_request", "Forget takes a document, a recording or a piece of writing.");
    if (error instanceof DamagedCopyError) return damagedCopy(res, error);
    throw decisionError(error);
  }
}

const AddQuery = z.object({ name: z.string().trim().min(1).max(400), as: z.enum(["document", "transcript"]).optional() });
const TextInput = z.object({ name: z.string().max(400).optional(), text: z.string().min(1).max(2_000_000), as: z.enum(["document", "transcript"]).optional() }).strict();
const PageInput = z.object({ url: z.string().trim().min(1).max(2048) }).strict();
const LinesInput = z.object({ from: z.number().int().positive(), to: z.number().int().positive().optional(), change: ChangeSchema }).strict();
const SpeakerInput = z.object({ speaker: z.string().trim().min(1).max(400) }).strict();
const RECORDING_CHOICE = /^\/api\/recordings\/(\d+)\/(speaker|unname|release|hold)$/;
const DOCUMENT_LINES = /^\/api\/documents\/(\d+)\/suggest$/;
const DOCUMENT_READ = /^\/api\/documents\/(\d+)\/read$/;

/** Reads the request's body as bytes, at most `max`. Null when it was too big. */
function readBytes(req: IncomingMessage, max: number): Promise<Buffer | null> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size <= max) chunks.push(chunk);
    });
    req.on("end", () => resolve(size > max ? null : Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

/** A file that could not be read says why in Sosia's words; the rest is said as for any change. */
function addError(error: unknown): AppError {
  if (error instanceof ReadError) return badRequest(error.message);
  if (error instanceof DecisionError && /^No one called/.test(error.message)) return badRequest(`${error.message}.`);
  return decisionError(error);
}

/**
 * Story ap-09, adding material. Each file is sent on its own, so one that
 * fails never stops the others:
 * - POST /api/documents?name=&as=document|transcript: the file's bytes as they are. A zip that is
 *   not a Word file is a LinkedIn export (ap-22): its roles, skills, education and publications become suggestions.
 * - POST /api/documents/text: pasted text, {name, text, as}.
 * - POST /api/documents/<id>/suggest: lines the owner marked, {from, to, change}, as a suggestion.
 * - POST /api/documents/<id>/read: the owner's model reads it and suggests (ap-21); `{ ok: false, error }` when it cannot.
 * - POST /api/recordings/<id>/speaker|unname {speaker}, /release, /hold: the owner's choices on a recording.
 * - GET /api/documents/<id>: the whole document, line by line, for marking. Documents open at a line through /api/open.
 * Nothing here makes a fact; a suggestion waits for the owner's yes.
 */
async function addRoute(req: IncomingMessage, res: ServerResponse, opts: ServerOptions, pathname: string, searchParams: URLSearchParams): Promise<void> {
  if (!fs.existsSync(twinDbPath(opts.home))) throw new AppError(409, "no_twin", "There is no twin yet.");
  try {
    if (pathname === "/api/documents") {
      if (!/^application\/octet-stream\s*(;|$)/i.test(req.headers["content-type"] ?? "")) return fail(res, 415, "bad_request", "Send the file as it is.");
      const query = AddQuery.safeParse(Object.fromEntries(searchParams));
      if (!query.success) return fail(res, 400, "bad_request", "Say the file's name.");
      const bytes = await readBytes(req, MAX_FILE_BYTES);
      if (bytes === null) return fail(res, 413, "bad_request", "That file is too big. Sosia takes files up to 50 MB.");
      // A zip that is not a Word file is read as a LinkedIn export (ap-22): only its four parts, never the zip.
      if (query.data.as !== "transcript" && isZipNotWord(query.data.name, bytes)) return json(res, 200, addLinkedIn(opts.home, { name: query.data.name, bytes }));
      return json(res, 200, await addFile(opts.home, { name: query.data.name, bytes, ...(query.data.as ? { as: query.data.as } : {}) }));
    }
    if (pathname === "/api/documents/text") {
      const input = TextInput.safeParse(await readJson(req, 4 * 1024 * 1024, "pasted text"));
      if (!input.success) return fail(res, 400, "bad_request", "That is not text to add.");
      const name = input.data.name?.trim() || (input.data.as === "transcript" ? "Pasted transcript" : "Pasted text");
      return json(res, 200, input.data.as === "transcript" ? addTranscript(opts.home, { name, text: input.data.text }) : addText(opts.home, { name, text: input.data.text }));
    }
    if (pathname === "/api/documents/page") {
      const input = PageInput.safeParse(await readJson(req, 16 * 1024, "a web address"));
      if (!input.success) return fail(res, 400, "bad_request", "Type a web address starting with https://.");
      return json(res, 200, await addPage(opts.home, input.data.url, { ...(opts.pageRequest ? { request: opts.pageRequest } : {}), ...(opts.pageLookup ? { lookup: opts.pageLookup } : {}) }));
    }
    const lines = DOCUMENT_LINES.exec(pathname);
    if (lines) {
      const input = LinesInput.safeParse(await readJson(req, 16 * 1024, "marked lines"));
      if (!input.success) return fail(res, 400, "bad_request", "That is not a suggestion from marked lines.");
      const said = suggestFromLines(opts.home, { document: Number(lines[1]), from: input.data.from, ...(input.data.to ? { to: input.data.to } : {}), change: input.data.change });
      if (said === "refused") return fail(res, 400, "bad_request", "Those lines are not in that document.");
      return json(res, 200, { state: said });
    }
    const reading = DOCUMENT_READ.exec(pathname);
    if (reading) {
      const { setting, problem } = savedModel(opts.home);
      // Without a model, marking lines by hand still works.
      if (!setting) return json(res, 200, { ok: false, error: { code: "no_model", message: problem ?? "No model is chosen yet. Choose one in the settings, or mark the lines yourself." } });
      try {
        return json(res, 200, { ok: true, ...(await modelReads(opts.home, Number(reading[1]), clientFor(opts, setting))) });
      } catch (error) {
        if (!(error instanceof ModelError)) throw error;
        return json(res, 200, { ok: false, error: await heimdallElse({ code: error.code, message: error.message }, setting, opts) });
      }
    }
    const choice = RECORDING_CHOICE.exec(pathname);
    if (choice) {
      const id = Number(choice[1]);
      const which = choice[2]!;
      if (which === "release") {
        const released = releaseRecording(opts.home, id);
        // Answers given while an interview was held get their suggestions now (so-24).
        catchUp(opts.home, id);
        return json(res, 200, released);
      }
      if (which === "hold") return json(res, 200, holdRecording(opts.home, id));
      const input = SpeakerInput.safeParse(await readJson(req, 4096, "a speaker"));
      if (!input.success) return fail(res, 400, "bad_request", "Say which speaker.");
      return json(res, 200, which === "speaker" ? nameSpeaker(opts.home, id, input.data.speaker) : unnameSpeaker(opts.home, id, input.data.speaker));
    }
  } catch (error) {
    throw error instanceof AppError ? error : addError(error);
  }
  return fail(res, 404, "not_found", "Nothing is here.");
}

/** The question an answer or a skip is about, as it was shown. */
const Turn = z.number().int().min(0);
const QUESTION_STEPS = {
  start: z.object({ depth: z.enum(["early_career", "mid_career", "staff_exec"]).optional(), topic: z.enum(["outside"]).optional() }).strict(),
  answer: z.object({ text: z.string().trim().min(1).max(ANSWER_MAX_CHARS), pasted: z.boolean().optional(), moveOn: z.boolean().optional(), turn: Turn, about: z.object({ kind: z.enum(CAREER_NODE_KINDS).optional(), name: z.string().trim().min(1).max(200) }).strict().optional() }).strict(),
  skip: z.object({ turn: Turn }).strict(),
  "skip-chapter": z.object({ turn: Turn }).strict(),
  "keep-going": z.object({}).strict(),
  pause: z.object({}).strict(),
  resume: z.object({}).strict(),
  "wrap-up": z.object({}).strict(),
  "take-back": z.object({}).strict(),
  read: z.object({ recording: z.number().int().positive().optional() }).strict(),
} as const;
const QUESTIONS_HERE = /^\/api\/questions\/(gigradar\/)?(\d+)$/;
/** Twins whose answers are being read right now: one reading at a time, so no answer is sent twice. */
const readingAnswers = new Set<string>();

/**
 * Story so-24, the career interview. Code asks; what an answer shows waits for the owner's yes.
 * - GET /api/questions: the depth guessed, the interview that goes on or is paused, and past ones.
 * - GET /api/questions/<recording>, /api/questions/gigradar/<id>: one interview, to read.
 * - POST /api/questions/{answer,skip,skip-chapter} {turn}: `turn` names the question as it was shown; when another one waits by now, nothing is changed.
 * - POST /api/questions/{start,answer,skip,skip-chapter,keep-going,pause,resume,wrap-up,take-back}: one step; gives the
 *   same view back, with `yes` (suggestions the owner said yes to from an answer now taken back) or `waiting`.
 * - POST /api/questions/read {recording?}: the owner's model reads the answers nobody read, of a finished interview too; `{ ok: false, error }` when it cannot.
 * A mirror only shows: GigRadar asks until the switch.
 */
async function questionsRoute(req: IncomingMessage, res: ServerResponse, opts: ServerOptions, pathname: string): Promise<void> {
  if (!fs.existsSync(twinDbPath(opts.home))) throw new AppError(409, "no_twin", "There is no twin yet.");
  const look = <T>(work: (db: DatabaseSync) => T): T => withTwin(opts.home, work).value;
  if (req.method === "GET") {
    if (pathname === "/api/questions") return json(res, 200, { ...look((db) => questionsView(db)), model: savedModel(opts.home).setting !== null });
    const one = QUESTIONS_HERE.exec(pathname);
    const shown = one && look((db) => (one[1] ? openGigradarInterview(db, Number(one[2])) : viewInterview(db, Number(one[2]))));
    return shown ? json(res, 200, shown) : fail(res, 404, "not_found", "That interview is not here.");
  }
  const which = pathname.slice("/api/questions/".length) as keyof typeof QUESTION_STEPS;
  if (req.method !== "POST" || !Object.hasOwn(QUESTION_STEPS, which)) return fail(res, 404, "not_found", "Nothing is here.");
  const input = QUESTION_STEPS[which].safeParse(await readJson(req, 128 * 1024, "an answer"));
  if (!input.success) return fail(res, 400, "bad_request", which === "answer" ? `That is not an answer: send its words, up to ${ANSWER_MAX_CHARS} characters, with the turn of its question.` : which === "skip" || which === "skip-chapter" ? "Say which question: send its turn." : "That is not a step of an interview.");
  if (look((db) => getMeta(db, "mode")) !== "own") throw new AppError(409, "mirror", "This twin is a mirror: GigRadar asks until the switch, so no interview starts here.");
  const view = (recording: number) => ({ interview: look((db) => viewInterview(db, recording)) });
  const current = (): number => {
    const open = look((db) => openInterview(db));
    if (!open) throw new AppError(404, "not_found", "No interview is going. Start one first.");
    return open.recording;
  };
  try {
    if (which === "start") {
      const { depth, topic } = input.data as z.infer<typeof QUESTION_STEPS.start>;
      return json(res, 200, view(startInterview(opts.home, { ...(depth ? { depth } : {}), ...(topic ? { topic } : {}) })));
    }
    if (which === "read") {
      const recording = (input.data as z.infer<typeof QUESTION_STEPS.read>).recording ?? current();
      if (!look((db) => viewInterview(db, recording))) return fail(res, 404, "not_found", "That interview is not here.");
      const { setting, problem } = savedModel(opts.home);
      if (!setting) return json(res, 200, { ok: false, error: { code: "no_model", message: problem ?? "Reading an answer needs a model. Your answers are kept, and can be searched." }, ...view(recording) });
      if (readingAnswers.has(opts.home)) return fail(res, 409, "busy", "Your model is still reading. Wait for it to finish.");
      readingAnswers.add(opts.home);
      try {
        // The owner's own words, in their own window, so the owner's claude command may read them.
        return json(res, 200, { ok: true, ...(await readAnswers(opts.home, recording, clientFor(opts, setting))), ...view(recording) });
      } catch (error) {
        if (!(error instanceof ModelError)) throw error;
        return json(res, 200, { ok: false, error: await heimdallElse({ code: error.code, message: error.message }, setting, opts), ...view(recording) });
      } finally {
        readingAnswers.delete(opts.home);
      }
    }
    const recording = current();
    let also: { yes?: number[]; waiting?: number } = {};
    if (which === "answer") {
      const { text, pasted, moveOn, about, turn } = input.data as z.infer<typeof QUESTION_STEPS.answer>;
      answerQuestion(opts.home, { text, turn, ...(pasted ? { pasted } : {}), ...(moveOn ? { moveOn } : {}), ...(about ? { about: { name: about.name, ...(about.kind ? { kind: about.kind } : {}) } } : {}) });
    } else if (which === "skip") skipQuestion(opts.home, (input.data as z.infer<typeof QUESTION_STEPS.skip>).turn);
    else if (which === "skip-chapter") skipChapter(opts.home, (input.data as z.infer<typeof QUESTION_STEPS.skip>).turn);
    else if (which === "keep-going") keepGoing(opts.home);
    else if (which === "pause") pauseInterview(opts.home);
    else if (which === "resume") resumeInterview(opts.home);
    else if (which === "wrap-up") also = wrapUp(opts.home);
    else also = { yes: takeBackAnswer(opts.home).yes };
    return json(res, 200, { ...view(recording), ...also });
  } catch (error) {
    throw error instanceof AppError ? error : decisionError(error);
  }
}

const IntakeInput = z
  .object({
    folders: z.array(z.object({ path: z.string().trim().min(1).max(4096), as: z.enum(FOLDER_KINDS) }).strict()).max(200),
    refuse: z.array(z.string().trim().min(1).max(4096)).max(200),
  })
  .strict();

/**
 * Story so-09, the folders new material lands from. The lists sit in the
 * twin's folder, never in twin.db:
 * - GET /api/intake: the folders read and the folders never read.
 * - PUT /api/intake {folders, refuse}: the owner's lists, whole.
 * - POST /api/intake/sync: reads what is new in them now ("Read now").
 */
async function intakeRoute(req: IncomingMessage, res: ServerResponse, opts: ServerOptions, pathname: string): Promise<void> {
  if (!fs.existsSync(twinDbPath(opts.home))) throw new AppError(409, "no_twin", "There is no twin yet.");
  if (pathname === "/api/intake" && req.method === "GET") return json(res, 200, readIntake(opts.home));
  if (pathname === "/api/intake" && req.method === "PUT") {
    const input = IntakeInput.safeParse(await readJson(req, 256 * 1024, "the folder lists"));
    if (!input.success) return fail(res, 400, "bad_request", "That is not a list of folders.");
    try {
      return json(res, 200, saveIntake(opts.home, input.data));
    } catch (error) {
      return fail(res, 400, "bad_request", error instanceof Error && /whole path|holds/.test(error.message) ? error.message : "Those folders could not be kept.");
    }
  }
  if (pathname === "/api/intake/status" && req.method === "GET") return json(res, 200, intakeStatus(opts.home));
  if (pathname === "/api/intake/sync" && req.method === "POST") {
    try {
      const db = openForRequest(opts.home);
      try { if (getMeta(db, "mode") !== "own") throw new MirrorError(); } finally { db.close(); }
      return json(res, 202, startIntakeRead(opts.home, { signal: opts.soundSignal }));
    } catch (error) {
      throw error instanceof AppError ? error : decisionError(error);
    }
  }
  return fail(res, 404, "not_found", "Nothing is here.");
}

const NotesListInput = z.object({ folder: z.string().trim().min(1).max(4096) }).strict();
const NotesReadInput = z.object({ folder: z.string().trim().min(1).max(4096), notes: z.array(z.string().trim().min(1).max(4096)).max(500), program: z.string().trim().min(1).max(100).optional() }).strict();

/**
 * Story rt-20, notes other programs keep about the owner:
 * - POST /api/notes/list {folder}: lists only titles and dates, storing nothing.
 * - POST /api/notes/read {folder, notes, program?}: keeps ticked notes as documents and suggests what is new.
 */
async function notesRoute(req: IncomingMessage, res: ServerResponse, opts: ServerOptions, pathname: string): Promise<void> {
  if (!fs.existsSync(twinDbPath(opts.home))) throw new AppError(409, "no_twin", "There is no twin yet.");
  if (pathname === "/api/notes/list" && req.method === "POST") {
    const input = NotesListInput.safeParse(await readJson(req, 64 * 1024, "the notes folder"));
    if (!input.success) return fail(res, 400, "bad_request", "Give the notes folder's whole path.");
    try {
      return json(res, 200, listNotesFolder(opts.home, input.data.folder));
    } catch (error) {
      if (error instanceof AppError) throw error;
      if (error instanceof MirrorError || error instanceof BusyError || knownProblem(error)) throw decisionError(error);
      if (error instanceof NotesError) return fail(res, 400, "bad_request", error.message);
      return fail(res, 400, "bad_request", "That notes folder could not be opened.");
    }
  }
  if (pathname === "/api/notes/read" && req.method === "POST") {
    const input = NotesReadInput.safeParse(await readJson(req, 256 * 1024, "the ticked notes"));
    if (!input.success) return fail(res, 400, "bad_request", "Choose the notes to read.");
    try {
      return json(res, 200, readTickedNotes(opts.home, input.data));
    } catch (error) {
      if (error instanceof AppError) throw error;
      if (error instanceof ForgottenError) return fail(res, 409, "forgotten", error.message);
      if (error instanceof MirrorError || error instanceof BusyError || knownProblem(error)) throw decisionError(error);
      if (error instanceof NotesError) return fail(res, 400, "bad_request", error.message);
      return fail(res, 400, "bad_request", "Those notes could not be read.");
    }
  }
  return fail(res, 404, "not_found", "Nothing is here.");
}

/**
 * Story rt-24, one-click setup for local speech transcription tools:
 * - GET /api/speech/setup: what is installed, what will be downloaded, from where, size, licences.
 * - POST /api/speech/setup: starts downloading and verifying pinned tools into tools/.
 */
async function speechSetupRoute(req: IncomingMessage, res: ServerResponse, opts: ServerOptions): Promise<void> {
  if (!fs.existsSync(twinDbPath(opts.home))) throw new AppError(409, "no_twin", "There is no twin yet.");
  if (req.method === "GET") return json(res, 200, speechSetupStatus(opts.home));
  if (req.method === "POST") {
    const db = openForRequest(opts.home);
    try { if (getMeta(db, "mode") !== "own") throw new MirrorError(); } finally { db.close(); }
    const status = startSpeechSetup(opts.home, { signal: opts.soundSignal });
    return json(res, status.running ? 202 : 200, status);
  }
  return fail(res, 404, "not_found", "Nothing is here.");
}

/** While these run, the folder is being replaced: nothing but the status is answered. An import or a backup leaves the twin readable. */
const HOLDS_THE_FOLDER: ReadonlySet<LockWhat> = new Set(["restore", "upgrade", "switch"]);
/** The largest backup the window takes in. */
export const MAX_RESTORE_BYTES = 8 * 1024 ** 3;
/** Messages from backup.ts that hold no path, and may be shown as they are. */
const SAYABLE = [/^This folder already holds a twin/, /^This file is not a Sosia backup/, /^This backup (is damaged|holds no twin|was made by a newer Sosia)/, /^The backup did not read back whole/, /^There is no twin here/];
function backupError(error: unknown): AppError {
  if (error instanceof BusyError) return new AppError(409, "busy", error.message);
  if (error instanceof UpgradeHeldError) return new AppError(409, "gone_back", error.message);
  const message = error instanceof Error ? error.message : "";
  if (!SAYABLE.some((said) => said.test(message))) return new AppError(500, "internal", "The backup or restore did not finish. Nothing was changed.");
  const words = message.endsWith(".") ? message : `${message}.`;
  if (/already holds a twin|no twin here/.test(message)) return new AppError(409, "bad_request", words);
  if (/newer Sosia/.test(message)) return new AppError(409, "newer_format", words);
  return new AppError(400, "bad_request", words);
}

function updateSay(found: Look | { looked: false; why: "unreachable" }, version: string): { looked: boolean; why?: string; upToDate?: boolean; version: string; say: string; offer?: { version: string; kind: string; summary: string; changes: string[]; breaks: { plain: string }[] } } {
  if (!found.looked && found.why === "unreachable") return { looked: false, why: "unreachable", version, say: "Can't reach releases." };
  if (!found.looked) return { looked: false, why: found.why, version, say: found.why === "off" ? "Updates are off." : "No update key yet." };
  if (found.upToDate) return { looked: true, upToDate: true, version, say: `Sosia ${version} is up to date.` };
  const { manifest: _signed, ...offer } = found.offer;
  return { looked: true, upToDate: false, version, say: offer.kind === "breaking" ? `Sosia ${offer.version} changes how things work.` : `Sosia ${offer.version} is out.`, offer: { version: offer.version, kind: offer.kind, summary: offer.summary, changes: offer.changes, breaks: offer.breaks.map((b) => ({ plain: b.plain })) } };
}

const HOUR = 60 * 60 * 1000;

/** What the window tells on every screen: a release being fetched, ready, or waiting for the owner. */
type UpdateNotice = { state: "getting" | "ready" | "reopen" | "asks" | "shown"; version: string };

/** The result and the work in flight are separate: a failed look can be tried
 * later, while an installed release stays visible until this process ends. */
function desktopUpdates(opts: ServerOptions, busy: (allowed: number) => boolean, beginRestart: (value: boolean) => void) {
  const current = opts.updates?.current ?? process.env.SOSIA_PACKAGE;
  const kind = packageKindOf(current, process.env.SOSIA_PACKAGE_KIND);
  const address = opts.updates?.address ?? process.env.SOSIA_RELEASES ?? RELEASES;
  const get: Get = opts.updates?.get ?? ((url) => fetch(url, { signal: AbortSignal.timeout(120_000) }));
  let pending: Offer | undefined;
  let approved: Offer | undefined;
  let installed = false;
  let notice: UpdateNotice | undefined;
  /** What was said of the release set aside, said again while it is. */
  let failed: { version: string; view: Record<string, unknown> } | undefined;
  let latest: Record<string, unknown> | undefined;
  let closed = false;
  let presentUntil = 0;
  const schedule: ReturnType<typeof updateSchedule<Record<string, unknown>>> = updateSchedule({
    home: opts.home,
    automatic: kind !== "none" && !process.env.SOSIA_UPDATE_PROBE,
    enabled: () => !installed && updatesOn(opts.home) && !twinUpgradeHeld(opts.home),
    check: async (manual): Promise<Record<string, unknown>> => {
      const version = installedVersion();
      const base = { on: updatesOn(opts.home), package: kind };
      const approval = approved;
      approved = undefined;
      let offered: string | undefined;
      try {
        const found: Look = approval && base.on ? { looked: true, upToDate: false, offer: approval }
          : await lookForRelease({ installed: version, on: base.on, key: opts.updates?.key ?? readUpdateKey(), get, address });
        const view = { ...base, ...updateSay(found, version) };
        if (!found.looked || found.upToDate || closed || !updatesOn(opts.home)) {
          notice = pending = undefined;
          return latest = view;
        }
        const release = offered = found.offer.version;
        // It did not go in a while ago, and was told then. The same file would do the same.
        if (!manual && schedule.isAside(release)) {
          notice = pending = undefined;
          return latest = failed?.version === release ? failed.view : { ...view, say: `Sosia ${release} is out, but could not be installed. It will try again later.` };
        }
        // Its copy of the data needs the folder: nothing large is fetched before that is free.
        if ((kind === "appimage" || kind === "app") && lockHolder(opts.home)) {
          const asks = found.offer.kind === "breaking";
          pending = asks ? found.offer : undefined;
          notice = asks ? { state: "asks", version: release } : undefined;
          return latest = { ...view, waiting: asks, say: `Sosia ${release} is out. It can be installed when what runs in your twin's folder is done.` };
        }
        if ((kind === "appimage" || kind === "app") && (approval || found.offer.kind === "easy")) notice = { state: "getting", version: release };
        const outcome = await installRelease({
          offer: found.offer, agreed: !!approval, kind, current, dataDir: opts.home, get, address, stillWanted: () => !closed && !twinUpgradeHeld(opts.home),
        });
        installed = outcome.installed;
        // Turned off while it was being looked at.
        if (!installed && !updatesOn(opts.home)) {
          notice = pending = undefined;
          return latest = view;
        }
        pending = outcome.waiting ? found.offer : undefined;
        notice = installed ? { state: opts.onUpdateRestart ? "ready" : "reopen", version: release }
          : outcome.waiting ? { state: "asks", version: release }
          : outcome.shown ? { state: "shown", version: release } : undefined;
        if (outcome.returned) {
          schedule.setAside(release, 24 * HOUR);
          failed = { version: release, view: { ...view, ...outcome } };
        }
        return latest = { ...view, ...outcome, ...(installed ? {
          say: `Restart to use ${found.offer.version}`,
          restartAvailable: !!opts.onUpdateRestart,
          ...(!opts.onUpdateRestart ? { how: "Quit Sosia and open the installed copy to use this version. This process cannot restart itself." } : {}),
        } : {}) };
      } catch (error) {
        notice = pending = undefined;
        // A folder in use, a closing app or a switch turned off says nothing about the release.
        if (offered && !(error instanceof BusyError) && !(error instanceof UpdateError && error.code === "not_accepted")) {
          schedule.setAside(offered, error instanceof UpdateError && error.code === "unreachable" ? HOUR : 24 * HOUR);
        }
        if (error instanceof UpdateError && error.code === "unreachable") {
          latest = { ...base, ...updateSay({ looked: false, why: "unreachable" }, version) };
          if (offered) failed = { version: offered, view: latest };
          return latest;
        }
        latest = { ...base, version, say: "Sosia could not install this release. It will try again later." };
        if (offered) failed = { version: offered, view: latest };
        return latest;
      }
    },
  });
  if (kind !== "none" && !process.env.SOSIA_UPDATE_PROBE) void schedule.run();
  const restart = async (automatic: boolean) => {
    beginRestart(true);
    const accepted = await opts.onUpdateRestart?.(automatic).catch(() => false);
    if (!accepted) {
      beginRestart(false);
      // The shell says no to the owner's own press only when the file it would start is gone.
      if (!automatic) latest = { ...latest, how: "Sosia did not restart: its file is not where it was when it started. Put it back, or quit Sosia and open it from where it is now. It keeps working until then." };
    }
    else route.close();
  };
  const quiet = setInterval(() => {
    if (installed && updatesOn(opts.home) && !twinUpgradeHeld(opts.home) && opts.onUpdateRestart && opts.updateWindowVisible?.() === false && Date.now() >= presentUntil && !busy(0)) {
      void restart(true);
    }
  }, 30_000);
  quiet.unref();
  const route = async (req: IncomingMessage, res: ServerResponse, remote: boolean) => {
    if (req.method === "PUT") {
      const body = await readJson(req, 200, "the update switch") as { on?: unknown } | null;
      if (typeof body?.on !== "boolean") return fail(res, 400, "bad_request", "Say on, true or false.");
      setUpdates(opts.home, body.on);
      pending = approved = undefined;
      if (!installed) notice = undefined;
      if (body.on) await schedule.run();
    } else if (req.method === "POST") {
      const body = await readJson(req, 200, "the update action") as { agree?: unknown; version?: unknown; look?: unknown; restart?: unknown; present?: unknown } | null;
      if (body?.present === true) {
        presentUntil = Date.now() + 90_000;
        // Another device of the owner's does not restart this computer's app from a notice.
        return json(res, 200, { present: true, ...(notice && !remote && (installed || updatesOn(opts.home)) ? { update: notice } : {}) });
      }
      if (body?.restart === true) {
        if (!installed || !opts.onUpdateRestart) return fail(res, 409, "bad_request", "This copy cannot restart itself.");
        if (busy(1)) return fail(res, 409, "busy", "Something is still running. Try restarting when it is done.");
        beginRestart(true);
        // Also when the window is gone before the answer: otherwise Sosia would say "restarting" and never do it.
        let begun = false;
        const begin = () => {
          if (begun) return;
          begun = true;
          void restart(false);
        };
        res.once("finish", begin);
        res.once("close", begin);
        if (res.destroyed) begin();
        return json(res, 200, { ...latest, say: "Restarting Sosia…", how: undefined });
      }
      if (pending && body?.agree === true && body.version === pending.version) {
        await schedule.run();
        // Still the release that was agreed to, and updates still on. The yes is for this one try and is never kept.
        if (pending?.version === body.version && updatesOn(opts.home)) {
          approved = pending;
          pending = undefined;
          try { await schedule.run(true); } finally { approved = undefined; }
        }
      } else if (body?.look === true) await schedule.run(true);
    }
    if (req.method === "GET" && kind !== "none") await schedule.run();
    const on = updatesOn(opts.home);
    return json(res, 200, { ...(latest ?? {
      looked: false, version: installedVersion(),
      say: kind === "none" ? "This copy runs from the command line or a checkout. Look now to see releases; install and restart it yourself." : "Sosia looks for a new release every five minutes while it is open.",
    }), ...(!on && !installed ? { say: "Updates are off.", offer: undefined, waiting: false } : {}), on, package: kind });
  };
  route.close = () => { closed = true; schedule.stop(); clearInterval(quiet); };
  return route;
}

/** POST /api/backup: a backup of the whole folder but the left-out list (backup.ts), kept in its backups folder and sent as a download. */
async function backupRoute(res: ServerResponse, opts: ServerOptions): Promise<void> {
  let made: Awaited<ReturnType<typeof makeBackup>>;
  try {
    made = await makeBackup({ home: opts.home });
  } catch (error) {
    throw backupError(error);
  }
  const bytes = fs.readFileSync(made.file);
  send(res, 200, bytes, "application/octet-stream", { "Content-Disposition": `attachment; filename="${path.basename(made.file).replace(/[^\w.-]/g, "-")}"` });
}

/** Writes the request's body to a file, at most `max` bytes. False when it was too big. */
function bodyToFile(req: IncomingMessage, file: string, max: number): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const out = fs.createWriteStream(file, { flags: "wx", mode: 0o600 });
    let size = 0;
    let tooBig = false;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > max) tooBig = true;
      if (tooBig) return;
      if (!out.write(chunk)) {
        req.pause();
        out.once("drain", () => req.resume());
      }
    });
    req.on("end", () => out.end(() => resolve(!tooBig)));
    req.on("error", (error) => out.destroy(error));
    out.on("error", reject);
  });
}

/** POST /api/restore[?replace=1]: the backup's bytes in, the folder put back from them. The twin there is kept aside, whole. */
async function restoreRoute(
  req: IncomingMessage,
  res: ServerResponse,
  opts: ServerOptions,
  searchParams: URLSearchParams,
  paperLook: { stop: () => Promise<void>; restart: (home: string) => Promise<void> },
  closingSignal: AbortSignal,
): Promise<void> {
  if (twinUpgradeHeld(opts.home)) throw new AppError(409, "gone_back", new UpgradeHeldError().message);
  if (!/^application\/octet-stream\s*(;|$)/i.test(req.headers["content-type"] ?? "")) return fail(res, 415, "bad_request", "Send the backup file as it is.");
  const holder = lockHolder(opts.home);
  if (holder) throw new AppError(409, "busy", new BusyError(holder).message);
  const incoming = path.join(opts.home, BACKUPS_DIR, `.incoming-${process.pid}-${randomBytes(6).toString("hex")}.part`);
  fs.mkdirSync(path.dirname(incoming), { recursive: true, mode: 0o700 });
  try {
    if (!(await bodyToFile(req, incoming, MAX_RESTORE_BYTES))) return fail(res, 413, "bad_request", "That file is too big to be a Sosia backup.");
    if (twinUpgradeHeld(opts.home)) throw new AppError(409, "gone_back", new UpgradeHeldError().message);
    let report: Awaited<ReturnType<typeof restoreBackup>>;
    const replace = flag.parse(searchParams.get("replace") ?? undefined) ?? false;
    let stoppedReading = false;
    let stoppedPaperLook = false;
    let restartedPaperLook = false;
    let restored = false;
    try {
      letKeyGo();
      // This app's own reading ends first; what it was reading belongs to the twin that goes aside.
      if (replace) {
        await stopIntakeRead(opts.home);
        await shutdownReading(opts.home);
        stoppedReading = true;
        await paperLook.stop();
        stoppedPaperLook = true;
      }
      report = await restoreBackup({ file: incoming, home: opts.home, replace });
      restored = true;
      followHolds(opts.home);
      try { closeStoppedPasses(opts.home); } catch { /* the restored twin opens all the same */ }
      await paperLook.restart(opts.home);
      restartedPaperLook = true;
    } catch (error) {
      if (stoppedPaperLook && !restartedPaperLook) await paperLook.restart(opts.home);
      if (stoppedReading && !restored && !closingSignal.aborted && process.env.SOSIA_UPDATE_PROBE !== "1" && needsResume(opts.home)) {
        try {
          const { setting } = savedModel(opts.home);
          resumeReading(opts.home, setting ? clientFor(opts, setting) : null);
        } catch {
          /* leave backupError as the thrown error */
        }
      }
      throw backupError(error);
    }
    json(res, 200, report);
  } finally {
    fs.rmSync(incoming, { force: true });
  }
}

/** Ends what this app itself does with the twin's folder, before the twin in it becomes another one (rt-87). Gives what begins it again. */
async function restOwnWork(opts: ServerOptions, paperLook: { stop: () => Promise<void>; restart: (home: string) => Promise<void> }, closingSignal: AbortSignal): Promise<(changed: boolean) => Promise<void>> {
  const { home } = opts;
  letKeyGo();
  await stopIntakeRead(home);
  await shutdownReading(home);
  await paperLook.stop();
  return async (changed) => {
    if (changed) {
      try { followHolds(home); } catch { /* the twin opens all the same */ }
      try { closeStoppedPasses(home); } catch { /* the twin opens all the same */ }
    }
    await paperLook.restart(home);
    if (closingSignal.aborted || process.env.SOSIA_UPDATE_PROBE === "1" || !needsResume(home)) return;
    try {
      const { setting } = savedModel(home);
      resumeReading(home, setting ? clientFor(opts, setting) : null);
    } catch {
      /* reading stays stopped; Add says so */
    }
  };
}

const DraftInput = z.object({ text: z.string().min(1).max(20_000), side: sideId.optional(), meanIt: z.boolean().optional() });

/**
 * POST /api/drafts/check (story ap-12): a draft in, what does not fit out.
 * The tone check by the side's plain rules, and the owner's model reading it
 * when one is chosen; "I mean it" switches the tone check off. The check on
 * facts and on pieces from other sides always runs. Nothing is written, the
 * draft comes back as it went in, and it goes nowhere but the owner's model.
 */
async function draftRoute(req: IncomingMessage, res: ServerResponse, opts: ServerOptions): Promise<void> {
  const parsed = DraftInput.safeParse(await readJson(req, 96 * 1024, "a draft"));
  if (!parsed.success) return fail(res, 400, "bad_request", "That is not a draft. Send its text, up to 20000 characters.");
  const { text, meanIt } = parsed.data;
  let side: { id: number; name: string; tone: string } | null = null;
  let choices: DatabaseSync | null = null;
  if (parsed.data.side !== undefined) {
    choices = openChoicesForRequest(opts.home);
    side = getSide(choices, parsed.data.side);
    if (!side) {
      choices.close();
      return fail(res, 404, "not_found", "That side is not there any more.");
    }
  }
  let db: DatabaseSync | null = null;
  try {
    if (fs.existsSync(twinDbPath(opts.home))) db = openForRequest(opts.home);
    const look: (link: string) => LinkLook = db ? lookInTwin(db, side && choices ? sideLimit(db, choices, side.id) : undefined) : () => ({ state: "unknown", why: "there is no twin yet" });
    const claims = checkDraftClaims(text, look);
    db?.close();
    db = null;
    choices?.close();
    choices = null;
    const { setting } = savedModel(opts.home);
    const tone = await checkTone(text, side ? { name: side.name, tone: side.tone } : { name: "", tone: "" }, { reader: setting && !meanIt ? clientFor(opts, setting) : null, ...(meanIt ? { meanIt } : {}) });
    return json(res, 200, { draft: text, claims, tone });
  } finally {
    db?.close();
    choices?.close();
  }
}

/** What one server keeps between requests: whether the owner is looking at the made-up twin. Never kept on disk, so a new start is the owner's own again. */
interface Looking {
  demo: string;
  on: boolean;
}

const NameInput = z.object({ name: z.string().max(400) });
const ThemeInput = z.object({ theme: z.enum(THEMES) });

/**
 * First run (story ap-02). POST /api/twin makes the owner's twin from a name;
 * POST /api/demo looks at the made-up twin, DELETE /api/demo leaves it and
 * deletes its folder; POST /api/opening says the opening film was seen;
 * GET, PUT /api/theme {theme: system | light | dark} is the window's light or dark (theme.ts).
 * All are the owner's own, also while the made-up twin is looked at.
 * Undefined when the route is none of these.
 */
async function firstRunRoute(req: IncomingMessage, res: ServerResponse, opts: ServerOptions, looking: Looking, pathname: string): Promise<void | undefined> {
  const own = opts.home;
  if (pathname === "/api/twin" && req.method === "POST") {
    const parsed = NameInput.safeParse(await readJson(req, 4 * 1024, "a name"));
    if (!parsed.success) throw badRequest("Give the name your documents and transcripts use.");
    const holder = lockHolder(own);
    if (holder) throw new AppError(409, "busy", new BusyError(holder).message);
    try {
      makeOwnTwin(own, parsed.data.name);
    } catch (error) {
      if (!(error instanceof FirstRunError)) throw error;
      throw new AppError(fs.existsSync(twinDbPath(own)) ? 409 : 400, "bad_request", error.message);
    }
    // The owner's own twin is here now: the made-up one goes.
    if (looking.on) {
      looking.on = false;
      letKeyGo();
      dropDemo(looking.demo, own);
    }
    const { value } = withTwin(own, status);
    return json(res, 201, { twin: value });
  }
  if (pathname === "/api/demo" && req.method === "POST") {
    if (fs.existsSync(twinDbPath(own))) throw new AppError(409, "bad_request", "You have a twin of your own. The made-up one is for before it exists.");
    try {
      readyDemo(looking.demo, own);
    } catch (error) {
      if (error instanceof FirstRunError) throw new AppError(409, "bad_request", error.message);
      throw error;
    }
    looking.on = true;
    letKeyGo();
    return json(res, 200, { demo: true });
  }
  if (pathname === "/api/demo" && req.method === "DELETE") {
    const deleted = looking.on && dropDemo(looking.demo, own);
    looking.on = false;
    letKeyGo();
    return json(res, 200, { demo: false, deleted });
  }
  if (pathname === "/api/opening" && req.method === "POST") {
    markOpeningSeen(own);
    return json(res, 200, { opening: "seen" });
  }
  if (pathname === "/api/theme" && req.method === "GET") return json(res, 200, { theme: themeOf(own) });
  if (pathname === "/api/theme" && req.method === "PUT") {
    const parsed = ThemeInput.safeParse(await readJson(req, 1024, "a theme"));
    if (!parsed.success) throw badRequest("Choose system, light or dark.");
    return json(res, 200, { theme: setTheme(own, parsed.data.theme) });
  }
  return undefined;
}

/** voice.db for one request, or null when it was never made and `make` is false. Errors name no path. */
function voiceFor(home: string, make: boolean): DatabaseSync | null {
  if (!make && !fs.existsSync(voicePath(home))) return null;
  try {
    return openVoice(home);
  } catch (error) {
    if (error instanceof VoiceStoreError) {
      if (error.newer) throw new AppError(409, "newer_format", "Your cards were kept by a newer Sosia. Update Sosia to use them.");
      throw new AppError(409, "bad_request", "The cards file in the twin's folder is not one Sosia wrote.");
    }
    throw error;
  }
}

const cardId = z.number().int().positive();
// In a round dealt the one way an answer names the version it is about (half 0 or 1) and says yes or no.
const half = z.union([z.literal(0), z.literal(1)]).optional();
const VOICE_INPUT = {
  fits: z.object({ card: cardId, half: z.union([z.literal(0), z.literal(1)]), audience: z.enum(AUDIENCES), marked: z.boolean() }),
  answer: z.object({ card: cardId, answer: z.enum([...ANSWERS, ...HALF_ANSWERS]), half }),
  fix: z.object({ card: cardId, words: z.string().max(MAX_WORDS), half }),
  typing: z.object({ card: cardId, words: z.string().max(MAX_WORDS) }),
  change: z.object({ card: cardId, answer: z.enum([...CHANGES, ...HALF_CHANGES]), words: z.string().max(MAX_WORDS).nullable().optional(), half }),
  style: z.object({ style: z.enum(STYLES as [string, ...string[]]) }),
};
const VOICE_BODY = 2 * MAX_WORDS * 4 + 1024;

/**
 * The cards about how the owner sounds (story vt-01). They write voice.db
 * only; the twin is never opened. Every answer is stored before the reply.
 * - GET /api/voice/round: the latest round where it was left ({round: null, waiting} before the first).
 * - POST /api/voice/round: deals the next five when the latest round has ended.
 * - POST /api/voice/answer {card, answer: first | second | neither | later}; in a round dealt the
 *   one way (vt-06) {card, half: 0 | 1, answer: yes | no | later}.
 * - POST /api/voice/fits {card, half, audience: work | friends, marked}: a mark independent of the answer.
 * - POST /api/voice/fix {card, words, half?}: the owner's own words are the answer.
 * - PUT /api/voice/typing {card, words}: the words of a fix while they are typed.
 * - POST /api/voice/undo: takes back the latest step.
 * - POST /api/voice/change {card, answer, words?, half?}: changes an earlier answer.
 * - GET /api/voice/style, PUT /api/voice/style {style: hand | both | one | mix}: how cards are shown,
 *   from the next round on.
 * - GET /api/voice/earlier: earlier answers, the latest first.
 * Voices and test cards are named only for rounds that have ended.
 */
async function voiceRoute(req: IncomingMessage, res: ServerResponse, opts: ServerOptions, pathname: string): Promise<void> {
  const where = `${req.method} ${pathname}`;
  const body = async <T extends z.ZodType>(schema: T): Promise<z.infer<T>> => {
    const parsed = schema.safeParse(await readJson(req, VOICE_BODY, "an answer"));
    if (!parsed.success) throw badRequest();
    return parsed.data;
  };
  const known = new Set(["POST /api/voice/fits", "GET /api/voice/round", "POST /api/voice/round", "POST /api/voice/answer", "POST /api/voice/fix", "PUT /api/voice/typing", "POST /api/voice/undo", "POST /api/voice/change", "GET /api/voice/earlier", "GET /api/voice/style", "PUT /api/voice/style"]);
  if (!known.has(where)) return fail(res, 404, "not_found", "Nothing is here.");
  const input =
    where === "POST /api/voice/answer" ? await body(VOICE_INPUT.answer)
    : where === "POST /api/voice/fits" ? await body(VOICE_INPUT.fits)
    : where === "POST /api/voice/fix" ? await body(VOICE_INPUT.fix)
    : where === "PUT /api/voice/typing" ? await body(VOICE_INPUT.typing)
    : where === "POST /api/voice/change" ? await body(VOICE_INPUT.change)
    : where === "PUT /api/voice/style" ? await body(VOICE_INPUT.style)
    : null;
  const reading = req.method === "GET";
  // Nothing is made before a deck came in: with no voice.db there is no card to answer.
  const db = voiceFor(opts.home, !reading && where !== "POST /api/voice/round" && where !== "PUT /api/voice/style");
  if (!db && where === "PUT /api/voice/style") return fail(res, 409, "bad_request", "There are no cards yet, so there is nothing to show.");
  if (!db) return json(res, 200, where === "GET /api/voice/style" ? { style: "hand" } : reading && where === "GET /api/voice/earlier" ? { items: [] } : { round: null, waiting: 0 });
  try {
    // Before the first round, what waits is still told: the menu offers the cards only when there are some.
    const none = () => ({ round: null, waiting: cardCounts(db).waiting });
    switch (where) {
      case "GET /api/voice/round":
        return json(res, 200, roundNow(db) ?? none());
      case "POST /api/voice/round":
        return json(res, 200, startRound(db) ?? none());
      case "GET /api/voice/earlier":
        return json(res, 200, { items: earlierAnswers(db) });
      case "GET /api/voice/style":
        return json(res, 200, { style: styleOf(db) });
      case "PUT /api/voice/style": {
        const { style } = input as z.infer<typeof VOICE_INPUT.style>;
        return json(res, 200, { style: setStyle(db, style as (typeof STYLES)[number]) });
      }
      case "POST /api/voice/undo":
        return json(res, 200, undoStep(db));
      case "POST /api/voice/answer": {
        const { card, answer, half } = input as z.infer<typeof VOICE_INPUT.answer>;
        return json(res, 200, answerCard(db, card, answer, { half }));
      }
      case "POST /api/voice/fits": {
        const { card, half, audience, marked } = input as z.infer<typeof VOICE_INPUT.fits>;
        return json(res, 200, { fits: markFit(db, card, half, audience, marked) });
      }
      case "POST /api/voice/fix": {
        const { card, words, half } = input as z.infer<typeof VOICE_INPUT.fix>;
        return json(res, 200, fixCard(db, card, words, { half }));
      }
      case "PUT /api/voice/typing": {
        const { card, words } = input as z.infer<typeof VOICE_INPUT.typing>;
        keepTyping(db, card, words);
        return json(res, 200, { kept: words.length > 0 });
      }
      default: {
        const { card, answer, words, half } = input as z.infer<typeof VOICE_INPUT.change>;
        return json(res, 200, changeAnswer(db, card, answer, words ?? null, { half }));
      }
    }
  } catch (error) {
    if (error instanceof CardError) throw error.kind === "not_found" ? notFound(error.message) : new AppError(error.kind === "bad" ? 400 : 409, "bad_request", error.message);
    throw error;
  } finally {
    db.close();
  }
}

const FIRST_RUN = new Set(["/api/twin", "/api/demo", "/api/opening", "/api/theme"]);

/** Where Sosia's tailnet name stands, asked of Vulcan's front door; Sosia runs no tailnet connection of its own. */
export const TAILNET_COMMAND = "vulcan local-names tailnet on sosia";

/** Sosia's tailnet address while the front door has it up and the owner said yes; null otherwise. */
async function tailnetAddressNow(place: TailnetPlace & { name: string | null }, enabled: boolean): Promise<string | null> {
  if (!enabled || !place.name || !place.id) return null;
  const view = await tailnetView(place.name, { dir: place.dir });
  return view?.state === "ready" && view.host ? `https://${view.host}` : null;
}

async function devicesView(home: string, pairing: PairingManager, place: TailnetPlace & { name: string | null }) {
  const config = readDevices(home);
  const view = place.name && place.id ? await tailnetView(place.name, { dir: place.dir }) : null;
  const address = config.enabled && view?.state === "ready" && view.host ? `https://${view.host}` : null;
  const old = config.old || oldNodeLeft(home)
    ? {
        mode: config.old?.mode ?? "node",
        // Only for the owner's own computer: the exact command that takes the old entry out of Tailscale.
        commandOff: config.old?.mode === "host" && config.old.servePort ? `tailscale serve --https=${config.old.servePort} off` : null,
      }
    : null;
  return {
    enabled: config.enabled,
    address,
    // What the front door says: null when no front door runs (Vulcan is not there, or too old).
    tailnet: view ? { state: view.state, message: view.message } : null,
    name: place.name,
    command: place.name ? TAILNET_COMMAND.replace(/sosia$/, place.name) : null,
    old,
    devices: config.devices.map(toPublicDevice),
    pairing: pairing.active(),
  };
}

async function handle(
  req: IncomingMessage,
  res: ServerResponse,
  ownOpts: ServerOptions,
  port: number,
  looking: Looking,
  place: TailnetPlace & { name: string | null },
  updateRoute: ReturnType<typeof desktopUpdates>,
  pairing: PairingManager,
  paperLook: { stop: () => Promise<void>; restart: (home: string) => Promise<void> },
  closingSignal: AbortSignal,
): Promise<void> {
  // While the owner looks at the made-up twin, every read and write goes to its folder.
  // Requests already in progress keep their original folder across a change.
  const current = ownOpts;
  ownOpts = { ...current };
  const opts = looking.on ? { ...ownOpts, home: looking.demo } : ownOpts;
  const devicesConfig = readDevices(ownOpts.home);
  let url: URL;
  try {
    url = new URL(req.url ?? "/", `http://${ADDRESS}:${port}`);
  } catch {
    return fail(res, 400, "bad_request", "That address is not one Sosia understands.");
  }
  const { pathname, searchParams } = url;
  // Native MCP clients need not send Origin; a supplied Origin is still checked.
  const checked = checkPlace(req, port, place.name, place.id ? place : null);
  if (checked.refused) return fail(res, checked.refused.status, checked.refused.code, checked.refused.message);
  // A request through the tailnet: the front door vouched for a person on the owner's tailnet, nothing more.
  // It gets the window and, with a paired device's key, the twin, but not what belongs to this computer.
  const remote = checked.remote !== null;
  if (remote && !devicesConfig.enabled) return fail(res, 403, "forbidden", "Sosia is not turned on for your other devices. Turn it on in Settings on the computer Sosia runs on.");
  if (pathname === "/mcp") {
    for (const [name, value] of Object.entries(SAFETY_HEADERS)) res.setHeader(name, value);
    const token = /^Bearer ([^\s]+)$/i.exec(req.headers.authorization ?? "")?.[1];
    const neighbour = neighbourForToken(opts.home, token);
    if (!neighbour || !neighbour.on) {
      if (neighbour) noteAsked(opts.home, neighbour.id, "HTTP: switched off, nothing was read");
      return fail(res, 401, "forbidden", "An enabled neighbour's bearer token is required.");
    }
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST");
      return fail(res, 405, "bad_request", "Use MCP Streamable HTTP POST requests.");
    }
    const holder = lockHolder(opts.home);
    if (holder && HOLDS_THE_FOLDER.has(holder.what)) return fail(res, 409, "busy", new BusyError(holder).message);
    const body = await readJson(req, 64 * 1024, "the MCP request");
    const server = buildServer(opts.home, undefined, { as: neighbour.name, token });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    noteAsked(opts.home, neighbour.id, "HTTP: connected");
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, body);
    } finally {
      await server.close();
    }
    return;
  }
  if (req.method === "GET" && pathname === "/healthz") return json(res, 200, { ok: true });
  if (pathname.startsWith("/connect/") && opts.links && !looking.on) {
    if (!fs.existsSync(twinDbPath(opts.home)) || lockHolder(opts.home)) return json(res, 409, { error: "unavailable" });
    const body = req.method === "POST" && pathname !== "/connect/end" ? await readJson(req, 8192, "a request") : undefined;
    const reply = await opts.links.external(opts.home, req.method ?? "", pathname, req.headers, body, remote);
    return json(res, reply.status, reply.body);
  }
  const api = pathname === "/api" || pathname.startsWith("/api/");
  if (req.method === "GET" && !api) return serveWindowFile(res, opts.files ?? WINDOW_FILES, pathname);
  if (remote && pathname === "/api/start") return fail(res, 403, "forbidden", "That code is for the computer Sosia runs on. Pair this device in Settings there.");
  if (req.method === "POST" && pathname === "/api/start") return trade(req, res, opts.session, opts.onTraded);
  if (req.method === "POST" && pathname === "/api/devices/pair") {
    if (!devicesConfig.enabled) return fail(res, 403, "forbidden", "Pairing is not turned on.");
    const raw = await readJson(req, 4096, "the pairing code");
    const body = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
    const code = typeof body.code === "string" ? body.code : "";
    if (!pairing.redeem(code)) return fail(res, 403, "forbidden", "That pairing code is wrong, expired, or was used already.");
    const added = addDevice(ownOpts.home, body.name);
    return json(res, 201, added);
  }
  const noKey = checkKey(req, opts.session.key, remote ? (token) => Boolean(verifyDeviceKey(ownOpts.home, token)) : undefined);
  if (noKey) return fail(res, noKey.status, noKey.code, noKey.message);
  // A lost phone must not be able to pair another device, or to look which there are, before the owner removes it.
  if (remote && (pathname === "/api/devices" || pathname.startsWith("/api/devices/"))) return fail(res, 403, "forbidden", "Your devices are managed on the computer Sosia runs on.");
  if (pathname === "/api/neighbours/mcp" && req.method === "GET") {
    const tailnet = await tailnetAddressNow(place, devicesConfig.enabled);
    return json(res, 200, { local: `http://127.0.0.1:${port}/mcp`, tailnet: tailnet ? `${tailnet}/mcp` : null, command: remote ? null : mcpCommand(opts.home) });
  }
  if (pathname === "/api/devices" && req.method === "GET") return json(res, 200, await devicesView(ownOpts.home, pairing, place));
  if (pathname === "/api/devices/enable" && req.method === "POST") {
    setDevicesEnabled(ownOpts.home, true);
    return json(res, 200, await devicesView(ownOpts.home, pairing, place));
  }
  if (pathname === "/api/devices/disable" && req.method === "POST") {
    // From now on Sosia refuses its tailnet name, whatever the front door does.
    pairing.clear();
    setDevicesEnabled(ownOpts.home, false);
    return json(res, 200, await devicesView(ownOpts.home, pairing, place));
  }
  if (pathname === "/api/devices/old" && req.method === "DELETE") {
    forgetOldTailnet(ownOpts.home);
    return json(res, 200, await devicesView(ownOpts.home, pairing, place));
  }
  if (pathname === "/api/devices/code" && req.method === "POST") {
    const config = readDevices(ownOpts.home);
    if (!config.enabled) return fail(res, 409, "bad_request", "Turn on \"On my other devices\" first.");
    return json(res, 200, pairing.issue());
  }
  const deviceMatch = /^\/api\/devices\/([0-9a-f-]{36})$/.exec(pathname);
  if (deviceMatch) {
    const id = deviceMatch[1]!;
    if (req.method === "PUT") {
      const raw = await readJson(req, 4096, "the device name");
      const body = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
      const updated = renameDevice(ownOpts.home, id, body.name);
      if (!updated) return fail(res, 404, "not_found", "That device is not paired.");
      return json(res, 200, { device: updated });
    }
    if (req.method === "DELETE") {
      if (!removeDevice(ownOpts.home, id)) return fail(res, 404, "not_found", "That device is not paired.");
      return json(res, 200, { removed: true });
    }
  }
  const holder = lockHolder(opts.home);
  const desktop = opts.desktop;
  if ((!desktop || looking.on) && pathname === "/api/desktop" && req.method === "GET") return json(res, 200, null);
  if (desktop && !looking.on && pathname.startsWith("/api/desktop")) {
    const view = () => ({ home: opts.home, ...desktop.view() });
    if (pathname === "/api/desktop" && req.method === "GET") return json(res, 200, view());
    if (pathname === "/api/desktop/pick" && req.method === "POST") {
      try {
        const home = await desktop.pick(looking.demo);
        if (!home) return json(res, 200, {});
        await shutdownReading(current.home);
        await paperLook.stop();
        current.home = home;
        try { followHolds(home); } catch { /* the picked twin opens all the same */ }
        try { settleAtStart(home); } catch { /* the same: the next write does it */ }
        try { closeStoppedPasses(home); } catch { /* the picked twin opens all the same */ }
        await paperLook.restart(home);
        if (!closingSignal.aborted && process.env.SOSIA_UPDATE_PROBE !== "1" && needsResume(home)) {
          const { setting } = savedModel(home);
          resumeReading(home, setting ? clientFor(current, setting) : null);
        }
        letKeyGo();
        if (current.links && place.name) current.links = appConnections(current.localNamesDir ?? registryDir(), { id: current.links.self.id, name: place.name, version: packageVersion() });
        current.session = new Session();
        looking.on = false;
        return json(res, 200, { key: current.session.key });
      } catch {
        return fail(res, 400, "bad_request", "Sosia couldn’t open a twin here. Choose a folder with a twin.db from this version of Sosia.");
      }
    }
    const change = /^\/api\/desktop\/(menu|login|background)$/.exec(pathname);
    if (change && (req.method === "PUT" || req.method === "DELETE")) {
      try {
        desktop.set(change[1] as "menu" | "login" | "background", req.method === "PUT");
        return json(res, 200, view());
      } catch {
        return fail(res, 400, "bad_request", "Sosia couldn’t change this setting. Check your permissions and try again.");
      }
    }
  }
  if (FIRST_RUN.has(pathname)) {
    if (holder && HOLDS_THE_FOLDER.has(holder.what)) return fail(res, 409, "busy", new BusyError(holder).message);
    if ((await firstRunRoute(req, res, ownOpts, looking, pathname)) === undefined && !res.headersSent) return fail(res, 404, "not_found", "Nothing is here.");
    return;
  }
  if (pathname === "/api/status" && req.method === "GET") {
    const busy = holder ? { what: holder.what, since: holder.since } : null;
    // A restore stopped in its swap: the names of the folders beside this one that hold the old twin. Read only; nothing is deleted.
    const stopped = unfinishedRestores(opts.home).map((found) => path.basename(found.folder));
    // First run: whether the made-up twin is shown, and whether the opening film was ever played on this computer.
    const extra = { ...(stopped.length ? { restoreStopped: stopped } : {}), ...(looking.on ? { demo: true } : {}), ...(openingSeen(ownOpts.home) ? {} : { opening: "new" }) };
    if (!fs.existsSync(twinDbPath(opts.home))) return json(res, 200, { twin: null, busy, ...extra });
    // The window counts what Waiting lists besides facts beside the twin's status; the door's status stays as it is.
    const withWaiting = (db: DatabaseSync) => {
      const twinId = getMeta(db, "twin_id"), noLevelShown = levelsNotShown(db);
      return { ...status(db), ...(noLevelShown ? { levelsNotShown: noLevelShown } : {}), hiddenFacts: hiddenFacts(db).all, suggestionsWaiting: countWaiting(db), ...(twinId ? { twinId } : {}) };
    };
    let read: ReturnType<typeof withTwin<ReturnType<typeof withWaiting>>>;
    try {
      read = withTwin(opts.home, withWaiting);
    } catch (error) {
      if (error instanceof AppError && error.code === "gone_back") throw error;
      // Mid-restore or mid-upgrade the twin may not open; the window still hears what runs.
      if (busy) return json(res, 200, { twin: null, busy, ...extra });
      if (stopped.length) return json(res, 200, { twin: null, busy, ...extra });
      throw error;
    }
    return json(res, 200, { twin: read.value, busy, ...extra }, read.importedAt ? { "Sosia-Imported-At": read.importedAt } : {});
  }
  // Before the folder's lock is looked at: while a switch runs this says how far it is.
  if (pathname === "/api/own" || pathname === "/api/own/back") return ownRoute(req, res, { home: opts.home, demo: looking.on, rest: () => restOwnWork(opts, paperLook, closingSignal) }, pathname, Boolean(remote));
  if (holder && HOLDS_THE_FOLDER.has(holder.what)) return fail(res, 409, "busy", new BusyError(holder).message);
  if (pathname === "/api/update" && (req.method === "GET" || req.method === "POST" || req.method === "PUT")) return updateRoute(req, res, Boolean(remote));
  if (pathname.startsWith("/api/upgrade/")) return upgradeRoute(req, res, opts, pathname, Boolean(remote));
  if (pathname === "/api/backup/automatic" && (req.method === "GET" || req.method === "PUT")) {
    if (remote) return fail(res, 403, "forbidden", "Choose the backup folder on this computer.");
    if (req.method === "GET") return json(res, 200, readAutomaticBackup(opts.home));
    if (looking.on) return fail(res, 409, "forbidden", "Leave the made-up twin before choosing a backup folder.");
    const input = await readJson(req, 8192, "a backup folder") as { destination?: unknown } | null;
    if (!input || typeof input.destination !== "string") return fail(res, 400, "bad_request", "Give the full path of an existing backup folder.");
    try { return json(res, 200, setAutomaticBackupDestination(opts.home, input.destination)); }
    catch (error) {
      if (error instanceof BusyError) return fail(res, 409, "busy", error.message);
      if (isBusy(error)) throw error;
      return fail(res, 400, "bad_request", "Choose an existing, writable backup folder outside the twin's folder.");
    }
  }
  if (pathname === "/api/backup" && req.method === "POST") return backupRoute(res, opts);
  if (pathname === "/api/restore" && req.method === "POST") return restoreRoute(req, res, opts, searchParams, paperLook, closingSignal);
  if (pathname === "/api/model" || pathname === "/api/model/keys" || pathname === "/api/model/state" || pathname === "/api/model/try") return modelRoute(req, res, opts, url, Boolean(remote));
  if (pathname === "/api/chat" && req.method === "POST") return chatRoute(req, res, opts);
  if (pathname.startsWith("/api/voice/")) return voiceRoute(req, res, opts, pathname);
  if (pathname === "/api/chats" || pathname.startsWith("/api/chats/")) return chatsRoute(req, res, opts, pathname, searchParams);
  if (pathname === "/api/sides" || pathname.startsWith("/api/sides/")) return sidesRoute(req, res, opts, pathname, searchParams);
  if (pathname === "/api/seen" || pathname.startsWith("/api/seen/")) return seenRoute(req, res, opts, pathname, searchParams);
  if (pathname === "/api/public" || pathname === "/api/public/about") return publicRoute(req, res, opts, pathname);
  if (pathname === "/api/site" || pathname.startsWith("/api/site/")) return siteRoute(req, res, opts, pathname);
  if (pathname === "/api/neighbours/connections" && opts.links && !looking.on && (req.method === "GET" || req.method === "POST")) {
    const body = req.method === "POST" ? await readJson(req, 4096, "a connection") : undefined;
    const result = await opts.links.owner(opts.home, body, await tailnetAddressNow(place, devicesConfig.enabled));
    if (result.status >= 400) return fail(res, result.status, "bad_request", "Couldn’t connect. Check the app, address and permissions and try again.");
    return json(res, result.status, result.body);
  }
  if (pathname === "/api/neighbour-drafts" && req.method === "GET") return json(res, 200, { pairs: draftPairs(opts.home) });
  const draftPair = /^\/api\/neighbour-drafts\/([0-9a-f-]{36})$/.exec(pathname);
  if (draftPair && req.method === "POST") {
    const input = z.object({ decision: z.enum(["yes", "no"]) }).safeParse(await readJson(req, 1024, "a decision"));
    if (!input.success) return fail(res, 400, "bad_request", "Choose yes or no.");
    let decided: boolean;
    try {
      decided = decideDraftPair(opts.home, draftPair[1]!, input.data.decision);
    } catch (error) {
      throw decisionError(error);
    }
    if (!decided) throw notFound("That draft pair is no longer there.");
    return json(res, 200, { pairs: draftPairs(opts.home) });
  }
  if (draftPair && req.method === "DELETE") {
    try {
      forget(opts.home, `sosia:draft/${draftPair[1]}`);
    } catch (error) {
      if (error instanceof ForgetError) throw notFound("That draft pair is no longer there.");
      if (error instanceof DamagedCopyError) return damagedCopy(res, error);
      throw decisionError(error);
    }
    return json(res, 200, { pairs: draftPairs(opts.home) });
  }
  if (pathname === "/api/neighbours" || pathname.startsWith("/api/neighbours/")) return neighboursRoute(req, res, opts, pathname);
  if (pathname === "/api/drafts/check" && req.method === "POST") return draftRoute(req, res, opts);
  if (pathname.startsWith("/api/suggestions/")) return suggestionsRoute(req, res, opts, pathname);
  if (pathname === "/api/questions" || pathname.startsWith("/api/questions/")) return questionsRoute(req, res, opts, pathname);
  if (pathname === "/api/facts/yes" || pathname === "/api/facts/no" || pathname === "/api/facts/life") return factsRoute(req, res, opts, pathname);
  if (pathname === "/api/career-cards") return careerCardsRoute(req, res, opts, searchParams);
  if (pathname === "/api/career-cards/next") return careerCardsRoute(req, res, opts, searchParams, true);
  if (pathname === "/api/career-cards/answer-question") return cardQuestionsRoute(req, res, opts);
  if (pathname === "/api/career-cards/questions") return openQuestionsRoute(req, res, opts, searchParams);
  if (pathname === "/api/same-name") return sameNameRoute(req, res, opts);
  if (pathname === "/api/review") return reviewRoute(req, res, opts, searchParams);
  if (pathname === "/api/forget" && (req.method === "GET" || req.method === "POST")) return forgetRoute(req, res, opts, searchParams);
  if (pathname === "/api/intake" || pathname === "/api/intake/sync" || pathname === "/api/intake/status") return intakeRoute(req, res, opts, pathname);
  if (pathname === "/api/notes/list" || pathname === "/api/notes/read") return notesRoute(req, res, opts, pathname);
  if (pathname === "/api/speech/setup") return speechSetupRoute(req, res, opts);
  if (pathname === "/api/hardly-shown" || pathname.startsWith("/api/hardly-shown/")) return hardlyShownRoute(req, res, opts, pathname);
  if (pathname === "/api/pages/list" || pathname === "/api/pages/take") return pagesRoute(req, res, opts, pathname);
  if (pathname === "/api/papers" || pathname.startsWith("/api/papers/")) return papersRoute(req, res, opts, pathname, searchParams, Boolean(remote));
  if (pathname === "/api/reading" || pathname.startsWith("/api/reading/")) return readingRoute(req, res, { home: opts.home, clientFor: (setting) => clientFor(opts, setting) }, pathname);
  if (pathname === "/api/auto" || pathname.startsWith("/api/auto/")) return passesRoute(req, res, opts, pathname, searchParams);
  if (pathname === "/api/spans" || pathname.startsWith("/api/spans/")) return spansRoute(req, res, opts, pathname, searchParams);
  if (pathname === "/api/opened" || pathname.startsWith("/api/opened/")) return openedRoute(req, res, opts, pathname);
  if (pathname === "/api/say-where" || pathname.startsWith("/api/say-where/")) return sayWhereRoute(req, res, opts, pathname, searchParams);
  if (pathname === "/api/join" || pathname.startsWith("/api/join/")) return joinRoute(req, res, opts, pathname, searchParams);
  if (pathname === "/api/certificate" || pathname.startsWith("/api/certificate/")) return certificateRoute(req, res, opts, pathname);
  if (req.method === "POST" && (pathname === "/api/documents" || pathname.startsWith("/api/documents/") || RECORDING_CHOICE.test(pathname))) return addRoute(req, res, opts, pathname, searchParams);
  if (req.method !== "GET") return fail(res, 404, "not_found", "Nothing is here.");

  if (pathname === "/api/search") {
    const { q, ...which } = parse(QUERIES.find, searchParams);
    const { value, importedAt } = await withTwinAsync(opts.home, (db) => search(db, q, { ...defined(which), meaning: meaningFor(opts.home), home: opts.home }));
    return json(res, 200, value, importedAt ? { "Sosia-Imported-At": importedAt } : {});
  }
  const recording = /^\/api\/recordings\/([^/]+)$/.exec(pathname);
  const document = /^\/api\/documents\/([^/]+)$/.exec(pathname);
  const read: Read | undefined = document
    ? (db) => {
        if (!/^\d+$/.test(document[1]!)) throw badRequest();
        const found = readDocument(db, Number(document[1]));
        if (!found) throw notFound();
        return found;
      }
    : recording
    ? (db, p) => {
        if (!/^\d+$/.test(recording[1]!)) throw badRequest();
        const { show } = parse(QUERIES.recording, p);
        const found = readRecording(db, Number(recording[1]), show ? { show } : {});
        if (!found) throw notFound();
        return found;
      }
    : READS[pathname];
  if (!read) return fail(res, 404, "not_found", "Nothing is here.");
  const { value, importedAt } = withTwin(opts.home, (db) => read(db, searchParams));
  json(res, 200, value, importedAt ? { "Sosia-Imported-At": importedAt } : {});
}

export interface ServerOptions {
  soundSignal?: AbortSignal;
  port?: number;
  /** How long the owner has changed nothing before an automatic backup starts. */
  backupQuietMs?: number;
  onUpdateRestart?: (automatic: boolean) => Promise<boolean>;
  updateWindowVisible?: () => boolean;
  /** Signed release source for desktop integration tests. */
  updates?: { current: string; key: NonNullable<ReturnType<typeof readUpdateKey>>; get: Get; address: string };
  desktop?: ReturnType<typeof installed>;
  home: string;
  session: Session;
  /** The window's built files; WINDOW_FILES by default. */
  files?: string;
  /** Told which code was traded, so the start page can go. */
  onTraded?: (which: "page" | "typed") => void;
  /** Where Ollama is looked for; 127.0.0.1:11434 by default. */
  ollamaAddress?: string;
  /** Where Heimdall is looked for; 127.0.0.1:4870 by default. */
  heimdallAddress?: string;
  /** In place of the global fetch for the owner's website (ap-31), for tests. */
  siteFetch?: typeof globalThis.fetch;
  /** In place of global fetch/lookup for the owner's own web pages (rt-19), for tests. */
  pageRequest?: PageRequest;
  pageLookup?: PageLookup;
  /** In place of the global fetch for models, for tests. */
  fetch?: typeof globalThis.fetch;
  /** Makes the client for a saved setting; for tests, a scripted model. */
  modelClient?: (setting: ModelSetting) => ModelClient;
  /** Makes the chat's engine for a saved setting; for tests, a scripted one. engineFor() by default. */
  chatEngine?: (setting: ModelSetting) => Engine;
  /** How the owner's claude command is started; `claude` on the PATH by default. Tests give a stand-in. */
  claude?: ClaudeCommand;
  /** Where the made-up twin is put while the owner looks at it; demoHome() by default, never inside `home`. */
  demoHome?: string;
  /** Base local name to register in the per-user running-apps list (e.g. "sosia"); omitted or false to skip. */
  localName?: string | false;
  /** Override the per-user local-names folder (tests and packaging). */
  localNamesDir?: string;
  installConfig?: string;
  links?: ReturnType<typeof appConnections>;
  /** Override the pairing manager (tests). */
  pairing?: PairingManager;
  /** Test-only: lets automatic-acceptance routes run while PASSES_OPEN stays false. Never set in production. */
  passesOpen?: boolean;
}

export interface AppServer {
  address: string;
  port: number;
  url: string;
  localName: string | null;
  namedUrl: string | null;
  close: () => Promise<void>;
}

function packageVersion(): string | null {
  try {
    const pkg = JSON.parse(fs.readFileSync(fileURLToPath(new URL("../../package.json", import.meta.url)), "utf8")) as { version?: unknown };
    return typeof pkg.version === "string" ? pkg.version : null;
  } catch {
    return null;
  }
}

export async function startServer(opts: ServerOptions): Promise<AppServer> {
  let port = 0;
  let activeName: string | null = null;
  const demo = path.resolve(opts.demoHome ?? demoHome());
  const initial = opts.home;
  opts = { ...opts, home: opts.desktop?.resolve(initial, demo) ?? initial };
  const own = path.resolve(opts.home);
  // Reject a nested configuration. Resolve links only on demo operations so a
  // broken or redirected demo never prevents opening an existing owner.
  if (demo === own || demo.startsWith(own + path.sep)) throw new Error("The made-up twin needs a folder of its own, outside the twin's.");
  // A twin stopped while it was being made leaves files beside twin.db; they go before anything is read.
  if (opts.home === initial) clearHalfMade(opts.home);
  // What a stop or an earlier version left behind in the writing store. A twin that cannot be read says so on its own screens.
  try { followHolds(opts.home); } catch { /* the app opens all the same */ }
  try { settleAtStart(opts.home); } catch { /* the same: the next write does it */ }
  // Any automatic pass left "running" by a process that is gone becomes "stopped" so a new pass can run (rt-67).
  try { closeStoppedPasses(opts.home); } catch { /* the app opens all the same */ }
  const looking: Looking = { demo, on: false };
  let activeRequests = 0;
  let restarting = false;
  const busy = (allowed: number) => restarting || activeRequests > allowed || !!lockHolder(opts.home) || !!lockHolder(demo);
  const updateRoute = desktopUpdates(opts, busy, (value) => { restarting = value; });
  const pairing = opts.pairing ?? new PairingManager();
  let closing = false;
  // Filled in once Sosia is on the local-names list; until then nothing is taken as from the tailnet.
  const place: TailnetPlace & { name: string | null } = { name: null, id: null };
  const stopReading = new AbortController();
  opts.soundSignal = stopReading.signal;
  let paperLookHandle: { stop: () => Promise<void> } | null = null;
  let paperLookQueue: Promise<void> = Promise.resolve();
  let paperLookDeferredHome: string | null = null;
  const runPaperLook = (work: () => Promise<void>): Promise<void> => {
    const next = paperLookQueue.then(work, work);
    paperLookQueue = next.catch(() => {});
    return next;
  };
  const stopCurrentPaperLook = async (): Promise<void> => {
    const active = paperLookHandle;
    paperLookHandle = null;
    paperLookDeferredHome = null;
    await active?.stop();
  };
  const startCurrentPaperLook = (home: string): void => {
    if (closing || process.env.SOSIA_UPDATE_PROBE === "1") return;
    paperLookHandle = startPaperLook(home, {
      onOlder: () => {
        if (!closing && opts.home === home) paperLookDeferredHome = home;
      },
    });
  };
  const paperLook = {
    stop: () => runPaperLook(stopCurrentPaperLook),
    restart: (home: string) =>
      runPaperLook(async () => {
        await stopCurrentPaperLook();
        startCurrentPaperLook(home);
      }),
    afterRequest: (home: string) => {
      if (paperLookDeferredHome !== home || closing || process.env.SOSIA_UPDATE_PROBE === "1") return;
      if (!isPaperLookReady(home)) return;
      paperLookDeferredHome = null;
      void paperLook.restart(home);
    },
  };
  let mutations: Promise<void> = Promise.resolve();
  let lastChange = Date.now();
  let quietSince = lastChange;
  const server = http.createServer((req, res) => {
    if (closing) { res.writeHead(503); res.end(); return; }
    if (restarting) return fail(res, 503, "busy", "Sosia is restarting.");
    activeRequests += 1;
    const changes = req.method !== "GET" && req.method !== "HEAD";
    if (changes) lastChange = Date.now();
    // The owner's tap waits for the moment a backup holds the folder; it is never answered with "busy" by our own backup.
    const run = async () => {
      if (changes) await backupLetsGo(opts.home);
      await handle(req, res, opts, port, looking, place, updateRoute, pairing, paperLook, stopReading.signal);
      paperLook.afterRequest(opts.home);
    };
    const serial = req.method !== "GET" && /^\/api\/(devices|desktop)(?:\/|$)/.test(req.url ?? "");
    const result = serial ? mutations.then(run) : run();
    if (serial) mutations = result.catch(() => {});
    result.catch((error: unknown) => {
      if (res.headersSent) return res.destroy();
      if (error instanceof AppError) return fail(res, error.status, error.code, error.message);
      const known = knownProblem(error);
      if (known) return fail(res, 409, known.code, known.message);
      if (isBusy(error)) return fail(res, 409, "busy", new BusyError(null).message);
      // Never the error's own text: it may hold a path or a record.
      fail(res, 500, "internal", "Something went wrong in Sosia.");
    }).finally(() => { activeRequests -= 1; });
  });
  const listenOn = (wanted: number) =>
    new Promise<void>((resolve, reject) => {
      const onError = (err: Error) => reject(err);
      server.once("error", onError);
      server.listen(wanted, ADDRESS, () => {
        server.off("error", onError);
        resolve();
      });
    });
  if (opts.port !== undefined) {
    try { await listenOn(opts.port); } catch (error) { updateRoute.close(); throw error; }
  } else {
    await listenOn(0);
  }
  if (process.env.SOSIA_UPDATE_PROBE !== "1" && fs.existsSync(opts.home)
    && fs.readdirSync(opts.home).some(name => /^\.pending-sound-[a-f0-9]{64}$/.test(name))) {
    startIntakeRead(opts.home, { resume: true, signal: stopReading.signal });
  }
  if (process.env.SOSIA_UPDATE_PROBE !== "1") {
    startCurrentPaperLook(opts.home);
    if (needsResume(opts.home)) {
      const { setting } = savedModel(opts.home);
      resumeReading(opts.home, setting ? clientFor(opts, setting) : null);
    }
  }
  const address = server.address() as AddressInfo;
  port = address.port;
  const directOrigin = `http://${ADDRESS}:${port}`;

  let entry: LocalNameEntry | null = null;
  let localNamesDir: string | undefined;
  let cleanup: (() => void) | null = null;
  if (opts.localName) {
    localNamesDir = opts.localNamesDir ?? registryDir();
    try {
      const chosen = await pickName(opts.localName, { dir: localNamesDir });
      activeName = chosen;
      entry = await register(
        chosen,
        // Sosia asks for its own key at its tailnet name too: a paired device's (Vulcan's docs/local-names.md, section 9).
        {
          id: installId(initial, opts.installConfig),
          url: directOrigin,
          version: packageVersion(),
          health: "/healthz",
          connect: "/connect",
          tailnet: "own-sign-in",
        },
        { dir: localNamesDir },
      );
      Object.assign(place, { name: chosen, id: entry.id, dir: localNamesDir });
      opts.links = appConnections(localNamesDir, { id: entry.id, name: chosen, version: entry.version });
      cleanup = () => {
        if (entry) unregister(entry.name, entry.id, { dir: localNamesDir });
      };
      process.once("exit", cleanup);
    } catch {
      // If claiming a local name fails, Sosia still runs at its direct address.
      activeName = null;
      entry = null;
    }
  }

  // Follow the selected owner folder, never the demo. Shutdown cancels publication
  // without waiting for an unavailable destination to finish its pending I/O.
  const stopBackingUp = new AbortController();
  let backupFlight: Promise<unknown> = Promise.resolve();
  let backingUp = false;
  const backUpAutomatically = () => {
    if (closing || backingUp || process.env.SOSIA_UPDATE_PROBE === "1" || twinUpgradeHeld(opts.home)) return backupFlight;
    backingUp = true;
    backupFlight = runAutomaticBackup({ home: opts.home, signal: stopBackingUp.signal }).finally(() => { backingUp = false; });
    return backupFlight;
  };
  // A backup starts when the owner has changed nothing for three minutes, so opening the app
  // never competes with it. On a day without such a pause it starts after two hours anyway.
  const quiet = opts.backupQuietMs ?? 3 * 60_000;
  const backUpWhenQuiet = () => {
    const now = Date.now();
    if (now - lastChange < quiet && now - quietSince < 2 * 60 * 60_000) return;
    quietSince = now;
    void backUpAutomatically().catch(() => {});
  };
  const backupTimer = setInterval(backUpWhenQuiet, Math.min(60_000, Math.max(50, quiet)));
  backupTimer.unref();
  return {
    address: address.address,
    port,
    url: `${directOrigin}/`,
    localName: activeName,
    get namedUrl(): string | null {
      if (!entry) return null;
      const addr = addressFor(entry, { dir: localNamesDir });
      return addr.named ? `${addr.url}/` : null;
    },
    close: async () => {
      closing = true;
      clearInterval(backupTimer);
      stopBackingUp.abort();
      stopReading.abort();
      const closed = new Promise<void>((resolve) => server.close(() => resolve()));
      server.closeAllConnections();
      await stopSound(opts.home, stopReading.signal);
      await stopSpeechSetup(opts.home);
      await finishIntakeRead(opts.home);
      await shutdownReading(opts.home);
      await paperLook.stop();
      await mutations;
      await shutdownReading(opts.home);
      if (cleanup) {
        cleanup();
        process.off("exit", cleanup);
        cleanup = null;
      }
      updateRoute.close();
      opts.desktop?.close();
      await closed;
    },
  };
}

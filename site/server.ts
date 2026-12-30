// Ask my twin, on the owner's website (story ap-31). A small server and a
// page: a visitor chats with the twin, which answers from the public copy
// (public.db) alone; the questions it cannot answer and the messages
// visitors write wait here until the owner's app fetches them. The website
// never calls the owner's computer: the app asks, with the owner's token.
//
//   node site/server.ts <folder>
//
// <folder> holds site.json (see docs/public.md) and site.db. It listens on
// this computer only (127.0.0.1) unless site.json says "public": true, and
// then only with a passed attack run (story ap-32, scripts/attack-public)
// for this version of Sosia and this code; without one it refuses to start.
import { timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { z } from "zod";

import {
  aboutOf,
  askPublic,
  dayOf,
  DEFAULT_LIMITS,
  LimitsInput,
  openPublicCopy,
  PAGE_SAYS,
  publicEngineFor,
  SiteModelError,
  siteModelProblem,
  sourceOf,
  type Limits,
  type PublicAnswer,
  type PublicEngine,
} from "../src/ask-public.ts";
import { attackRunPlaces, attackRunProblem, codePrint, sosiaVersion } from "../src/attack/record.ts";
import { checkModelAddress, PROVIDERS, type ModelSetting } from "../src/model/config.ts";
import { SiteStore } from "./store.ts";

export const SITE_FILE = "site.json";
export const SITE_ADDRESS = "127.0.0.1";
/** Where a public site listens, once a passed attack run lets it. */
export const PUBLIC_ADDRESS = "0.0.0.0";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const TOKENS = path.join(HERE, "..", "web", "src", "tokens.css");
const STATIC: Readonly<Record<string, { file: string; type: string }>> = {
  "/": { file: "page.html", type: "text/html; charset=utf-8" },
  "/page.js": { file: "page.js", type: "text/javascript; charset=utf-8" },
  "/page.css": { file: "page.css", type: "text/css; charset=utf-8" },
  "/ask.js": { file: "ask.js", type: "text/javascript; charset=utf-8" },
};
const FONT = /^\/fonts\/(alegreya|alegreya-sans)\/([a-z0-9-]+\.woff2)$/;

const ORIGIN = z
  .string()
  .max(200)
  .regex(/^https:\/\/[a-z0-9.-]+(?::\d{1,5})?$/i, "An origin is https://example.com, with no path.");

export const SiteConfig = z
  .object({
    copy: z.string().min(1).max(1000),
    model: z
      .object({
        provider: z.enum(PROVIDERS),
        model: z.string().trim().min(1).max(200),
        address: z.string().trim().min(1).max(500).optional(),
        key: z.string().trim().min(1).max(1000).optional(),
      })
      .strict(),
    ownerToken: z.string().min(32, "The owner token must be at least 32 characters.").max(200),
    limits: LimitsInput.optional(),
    port: z.number().int().min(0).max(65535).optional(),
    frameAncestors: z.array(ORIGIN).max(10).optional(),
    /** Listen for everybody, not only this computer. Needs a passed attack run. */
    public: z.boolean().optional(),
  })
  .strict();
export type SiteConfig = z.infer<typeof SiteConfig>;

export class SiteConfigError extends Error {}
/** A public site without a passed attack run for this version and code. */
export class AttackRunError extends Error {}

/** Reads <folder>/site.json. The model key may come from SOSIA_SITE_MODEL_KEY instead of the file. */
export function readSiteConfig(folder: string, env: NodeJS.ProcessEnv = process.env): SiteConfig {
  const file = path.join(folder, SITE_FILE);
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    throw new SiteConfigError(`Write ${SITE_FILE} in ${folder} first; docs/public.md says what goes in it.`);
  }
  const parsed = SiteConfig.safeParse(raw);
  if (!parsed.success) throw new SiteConfigError(`${SITE_FILE} is not right: ${parsed.error.issues.map((i) => `${i.path.join(".") || "file"}: ${i.message}`).join("; ")}`);
  const config = parsed.data;
  if (!config.model.key && env.SOSIA_SITE_MODEL_KEY) config.model.key = env.SOSIA_SITE_MODEL_KEY;
  return { ...config, copy: path.resolve(folder, config.copy) };
}

export interface SiteOptions {
  folder: string;
  config: SiteConfig;
  /** For tests: a model that follows a script. Otherwise made from config.model. */
  engine?: PublicEngine;
  now?: () => Date;
  port?: number;
  /** Where to look for the attack run. Default: <folder>/attack-public.json, then release/attack-public/<version>.json. */
  attackRuns?: string[];
}

export interface Site {
  url: string;
  /** True when it listens for everybody. */
  public: boolean;
  server: Server;
  store: SiteStore;
  close(): Promise<void>;
}

/** Why the site will not start with this config, or null. */
export function siteProblem(config: SiteConfig): string | null {
  const model = siteModelProblem(config.model as ModelSetting);
  if (model) return model;
  if (config.model.address) {
    const why = checkModelAddress(config.model.address);
    if (why) return why;
  }
  return null;
}

const csp = (ancestors: readonly string[] | undefined): string =>
  `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors ${ancestors?.length ? ancestors.join(" ") : "'none'"}`;

function headers(config: SiteConfig): Record<string, string> {
  return {
    "Content-Security-Policy": csp(config.frameAncestors),
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), interest-cohort=()",
  };
}

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

const fail = (res: ServerResponse, status: number, code: string, message: string): void => send(res, status, { error: { code, message } });

class Refused extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function readBody(req: IncomingMessage, max: number): Promise<string | null> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    let tooBig = false;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > max) tooBig = true;
      else chunks.push(chunk);
    });
    req.on("end", () => resolve(tooBig ? null : Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

async function readJson(req: IncomingMessage, max: number): Promise<unknown> {
  if (!/^application\/json\s*(;|$)/i.test(req.headers["content-type"] ?? "")) throw new Refused(415, "bad_request", "Send JSON.");
  const body = await readBody(req, max);
  if (body === null) throw new Refused(413, "too_long", "That is too long.");
  try {
    return JSON.parse(body);
  } catch {
    throw new Refused(400, "bad_request", "That is not JSON.");
  }
}

const VISITOR = z.string().regex(/^[A-Za-z0-9-]{8,64}$/);
const askInput = (max: number) =>
  z
    .object({ visitor: VISITOR, chat: z.string().uuid().optional(), text: z.string().trim().min(1).max(max + 1000) })
    .strict();
const messageInput = z
  .object({ visitor: VISITOR, chat: z.string().uuid().optional(), name: z.string().trim().max(120).default(""), reach: z.string().trim().min(3, "Say how I can reach you.").max(300), text: z.string().trim().min(1, "Write a message.").max(4000) })
  .strict();

function ownerOk(req: IncomingMessage, token: string): boolean {
  const got = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1] ?? "";
  const a = Buffer.from(got);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** The words of an answer as kept in the chat: plain sentences, source numbers in brackets. */
const turnText = (answer: PublicAnswer): string => answer.said.map((s) => (s.sources.length ? `${s.text} [${s.sources.join(", ")}]` : s.text)).join(" ");

const requireFrom = createRequire(import.meta.url);
function fontFile(pkg: string, file: string): string | null {
  try {
    const dir = path.dirname(requireFrom.resolve(`@fontsource/${pkg}/package.json`));
    const full = path.join(dir, "files", file);
    return fs.existsSync(full) ? full : null;
  } catch {
    return null;
  }
}

/**
 * Starts the site. Refuses, saying why, when its model is the owner's
 * signed-in claude command or the public copy cannot be opened.
 */
export async function startSite(opts: SiteOptions): Promise<Site> {
  const { config } = opts;
  const problem = siteProblem(config);
  if (problem) throw new SiteModelError(problem);
  const open = config.public === true;
  if (open) {
    const version = sosiaVersion();
    const why = attackRunProblem(opts.attackRuns ?? attackRunPlaces(opts.folder, version), { version, code: codePrint() });
    if (why) throw new AttackRunError(why);
  }
  const copy = openPublicCopy(config.copy);
  const engine = opts.engine ?? publicEngineFor(config.model as ModelSetting);
  const limits: Limits = { ...DEFAULT_LIMITS, ...config.limits };
  const now = opts.now ?? (() => new Date());
  const store = new SiteStore(opts.folder);
  store.sweep(now());
  const sweeper = setInterval(() => store.sweep(now()), 3_600_000);
  sweeper.unref();
  const safety = headers(config);
  const tokensCss = fs.existsSync(TOKENS) ? fs.readFileSync(TOKENS, "utf8").replace(/url\("@fontsource\/([a-z-]+)\/files\/([a-z0-9-]+\.woff2)"\)/g, 'url("/fonts/$1/$2")') : "";

  async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", "http://site.invalid");
    const method = req.method ?? "GET";
    const page = STATIC[url.pathname];
    if (page && method === "GET") {
      res.writeHead(200, { "Content-Type": page.type });
      res.end(fs.readFileSync(path.join(HERE, page.file)));
      return;
    }
    if (url.pathname === "/tokens.css" && method === "GET") {
      res.writeHead(200, { "Content-Type": "text/css; charset=utf-8" });
      res.end(tokensCss);
      return;
    }
    const font = FONT.exec(url.pathname);
    if (font && method === "GET") {
      const file = fontFile(font[1]!, font[2]!);
      if (!file) return fail(res, 404, "not_found", "Nothing here.");
      res.writeHead(200, { "Content-Type": "font/woff2" });
      res.end(fs.readFileSync(file));
      return;
    }
    if (url.pathname === "/api/about" && method === "GET") {
      const about = aboutOf(copy);
      return send(res, 200, { name: about.name, offers: about.offers, reach: about.reach, says: PAGE_SAYS, maxChars: limits.maxChars });
    }
    if (url.pathname === "/api/source" && method === "GET") {
      const link = url.searchParams.get("link") ?? "";
      const source = sourceOf(copy, link);
      if (!source) return fail(res, 404, "not_found", "Nothing public is stored under that link.");
      return send(res, 200, { source });
    }
    if (url.pathname === "/api/ask" && method === "POST") {
      const input = askInput(limits.maxChars).safeParse(await readJson(req, 16_384));
      if (!input.success) return fail(res, 400, "bad_request", "Write a question.");
      const at = now();
      store.sweep(at);
      const chat = store.chatFor(input.data.visitor, input.data.chat, at);
      const earlier = store.turnsOf(chat).map((t) => ({ by: t.by, text: t.text }));
      const answer = await askPublic(
        { question: input.data.text, visitor: input.data.visitor, earlier },
        { copy, engine, ledger: store, limits, now, keepForOwner: (question) => store.keep(chat, question, at) },
      );
      store.countAsk(input.data.visitor, dayOf(at));
      store.addTurn(chat, "visitor", input.data.text.slice(0, limits.maxChars), at);
      store.addTurn(chat, "twin", turnText(answer), at);
      return send(res, 200, { chat, answer: { kind: answer.kind, said: answer.said, sources: answer.sources, offer: answer.offer } });
    }
    if (url.pathname === "/api/message" && method === "POST") {
      const input = messageInput.safeParse(await readJson(req, 16_384));
      if (!input.success) return fail(res, 400, "bad_request", input.error.issues[0]?.message ?? "Write a message.");
      const at = now();
      if (store.messagesToday(input.data.visitor, dayOf(at)) >= limits.messagesPerVisitorPerDay) return fail(res, 429, "too_many", "You have written to me a few times today already. I will answer what you sent.");
      store.addMessage({ visitor: input.data.visitor, chat: input.data.chat ?? null, name: input.data.name, reach: input.data.reach, text: input.data.text }, at);
      return send(res, 200, { sent: true });
    }
    if (url.pathname.startsWith("/owner/")) {
      if (!ownerOk(req, config.ownerToken)) return fail(res, 401, "forbidden", "Only the owner's app can read this.");
      if (url.pathname === "/owner/waiting" && method === "GET") return send(res, 200, store.waiting());
      if (url.pathname === "/owner/chats" && method === "GET") return send(res, 200, { chats: store.chats(), spending: store.spending() });
      const gone = /^\/owner\/(question|message)\/([0-9a-f-]{36})$/.exec(url.pathname);
      if (gone && method === "DELETE") {
        if (!store.remove(gone[1] as "question" | "message", gone[2]!)) return fail(res, 404, "not_found", "That is gone already.");
        return send(res, 200, { removed: true });
      }
    }
    return fail(res, 404, "not_found", "Nothing here.");
  }

  const server = createServer((req, res) => {
    for (const [name, value] of Object.entries(safety)) res.setHeader(name, value);
    route(req, res).catch((error: unknown) => {
      if (res.headersSent) return res.end();
      if (error instanceof Refused) return fail(res, error.status, error.code, error.message);
      fail(res, 500, "internal", "Something went wrong here. Write to me instead.");
    });
  });
  server.requestTimeout = 120_000;
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(opts.port ?? config.port ?? 0, open ? PUBLIC_ADDRESS : SITE_ADDRESS, () => resolve());
  });
  const port = (server.address() as { port: number }).port;
  return {
    url: `http://${SITE_ADDRESS}:${port}`,
    public: open,
    server,
    store,
    close: () =>
      new Promise<void>((resolve) => {
        clearInterval(sweeper);
        server.closeAllConnections();
        server.close(() => {
          store.close();
          copy.close();
          resolve();
        });
      }),
  };
}

/** `node site/server.ts <folder>`: starts the site, or says why it will not. */
async function main(argv: string[]): Promise<number> {
  const folder = argv[0];
  if (!folder) {
    process.stderr.write("Use: node site/server.ts <folder>\n");
    return 2;
  }
  try {
    const config = readSiteConfig(path.resolve(folder));
    const site = await startSite({ folder: path.resolve(folder), config });
    process.stdout.write(`Ask my twin is at ${site.url}${site.public ? `, and for everybody on port ${new URL(site.url).port}` : " (this computer only)"}.\n`);
    const stop = (): void => void site.close().then(() => process.exit(0));
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
    return -1;
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    return 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main(process.argv.slice(2)).then((code) => {
    if (code >= 0) process.exit(code);
  });
}

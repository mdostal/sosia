// What can be used on this computer without a provider key (stories ap-04 and
// ap-25): Ollama, and Heimdall when it can carry a request. A signed-in
// `claude` command (ap-24) plugs in here later.
//
// Looking sends nothing of the twin and no key: it asks a local address for
// its list of models, or whether it can carry a chat, and only an address on
// this computer. Heimdall is only asked GET /health, which needs no token;
// Sosia never reads Heimdall's settings or keys, and never starts it. A model
// is asked a question only after the owner chose it and saved that choice.
import { checkModelAddress, HEIMDALL_ADDRESS, isLocal, OLLAMA_ADDRESS } from "./config.ts";

export interface OllamaFound {
  running: boolean;
  address: string;
  models: string[];
}

export interface HeimdallFound {
  /** Something answered GET /health as Heimdall would. */
  running: boolean;
  /** It has an OpenAI-format chat address, so the settings offer it. An older Heimdall has none. */
  offered: boolean;
  /** Heimdall says a lane can answer right now. */
  available: boolean;
  /** Heimdall wants an app token made for Sosia. */
  tokenRequired: boolean;
  /** The OpenAI-format address to save (…/v1), or null when it is not offered. */
  address: string | null;
}

export interface FoundHere {
  ollama: OllamaFound;
  heimdall: HeimdallFound;
}

export interface LookOptions {
  /** Where Ollama listens; 127.0.0.1:11434 by default. */
  ollamaAddress?: string;
  /** Where Heimdall listens; 127.0.0.1:4870 by default. */
  heimdallAddress?: string;
  fetch?: typeof globalThis.fetch;
  timeoutMs?: number;
}

const TIMEOUT_MS = 1500;

const usable = (address: string): boolean => isLocal(address) && !checkModelAddress(address);

async function lookForOllama(address: string, opts: LookOptions): Promise<OllamaFound> {
  const none: OllamaFound = { running: false, address, models: [] };
  if (!usable(address)) return none;
  const fetch = opts.fetch ?? globalThis.fetch;
  try {
    const res = await fetch(`${address}/api/tags`, { method: "GET", redirect: "error", signal: AbortSignal.timeout(opts.timeoutMs ?? TIMEOUT_MS) });
    if (!res.ok) return none;
    const body = (await res.json()) as { models?: Array<{ name?: unknown }> } | null;
    const models = (body?.models ?? []).map((m) => m?.name).filter((name): name is string => typeof name === "string" && name.length > 0 && name.length <= 200);
    return { running: true, address, models };
  } catch {
    return none;
  }
}

/** The chat path Heimdall gives, when it is a path on the same address that ends in /chat/completions. */
const CHAT_PATH = /^(\/[\w./-]*)\/chat\/completions$/;

async function lookForHeimdall(address: string, opts: LookOptions): Promise<HeimdallFound> {
  const none: HeimdallFound = { running: false, offered: false, available: false, tokenRequired: false, address: null };
  if (!usable(address)) return none;
  const fetch = opts.fetch ?? globalThis.fetch;
  let body: unknown;
  try {
    const res = await fetch(`${address}/health`, { method: "GET", redirect: "error", signal: AbortSignal.timeout(opts.timeoutMs ?? TIMEOUT_MS) });
    if (!res.ok) return none;
    body = await res.json();
  } catch {
    return none;
  }
  if (!body || typeof body !== "object") return none;
  const running = (body as { status?: unknown }).status === "ok";
  const chat = (body as { chat?: unknown }).chat;
  const path = chat && typeof chat === "object" ? (chat as { chat_completions?: unknown }).chat_completions : undefined;
  const base = typeof path === "string" && path.length <= 200 && !path.includes("..") ? CHAT_PATH.exec(path)?.[1] : undefined;
  if (!running || !base) return { ...none, running };
  const told = chat as { available?: unknown; app_token_required?: unknown };
  return {
    running: true,
    offered: true,
    // Unknown is never "no": an answer that does not say counts as yes.
    available: told.available !== false,
    tokenRequired: told.app_token_required !== false,
    address: `${address}${base}`,
  };
}

export async function lookHere(opts: LookOptions = {}): Promise<FoundHere> {
  const ollamaAddress = (opts.ollamaAddress ?? OLLAMA_ADDRESS).replace(/\/+$/, "");
  const heimdallAddress = (opts.heimdallAddress ?? HEIMDALL_ADDRESS).replace(/\/+$/, "");
  const [ollama, heimdall] = await Promise.all([lookForOllama(ollamaAddress, opts), lookForHeimdall(heimdallAddress, opts)]);
  return { ollama, heimdall };
}

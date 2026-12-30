// Discover Ollama, Heimdall and the owner's claude command without sending twin data or keys.
// Only ask Heimdall for health and claude for sign-in status. Never read their settings.
import { execFile } from "node:child_process";

import { DEFAULT_CLAUDE, smallEnv, type ClaudeCommand } from "./claude-here.ts";
import { checkModelAddress, HEIMDALL_ADDRESS, isLocal, OLLAMA_ADDRESS } from "./config.ts";

export interface OllamaFound {
  running: boolean;
  address: string;
  models: string[];
}

export interface ClaudeFound {
  installed: boolean;
  signedIn: boolean;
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
  claude: ClaudeFound;
  heimdall: HeimdallFound;
}

export interface LookOptions {
  /** Where Ollama listens; 127.0.0.1:11434 by default. */
  ollamaAddress?: string;
  /** Where Heimdall listens; 127.0.0.1:4870 by default. */
  heimdallAddress?: string;
  fetch?: typeof globalThis.fetch;
  timeoutMs?: number;
  /** How the claude command is started; `claude` on the PATH by default. */
  claude?: ClaudeCommand;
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

const CLAUDE_TIMEOUT_MS = 5000;

/** Whether the claude command is here and signed in, from its own `auth status`. Only the two answers come back. */
export function claudeHere(opts: { command?: ClaudeCommand; timeoutMs?: number } = {}): Promise<ClaudeFound> {
  const command = opts.command ?? DEFAULT_CLAUDE;
  return new Promise((resolve) => {
    execFile(command.file, [...command.args, "auth", "status", "--json"], { env: smallEnv(process.env), timeout: opts.timeoutMs ?? CLAUDE_TIMEOUT_MS, maxBuffer: 64 * 1024, windowsHide: true }, (error, stdout) => {
      if (error && (error as NodeJS.ErrnoException).code === "ENOENT") return resolve({ installed: false, signedIn: false });
      // It answers "not signed in" with exit 1 and the same JSON.
      let signedIn = false;
      try {
        signedIn = (JSON.parse(String(stdout)) as { loggedIn?: unknown } | null)?.loggedIn === true;
      } catch {
        signedIn = false;
      }
      resolve({ installed: true, signedIn });
    });
  });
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
  const [ollama, heimdall, claude] = await Promise.all([
    lookForOllama(ollamaAddress, opts),
    lookForHeimdall(heimdallAddress, opts),
    claudeHere(opts.claude ? { command: opts.claude } : {}),
  ]);
  return { ollama, heimdall, claude };
}

/**
 * Whether the chosen model runs, asking only that one and never with a
 * question: Ollama for its list, Heimdall for its health. false only when it
 * is a model on this computer that did not answer; null for every other kind,
 * which cannot be asked without a call (unknown is never "no").
 */
export async function chosenRuns(setting: { provider: string; address?: string }, opts: LookOptions = {}): Promise<boolean | null> {
  if (setting.provider === "ollama") {
    const address = (setting.address ?? opts.ollamaAddress ?? OLLAMA_ADDRESS).replace(/\/+$/, "");
    return (await lookForOllama(address, opts)).running;
  }
  if (setting.provider === "heimdall") {
    const address = (opts.heimdallAddress ?? HEIMDALL_ADDRESS).replace(/\/+$/, "");
    return (await lookForHeimdall(address, opts)).running;
  }
  return null;
}

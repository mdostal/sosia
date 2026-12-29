// What can be used on this computer without a key (story ap-04): Ollama, and
// the owner's own signed-in `claude` command (ap-24). Heimdall (ap-25) plugs
// in here later.
//
// Looking sends nothing of the twin and no key: it asks a local address for
// its list of models, and only an address on this computer. A model is asked a
// question only after the owner chose it and saved that choice. For claude it
// asks the command itself (`claude auth status`) and keeps only two yes/no
// answers: never its account, never its sign-in files.
import { execFile } from "node:child_process";

import { DEFAULT_CLAUDE, smallEnv, type ClaudeCommand } from "./claude-here.ts";
import { checkModelAddress, isLocal, OLLAMA_ADDRESS } from "./config.ts";

export interface OllamaFound {
  running: boolean;
  address: string;
  models: string[];
}

export interface ClaudeFound {
  installed: boolean;
  signedIn: boolean;
}

export interface FoundHere {
  ollama: OllamaFound;
  claude: ClaudeFound;
}

export interface LookOptions {
  /** Where Ollama listens; 127.0.0.1:11434 by default. */
  ollamaAddress?: string;
  fetch?: typeof globalThis.fetch;
  timeoutMs?: number;
  /** How the claude command is started; `claude` on the PATH by default. */
  claude?: ClaudeCommand;
}

const TIMEOUT_MS = 1500;

async function lookForOllama(address: string, opts: LookOptions): Promise<OllamaFound> {
  const none: OllamaFound = { running: false, address, models: [] };
  if (!isLocal(address) || checkModelAddress(address)) return none;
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

export async function lookHere(opts: LookOptions = {}): Promise<FoundHere> {
  const address = (opts.ollamaAddress ?? OLLAMA_ADDRESS).replace(/\/+$/, "");
  const [ollama, claude] = await Promise.all([lookForOllama(address, opts), claudeHere(opts.claude ? { command: opts.claude } : {})]);
  return { ollama, claude };
}

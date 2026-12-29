// What can be used on this computer without a key (story ap-04). Today:
// Ollama. A signed-in `claude` command (ap-24) and Heimdall (ap-25) plug in
// here later.
//
// Looking sends nothing of the twin and no key: it asks a local address for
// its list of models, and only an address on this computer. A model is asked a
// question only after the owner chose it and saved that choice.
import { checkModelAddress, isLocal, OLLAMA_ADDRESS } from "./config.ts";

export interface OllamaFound {
  running: boolean;
  address: string;
  models: string[];
}

export interface FoundHere {
  ollama: OllamaFound;
}

export interface LookOptions {
  /** Where Ollama listens; 127.0.0.1:11434 by default. */
  ollamaAddress?: string;
  fetch?: typeof globalThis.fetch;
  timeoutMs?: number;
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

export async function lookHere(opts: LookOptions = {}): Promise<FoundHere> {
  const address = (opts.ollamaAddress ?? OLLAMA_ADDRESS).replace(/\/+$/, "");
  return { ollama: await lookForOllama(address, opts) };
}

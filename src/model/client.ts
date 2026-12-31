// One client for every kind of model (story ap-04): Anthropic, OpenAI and
// Google with the owner's own key, and any address that speaks OpenAI's
// format, which is also how Ollama and Heimdall on this computer are asked. Built on the
// `ai` package, which streams and handles tools for the chat (ap-05).
//
// A failure becomes one of a few codes with Sosia's own message. A provider's
// own words are never passed on: they may repeat the key or the question.
import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { APICallError, generateText, type LanguageModel } from "ai";

import { holdsKey, keyFromPortunus, letKeyGo, PortunusError } from "../portunus.ts";
import { destination, isLocal, OLLAMA_ADDRESS, type ModelSetting } from "./config.ts";

/** What can go wrong when a model is asked. */
export type ModelErrorCode = "no_model" | "bad_key" | "offline" | "too_many" | "model_not_running" | "unknown_model" | "not_signed_in" | "unsafe_tools" | "failed";

export class ModelError extends Error {
  readonly code: ModelErrorCode;
  constructor(code: ModelErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

export type TryAnswer = { ok: true; model: string } | { ok: false; error: { code: ModelErrorCode; message: string } };

export interface ModelClient {
  /** The model's name, for the window. */
  readonly model: string;
  /** Asks once and gives the whole answer. Throws a ModelError. */
  ask(prompt: string, opts?: { signal?: AbortSignal }): Promise<string>;
  /** Asks once and also says which model answered, when the answer said so. Throws a ModelError. */
  answer?(prompt: string, opts?: { signal?: AbortSignal }): Promise<{ text: string; model: string | null }>;
}

export interface ClientOptions {
  /** In place of the global fetch, for tests. */
  fetch?: typeof globalThis.fetch;
  /** How long one call may take. */
  timeoutMs?: number;
}

const TIMEOUT_MS = 60_000;

/**
 * Each company's own address, always given: left out, the `ai` package would
 * take ANTHROPIC_BASE_URL or OPENAI_BASE_URL from the environment, and the key
 * would go wherever another program pointed it.
 */
const COMPANY_ADDRESS = {
  anthropic: "https://api.anthropic.com/v1",
  openai: "https://api.openai.com/v1",
  google: "https://generativelanguage.googleapis.com/v1beta",
} as const;

/** A fetch that never follows a redirect, so what is sent only goes where the owner chose. */
function noRedirect(base: typeof globalThis.fetch): typeof globalThis.fetch {
  return (input, init) => base(input, { ...init, redirect: "error" });
}

/** Stands where the key goes until the request leaves. It is no secret. */
const NOT_YET = "the-key-comes-from-portunus";

/** A fetch that puts the key from Portunus in the request's headers as it leaves (PANT-4636). Only there, never in the address or the body. */
function withKeyFrom(name: string, base: typeof globalThis.fetch): typeof globalThis.fetch {
  return async (input, init) => {
    let key: string;
    try {
      key = await keyFromPortunus(name);
    } catch (error) {
      throw error instanceof PortunusError ? new ModelError("bad_key", error.message) : error;
    }
    const headers = new Headers(init?.headers);
    for (const [header, value] of [...headers]) if (value.includes(NOT_YET)) headers.set(header, value.replace(NOT_YET, () => key));
    const response = await base(input, { ...init, headers });
    // Refused: perhaps changed in Portunus since. The next try asks there again.
    // Google says it with 400 and API_KEY_INVALID.
    if (response.status === 401 || response.status === 403 || (response.status === 400 && /API_KEY_INVALID/.test(await response.clone().text()))) letKeyGo(name);
    return response;
  };
}

/** The `ai` package's model for a setting. */
export function languageModel(given: ModelSetting, opts: ClientOptions = {}): LanguageModel {
  const plain = noRedirect(opts.fetch ?? globalThis.fetch);
  const fetch = { fetch: given.keyFrom ? withKeyFrom(given.keyFrom, plain) : plain };
  const setting = given.keyFrom ? { ...given, key: NOT_YET } : given;
  switch (setting.provider) {
    case "anthropic":
      return createAnthropic({ apiKey: setting.key ?? "", baseURL: COMPANY_ADDRESS.anthropic, ...fetch })(setting.model);
    case "openai":
      return createOpenAI({ apiKey: setting.key ?? "", baseURL: COMPANY_ADDRESS.openai, ...fetch }).chat(setting.model);
    case "google":
      return createGoogleGenerativeAI({ apiKey: setting.key ?? "", baseURL: COMPANY_ADDRESS.google, ...fetch })(setting.model);
    case "ollama":
      return createOpenAICompatible({ name: "ollama", baseURL: `${setting.address ?? OLLAMA_ADDRESS}/v1`, ...fetch })(setting.model);
    case "address":
    case "heimdall":
      // Heimdall speaks OpenAI's format; nothing here is only for Heimdall.
      return createOpenAICompatible({ name: setting.provider, baseURL: setting.address ?? "", ...(setting.key ? { apiKey: setting.key } : {}), ...fetch })(setting.model);
    case "claude":
      // The claude command is no API: it is started and read (claude-here.ts).
      throw new ModelError("failed", "The claude command is started on its own, not asked through an address.");
  }
}

const NETWORK = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "ECONNRESET", "ETIMEDOUT", "EHOSTUNREACH", "ENETUNREACH", "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_SOCKET"]);

/** The first network error code in an error's causes. */
function networkCode(error: unknown): string | null {
  let at: unknown = error;
  for (let depth = 0; at && depth < 6; depth++) {
    const code = (at as { code?: unknown }).code;
    if (typeof code === "string" && NETWORK.has(code)) return code;
    at = (at as { cause?: unknown }).cause;
  }
  return null;
}

/** The network said no before anything was sent: nobody can have worked on it, or billed it. A timeout, or a line cut later, is not that. */
const BEFORE_SENDING = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "EHOSTUNREACH", "ENETUNREACH", "UND_ERR_CONNECT_TIMEOUT"]);
export function neverSent(error: unknown): boolean {
  const code = networkCode(error);
  return code !== null && BEFORE_SENDING.has(code);
}

/** Whether a fetch stopped at a redirect (see noRedirect). */
function redirected(error: unknown): boolean {
  let at: unknown = error;
  for (let depth = 0; at && depth < 6; depth++) {
    if (at instanceof Error && /redirect/i.test(at.message)) return true;
    at = (at as { cause?: unknown }).cause;
  }
  return false;
}

/** What else there is to choose, when it is not known what runs here. */
const ELSE = "Ollama if it runs here, or your own key";

/**
 * What Sosia says when Heimdall cannot answer, with what else can be chosen.
 * The server names what it found running (see heimdallElse in server.ts).
 */
export function heimdallMessage(code: "too_many" | "model_not_running", choices: string = ELSE): string {
  return code === "too_many"
    ? `Heimdall has no plan that can answer right now: each one is used up or down. Wait a while, or choose another model in the settings: ${choices}.`
    : `Heimdall does not answer on this computer. Start it and try again, or choose another model in the settings: ${choices}.`;
}

/**
 * Heimdall's failures in Sosia's words. Heimdall already tried the owner's
 * other plans before it says no, so "too many" means none of them can answer.
 */
function explainHeimdall(error: unknown, status: number | undefined): ModelError | null {
  if (status === 401 || status === 403) return new ModelError("bad_key", "Heimdall refused Sosia's app token. Make a new one for Sosia in Heimdall and paste it here.");
  if (status === 402 || status === 429 || status === 503) return new ModelError("too_many", heimdallMessage("too_many"));
  const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
  if (networkCode(error) || timedOut || (APICallError.isInstance(error) && status === undefined && !redirected(error))) {
    return new ModelError("model_not_running", heimdallMessage("model_not_running"));
  }
  return null;
}

/** Sosia's own error, also when the `ai` package wrapped it. */
function ownError(error: unknown): ModelError | null {
  let at: unknown = error;
  for (let depth = 0; at && depth < 6; depth++) {
    if (at instanceof ModelError) return at;
    at = (at as { cause?: unknown }).cause;
  }
  return null;
}

/** Turns any failure into a code and Sosia's own words, for this setting. */
export function explain(error: unknown, setting: ModelSetting): ModelError {
  const own = ownError(error);
  if (own) return own;
  if (setting.provider === "heimdall") {
    const told = explainHeimdall(error, APICallError.isInstance(error) ? error.statusCode : undefined);
    if (told) return told;
  }
  const to = destination(setting);
  const here = setting.provider === "ollama" || (setting.address !== undefined && isLocal(setting.address));
  const status = APICallError.isInstance(error) ? error.statusCode : undefined;
  // Google answers a wrong key with 400 and API_KEY_INVALID.
  const googleKey = setting.provider === "google" && status === 400 && APICallError.isInstance(error) && /API_KEY_INVALID/.test(error.responseBody ?? "");
  if (status === 401 || status === 403 || googleKey) return new ModelError("bad_key", `The key was refused by ${to}. Check that it is whole and still valid, or make a new one there.`);
  if (status === 429) return new ModelError("too_many", `${to === "this computer" ? "The model" : to} says there were too many requests, or the plan is used up. Wait a while and try again.`);
  if (status === 404) return new ModelError("unknown_model", `${to === "this computer" ? "The model on this computer" : to} does not know a model by that name. Check its name.`);
  if (redirected(error)) return new ModelError("failed", `${to === "this computer" ? "The model" : to} sent Sosia to another address. Sosia does not follow that; give the address it moved to.`);
  const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
  if (networkCode(error) || timedOut || (APICallError.isInstance(error) && status === undefined)) {
    if (here) return new ModelError("model_not_running", setting.provider === "ollama" ? "Ollama does not answer on this computer. Start it (ollama serve), then try again." : "The model on this computer does not answer. Start it, then try again.");
    return new ModelError("offline", `Sosia could not reach ${to}. Check the connection to the internet, then try again.`);
  }
  return new ModelError("failed", `${to === "this computer" ? "The model" : to} did not answer, for a reason Sosia does not know. Try again, or choose another model.`);
}

/**
 * The name of the model that answered, as the answer gave it, or null. Only a
 * short plain name is passed on, and never one that holds the key: an address
 * could echo what it was sent.
 */
export function answeredBy(name: unknown, setting: Pick<ModelSetting, "key" | "keyFrom">): string | null {
  if (typeof name !== "string") return null;
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 200 || !/^[\w.:/@+-]+$/.test(trimmed)) return null;
  if (setting.key && trimmed.includes(setting.key)) return null;
  if (setting.keyFrom && holdsKey(setting.keyFrom, trimmed)) return null;
  return trimmed;
}

export function modelClient(setting: ModelSetting, opts: ClientOptions = {}): ModelClient {
  const model = languageModel(setting, opts);
  const timeoutMs = opts.timeoutMs ?? TIMEOUT_MS;
  const answer = async (prompt: string, { signal }: { signal?: AbortSignal } = {}) => {
    const limit = AbortSignal.timeout(timeoutMs);
    try {
      const result = await generateText({ model, prompt, maxRetries: 0, abortSignal: signal ? AbortSignal.any([signal, limit]) : limit });
      return { text: result.text, model: answeredBy(result.response.modelId, setting) };
    } catch (error) {
      throw explain(error, setting);
    }
  };
  return {
    model: setting.model,
    answer,
    async ask(prompt, opts) {
      return (await answer(prompt, opts)).text;
    },
  };
}

/** The test call: a fixed question that holds nothing from the twin. */
export const TRY_PROMPT = "Answer with the one word OK.";

export async function tryModel(client: ModelClient, opts: { signal?: AbortSignal } = {}): Promise<TryAnswer> {
  try {
    // What it said is not handed back: an address could echo the key it was sent.
    // Which model answered is, when the answer said so (Heimdall picks one of several).
    if (client.answer) {
      const { model } = await client.answer(TRY_PROMPT, opts);
      return { ok: true, model: model ?? client.model };
    }
    await client.ask(TRY_PROMPT, opts);
    return { ok: true, model: client.model };
  } catch (error) {
    const known = error instanceof ModelError ? error : new ModelError("failed", "The model did not answer, for a reason Sosia does not know.");
    return { ok: false, error: { code: known.code, message: known.message } };
  }
}

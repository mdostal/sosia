// The one model the owner chose (story ap-04): which kind, which model, an
// address where the kind needs one, and the owner's own key. Kept in
// <home>/model.json, beside the twin, readable by the owner only.
//
// A key belongs to one provider and one address. Changing either drops it, so
// a key is never sent anywhere but where the owner first gave it. An address
// on another computer must use https. Nothing here sends anything.
import fs from "node:fs";
import path from "node:path";

import { z } from "zod";

import { KEY_NAME, letKeyGo } from "../portunus.ts";

export const MODEL_FILE = "model.json";

/**
 * The kinds of model. `address` is any address that speaks OpenAI's format.
 * `heimdall` is one too: Heimdall on this computer, which picks one of the
 * owner's own plans for each question (story ap-25).
 * `claude` is the owner's own signed-in claude command (ap-24): no key, no
 * address, and Sosia never sees its sign-in.
 */
export const PROVIDERS = ["ollama", "anthropic", "openai", "google", "address", "heimdall", "claude"] as const;
export type Provider = (typeof PROVIDERS)[number];

/** The kinds that take the owner's own key, and need one. */
export const KEYED = ["anthropic", "openai", "google"] as const;

export const COMPANY: Readonly<Record<"anthropic" | "openai" | "google", string>> = { anthropic: "Anthropic", openai: "OpenAI", google: "Google" };

/** Where Ollama listens when nothing else is said. */
export const OLLAMA_ADDRESS = "http://127.0.0.1:11434";

/** Where Heimdall listens when nothing else is said. */
export const HEIMDALL_ADDRESS = "http://127.0.0.1:4870";

export interface ModelSetting {
  provider: Provider;
  model: string;
  /** For `address`, `ollama` and `heimdall` only. */
  address?: string;
  key?: string;
  /** In place of a key: its name in the owner's Portunus. The value is asked for when a request goes out. */
  keyFrom?: string;
}

/** The setting as the window sees it: never the key. */
export interface ModelView {
  provider: Provider;
  model: string;
  address: string | null;
  hasKey: boolean;
  /** The key's name in Portunus, when it comes from there. */
  keyFrom: string | null;
  /** True when what the twin finds leaves this computer. */
  online: boolean;
  /** Who gets it: a company, a host, or "this computer". */
  to: string;
  /** One sentence on what is sent, for an online model; null for one on this computer. */
  sends: string | null;
}

/** Says why a setting was refused. The message is Sosia's own and never carries a key. */
export class ModelSettingError extends Error {}

const LOOPBACK = (host: string): boolean => host === "localhost" || host === "[::1]" || /^127(\.\d{1,3}){3}$/.test(host);

/** True when the address is on this computer. */
export function isLocal(address: string): boolean {
  try {
    return LOOPBACK(new URL(address).hostname);
  } catch {
    return false;
  }
}

/** Why an address is refused, or null. On this computer http is fine; anywhere else it must be https. */
export function checkModelAddress(address: string): string | null {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return "That is not an address. It looks like https://models.example.org/v1.";
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return "Sosia only sends to an http or https address.";
  if (url.username || url.password) return "An address with a name or password in it is refused. Put the key in the key field.";
  if (url.search || url.hash) return "An address with ? or # in it is refused.";
  if (url.protocol === "http:" && !LOOPBACK(url.hostname)) return "An address on another computer must start with https://, so the key and what is sent cannot be read on the way.";
  return null;
}

/** The address without a trailing slash, so the same place is the same text. */
const tidy = (address: string): string => address.trim().replace(/\/+$/, "");

/** Who gets what is sent, in words. */
export function destination(setting: Pick<ModelSetting, "provider" | "address">): string {
  if (setting.provider === "ollama") return "this computer";
  if (setting.provider === "heimdall") return "Heimdall";
  if (setting.provider === "address") {
    if (!setting.address) return "the address";
    if (isLocal(setting.address)) return "this computer";
    try {
      return new URL(setting.address).host;
    } catch {
      return "the address";
    }
  }
  if (setting.provider === "claude") return COMPANY.anthropic;
  return COMPANY[setting.provider];
}

export function isOnline(setting: Pick<ModelSetting, "provider" | "address">): boolean {
  if (setting.provider === "ollama") return false;
  if (setting.provider === "address") return !setting.address || !isLocal(setting.address);
  return true;
}

/** The one sentence the settings show for an online model. */
export const sendsSentence = (to: string): string => `What your twin finds for a question is sent to ${to}; held pieces never are.`;

/** Heimdall passes what it is sent on to the company of whichever plan it picks. */
const HEIMDALL_SENDS = "What your twin finds for a question is sent through Heimdall to the company of whichever of your plans it picks; held pieces never are.";

export function viewOf(setting: ModelSetting): ModelView {
  const online = isOnline(setting);
  const to = destination(setting);
  return {
    provider: setting.provider,
    model: setting.model,
    address: setting.address ?? null,
    hasKey: Boolean(setting.key ?? setting.keyFrom),
    keyFrom: setting.keyFrom ?? null,
    online,
    to,
    sends: online ? (setting.provider === "heimdall" ? HEIMDALL_SENDS : sendsSentence(to)) : null,
  };
}

const stored = z.object({
  provider: z.enum(PROVIDERS),
  model: z.string().min(1).max(200),
  address: z.string().min(1).max(500).optional(),
  key: z.string().min(1).max(1000).optional(),
  keyFrom: z.string().regex(KEY_NAME).optional(),
});

/** What the window sends to save a setting. A missing key keeps the old one only for the same provider and address. */
export const SettingInput = z.object({
  provider: z.enum(PROVIDERS),
  model: z.string().trim().min(1).max(200),
  address: z.string().trim().max(500).optional(),
  key: z.string().trim().max(1000).optional(),
  /** Null: no key from Portunus any more, also for the same place. */
  keyFrom: z.string().regex(KEY_NAME).nullable().optional(),
});
export type SettingInput = z.infer<typeof SettingInput>;

/** A model name for the claude command: letters, digits, dots, dashes, brackets; never a leading dash. */
export const CLAUDE_MODEL = /^[A-Za-z0-9][A-Za-z0-9._\-[\]]{0,99}$/;

const filePath = (home: string): string => path.join(home, MODEL_FILE);

/** The saved setting, or null when there is none. A file that cannot be read is an error that says what to do. */
export function readModel(home: string): ModelSetting | null {
  const file = filePath(home);
  if (!fs.existsSync(file)) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    throw new ModelSettingError(`${MODEL_FILE} cannot be read. Choose the model again.`);
  }
  const parsed = stored.safeParse(raw);
  if (!parsed.success) throw new ModelSettingError(`${MODEL_FILE} is not a setting Sosia knows. Choose the model again.`);
  const setting = Object.fromEntries(Object.entries(parsed.data).filter(([, v]) => v !== undefined)) as unknown as ModelSetting;
  // The file may come from a backup somebody made: "on this computer" has to be true of it, too.
  const wrong = notAllowed(setting);
  if (wrong) throw new ModelSettingError(`${MODEL_FILE} holds a setting Sosia does not use. ${wrong} Choose the model again.`);
  return setting;
}

/** Why a setting may not be used, or null. The same for one just chosen and for one read from the file. */
function notAllowed({ provider, model, address }: Pick<ModelSetting, "provider" | "model" | "address">): string | null {
  // It goes to the claude command as an argument: a name, never something that reads as a flag.
  if (provider === "claude" && !CLAUDE_MODEL.test(model)) return "Say a model the claude command knows, like sonnet, or default for its own choice.";
  if (!address) return provider === "address" ? "Give the address the model answers at." : null;
  if (provider === "ollama" && !isLocal(address)) return "Ollama is looked for on this computer only. For one elsewhere, use another address.";
  if (provider === "heimdall" && !isLocal(address)) return "Heimdall is asked on this computer only.";
  return checkModelAddress(address);
}

/** Checks a setting and keeps it. Returns what was saved. */
export function saveModel(home: string, input: SettingInput): ModelSetting {
  const provider = input.provider;
  const model = input.model.trim();
  if (!model) throw new ModelSettingError("Say which model.");
  let address: string | undefined;
  if (provider === "address") {
    address = input.address?.trim() ? tidy(input.address) : undefined;
  } else if (provider === "ollama") {
    address = tidy(input.address?.trim() || OLLAMA_ADDRESS);
  } else if (provider === "heimdall") {
    address = tidy(input.address?.trim() || `${HEIMDALL_ADDRESS}/v1`);
  }
  const refused = notAllowed({ provider, model, ...(address ? { address } : {}) });
  if (refused) throw new ModelSettingError(refused);

  let previous: ModelSetting | null = null;
  try {
    previous = readModel(home);
  } catch {
    previous = null;
  }
  const same = previous !== null && previous.provider === provider && (previous.address ?? null) === (address ?? null);
  const typed = input.key?.trim() || undefined;
  // For Heimdall the "key" is the app token the owner made in Heimdall for Sosia, never a provider key.
  // Ollama and the claude command take no key. Otherwise a key is the one typed now, or the old one for the very same place.
  const takesKey = provider !== "ollama" && provider !== "claude";
  // One or the other: the key typed now, the name chosen now, or what was there for the very same place.
  const keyFrom = !takesKey || typed ? undefined : (input.keyFrom ?? (same && input.keyFrom !== null ? previous?.keyFrom : undefined));
  const key = !takesKey || keyFrom ? undefined : (typed ?? (same ? previous?.key : undefined));
  if ((KEYED as readonly string[]).includes(provider) && !key && !keyFrom) throw new ModelSettingError(`${COMPANY[provider as (typeof KEYED)[number]]} needs your own key.`);

  const setting: ModelSetting = { provider, model, ...(address ? { address } : {}), ...(key ? { key } : {}), ...(keyFrom ? { keyFrom } : {}) };
  write(filePath(home), setting);
  if (previous?.keyFrom && previous.keyFrom !== keyFrom) letKeyGo(previous.keyFrom);
  return setting;
}

function write(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const building = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(building, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  fs.chmodSync(building, 0o600);
  fs.renameSync(building, file);
}

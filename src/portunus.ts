// Keys from Portunus (PANT-4636). Portunus is the owner's own store of keys, a program of its own.
// Sosia keeps the name of a key and asks for its value when a request to the model goes out.
// The value is held in memory only: never in model.json, a backup, a log, an answer or an error.
//
// This is the adapter: Portunus' own command and nothing of its files. `portunus search` gives names
// and descriptions, never a value. `portunus resolve` writes the value to a private file and prints
// its path; that file goes in a folder only this process knows, in memory where the system has such a
// place, and is gone before the key is used. Without Portunus nothing here runs, and Sosia works the same.
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** `gone`: no such command. `unknown`: no key by that name. `asks`: it wants the owner's yes first. */
export type PortunusProblem = "gone" | "unknown" | "asks" | "failed";

/** Its message is Sosia's own. What Portunus printed is never passed on. */
export class PortunusError extends Error {
  readonly problem: PortunusProblem;
  constructor(problem: PortunusProblem, message: string) {
    super(message);
    this.problem = problem;
  }
}

export interface PortunusKey {
  name: string;
  about: string;
  /** Who the key is for, as Portunus has it: "anthropic". */
  provider: string;
}

/** A name goes into a template and onto a command line: nothing that could read as either. */
export const KEY_NAME = /^[A-Za-z0-9][A-Za-z0-9._@:-]{0,199}$/;

/** How long a key stays in memory. After that Portunus is asked again, so a key taken back there stops here. */
export const KEEP_MS = 10 * 60 * 1000;
const TIMEOUT_MS = 20_000;

/**
 * Where the portunus command is, or null. SOSIA_PORTUNUS names it, or says "off". An app started from
 * the desktop often gets a short PATH, so the usual places for the owner's own commands are looked at too.
 */
export function portunusCommand(env: NodeJS.ProcessEnv = process.env): string | null {
  const told = env.SOSIA_PORTUNUS;
  if (told === "off") return null;
  if (told) return runnable(told) ? told : null;
  const home = env.HOME ?? env.USERPROFILE ?? "";
  const places = [...(env.PATH ?? "").split(path.delimiter), ...(home ? [path.join(home, ".local", "bin")] : []), "/opt/homebrew/bin", "/usr/local/bin"];
  for (const place of places) {
    // A relative entry would run whatever lies in the current folder.
    if (!path.isAbsolute(place)) continue;
    const file = path.join(place, process.platform === "win32" ? "portunus.exe" : "portunus");
    if (runnable(file)) return file;
  }
  return null;
}

function runnable(file: string): boolean {
  try {
    fs.accessSync(file, fs.constants.X_OK);
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

function run(args: string[], extra: NodeJS.ProcessEnv = {}): Promise<{ ok: boolean; out: string; err: string }> {
  const file = portunusCommand();
  if (!file) return Promise.reject(new PortunusError("gone", "Portunus is not on this computer any more. Choose the key again in the settings."));
  return new Promise((resolve) => {
    execFile(file, args, { env: { ...process.env, ...extra }, timeout: TIMEOUT_MS, maxBuffer: 8 * 1024 * 1024, windowsHide: true }, (error, out, err) => resolve({ ok: !error, out: String(out), err: String(err) }));
  });
}

/** The states in which Portunus gives a value. */
const READY = new Set(["enabled", "dropped"]);

/** Keys whose name or description holds these words. Names only: Portunus gives no value here. */
export async function findKeys(words: string): Promise<PortunusKey[]> {
  const asked = words.trim().slice(0, 100);
  if (!asked) return [];
  // `--` so words that start with a dash are words.
  const { ok, out } = await run(["search", "--json", "--", asked]);
  let list: unknown;
  try {
    list = ok ? JSON.parse(out) : null;
  } catch {
    list = null;
  }
  if (!Array.isArray(list)) throw new PortunusError("failed", "Portunus did not answer. Run portunus doctor in a terminal to see why.");
  const text = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : "");
  return (list as Array<Record<string, unknown> | null>)
    .filter((one): one is Record<string, unknown> => one !== null && typeof one === "object" && typeof one.name === "string" && KEY_NAME.test(one.name) && (typeof one.state !== "string" || READY.has(one.state)))
    .map((one) => ({ name: String(one.name), about: text(one.description, 200) || text(one.purpose, 200), provider: text(one.provider, 60) }))
    .slice(0, 50);
}

interface Kept {
  value: Promise<string>;
  until: number;
  known?: string;
  /** Takes it away after ten minutes, also when nobody asks for it again. */
  end: NodeJS.Timeout;
}
const kept = new Map<string, Kept>();

/** The clock goes too: it would hold on to the key until it rings. */
function drop(name: string, entry: Kept | undefined): void {
  if (!entry || kept.get(name) !== entry) return;
  clearTimeout(entry.end);
  kept.delete(name);
}

/** The key by this name, from memory or from Portunus. Throws a PortunusError. */
export function keyFromPortunus(name: string): Promise<string> {
  const have = kept.get(name);
  if (have && have.until > Date.now()) return have.value;
  drop(name, have);
  const value = resolveKey(name);
  const entry: Kept = { value, until: Date.now() + KEEP_MS, end: setTimeout(() => drop(name, entry), KEEP_MS) };
  entry.end.unref();
  kept.set(name, entry);
  value.then(
    (key) => (entry.known = key),
    // A refusal is not kept: the next request asks again.
    () => drop(name, entry),
  );
  return value;
}

/** Whether a text holds this key: an address could echo what it was sent. */
export function holdsKey(name: string, text: string): boolean {
  const known = kept.get(name)?.known;
  return known !== undefined && text.includes(known);
}

/** Lets a key go, so the next request asks Portunus again: after the model refused it, or when another is chosen. */
export function letKeyGo(name?: string): void {
  for (const [one, entry] of [...kept]) if (name === undefined || one === name) drop(one, entry);
}

async function resolveKey(name: string): Promise<string> {
  if (!KEY_NAME.test(name)) throw new PortunusError("unknown", "That is not the name of a key in Portunus. Choose it again in the settings.");
  const memory = process.env.XDG_RUNTIME_DIR;
  const base = memory && path.isAbsolute(memory) && fs.existsSync(memory) ? memory : os.tmpdir();
  const dir = fs.mkdtempSync(path.join(base, "sosia-key-"));
  try {
    const { ok, out, err } = await run(["resolve", `{{secret:${name}}}`], { TMPDIR: dir, TEMP: dir, TMP: dir });
    if (!ok) throw refusal(name, err);
    const file = out.trim();
    // Only a plain file in the folder made for it: never a path from elsewhere.
    if (path.dirname(path.resolve(file)) !== dir || !fs.lstatSync(file).isFile()) throw new Error("not where it should be");
    const value = fs.readFileSync(file, "utf8").trim();
    if (!value || value.length > 10_000 || /[\r\n]/.test(value)) throw new PortunusError("failed", `What Portunus holds as ${name} is not a key. Choose another in the settings.`);
    return value;
  } catch (error) {
    if (error instanceof PortunusError) throw error;
    throw new PortunusError("failed", `Portunus did not give ${name}. Run portunus doctor in a terminal to see why.`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function refusal(name: string, err: string): PortunusError {
  if (/unknown reference/i.test(err)) return new PortunusError("unknown", `Portunus has no key called ${name}. Choose another in the settings.`);
  if (/needs approval|fresh consent/i.test(err)) return new PortunusError("asks", `Portunus wants your yes before it gives ${name}. Run portunus approve ${name} in a terminal, then ask again.`);
  if (/not injectable/i.test(err)) return new PortunusError("failed", `Portunus holds ${name} but does not give it out: it was taken back or has no value yet. Look at it in Portunus.`);
  if (/not authorized/i.test(err)) return new PortunusError("failed", `Portunus does not let Sosia have ${name}. Allow it there, or choose another in the settings.`);
  return new PortunusError("failed", `Portunus did not give ${name}. It may be locked or need a new sign-in: run portunus doctor in a terminal to see.`);
}

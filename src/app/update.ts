// Looking for a new release and checking it. Installing one is ap-20.
//
// A release on GitHub carries release.json (the manifest, vulcan#64's
// pantheon.release/v1) and release.json.sig, an Ed25519 signature over the
// manifest's exact bytes made with our own update key. The manifest names
// every file with its hash, so one signature covers them all. Looking sends
// nothing but the address: no version, no twin, no header of ours.
import { createHash, createPublicKey, generateKeyPairSync, sign, verify, type KeyObject } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const PRODUCT = "mdostal/sosia";
export const SCHEMA = "pantheon.release/v1";
export const RELEASES = "https://github.com/mdostal/sosia/releases/latest/download/";
export const MANIFEST = "release.json";
export const SIGNATURE = "release.json.sig";
/** The public half of our update key. `scripts/release keygen` writes it; until then nothing is offered. */
export const UPDATE_KEY_FILE = new URL("./update-key.pem", import.meta.url);

export type Kind = "easy" | "breaking";

export interface Manifest {
  schema: typeof SCHEMA;
  product: typeof PRODUCT;
  version: string;
  kind: Kind;
  commit: string;
  summary: string;
  changes: string[];
  breaks: { area: string; what: string; plain: string }[];
  /** The oldest version that may go straight to this one. */
  min_from: string;
  data_reversible: boolean;
  checks: { gate: "passed"; steps: string[] };
  /** Every release so far that was breaking, so that skipping over one is seen without a second request. */
  breaking_versions: string[];
  files: { name: string; sha256: string; size: number }[];
}

export interface Offer {
  version: string;
  /** Breaking when this release or any one skipped over is. */
  kind: Kind;
  summary: string;
  changes: string[];
  breaks: Manifest["breaks"];
  manifest: Manifest;
}

export type Look = { looked: false; why: "off" | "no_update_key" } | { looked: true; upToDate: true; version: string } | { looked: true; upToDate: false; offer: Offer };

/** Codes, never a path, a key or record text. */
export type UpdateCode = "bad_signature" | "bad_manifest" | "other_product" | "not_checked" | "older" | "too_old" | "tampered" | "unreachable";

export class UpdateError extends Error {
  readonly code: UpdateCode;
  constructor(code: UpdateCode, message: string) {
    super(message);
    this.code = code;
  }
}

const VERSION = /^(\d+)\.(\d+)\.(\d+)$/;

export function compareVersions(a: string, b: string): number {
  const [x, y] = [VERSION.exec(a), VERSION.exec(b)];
  if (!x || !y) throw new UpdateError("bad_manifest", "A version is not of the form 1.2.3");
  for (let i = 1; i <= 3; i += 1) if (Number(x[i]) !== Number(y[i])) return Number(x[i]) - Number(y[i]);
  return 0;
}

const isStrings = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === "string");

function parseManifest(bytes: Uint8Array): Manifest {
  let m: Partial<Manifest>;
  try {
    m = JSON.parse(Buffer.from(bytes).toString("utf8")) as Partial<Manifest>;
  } catch {
    throw new UpdateError("bad_manifest", "The manifest is not JSON");
  }
  const ok =
    m.schema === SCHEMA &&
    typeof m.version === "string" &&
    VERSION.test(m.version) &&
    (m.kind === "easy" || m.kind === "breaking") &&
    typeof m.summary === "string" &&
    isStrings(m.changes) &&
    Array.isArray(m.breaks) &&
    m.breaks.every((b) => typeof b?.plain === "string" && b.plain.length > 0) &&
    (m.kind === "easy" || m.breaks.length > 0) &&
    typeof m.min_from === "string" &&
    VERSION.test(m.min_from) &&
    isStrings(m.breaking_versions) &&
    m.breaking_versions.every((v) => VERSION.test(v)) &&
    Array.isArray(m.files) &&
    m.files.every((f) => typeof f?.name === "string" && /^[0-9a-f]{64}$/.test(String(f.sha256)) && Number.isInteger(f.size));
  if (!ok) throw new UpdateError("bad_manifest", "The manifest is missing a field or has a wrong one");
  if (m.product !== PRODUCT) throw new UpdateError("other_product", "The release is for another program");
  if (m.checks?.gate !== "passed") throw new UpdateError("not_checked", "The release did not pass its checks");
  return m as Manifest;
}

/** The manifest, if and only if our key signed exactly these bytes. */
export function verifyManifest(bytes: Uint8Array, signature: string, key: KeyObject): Manifest {
  let good = false;
  try {
    good = verify(null, bytes, key, Buffer.from(signature.trim(), "base64"));
  } catch {
    good = false;
  }
  if (!good) throw new UpdateError("bad_signature", "The release is not signed with our update key");
  return parseManifest(bytes);
}

/** What a checked manifest means for the version installed here. */
export function judge(manifest: Manifest, installed: string): Offer | null {
  const order = compareVersions(manifest.version, installed);
  if (order === 0) return null;
  if (order < 0) throw new UpdateError("older", "The release offered is older than the one installed");
  if (compareVersions(installed, manifest.min_from) < 0) throw new UpdateError("too_old", "This version must first update to an earlier release");
  const skipped = manifest.breaking_versions.some((v) => compareVersions(v, installed) > 0 && compareVersions(v, manifest.version) <= 0);
  const { version, summary, changes, breaks } = manifest;
  return { version, kind: manifest.kind === "breaking" || skipped ? "breaking" : "easy", summary, changes, breaks, manifest };
}

/** Refuses a file that is not exactly the one the signed manifest names. */
export function checkFile(manifest: Manifest, name: string, bytes: Uint8Array): void {
  const entry = manifest.files.find((f) => f.name === name);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  if (!entry || entry.size !== bytes.byteLength || entry.sha256 !== sha256) throw new UpdateError("tampered", "The file is not the one the release was signed with");
}

export function readUpdateKey(file: URL | string = UPDATE_KEY_FILE): KeyObject | null {
  if (!fs.existsSync(file)) return null;
  return createPublicKey(fs.readFileSync(file, "utf8"));
}

/** Fetching is passed in, so that a test can see every request made. */
export type Get = (url: string) => Promise<{ ok: boolean; status: number; arrayBuffer(): Promise<ArrayBuffer> }>;

async function download(get: Get, url: string): Promise<Uint8Array> {
  let response: Awaited<ReturnType<Get>>;
  try {
    response = await get(url);
  } catch {
    throw new UpdateError("unreachable", "The release page could not be reached");
  }
  if (!response.ok) throw new UpdateError("unreachable", `The release page answered ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

export async function look(options: { installed: string; on: boolean; key: KeyObject | null; get?: Get; address?: string }): Promise<Look> {
  if (!options.on) return { looked: false, why: "off" };
  if (!options.key) return { looked: false, why: "no_update_key" };
  const get = options.get ?? ((url: string) => fetch(url));
  const address = options.address ?? RELEASES;
  const [bytes, signature] = await Promise.all([download(get, address + MANIFEST), download(get, address + SIGNATURE)]);
  const manifest = verifyManifest(bytes, Buffer.from(signature).toString("utf8"), options.key);
  const offer = judge(manifest, options.installed);
  return offer ? { looked: true, upToDate: false, offer } : { looked: true, upToDate: true, version: options.installed };
}

/** The version of this copy of Sosia. */
export function installedVersion(): string {
  return (JSON.parse(fs.readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { version: string }).version;
}

// The owner's switch. It lives beside the twin, not in it: a mirror twin is never written to.
const settingsFile = (home: string): string => path.join(home, "settings.json");

function readSettings(home: string): Record<string, unknown> {
  try {
    return JSON.parse(fs.readFileSync(settingsFile(home), "utf8")) as Record<string, unknown>;
  } catch {
    return {};
  }
}

/** On unless the owner turned it off. */
export const updatesOn = (home: string): boolean => readSettings(home).updates !== false;

export function setUpdates(home: string, on: boolean): void {
  fs.mkdirSync(home, { recursive: true, mode: 0o700 });
  const next = `${JSON.stringify({ ...readSettings(home), updates: on }, null, 2)}\n`;
  fs.writeFileSync(`${settingsFile(home)}.new`, next, { mode: 0o600 });
  fs.renameSync(`${settingsFile(home)}.new`, settingsFile(home));
}

// Making a release (scripts/release).

/** The manifest's bytes and their signature, as they go onto the release. */
export function signManifest(manifest: Manifest, privateKey: KeyObject): { bytes: Buffer; signature: string } {
  const bytes = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`);
  return { bytes, signature: `${sign(null, bytes, privateKey).toString("base64")}\n` };
}

export function fileEntry(name: string, bytes: Uint8Array): Manifest["files"][number] {
  return { name, sha256: createHash("sha256").update(bytes).digest("hex"), size: bytes.byteLength };
}

/** A commit subject marked breaking: `feat!: ...` or `fix(scope)!: ...`. */
export const BREAKING_SUBJECT = /^[a-z]+(\([^)]*\))?!:/;

/** easy or breaking, what changes and what breaks, from the commit subjects since the last release. */
export function describeCommits(subjects: string[]): Pick<Manifest, "kind" | "changes" | "breaks"> {
  const said = (subject: string) => subject.replace(/^[a-z]+(\([^)]*\))?!?:\s*/, "");
  const shown = subjects.filter((s) => /^(feat|fix|perf)(\([^)]*\))?!?:/.test(s) || BREAKING_SUBJECT.test(s));
  const breaks = subjects.filter((s) => BREAKING_SUBJECT.test(s)).map((s) => ({ area: "behaviour", what: s, plain: said(s) }));
  return { kind: breaks.length ? "breaking" : "easy", changes: shown.map(said), breaks };
}

export function newUpdateKey(): { privatePem: string; publicPem: string } {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  return { privatePem: privateKey.export({ type: "pkcs8", format: "pem" }).toString(), publicPem: publicKey.export({ type: "spki", format: "pem" }).toString() };
}

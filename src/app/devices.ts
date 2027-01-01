// Paired devices for "On my other devices" (PANT-4501). They reach Sosia
// through the tailnet name Vulcan's front door runs for it (PANT-4811).
//
// Keys are stored only as SHA-256 hashes in `devices.json` beside the twin
// (mode 0600, never included in a backup). Pairing codes live only in memory
// for a few minutes and a few wrong tries, and work once.
import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const DEVICES_FILE = "devices.json";
export const PAIR_TTL_MS = 5 * 60 * 1000;
export const PAIR_MAX_WRONG = 5;

const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const MAX_NAME = 80;

export interface PairedDeviceRecord {
  id: string;
  name: string;
  keyHash: string;
  pairedAt: string;
  lastSeenAt: string | null;
}

export interface PairedDevice {
  id: string;
  name: string;
  pairedAt: string;
  lastSeenAt: string | null;
}

/**
 * What an earlier Sosia set up for the tailnet itself: its own Tailscale node
 * ("node") or `tailscale serve` on this computer's name ("host"). Sosia no longer
 * runs either (PANT-4811); it is kept only to tell the owner what to take down.
 */
export interface OldTailnet {
  mode: "node" | "host";
  hostname: string | null;
  servePort: number | null;
}

export interface DevicesConfig {
  /** The owner's yes to paired devices reaching Sosia over the tailnet. */
  enabled: boolean;
  devices: PairedDeviceRecord[];
  old: OldTailnet | null;
}

/** The folder where Sosia's own Tailscale node kept its identity, before PANT-4811. Never backed up. */
export const OLD_NODE_DIR = "tailnet-node";

/**
 * Written beside `enabled` once the owner said yes to Vulcan's tailnet name. A yes given to
 * Sosia's own node or serve entry (a file without it) does not carry over to the new name.
 */
const YES_FOR = "vulcan-front-door";

const emptyConfig = (): DevicesConfig => ({ enabled: false, devices: [], old: null });

export const devicesPath = (home: string): string => path.join(home, DEVICES_FILE);

export const hashDeviceKey = (key: string): string => createHash("sha256").update(key, "utf8").digest("hex");

function sameHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
}

export function cleanDeviceName(raw: unknown): string {
  const text = typeof raw === "string" ? raw.trim().replace(/\s+/g, " ") : "";
  if (!text) return "Other device";
  return text.slice(0, MAX_NAME);
}

export function toPublicDevice(record: PairedDeviceRecord): PairedDevice {
  return {
    id: record.id,
    name: record.name,
    pairedAt: record.pairedAt,
    lastSeenAt: record.lastSeenAt,
  };
}

export function readDevices(home: string): DevicesConfig {
  const file = devicesPath(home);
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return emptyConfig();
  }
  if (!raw || typeof raw !== "object") return emptyConfig();
  const rec = raw as Record<string, unknown>;
  const enabled = rec.enabled === true && rec.yesFor === YES_FOR;
  const servePort = typeof rec.servePort === "number" && Number.isInteger(rec.servePort) && rec.servePort > 0 && rec.servePort < 65536 ? rec.servePort : null;
  const hostname = typeof rec.hostname === "string" && rec.hostname.trim() ? rec.hostname.trim().toLowerCase().replace(/\.$/, "") : null;
  const old: OldTailnet | null =
    rec.mode === "node" || hostname || servePort ? { mode: rec.mode === "node" ? "node" : "host", hostname, servePort } : null;
  const devices: PairedDeviceRecord[] = [];
  if (Array.isArray(rec.devices)) {
    for (const item of rec.devices) {
      if (!item || typeof item !== "object") continue;
      const d = item as Record<string, unknown>;
      if (typeof d.id !== "string" || typeof d.keyHash !== "string" || d.keyHash.length !== 64) continue;
      devices.push({
        id: d.id,
        name: cleanDeviceName(d.name),
        keyHash: d.keyHash,
        pairedAt: typeof d.pairedAt === "string" ? d.pairedAt : new Date().toISOString(),
        lastSeenAt: typeof d.lastSeenAt === "string" ? d.lastSeenAt : null,
      });
    }
  }
  return { enabled, devices, old };
}

export function writeDevices(home: string, config: DevicesConfig): void {
  fs.mkdirSync(home, { recursive: true, mode: 0o700 });
  const file = devicesPath(home);
  const tmp = `${file}.tmp-${process.pid}-${randomBytes(4).toString("hex")}`;
  const { old, ...rest } = config;
  const yes = { ...rest, yesFor: YES_FOR };
  // What the old setup left stays written until the owner says it is taken down.
  const body = old ? { ...yes, mode: old.mode, hostname: old.hostname, servePort: old.servePort } : yes;
  fs.writeFileSync(tmp, `${JSON.stringify(body, null, 2)}\n`, { mode: 0o600, flag: "wx" });
  fs.renameSync(tmp, file);
}

/** The owner's yes or no to paired devices over the tailnet. */
export function setDevicesEnabled(home: string, enabled: boolean): DevicesConfig {
  const next = { ...readDevices(home), enabled };
  writeDevices(home, next);
  return next;
}

/**
 * The owner took the old setup down: its note goes, and the old node's folder with
 * its Tailscale identity. Only a real folder is removed, never what a link points to.
 */
export function forgetOldTailnet(home: string): DevicesConfig {
  const dir = path.join(home, OLD_NODE_DIR);
  const st = fs.lstatSync(dir, { throwIfNoEntry: false });
  if (st?.isDirectory()) fs.rmSync(dir, { recursive: true, force: true });
  else if (st?.isSymbolicLink()) fs.unlinkSync(dir);
  const next = { ...readDevices(home), old: null };
  writeDevices(home, next);
  return next;
}

/** True when an earlier Sosia's own node left its folder beside the twin. */
export function oldNodeLeft(home: string): boolean {
  return fs.lstatSync(path.join(home, OLD_NODE_DIR), { throwIfNoEntry: false }) !== undefined;
}

export function addDevice(home: string, name?: unknown, now: () => Date = () => new Date()): { key: string; device: PairedDevice } {
  const config = readDevices(home);
  const key = randomBytes(32).toString("base64url");
  const record: PairedDeviceRecord = {
    id: randomUUID(),
    name: cleanDeviceName(name),
    keyHash: hashDeviceKey(key),
    pairedAt: now().toISOString(),
    lastSeenAt: null,
  };
  config.devices.push(record);
  writeDevices(home, config);
  return { key, device: toPublicDevice(record) };
}

export function renameDevice(home: string, id: string, name: unknown): PairedDevice | null {
  const config = readDevices(home);
  const found = config.devices.find((d) => d.id === id);
  if (!found) return null;
  found.name = cleanDeviceName(name);
  writeDevices(home, config);
  return toPublicDevice(found);
}

export function removeDevice(home: string, id: string): boolean {
  const config = readDevices(home);
  const before = config.devices.length;
  config.devices = config.devices.filter((d) => d.id !== id);
  if (config.devices.length === before) return false;
  writeDevices(home, config);
  return true;
}

/** How often a device's last visit is written down, at most. */
const SEEN_EVERY_MS = 10 * 60 * 1000;

export function verifyDeviceKey(home: string, token: string, now: () => Date = () => new Date()): PairedDevice | null {
  if (!token) return null;
  const config = readDevices(home);
  if (!config.enabled || config.devices.length === 0) return null;
  const given = hashDeviceKey(token);
  for (const device of config.devices) {
    if (!sameHex(given, device.keyHash)) continue;
    const at = now();
    if (device.lastSeenAt === null || at.getTime() - Date.parse(device.lastSeenAt) >= SEEN_EVERY_MS) {
      device.lastSeenAt = at.toISOString();
      try {
        writeDevices(home, config);
      } catch {
        // The visit is only for the list; a full disk does not lock the device out.
      }
    }
    return toPublicDevice(device);
  }
  return null;
}

const normalizeCode = (code: string): string => code.toUpperCase().replace(/[\s-]/g, "");

export class PairingManager {
  #code: string | null = null;
  #expiresAt = 0;
  #wrong = 0;
  readonly #now: () => number;
  readonly #ttlMs: number;
  readonly #maxWrong: number;

  constructor(opts: { now?: () => number; ttlMs?: number; maxWrong?: number } = {}) {
    this.#now = opts.now ?? (() => Date.now());
    this.#ttlMs = opts.ttlMs ?? PAIR_TTL_MS;
    this.#maxWrong = opts.maxWrong ?? PAIR_MAX_WRONG;
  }

  issue(): { code: string; expiresAt: string } {
    const letters = Array.from({ length: 8 }, () => CROCKFORD[randomInt(CROCKFORD.length)]).join("");
    const code = `${letters.slice(0, 4)}-${letters.slice(4)}`;
    this.#code = code;
    this.#expiresAt = this.#now() + this.#ttlMs;
    this.#wrong = 0;
    return { code, expiresAt: new Date(this.#expiresAt).toISOString() };
  }

  active(): { expiresAt: string } | null {
    if (!this.#code) return null;
    if (this.#now() >= this.#expiresAt || this.#wrong >= this.#maxWrong) {
      this.#code = null;
      return null;
    }
    return { expiresAt: new Date(this.#expiresAt).toISOString() };
  }

  redeem(given: string): boolean {
    if (!this.#code) return false;
    if (this.#now() >= this.#expiresAt || this.#wrong >= this.#maxWrong) {
      this.#code = null;
      return false;
    }
    const a = createHash("sha256").update(normalizeCode(given)).digest();
    const b = createHash("sha256").update(normalizeCode(this.#code)).digest();
    if (!timingSafeEqual(a, b)) {
      this.#wrong += 1;
      if (this.#wrong >= this.#maxWrong) this.#code = null;
      return false;
    }
    this.#code = null;
    this.#wrong = 0;
    return true;
  }

  clear(): void {
    this.#code = null;
    this.#wrong = 0;
  }
}

// The link from the owner's app to their own website (story ap-31). The site
// keeps the questions it could not answer and the messages visitors wrote;
// the app fetches them with the owner token. The website never calls this
// computer. site-link.json is kept in the twin's folder, 0600, and the token
// never leaves this file except in the Authorization header to that address.
import fs from "node:fs";
import path from "node:path";

import { z } from "zod";

import { checkModelAddress } from "./model/config.ts";

export const SITE_LINK_FILE = "site-link.json";

export interface SiteLink {
  address: string;
  token: string;
}

export class SiteLinkError extends Error {}

const Stored = z.object({ address: z.string().max(500), token: z.string().min(32).max(500) }).strict();
export const SiteLinkInput = z.object({ address: z.string().trim().min(1).max(500), token: z.string().trim().min(32).max(500).optional() }).strict();

const fileOf = (home: string) => path.join(home, SITE_LINK_FILE);
const tidy = (address: string) => address.trim().replace(/\/+$/, "");

/** Why an address is refused, or null: https, or http on this computer only. */
export function siteAddressProblem(address: string): string | null {
  return checkModelAddress(address);
}

export function readSiteLink(home: string): SiteLink | null {
  const file = fileOf(home);
  if (!fs.existsSync(file)) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    throw new SiteLinkError(`${SITE_LINK_FILE} cannot be read. Link your website again.`);
  }
  const parsed = Stored.safeParse(raw);
  if (!parsed.success || siteAddressProblem(parsed.data.address)) throw new SiteLinkError(`${SITE_LINK_FILE} is not a link Sosia knows. Link your website again.`);
  return parsed.data;
}

/** Saves the link. A token left out keeps the old one for the same address. */
export function saveSiteLink(home: string, input: z.infer<typeof SiteLinkInput>): SiteLink {
  const address = tidy(input.address);
  const refused = siteAddressProblem(address);
  if (refused) throw new SiteLinkError(refused);
  let previous: SiteLink | null = null;
  try {
    previous = readSiteLink(home);
  } catch {
    previous = null;
  }
  const token = input.token ?? (previous?.address === address ? previous.token : undefined);
  if (!token) throw new SiteLinkError("Paste the owner token from your site's site.json.");
  const link = { address, token };
  const file = fileOf(home);
  fs.mkdirSync(home, { recursive: true, mode: 0o700 });
  const building = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(building, `${JSON.stringify(link, null, 2)}\n`, { mode: 0o600 });
  fs.chmodSync(building, 0o600);
  fs.renameSync(building, file);
  return link;
}

export function dropSiteLink(home: string): void {
  fs.rmSync(fileOf(home), { force: true });
}

/** What the window may see: never the token. */
export const viewOfLink = (link: SiteLink | null) => (link ? { address: link.address, token: true } : null);

const Question = z.object({ id: z.string().uuid(), chat: z.string().max(100).nullable(), question: z.string().max(4000), at: z.string().max(40) });
const Message = z.object({ id: z.string().uuid(), chat: z.string().max(100).nullable(), name: z.string().max(200).nullable(), reach: z.string().max(500), text: z.string().max(8000), at: z.string().max(40) });
const Waiting = z.object({ questions: z.array(Question).max(5000), messages: z.array(Message).max(5000) });
export type SiteWaiting = z.infer<typeof Waiting>;

export type SiteFetchCode = "no_link" | "unreachable" | "refused" | "bad_answer";
export class SiteFetchError extends Error {
  readonly code: SiteFetchCode;
  constructor(code: SiteFetchCode, message: string) {
    super(message);
    this.code = code;
  }
}

export interface SiteFetchOptions {
  fetch?: typeof globalThis.fetch;
  timeoutMs?: number;
}

async function call(link: SiteLink, pathname: string, method: "GET" | "DELETE", opts: SiteFetchOptions): Promise<unknown> {
  const doFetch = opts.fetch ?? globalThis.fetch;
  let res: Response;
  try {
    // No redirects: the token goes to the address the owner typed and nowhere else.
    res = await doFetch(`${link.address}${pathname}`, { method, redirect: "manual", headers: { Authorization: `Bearer ${link.token}`, Accept: "application/json" }, signal: AbortSignal.timeout(opts.timeoutMs ?? 15_000) });
  } catch {
    throw new SiteFetchError("unreachable", "Your website did not answer. Is the site running?");
  }
  if (res.status === 401) throw new SiteFetchError("refused", "Your website refused the owner token. Paste it again from site.json.");
  if (res.status >= 300 && res.status < 400) throw new SiteFetchError("refused", "Your website sent Sosia somewhere else. Use the site's own address.");
  if (!res.ok) throw new SiteFetchError("bad_answer", `Your website answered ${res.status}.`);
  const text = await res.text();
  if (text.length > 8 * 1024 * 1024) throw new SiteFetchError("bad_answer", "Your website's answer is too long.");
  try {
    return JSON.parse(text);
  } catch {
    throw new SiteFetchError("bad_answer", "Your website's answer is not one Sosia understands.");
  }
}

/** The questions and messages waiting on the website. */
export async function fetchWaiting(link: SiteLink, opts: SiteFetchOptions = {}): Promise<SiteWaiting> {
  const parsed = Waiting.safeParse(await call(link, "/owner/waiting", "GET", opts));
  if (!parsed.success) throw new SiteFetchError("bad_answer", "Your website's answer is not one Sosia understands.");
  return parsed.data;
}

/** Deletes one question or message on the website, once the owner is done with it. */
export async function removeWaiting(link: SiteLink, kind: "question" | "message", id: string, opts: SiteFetchOptions = {}): Promise<void> {
  if (!z.string().uuid().safeParse(id).success) throw new SiteFetchError("bad_answer", "That is not a question on your website.");
  await call(link, `/owner/${kind}/${id}`, "DELETE", opts);
}

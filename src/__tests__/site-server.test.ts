// The site for Ask my twin (story ap-31): a small server on the owner's
// website that reads the public copy only. These tests start it on a
// made-up copy with a scripted model. All people and words are made up.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { SiteModelError } from "../ask-public.ts";
import { readSiteConfig, startSite, type Site, type SiteConfig } from "../../site/server.ts";
import { scriptedPublicEngine, writePublicCopy, type PublicStep } from "./public-fixture.ts";

const TOKEN = "t".repeat(40);
const SERVER = fileURLToPath(new URL("../../site/server.ts", import.meta.url));
let dir: string;
let site: Site | null = null;
let clock = new Date("2026-07-02T12:00:00Z");

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-site-"));
  writePublicCopy(dir);
  clock = new Date("2026-07-02T12:00:00Z");
});
afterEach(async () => {
  await site?.close();
  site = null;
  fs.rmSync(dir, { recursive: true, force: true });
});

const config = (more: Partial<SiteConfig> = {}): SiteConfig => ({ copy: path.join(dir, "public.db"), model: { provider: "anthropic", model: "m", key: "k" }, ownerToken: TOKEN, ...more });

async function start(steps: PublicStep[], more: Partial<SiteConfig> = {}) {
  const engine = scriptedPublicEngine(steps);
  site = await startSite({ folder: dir, config: config(more), engine, now: () => clock });
  return engine;
}

const post = (url: string, body: unknown) => fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const owner = (url: string, method = "GET") => fetch(url, { method, headers: { Authorization: `Bearer ${TOKEN}` } });
const VISITOR = "visitor-0001";

describe("the site", () => {
  it("serves the page, which says it is a digital twin and that chats are read and deleted", async () => {
    await start([]);
    const res = await fetch(`${site!.url}/`);
    expect(res.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect(res.headers.get("set-cookie")).toBeNull();
    const html = await res.text();
    expect(html).toContain("digital twin, not me");
    expect(html).toContain("I can read these chats");
    expect(html).toContain("30 days");
    expect(html).toContain('role="log"');
    expect(html).not.toMatch(/https?:\/\/(?!127)/);
    const about = (await (await fetch(`${site!.url}/api/about`)).json()) as { name: string; says: Record<string, string> };
    expect(about.name).toBe("Robin Vale");
    expect(about.says.twin).toMatch(/digital twin/);
    expect((await fetch(`${site!.url}/tokens.css`)).status).toBe(200);
  });

  it("answers from the public copy with sources the page can open", async () => {
    await start([{ call: "find", query: "glaze" }, "I ran forty glaze test tiles to match an old celadon (sosia:evidence/12)."]);
    const res = await post(`${site!.url}/api/ask`, { visitor: VISITOR, text: "Do you know glazes?" });
    const body = (await res.json()) as { chat: string; answer: { kind: string; sources: { link: string }[] } };
    expect(body.answer.kind).toBe("answer");
    const source = await fetch(`${site!.url}/api/source?link=${encodeURIComponent(body.answer.sources[0]!.link)}`);
    expect(((await source.json()) as { source: { title: string } }).source.title).toBe("Glaze test tiles");
    expect((await fetch(`${site!.url}/api/source?link=${encodeURIComponent("sosia:evidence/99")}`)).status).toBe(404);
  });

  it("keeps a question it cannot answer for the owner's app, which deletes it once fetched", async () => {
    await start(["I have not done that."]);
    await post(`${site!.url}/api/ask`, { visitor: VISITOR, text: "Do you do bronze casting?" });
    expect((await fetch(`${site!.url}/owner/waiting`)).status).toBe(401);
    expect((await fetch(`${site!.url}/owner/waiting`, { headers: { Authorization: "Bearer wrong" } })).status).toBe(401);
    const waiting = (await (await owner(`${site!.url}/owner/waiting`)).json()) as { questions: { id: string; question: string }[] };
    expect(waiting.questions.map((q) => q.question)).toEqual(["Do you do bronze casting?"]);
    expect((await owner(`${site!.url}/owner/question/${waiting.questions[0]!.id}`, "DELETE")).status).toBe(200);
    expect(((await (await owner(`${site!.url}/owner/waiting`)).json()) as { questions: unknown[] }).questions).toEqual([]);
  });

  it("AC6: at the day's cap no model is called and the message form still works", async () => {
    const engine = await start(["I kept a firing log (sosia:evidence/11)."], { limits: { dayCents: 2, centsPerAnswer: 2 } });
    await post(`${site!.url}/api/ask`, { visitor: VISITOR, text: "kilns?" });
    const capped = (await (await post(`${site!.url}/api/ask`, { visitor: "visitor-0002", text: "kilns?" })).json()) as { answer: { kind: string; offer: string } };
    expect(capped.answer).toMatchObject({ kind: "cap", offer: "message" });
    expect(engine.calls).toBe(1);
    const sent = await post(`${site!.url}/api/message`, { visitor: "visitor-0002", name: "Sam", reach: "sam@example.invalid", text: "Can we talk about a kiln?" });
    expect(sent.status).toBe(200);
    const waiting = (await (await owner(`${site!.url}/owner/waiting`)).json()) as { messages: { text: string }[] };
    expect(waiting.messages.map((m) => m.text)).toEqual(["Can we talk about a kiln?"]);
  });

  it("refuses a question that is too long and a body that is not JSON", async () => {
    const engine = await start(["x"], { limits: { maxChars: 50 } });
    const long = (await (await post(`${site!.url}/api/ask`, { visitor: VISITOR, text: "a".repeat(60) })).json()) as { answer: { kind: string } };
    expect(long.answer.kind).toBe("long");
    expect(engine.calls).toBe(0);
    const form = await fetch(`${site!.url}/api/ask`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "text=hi" });
    expect(form.status).toBe(415);
  });

  it("deletes chats, questions and messages after 30 days", async () => {
    await start(["Nothing on file."]);
    await post(`${site!.url}/api/ask`, { visitor: VISITOR, text: "Where did you study?" });
    await post(`${site!.url}/api/message`, { visitor: VISITOR, reach: "x@example.invalid", text: "hello" });
    clock = new Date("2026-08-02T12:00:00Z");
    site!.store.sweep(clock);
    const waiting = (await (await owner(`${site!.url}/owner/waiting`)).json()) as { questions: unknown[]; messages: unknown[] };
    expect(waiting).toEqual({ questions: [], messages: [] });
    expect(((await (await owner(`${site!.url}/owner/chats`)).json()) as { chats: unknown[] }).chats).toEqual([]);
  });

  it("only listens on this computer", async () => {
    await start([]);
    expect(site!.url).toMatch(/^http:\/\/127\.0\.0\.1:/);
  });
});

describe("AC5: the signed-in claude as the site's model", () => {
  it("startSite refuses and says why", async () => {
    await expect(startSite({ folder: dir, config: config({ model: { provider: "claude", model: "claude" } }) })).rejects.toThrow(SiteModelError);
    await expect(startSite({ folder: dir, config: config({ model: { provider: "claude", model: "claude" } }) })).rejects.toThrow(/answers only you/);
  });

  it("node site/server.ts refuses and says why", () => {
    fs.writeFileSync(path.join(dir, "site.json"), JSON.stringify({ copy: "public.db", model: { provider: "claude", model: "claude" }, ownerToken: TOKEN }));
    const run = spawnSync(process.execPath, [SERVER, dir], { encoding: "utf8", timeout: 30_000 });
    expect(run.status).toBe(1);
    expect(run.stderr).toMatch(/cannot use your signed-in claude command/);
  });

  it("a short owner token is refused", () => {
    fs.writeFileSync(path.join(dir, "site.json"), JSON.stringify({ copy: "public.db", model: { provider: "anthropic", model: "m" }, ownerToken: "short" }));
    expect(() => readSiteConfig(dir, {})).toThrow(/at least 32/);
  });
});

// The Add routes (story ap-09): files sent one by one, pasted text, marked
// lines, and the owner's choices on a recording. Made-up twins and people only.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Session } from "../app/launch.ts";
import { startServer, type AppServer } from "../app/server.ts";
import { DEMO_OWNER, makeDemo } from "../demo.ts";
import { twinDbPath } from "../home.ts";
import { BROKEN, DOCUMENTS, makeZip } from "./material/make.ts";

let dir: string;
let server: AppServer | null = null;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-app-add-"));
});
afterEach(async () => {
  await server?.close();
  server = null;
  fs.rmSync(dir, { recursive: true, force: true });
});

interface Answer {
  status: number;
  json: () => any;
}

function call(port: number, opts: { method?: string; path: string; headers?: Record<string, string>; body?: string | Buffer }): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, method: opts.method ?? "GET", path: opts.path, headers: { host: `127.0.0.1:${port}`, ...opts.headers } }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => (body += chunk));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, json: () => JSON.parse(body) }));
    });
    req.on("error", reject);
    if (opts.body !== undefined) req.write(opts.body);
    req.end();
  });
}

async function start(mode: "own" | "mirror" = "own"): Promise<{ port: number; key: string; home: string }> {
  const home = path.join(dir, `twin-${mode}`);
  makeDemo({ home, mode });
  const session = new Session();
  server = await startServer({ home, session });
  const traded = await call(server.port, { method: "POST", path: "/api/start", headers: { origin: `http://127.0.0.1:${server.port}`, "content-type": "application/json" }, body: JSON.stringify({ code: session.pageCode }) });
  return { port: server.port, key: traded.json().key, home };
}

const sendFile = (port: number, key: string, name: string, bytes: Buffer, as?: string) =>
  call(port, {
    method: "POST",
    path: `/api/documents?name=${encodeURIComponent(name)}${as ? `&as=${as}` : ""}`,
    headers: { origin: `http://127.0.0.1:${port}`, authorization: `Bearer ${key}`, "content-type": "application/octet-stream" },
    body: bytes,
  });
const post = (port: number, key: string, route: string, body?: unknown) =>
  call(port, { method: "POST", path: route, headers: { origin: `http://127.0.0.1:${port}`, authorization: `Bearer ${key}`, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const get = (port: number, key: string, route: string) => call(port, { path: route, headers: { authorization: `Bearer ${key}` } });

describe("POST /api/documents", () => {
  it("takes ten files at once; the one that fails says why and the other nine are added", async () => {
    const { port, key } = await start();
    const files = [...DOCUMENTS.slice(0, 9), { name: BROKEN.name, bytes: BROKEN.bytes }];
    const answers = await Promise.all(files.map((file) => sendFile(port, key, file.name, file.bytes)));
    const ok = answers.filter((answer) => answer.status === 200);
    const failed = answers.filter((answer) => answer.status !== 200);
    expect(ok).toHaveLength(9);
    expect(failed).toHaveLength(1);
    expect(failed[0]!.status).toBe(400);
    expect(failed[0]!.json().error.message).toMatch(/could not be read/);
    const added = (await get(port, key, "/api/added")).json().items;
    expect(added.filter((item: any) => item.kind === "document")).toHaveLength(9);
  });

  it("gives one document for the same file twice, and says it was there", async () => {
    const { port, key } = await start();
    const file = DOCUMENTS[0]!;
    const first = (await sendFile(port, key, file.name, file.bytes)).json();
    const second = (await sendFile(port, key, "renamed.txt", file.bytes)).json();
    expect(first).toMatchObject({ added: true });
    expect(second).toMatchObject({ added: false, id: first.id });
  });

  it("keeps a PDF without text and says so", async () => {
    const { port, key } = await start();
    const scan = DOCUMENTS.find((d) => d.name === "scanned-certificate.pdf")!;
    expect((await sendFile(port, key, scan.name, scan.bytes)).json()).toMatchObject({ as: "document", note: "no text" });
    const [item] = (await get(port, key, "/api/added")).json().items;
    expect(item).toMatchObject({ kind: "document", note: "no text", lineCount: 0 });
  });

  it("wants the bytes as they are, and a name", async () => {
    const { port, key } = await start();
    expect((await post(port, key, "/api/documents", { text: "x" })).status).toBe(415);
    const nameless = await call(port, { method: "POST", path: "/api/documents", headers: { origin: `http://127.0.0.1:${port}`, authorization: `Bearer ${key}`, "content-type": "application/octet-stream" }, body: "hello" });
    expect(nameless.status).toBe(400);
  });

  it("refuses a mirror and leaves it as it was", async () => {
    const { port, key, home } = await start("mirror");
    const before = fs.readFileSync(twinDbPath(home));
    const answer = await sendFile(port, key, DOCUMENTS[0]!.name, DOCUMENTS[0]!.bytes);
    expect(answer.status).toBe(409);
    expect(answer.json().error.code).toBe("mirror");
    expect(fs.readFileSync(twinDbPath(home)).equals(before)).toBe(true);
  });
});

describe("a LinkedIn export (ap-22)", () => {
  const EXPORT = makeZip({
    "Skills.csv": "Name\nCoil building",
    "messages.csv": "FROM,CONTENT\nMarlow Fenwick,see you at the market",
  });

  it("is read as an export: its skill waits as a suggestion, and no message is kept", async () => {
    const { port, key, home } = await start();
    const answer = await sendFile(port, key, "Basic_LinkedInDataExport.zip", EXPORT);
    expect(answer.status).toBe(200);
    expect(answer.json()).toMatchObject({ as: "linkedin", added: true, suggested: 1, seen: 0 });
    const waiting = (await get(port, key, "/api/waiting")).json();
    expect(JSON.stringify(waiting)).toContain("Coil building");
    expect(fs.readFileSync(twinDbPath(home)).toString("latin1")).not.toContain("Marlow Fenwick");
  });

  it("says why another zip is not read", async () => {
    const { port, key } = await start();
    const answer = await sendFile(port, key, "photos.zip", makeZip({ "kiln.txt": "a photo" }));
    expect(answer.status).toBe(400);
    expect(answer.json().error.message).toMatch(/LinkedIn export/);
  });
});

describe("pasted text and marked lines", () => {
  it("adds pasted text, and marked lines wait as a suggestion until a yes", async () => {
    const { port, key } = await start();
    const added = (await post(port, key, "/api/documents/text", { name: "notes", text: "I fire wood kilns.\nI teach glaze mixing." })).json();
    expect(added).toMatchObject({ as: "document", lines: 2 });
    const opened = (await get(port, key, `/api/open?link=${encodeURIComponent(`sosia:document/${added.id}#line=2`)}`)).json();
    expect(opened.lines.find((line: any) => line.here)).toMatchObject({ line: 2, text: "I teach glaze mixing." });
    const marked = await post(port, key, `/api/documents/${added.id}/suggest`, { from: 2, change: { do: "fact", kind: "skill", name: "Glaze mixing" } });
    expect(marked.json()).toEqual({ state: "added" });
    expect((await get(port, key, "/api/find?q=glaze%20mixing&kind=fact")).json()).toEqual([]);
    const outside = await post(port, key, `/api/documents/${added.id}/suggest`, { from: 9, change: { do: "fact", kind: "skill", name: "Glaze mixing" } });
    expect(outside.status).toBe(400);
  });

  it("says why empty text or a transcript with no one speaking is refused", async () => {
    const { port, key } = await start();
    expect((await post(port, key, "/api/documents/text", { text: "   " })).json().error.message).toMatch(/no text/);
    expect((await post(port, key, "/api/documents/text", { text: "Just a paragraph of prose.", as: "transcript" })).json().error.message).toMatch(/No one speaks/);
  });
});

describe("a transcript and the owner's choices", () => {
  const TALK = ["[00:02] Speaker 1: The downdraft kiln breathes through its flue.", "[00:15] Robin Vale: How long is a firing?", "[00:21] Speaker 1: About eleven hours to cone ten."].join("\n");

  it("holds Speaker 1 until the owner says that is them, then their words are found", async () => {
    const { port, key } = await start();
    const added = (await sendFile(port, key, "kiln-talk.txt", Buffer.from(TALK), "transcript")).json();
    expect(added).toMatchObject({ as: "recording", held: "owner's voice not named" });
    expect((await get(port, key, "/api/find?q=eleven%20hours&kind=recording")).json().filter((hit: any) => hit.link.startsWith(`sosia:recording/${added.id}#`))).toEqual([]);
    const item = (await get(port, key, "/api/added")).json().items.find((row: any) => row.kind === "recording");
    expect(item.speakers).toEqual([
      { name: "Speaker 1", owner: false },
      { name: "Robin Vale", owner: false },
    ]);
    expect((await post(port, key, `/api/recordings/${added.id}/speaker`, { speaker: "Speaker 1" })).json()).toMatchObject({ held: null, searchable: 2 });
    const hits = (await get(port, key, "/api/find?q=eleven%20hours&kind=recording")).json();
    expect(hits[0].link).toBe(`sosia:recording/${added.id}#turn=2`);
    const opened = (await get(port, key, `/api/open?link=${encodeURIComponent(hits[0].link)}`)).json();
    expect(JSON.stringify(opened)).toContain("About eleven hours to cone ten.");
    expect((await get(port, key, "/api/find?q=firing&kind=recording")).json().filter((hit: any) => hit.link.startsWith(`sosia:recording/${added.id}#`))).toEqual([]);
    expect((await post(port, key, `/api/recordings/${added.id}/speaker`, { speaker: "Nobody" })).status).toBe(400);
  });

  it("lets the owner release a held recording and hold it again", async () => {
    const { port, key } = await start();
    const text = `[00:01] ${DEMO_OWNER}: The doctor gave the diagnosis on Monday.\n[00:09] ${DEMO_OWNER}: The salt kiln loads on Friday.`;
    const added = (await post(port, key, "/api/documents/text", { name: "monday", text, as: "transcript" })).json();
    expect(added.held).toBe("may be private");
    expect((await post(port, key, `/api/recordings/${added.id}/release`)).json()).toMatchObject({ held: null });
    expect((await get(port, key, "/api/find?q=salt%20kiln&kind=recording")).json().length).toBeGreaterThan(0);
    expect((await post(port, key, `/api/recordings/${added.id}/hold`)).json()).toMatchObject({ held: "held by the owner" });
    expect((await get(port, key, "/api/find?q=salt%20kiln&kind=recording")).json().filter((hit: any) => hit.link.startsWith(`sosia:recording/${added.id}#`))).toEqual([]);
    expect((await post(port, key, "/api/recordings/9999/hold")).status).toBe(404);
  });

  it("reads a whole document to mark, and lists what was added newest first", async () => {
    const { port, key } = await start();
    const added = (await post(port, key, "/api/documents/text", { name: "notes", text: "Line one.\nLine two.\nLine three." })).json();
    const whole = (await get(port, key, `/api/documents/${added.id}`)).json();
    expect(whole).toMatchObject({ name: "notes", lineCount: 3, note: null });
    expect(whole.lines.map((line: any) => line.text)).toEqual(["Line one.", "Line two.", "Line three."]);
    expect(whole.lines[2].link).toBe(`sosia:document/${added.id}#line=3`);
    expect((await get(port, key, "/api/documents/9999")).status).toBe(404);
    expect((await get(port, key, "/api/documents/x")).status).toBe(400);
    const listed = (await get(port, key, "/api/added")).json();
    expect(listed.items[0]).toMatchObject({ kind: "document", id: added.id, name: "notes", lineCount: 3 });
  });
});

// The Add routes (story ap-09): files sent one by one, pasted text, marked
// lines, and the owner's choices on a recording. Made-up twins and people only.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { Session } from "../app/launch.ts";
import { startServer, type AppServer } from "../app/server.ts";
import { makeDemo } from "../demo.ts";
import { write } from '../record.ts';
import { upsertCareerNode } from '../graph/index.ts';
import { readGigradarFeed } from '../material/gigradar-profile.ts';
import { writeForSosia } from './fixtures/gigradar-writer.ts';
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
function call(port: number, opts: {
    method?: string;
    path: string;
    headers?: Record<string, string>;
    body?: string | Buffer;
}): Promise<Answer> {
    return new Promise((resolve, reject) => {
        const req = http.request({ host: "127.0.0.1", port, method: opts.method ?? "GET", path: opts.path, headers: { host: `127.0.0.1:${port}`, ...opts.headers } }, (res) => {
            let body = "";
            res.setEncoding("utf8");
            res.on("data", (chunk) => (body += chunk));
            res.on("end", () => resolve({ status: res.statusCode ?? 0, json: () => JSON.parse(body) }));
        });
        req.on("error", reject);
        if (opts.body !== undefined)
            req.write(opts.body);
        req.end();
    });
}
async function start(mode: "own" | "mirror" = "own"): Promise<{
    port: number;
    key: string;
    home: string;
}> {
    const home = path.join(dir, `twin-${mode}`);
    makeDemo({ home, mode });
    const session = new Session();
    server = await startServer({ home, session });
    const traded = await call(server.port, { method: "POST", path: "/api/start", headers: { origin: `http://127.0.0.1:${server.port}`, "content-type": "application/json" }, body: JSON.stringify({ code: session.pageCode }) });
    return { port: server.port, key: traded.json().key, home };
}
const post = (port: number, key: string, route: string, body?: unknown) => call(port, { method: "POST", path: route, headers: { origin: `http://127.0.0.1:${port}`, authorization: `Bearer ${key}`, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const get = (port: number, key: string, route: string) => call(port, { path: route, headers: { authorization: `Bearer ${key}` } });
it('B4 feed HTTP path rejects reversed edits with 400 and plain words', async () => {
    const { port, key, home } = await start();
    const folder = path.join(dir, 'export');
    writeForSosia(folder, { files: [], roles: [], items: [{ kind: 'skill', name: 'Fictional glazing', in: [], passage: 'Made-up work.', from: '2019', to: '2021' }] });
    await readGigradarFeed(home, folder);
    const item = (await get(port, key, '/api/waiting')).json().items.find((x: any) => x.type === 'suggestion');
    const bad = await post(port, key, '/api/suggestions/accept', { id: item.id, change: { do: 'fact', kind: 'skill', name: 'Fictional glazing', from: '2022', to: '2020' } });
    expect(bad.status).toBe(400);
    expect(bad.json().error.message).toMatch(/start.*end/i);
});
it('imports then shows, confirms, edits, refuses, opens and forgets through HTTP', async () => {
    const { port, key, home } = await start();
    let seq = 0;
    const feed = async (name: string, text: string) => { const folder = path.join(dir, 'export-' + ++seq); writeForSosia(folder, { files: [{ name, text, kind: 'original' }], roles: [], items: [{ kind: 'skill', name: 'Fictional glazing', summary: 'Feed summary', from: '2019', to: '2021', in: [name], passage: text }] }); await readGigradarFeed(home, folder); };
    const waiting = async () => (await get(port, key, '/api/waiting')).json().items.filter((x: any) => x.type === 'suggestion');
    await feed('a.txt', 'First imaginary kiln note.');
    let row = (await waiting())[0];
    const yes = await post(port, key, '/api/suggestions/accept', { id: row.id });
    expect(yes.status).toBe(200);
    const link = yes.json().fact;
    expect((await get(port, key, '/api/open?link=' + encodeURIComponent(link))).status).toBe(200);
    await feed('b.txt', 'Second imaginary kiln note.');
    row = (await waiting())[0];
    expect(row.existing.name).toBe('Fictional glazing');
    const bad = await post(port, key, '/api/suggestions/accept', { id: row.id, change: { do: 'fact', kind: 'skill', name: 'Renamed glazing', from: '2022', to: '2020' } });
    expect(bad.status).toBe(400);
    const edit = await post(port, key, '/api/suggestions/accept', { id: row.id, change: { do: 'fact', kind: 'skill', name: 'Renamed glazing', summary: 'Owner words', from: '2018' } });
    expect(edit.status).toBe(200);
    expect(edit.json().fact).toBe(link);
    const opened = (await get(port, key, '/api/open?link=' + encodeURIComponent(link))).json();
    expect(opened.fact.node).toMatchObject({ name: 'Renamed glazing', summary: 'Owner words', validFrom: '2018', validTo: null });
    const source = row.from.split('#')[0];
    expect((await post(port, key, '/api/forget', { link: source })).status).toBe(200);
    await feed('c.txt', 'Third imaginary kiln note.');
    row = (await waiting())[0];
    expect((await post(port, key, '/api/suggestions/refuse', { id: row.id })).status).toBe(200);
    expect((await post(port, key, '/api/facts/no', { id: Number(link.split('/')[1]) })).status).toBe(409);
    const unconfirmed = write(home, db => upsertCareerNode({ kind: 'project', name: 'Unconfirmed fictional kiln' }, { db }));
    expect((await post(port, key, '/api/facts/no', { id: unconfirmed.id })).status).toBe(200);
});

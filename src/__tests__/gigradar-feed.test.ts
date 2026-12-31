// GigRadar's feed (rt-13). Made-up people and a made-up export only.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { writeForSosia } from "./fixtures/gigradar-writer.ts";
import { addFile, write } from "../record.ts";
import { vi } from "vitest";
import { addSide, openChoices, setSourceSide, setSourceSeen } from "../choices.ts";
import { makeDemo } from "../demo.ts";
import { openTwin } from "../home.ts";
import { readGigradarFeed, sourceCount, type Feed } from "../material/gigradar-profile.ts";
import { listSuggestions, refuse } from "../record.ts";
import { frequentWords, readHardlyShown } from "../hardly-shown.ts";
import { open as openPiece } from "../twin.ts";
import { seenLimit } from "../for-others.ts";
import { sideOf } from "../sides.ts";

let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-feed-"));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const NOW = "2026-12-31T10:00:00.000Z";
const PASSAGE = "Ines Hart was potter at Northwind Kilns from 2019 to 2022.";

function twin(): string {
  const home = path.join(root, "twin");
  makeDemo({ home, mode: "own" });
  return home;
}

const feed = (): Feed => ({
  writtenAt: NOW,
  files: [
    { name: "notes.txt", text: `${PASSAGE}\n`, kind: "original" },
    { name: "copy.txt", text: `${PASSAGE}\n`, kind: "original" },
    { name: "tailored.txt", text: `${PASSAGE}\nTailored for a listing.`, kind: "resume", copyOf: "a".repeat(64) },
  ],
  roles: [{ employer: "Northwind Kilns", title: "Potter", from: "2019", to: "2022", passage: PASSAGE, in: ["notes.txt", "copy.txt", "tailored.txt"] }],
  recordings: [{ id: "call-1", title: "Kiln call", text: "Ines Hart: I shaped the vase on the wheel.", at: "2026-06-01T15:00:00.000Z" }],
});

function modes(dir: string): { dir: number; files: number[] } {
  const found: number[] = [];
  const walk = (folder: string): void => {
    for (const name of fs.readdirSync(folder)) {
      const file = path.join(folder, name);
      const stat = fs.statSync(file);
      found.push(stat.mode & 0o777);
      if (stat.isDirectory()) walk(file);
    }
  };
  walk(dir);
  return { dir: fs.statSync(dir).mode & 0o777, files: found };
}

describe("a GigRadar export", () => {
  it("is private, and empty after it is read", async () => {
    const dir = path.join(root, "export");
    writeForSosia(dir, feed());
    const written = modes(dir);
    expect(written.dir).toBe(0o700);
    expect(written.files.every((mode) => mode === 0o700 || mode === 0o600)).toBe(true);
    expect(written.files.some((mode) => mode === 0o600)).toBe(true);
    await readGigradarFeed(twin(), dir, { now: NOW });
    expect(fs.readdirSync(dir)).toEqual([]);
  });

  it("adds nothing the second time, confirms nothing, and does not bring a refusal back", async () => {
    const home = twin();
    const dir = path.join(root, "export");
    writeForSosia(dir, feed());
    const first = await readGigradarFeed(home, dir, { now: NOW });
    expect(first.suggested).toBe(1);
    expect(first.sources).toBe(1);
    expect(sourceCount(feed())).toBe(1);
    const again = await readGigradarFeed(home, dir, { now: NOW });
    expect(again.suggested).toBe(0);
    const db = openTwin(home);
    try {
      const waiting = listSuggestions(db, "waiting");
      expect(waiting).toHaveLength(1);
      expect(waiting[0]!.source).toMatch(/^sosia:document\/\d+#line=/);
      expect(db.prepare("SELECT program FROM piece_origin WHERE piece = ?").get(`sosia:suggestion/${waiting[0]!.id}`)).toEqual({ program: "gigradar" });
      expect(db.prepare("SELECT count(*) AS n FROM career_nodes WHERE name LIKE '%Northwind%' AND confirmation_state = 'owner_confirmed'").get()).toEqual({ n: 0 });
      refuse(home, [waiting[0]!.id], { now: NOW });
    } finally {
      db.close();
    }
    const other = path.join(root, "export-2");
    writeForSosia(other, { ...feed(), files: [{ name: "other.txt", text: PASSAGE, kind: "resume" }], roles: [{ ...feed().roles[0]!, in: ["other.txt"] }] });
    expect((await readGigradarFeed(home, other, { now: NOW })).suggested).toBe(0);
  });

  it("counts one source for the same text in several files, and a tailored resume is not a new one", () => {
    expect(sourceCount(feed())).toBe(1);
    const onlyCopy: Feed = {
      files: [{ name: "tailored.txt", text: PASSAGE, kind: "resume", copyOf: "a".repeat(64) }],
      roles: [{ employer: "Northwind Kilns", title: "Potter", passage: PASSAGE, in: ["tailored.txt"] }],
    };
    expect(sourceCount(onlyCopy)).toBe(0);
  });

  it("gives a piece from the feed GigRadar's side", async () => {
    const home = twin();
    const dir = path.join(root, "export");
    writeForSosia(dir, feed());
    await readGigradarFeed(home, dir, { now: NOW });
    const db = openTwin(home);
    const choices = openChoices(home);
    try {
      const work = addSide(choices, { name: "Work", tone: "" });
      setSourceSide(choices, "gigradar", work.id);
      const recording = db.prepare("SELECT id FROM episodes WHERE title = 'Kiln call'").get() as { id: number };
      expect(sideOf(db, choices, `sosia:recording/${recording.id}`)).toMatchObject({ side: work.id, from: "source" });
    } finally {
      db.close();
      choices.close();
    }
  });
});

const json = (dir: string, name: string) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
const changeJson = (dir: string, name: string, change: (value: any) => void) => {
  const value = json(dir, name); change(value); fs.writeFileSync(path.join(dir, name), JSON.stringify(value));
};

describe('the reviewed hand-over contract', () => {
  it('keeps and counts unrelated files, including recordings absent from the manifest', async () => {
    const home = twin(), dir = path.join(root, 'export');
    writeForSosia(dir, feed());
    fs.writeFileSync(path.join(dir, 'keep.txt'), 'Mine', { mode: 0o600 });
    fs.writeFileSync(path.join(dir, 'recordings', 'unlisted.json'), '{}', { mode: 0o600 });
    const report = await readGigradarFeed(home, dir);
    expect(report.remaining).toBe(2);
    expect(fs.readFileSync(path.join(dir, 'keep.txt'), 'utf8')).toBe('Mine');
    expect(fs.existsSync(path.join(dir, 'recordings', 'unlisted.json'))).toBe(true);
  });

  it.each(['root-link', 'nested-link', 'public-dir', 'public-file', 'bad-hash', 'wrong-bytes', 'bad-id', 'bad-profile', 'bad-recording', 'oversize', 'unknown-field'])('rejects %s before writing or deleting anything', async (bad) => {
    const home = twin(), dir = path.join(root, 'export');
    writeForSosia(dir, feed());
    let input = dir;
    if (bad === 'root-link') { input = path.join(root, 'link'); fs.symlinkSync(dir, input); }
    if (bad === 'nested-link') fs.symlinkSync(path.join(root, 'outside'), path.join(dir, 'link'));
    if (bad === 'public-dir') fs.chmodSync(dir, 0o755);
    if (bad === 'public-file') fs.chmodSync(path.join(dir, 'profile.json'), 0o644);
    if (bad === 'bad-hash') changeJson(dir, 'manifest.json', x => x.files[0].hash = '../escape');
    if (bad === 'wrong-bytes') fs.writeFileSync(path.join(dir, 'files', json(dir, 'manifest.json').files[0].hash), 'Changed');
    if (bad === 'bad-id') changeJson(dir, 'manifest.json', x => x.recordings = ['../escape']);
    if (bad === 'bad-profile') changeJson(dir, 'profile.json', x => x.roles[0].from = 'nonsense');
    if (bad === 'bad-recording') changeJson(dir, 'recordings/call-1.json', x => x.text = 'Nobody speaks');
    if (bad === 'oversize') fs.truncateSync(path.join(dir, 'profile.json'), 3 * 1024 * 1024);
    if (bad === 'unknown-field') changeJson(dir, 'manifest.json', x => x.surprise = true);
    const manifest = fs.readFileSync(path.join(dir, 'manifest.json'));
    await expect(readGigradarFeed(home, input)).rejects.toThrow();
    expect(fs.readFileSync(path.join(dir, 'manifest.json'))).toEqual(manifest);
    const db = openTwin(home);
    try { expect(db.prepare('SELECT count(*) n FROM documents').get()).toEqual({ n: 0 }); expect(listSuggestions(db)).toHaveLength(0); }
    finally { db.close(); }
  });

  it('keeps binary originals through intake and recognizes a document already added', async () => {
    const home = twin(), dir = path.join(root, 'export');
    const bytes = fs.readFileSync(new URL('./material/repair-report.docx', import.meta.url));
    const added = await addFile(home, { name: 'repair.docx', bytes });
    writeForSosia(dir, { files: [{ name: 'repair.docx', bytes, kind: 'resume' }], roles: [] });
    expect((await readGigradarFeed(home, dir)).kept).toBe(0);
    const db = openTwin(home);
    try {
      const row = db.prepare('SELECT file FROM documents WHERE id = ?').get(added.id) as { file: string };
      expect(fs.readFileSync(path.join(home, 'files', row.file))).toEqual(bytes);
    } finally { db.close(); }
  });

  it('carries all profile kinds, context, origin marks, file links and unsupported counts', async () => {
    const home = twin(), dir = path.join(root, 'export');
    const items = ['project', 'achievement', 'skill', 'tool', 'education', 'certificate', 'talk', 'unmapped'].map(kind => ({
      kind, name: `Made-up ${kind}`, employer: 'Northwind Kilns', usedIn: ['Glazing'], passage: PASSAGE,
      in: ['notes.txt'], confirmed: true, ...(kind === 'certificate' ? { issuer: 'Imaginary Guild', from: '2020' } : {}),
    }));
    items.push({ kind: 'skill', name: 'Fileless craft', employer: 'Northwind Kilns', usedIn: [], passage: 'An owner note', in: [], confirmed: false });
    writeForSosia(dir, { ...feed(), items });
    const report = await readGigradarFeed(home, dir);
    expect(report.unsupported).toBe(1);
    expect(report.suggested).toBe(9);
    const db = openTwin(home);
    try {
      const rows = listSuggestions(db);
      expect(rows.every(x => x.state === 'waiting')).toBe(true);
      expect(rows.find(x => x.change.name === 'Made-up certificate')?.change).toMatchObject({ kind: 'certification', issuer: 'Imaginary Guild', from: '2020' });
      expect(rows.find(x => x.change.name === 'Made-up skill')?.place).toContain('Northwind Kilns');
      expect(rows.find(x => x.change.name === 'Made-up skill')?.source).toContain('sosia:document/');
      expect(rows.find(x => x.change.name === 'Made-up skill')?.place).toContain('confirmed');
      expect(rows.find(x => x.change.name === 'Fileless craft')?.place).toContain('GigRadar');
    } finally { db.close(); }
  });

  it('gives documents and suggestions GigRadar’s side', async () => {
    const home = twin(), dir = path.join(root, 'export');
    writeForSosia(dir, feed()); await readGigradarFeed(home, dir);
    const db = openTwin(home), choices = openChoices(home);
    try {
      const work = addSide(choices, { name: 'Feed', tone: '' }); setSourceSide(choices, 'gigradar', work.id);
      const document = db.prepare('SELECT id FROM documents LIMIT 1').get() as { id: number };
      expect(sideOf(db, choices, `sosia:document/${document.id}`)).toMatchObject({ side: work.id });
      expect(sideOf(db, choices, `sosia:suggestion/${listSuggestions(db)[0]!.id}`)).toMatchObject({ side: work.id });
      expect(db.prepare("SELECT name FROM sqlite_master WHERE name = 'piece_program'").get()).toBeUndefined();
    } finally { db.close(); choices.close(); }
  });

  it('retries a stopped write without duplicates and leaves the export until completion', async () => {
    const home = twin(), dir = path.join(root, 'export');
    writeForSosia(dir, feed());
    const original = fs.writeFileSync;
    const spy = vi.spyOn(fs, 'writeFileSync').mockImplementation((...args: Parameters<typeof fs.writeFileSync>) => {
      if (String(args[0]).startsWith(path.join(home, 'files')) && String(args[1]).includes('Tailored')) throw new Error('Stopped');
      return original(...args);
    });
    try { await expect(readGigradarFeed(home, dir)).rejects.toThrow('Stopped'); }
    finally { spy.mockRestore(); }
    expect(fs.existsSync(path.join(dir, 'manifest.json'))).toBe(true);
    await readGigradarFeed(home, dir);
    writeForSosia(dir, { ...feed(), writtenAt: '2027-01-01T10:00:00.000Z' });
    expect(await readGigradarFeed(home, dir)).toMatchObject({ kept: 0, suggested: 0, recordings: 0 });
    const db = openTwin(home);
    try { expect(db.prepare('SELECT count(*) n FROM documents').get()).toEqual({ n: 2 }); expect(listSuggestions(db)).toHaveLength(1); }
    finally { db.close(); }
  });

  it('accepts the documented example and refuses mirrors without consuming it', async () => {
    const home = twin(), dir = path.join(root, 'export');
    writeForSosia(dir, feed());
    write(home, db => db.prepare("UPDATE twin_meta SET value = 'mirror' WHERE key = 'mode'").run());
    await expect(readGigradarFeed(home, dir)).rejects.toThrow(/mirror/);
    expect(fs.existsSync(path.join(dir, 'manifest.json'))).toBe(true);
    expect(fs.readFileSync('docs/neighbours.md', 'utf8')).toContain('profile.json');
  });
});

it('resumes interrupted cleanup even when an original has already been removed', async () => {
  const home = twin(), dir = path.join(root, 'export');
  writeForSosia(dir, feed());
  const unlink = fs.unlinkSync;
  let removed = 0;
  const spy = vi.spyOn(fs, 'unlinkSync').mockImplementation(file => {
    if (String(file).startsWith(dir) && ++removed === 3) throw new Error('Cleanup stopped');
    return unlink(file);
  });
  try { await expect(readGigradarFeed(home, dir)).rejects.toThrow('Cleanup stopped'); }
  finally { spy.mockRestore(); }
  expect(fs.existsSync(path.join(dir, 'manifest.json'))).toBe(true);
  expect(await readGigradarFeed(home, dir)).toMatchObject({ kept: 0, suggested: 0, recordings: 0 });
  expect(fs.readdirSync(dir)).toEqual([]);
});

it('imports the checked-in made-up contract fixture, including its PDF original', async () => {
  const home = twin(), dir = path.join(root, 'export');
  fs.cpSync(new URL('./fixtures/gigradar-export', import.meta.url), dir, { recursive: true });
  const secure = (folder: string) => {
    fs.chmodSync(folder, 0o700);
    for (const entry of fs.readdirSync(folder)) {
      const file = path.join(folder, entry);
      if (fs.statSync(file).isDirectory()) secure(file); else fs.chmodSync(file, 0o600);
    }
  };
  secure(dir);
  const manifest = json(dir, 'manifest.json');
  const original = fs.readFileSync(path.join(dir, 'files', manifest.files[0].hash));
  const report = await readGigradarFeed(home, dir);
  expect(report).toMatchObject({ kept: 1, suggested: 2, recordings: 1 });
  const db = openTwin(home);
  try {
    const row = db.prepare('SELECT file FROM documents').get() as { file: string };
    expect(fs.readFileSync(path.join(home, 'files', row.file))).toEqual(original);
  } finally { db.close(); }
});

it('retains different employment contexts for one skill without repeating the suggestion', async () => {
  const home = twin(), dir = path.join(root, 'export');
  const item = { kind: 'skill', name: 'Wheel throwing', passage: PASSAGE, in: ['notes.txt'], confirmed: true };
  writeForSosia(dir, { ...feed(), items: [{ ...item, employer: 'Northwind Kilns' }, { ...item, employer: 'Cloud Pottery', confirmed: false }] });
  await readGigradarFeed(home, dir);
  const db = openTwin(home);
  try {
    const row = listSuggestions(db).find(x => x.change.name === item.name)!;
    expect(row.sources).toHaveLength(2);
    expect(row.sources!.map(x => x.place).join(' ')).toContain('Cloud Pottery');
    expect(row.sources!.map(x => x.place).join(' ')).toContain('Northwind Kilns');
  } finally { db.close(); }
});


it('labels tailored originals and excludes them from independent word sources', async () => {
  const home = twin(), dir = path.join(root, 'export');
  writeForSosia(dir, { roles: [], files: Array.from({ length: 5 }, (_, i) => ({ name: `tailored-${i}.txt`, text: `Ceramistry knowledge invented for listing ${i}.`, kind: 'resume' as const, copyOf: 'a'.repeat(64) })) });
  await readGigradarFeed(home, dir);
  const db = openTwin(home);
  try {
    expect(frequentWords(db, readHardlyShown(home)).map(x => x.word.toLowerCase())).not.toContain('ceramistry');
    const row = db.prepare('SELECT id FROM documents LIMIT 1').get() as { id: number };
    expect(openPiece(db, `sosia:document/${row.id}`)).toMatchObject({ copyOf: 'a'.repeat(64) });
  } finally { db.close(); }
});


it('keeps imported documents and pending suggestions private even on a public source side', async () => {
  const home = twin(), dir = path.join(root, 'export');
  writeForSosia(dir, feed()); await readGigradarFeed(home, dir);
  const db = openTwin(home), choices = openChoices(home);
  try {
    setSourceSeen(choices, 'gigradar', 'public');
    const limit = seenLimit(db, choices);
    const doc = db.prepare('SELECT id FROM documents LIMIT 1').get() as { id: number };
    expect(limit(`sosia:document/${doc.id}`)).toBe('private');
    expect(limit(`sosia:suggestion/${listSuggestions(db)[0]!.id}`)).toBe('private');
  } finally { db.close(); choices.close(); }
});

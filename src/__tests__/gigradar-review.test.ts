import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { makeDemo } from '../demo.ts';
import { openTwin } from '../home.ts';
import { addFile, addTranscript, accept, listSuggestions, refuse, suggest, takeBack, write, sayNoToFact } from '../record.ts';
import { upsertCareerNode, addCareerEvidence } from '../graph/index.ts';
import { addSide, openChoices, setSourceSide } from '../choices.ts';
import { sideOf } from '../sides.ts';
import { forget } from '../forget.ts';
import { careerCards } from '../career-cards.ts';
import { listWaiting, openSource } from '../owner.ts';
import { lockHolder } from '../lock.ts';
import { markableDocuments, readHardlyShown } from '../hardly-shown.ts';
import { readGigradarFeed, type Feed } from '../material/gigradar-profile.ts';
import { writeForSosia } from './fixtures/gigradar-writer.ts';
let root: string, home: string, dir: string;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'feed-review-')); home = path.join(root, 'twin'); dir = path.join(root, 'export'); makeDemo({ home, mode: 'own' }); });
afterEach(() => { vi.restoreAllMocks(); fs.rmSync(root, { recursive: true, force: true }); });
const text = 'An imaginary kiln project.';
const base = (): Feed => ({ files: [{ name: 'notes.txt', text, kind: 'original' }], roles: [], items: [{ kind: 'project', name: 'Kiln upgrade', passage: text, in: ['notes.txt'], summary: 'Feed summary', from: '2019', to: '2022' }] });
function read<T>(fn: (db: DatabaseSync) => T): T { const db = openTwin(home); try { return fn(db); } finally { db.close(); } }
const rows = () => read(db => listSuggestions(db));

it('1: existing originals, recordings and facts keep their ownership and fields, including other suggestion paths', async () => {
  const doc = await addFile(home, { name: 'my-resume.txt', bytes: Buffer.from(text) });
  const recording = addTranscript(home, { name: 'My call', text: 'Ines Hart: I built a kiln.' });
  const node = write(home, db => upsertCareerNode({ kind: 'project', name: 'Kiln upgrade', summary: 'Owner own words about kiln', validFrom: '2019-03', validTo: '2021-06', confirmationState: 'owner_confirmed' }, { db }));
  const feed = base(); feed.files[0]!.copyOf = 'a'.repeat(64); feed.items![0]!.in = []; feed.recordings = [{ id: 'one', title: 'Other call', text: 'Ines Hart: I built a kiln.' }];
  writeForSosia(dir, feed); await readGigradarFeed(home, dir);
  accept(home, [rows()[0]!.id]);
  read(db => {
    expect(db.prepare('SELECT summary, valid_from, valid_to FROM career_nodes WHERE id = ?').get(node.id)).toEqual({ summary: 'Owner own words about kiln', valid_from: '2019-03', valid_to: '2021-06' });
    for (const piece of [doc.link, recording.link, `sosia:fact/${node.id}`]) expect(db.prepare('SELECT * FROM piece_origin WHERE piece = ?').get(piece)).toBeUndefined();
    expect(db.prepare("SELECT * FROM twin_meta WHERE key LIKE 'gigradar-copy:%'").all()).toHaveLength(0);
  });
  suggest(home, { source: 'another-program', change: { do: 'fact', kind: 'project', name: 'Kiln upgrade', summary: 'Other summary', from: '2020' }, passage: text });
  const waiting = rows().find(x => x.source === 'another-program')!;
  const projectLine = read(db => careerCards(db).cards.flatMap(c => c.lines).find(l => l.kind === 'project' && l.name === 'Kiln upgrade'))!;
  expect(projectLine.fact).toMatchObject({ id: node.id, confirmed: true, from: '2019-03', to: '2021-06' });
  accept(home, [waiting.id]);
  expect(read(db => db.prepare('SELECT summary, valid_from, valid_to FROM career_nodes WHERE id = ?').get(node.id))).toEqual({ summary: 'Owner own words about kiln', valid_from: '2019-03', valid_to: '2021-06' });
});

it('2: refusals span programs, legal endings, withdrawn facts and owner denials', async () => {
  suggest(home, { source: 'gigradar:old', change: { do: 'fact', kind: 'role', name: 'Potter', employer: 'Northwind Kilns' }, passage: text });
  refuse(home, [rows()[0]!.id]);
  expect(suggest(home, { source: 'other-program', change: { do: 'fact', kind: 'role', name: 'Potter', employer: 'Northwind Kilns Ltd.' }, passage: text })).toBe('seen');
  const node = write(home, db => upsertCareerNode({ kind: 'skill', name: 'Raku firing', confirmationState: 'inferred' }, { db }));
  sayNoToFact(home, node.id);
  expect(suggest(home, { source: 'other-program', change: { do: 'fact', kind: 'skill', name: 'Raku firing' }, passage: text })).toBe('seen');
  write(home, db => { const n = upsertCareerNode({ kind: 'skill', name: 'Wheel work' }, { db }); addCareerEvidence({ nodeId: n.id }, { sourceKind: 'owner', source: 'owner', passage: 'Not mine', ownerConfirmed: true, stance: 'denies' }, { db }); });
  expect(suggest(home, { source: 'other-program', change: { do: 'fact', kind: 'skill', name: 'Wheel work' }, passage: text })).toBe('seen');
});

it('3: one transaction, whole-read lock and linear database work', async () => {
  const counts: number[] = [];
  for (const size of [30, 60]) {
    const exportDir = path.join(root, `export-${size}`);
    writeForSosia(exportDir, { files: [], roles: [], items: Array.from({ length: size }, (_, i) => ({ kind: 'skill', name: `Craft ${size}-${i}`, passage: 'A made-up note.', in: [] })) });
    const prepares = vi.spyOn(DatabaseSync.prototype, 'prepare');
    const execs = vi.spyOn(DatabaseSync.prototype, 'exec');
    await readGigradarFeed(home, exportDir);
    counts.push(prepares.mock.calls.length);
    expect(execs.mock.calls.filter(([sql]) => sql === 'BEGIN IMMEDIATE')).toHaveLength(1);
    prepares.mockRestore(); execs.mockRestore();
  }
  expect(counts[1]!).toBeLessThan(counts[0]! * 2.6);
  writeForSosia(dir, base());
  const open = fs.openSync;
  const held: string[] = [];
  vi.spyOn(fs, 'openSync').mockImplementation((...args: Parameters<typeof fs.openSync>) => { if (String(args[0]).startsWith(path.join(dir, 'files'))) held.push(lockHolder(home)?.what ?? 'none'); return open(...args); });
  await readGigradarFeed(home, dir);
  expect(held.length).toBeGreaterThan(0); expect(held.every(x => x === 'feed')).toBe(true);
});

it('4: trailing-slash links are rejected and forgotten inputs are skipped before writes', async () => {
  writeForSosia(dir, base()); const link = path.join(root, 'sym'); fs.symlinkSync(dir, link);
  await expect(readGigradarFeed(home, link + '/')).rejects.toThrow();
  expect(fs.existsSync(path.join(dir, 'manifest.json'))).toBe(true);
  const forgotten = await addFile(home, { name: 'forgot.txt', bytes: Buffer.from('Forgot this text.') }); forget(home, forgotten.link);
  const rec = addTranscript(home, { name: 'Forgot call', text: 'Ines Hart: Forget the wheel.' }); forget(home, rec.link);
  const feed = base(); feed.files.push({ name: 'forgot.txt', text: 'Forgot this text.', kind: 'original' }); feed.recordings = [{ id: 'forgot', title: 'Call', text: 'Ines Hart: Forget the wheel.' }];
  writeForSosia(dir, feed);
  expect(await readGigradarFeed(home, dir)).toMatchObject({ kept: 1, recordings: 0, forgotten: 2 });
});

it('5: aliases retain every spelling/date and separate jobs and employer-scoped projects', async () => {
  const item = { passage: text, in: ['notes.txt'] };
  const feed = base(); feed.items = [
    { ...item, kind: 'employer', name: 'Northwind Co', from: '2018', to: '2020' },
    { ...item, kind: 'employer', name: 'Northwind GmbH', from: '2021', to: '2023' },
    { ...item, kind: 'project', name: 'Migration', employer: 'Northwind Co' },
    { ...item, kind: 'project', name: 'Migration', employer: 'Southwind Inc.' },
  ];
  feed.roles = [{ ...item, title: 'Potter', employer: 'Northwind Co', from: '2018', to: '2020' }, { ...item, title: 'Potter', employer: 'Northwind GmbH', from: '2021', to: '2023' }];
  writeForSosia(dir, feed); expect((await readGigradarFeed(home, dir)).suggested).toBe(5);
  const employers = rows().filter(x => x.change.kind === 'employer');
  expect(employers).toHaveLength(1);
  expect(employers[0]!.sources?.map(x => x.change?.name)).toEqual(['Northwind Co', 'Northwind GmbH']);
  expect(employers[0]!.sources?.map(x => x.change?.do === 'fact' ? x.change.from : null)).toEqual(['2018', '2021']);
  expect(read(db => listWaiting(db).items.filter(x => x.kind === 'employer'))).toEqual([]);
  expect(read(db => careerCards(db).cards.find(c => c.employer.startsWith('Northwind'))?.spellings)).toEqual(expect.arrayContaining(['Northwind Co', 'Northwind GmbH']));
  const projects = rows().filter(x => x.change.kind === 'project'); accept(home, projects.map(x => x.id));
  expect(read(db => db.prepare("SELECT id FROM career_nodes WHERE kind = 'project' AND name LIKE 'Migration%'").all())).toHaveLength(2);
});

it('6: real line links survive acceptance, evidence keeps the side, takeBack and forget clean origins', async () => {
  const choices = openChoices(home); const side = addSide(choices, { name: 'Work', tone: '' }); setSourceSide(choices, 'gigradar', side.id);
  try {
    writeForSosia(dir, base()); await readGigradarFeed(home, dir);
    const row = rows()[0]!; expect(row.source).toMatch(/^sosia:document\/\d+#line=1$/);
    const [accepted] = accept(home, [row.id]);
    read(db => { const ev = db.prepare('SELECT id FROM career_evidence WHERE source = ?').get(row.source) as { id: number }; expect(sideOf(db, choices, `sosia:evidence/${ev.id}`).side).toBe(side.id); });
    takeBack(home, row.id);
    expect(read(db => db.prepare('SELECT * FROM piece_origin WHERE piece = ?').get(accepted!.link))).toBeUndefined();
    accept(home, [row.id]); forget(home, row.source.split('#')[0]!);
    expect(rows()).toHaveLength(0);
    expect(read(db => db.prepare('SELECT * FROM career_evidence WHERE source = ?').all(row.source))).toHaveLength(0);
    expect(read(db => db.prepare("SELECT * FROM piece_origin WHERE piece LIKE 'sosia:evidence/%'").all())).toHaveLength(0);
  } finally { choices.close(); }
});

it.each(['self', 'mixed'])('small: rejects %s copy declarations before writing', async kind => {
  const feed = base(), hash = createHash('sha256').update(text).digest('hex');
  feed.files[0]!.copyOf = kind === 'self' ? hash : 'a'.repeat(64);
  if (kind === 'mixed') feed.files.push({ name: 'other.txt', text, kind: 'original' });
  writeForSosia(dir, feed); await expect(readGigradarFeed(home, dir)).rejects.toThrow();
});
it('small: tailored documents are not markable', async () => {
  const feed = base(); feed.files[0]!.copyOf = 'a'.repeat(64); feed.items = [];
  writeForSosia(dir, feed); await readGigradarFeed(home, dir);
  expect(read(db => markableDocuments(db, readHardlyShown(home)))).toHaveLength(0);
});

it('explicit owner editing can choose the proposed words/dates or clear them', async () => {
  const node = write(home, db => upsertCareerNode({ kind: 'project', name: 'Kiln upgrade', summary: 'Owner words', validFrom: '2018', validTo: '2020', confirmationState: 'owner_confirmed' }, { db }));
  writeForSosia(dir, base()); await readGigradarFeed(home, dir);
  const row = rows()[0]!;
  accept(home, [row.id], { change: row.change });
  expect(read(db => db.prepare('SELECT summary, valid_from, valid_to FROM career_nodes WHERE id = ?').get(node.id))).toEqual({ summary: 'Feed summary', valid_from: '2019', valid_to: '2022' });
  takeBack(home, row.id);
  accept(home, [row.id], { change: { do: 'fact', kind: 'project', name: 'Kiln upgrade' } });
  expect(read(db => db.prepare('SELECT summary, valid_from, valid_to FROM career_nodes WHERE id = ?').get(node.id))).toEqual({ summary: null, valid_from: null, valid_to: null });
});
it('small: one blob read during preflight for multiple filenames sharing a hash', async () => {
  const feed = base(); feed.files.push({ ...feed.files[0]!, name: 'other.txt' });
  writeForSosia(dir, feed);
  const open = fs.openSync; let reads = 0;
  vi.spyOn(fs, 'openSync').mockImplementation((...args: Parameters<typeof fs.openSync>) => { if (String(args[0]).startsWith(path.join(dir, 'files'))) reads++; return open(...args); });
  await readGigradarFeed(home, dir);
  // One preflight read plus one cleanup integrity read, regardless of names.
  expect(reads).toBe(2);
});
it('accepted employer source panels retain every spelling and date range', async () => {
  const feed = base(); feed.items = ['Co', 'GmbH'].map((suffix, i) => ({ kind: 'employer', name: `Northwind ${suffix}`, passage: text, in: ['notes.txt'], from: String(2018 + i * 3), to: String(2020 + i * 3) }));
  writeForSosia(dir, feed); await readGigradarFeed(home, dir);
  const [accepted] = accept(home, [rows()[0]!.id]);
  const opened = read(db => openSource(db, accepted!.link));
  expect(JSON.stringify(opened)).toContain('Northwind Co; 2018 to 2020');
  expect(JSON.stringify(opened)).toContain('Northwind GmbH; 2021 to 2023');
});

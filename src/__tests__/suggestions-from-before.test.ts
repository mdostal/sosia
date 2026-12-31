// A twin from before the feed (PANT-4675): what it asked or was answered is
// not asked again, neither by the same documents nor by the feed. Made up.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { makeDemo } from '../demo.ts';
import { careerNodeKey } from '../graph/index.ts';
import { openTwin, twinDbPath } from '../home.ts';
import { accept, addDocument, listSuggestions, refuse, suggest, takeBack, type Change } from '../record.ts';
import { readGigradarFeed } from '../material/gigradar-profile.ts';
import { writeForSosia } from './fixtures/gigradar-writer.ts';

let root: string, home: string;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'from-before-')); home = path.join(root, 'twin'); makeDemo({ home, mode: 'own' }); });
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const KINDS = { accepted: accept, refused: refuse, waiting: null, undone: accept } as const;
type State = keyof typeof KINDS;
const STATES = Object.keys(KINDS) as State[];
const line = (state: State, what: string) => `Ines ${state} ${what} in the made-up workshop.`;
/** One of every kind of change, for each thing the owner can have done with it. */
const asks = (state: State): Array<{ change: Change; passage: string }> => [
  { change: { do: 'fact', kind: 'skill', name: `Glazing ${state}`, summary: 'Glazes pots' }, passage: line(state, 'glazing') },
  { change: { do: 'fact', kind: 'project', name: `Kiln ${state}`, from: '2019' }, passage: line(state, 'kiln') },
  { change: { do: 'fact', kind: 'role', name: `Potter ${state}`, from: '2019', to: '2021' }, passage: line(state, 'potter') },
  { change: { do: 'fact', kind: 'role', name: `Helper ${state}` }, passage: line(state, 'helper') },
  { change: { do: 'level', kind: 'skill', name: `Throwing ${state}`, level: 'advanced' }, passage: line(state, 'throwing') },
  { change: { do: 'test', kind: 'skill', name: `Firing ${state}`, level: 'expert', test: 'Kiln exam' }, passage: line(state, 'firing') },
  { change: { do: 'evidence', kind: 'project', name: `Shelf ${state}`, stance: 'affirms' }, passage: line(state, 'shelf') },
  { change: { do: 'fact', kind: 'certification', name: `Kiln Safety ${state}`, issuer: 'Guild', from: '2019-03', to: '2022-03' }, passage: line(state, 'certificate') },
];
const all = STATES.flatMap(state => asks(state).map(ask => ({ ...ask, state })));
const text = all.map(ask => ask.passage).join('\n');
const sourceOf = (link: string, passage: string) => `${link}#line=${text.split('\n').indexOf(passage) + 1}`;

/** The rows as the version before wrote them: names alone made the keys, and certificates kept their written dates. */
function asBefore() {
  const db = new DatabaseSync(twinDbPath(home));
  for (const row of db.prepare('SELECT id,from_source,what,undo,state FROM suggestions').all() as Array<{ id: number; from_source: string; what: string; undo: string | null; state: string }>) {
    const change = JSON.parse(row.what) as Change;
    if (row.state === 'no') db.prepare('UPDATE suggestions SET undo=NULL WHERE id=?').run(row.id);
    if (change.kind === 'certification') {
      const written = JSON.stringify({ ...change, from: 'Mar 2019', to: 'Mar 2022' });
      db.prepare("UPDATE suggestions SET what=?, sources='[]' WHERE id=?").run(written, row.id);
      continue;
    }
    const value = change.do === 'level' || change.do === 'test' ? change.level : change.do === 'evidence' ? change.stance : null;
    db.prepare("UPDATE suggestions SET fingerprint=?, sources='[]' WHERE id=?").run(createHash('sha256').update(JSON.stringify([row.from_source, change.do, change.kind, careerNodeKey(change.kind, change.name), value])).digest('hex'), row.id);
  }
  for (const node of db.prepare("SELECT id,kind,name FROM career_nodes WHERE key LIKE 'scope:%'").all() as Array<{ id: number; kind: never; name: string }>) db.prepare('UPDATE career_nodes SET key=? WHERE id=?').run(careerNodeKey(node.kind, node.name), node.id);
  db.close();
}
const count = () => { const db = openTwin(home); try { return listSuggestions(db).length; } finally { db.close(); } };

it('the same documents, then the feed, ask nothing that was asked or answered before', async () => {
  const { link } = addDocument(home, { name: 'notes.txt', text });
  for (const { change, passage, state } of all) {
    expect(suggest(home, { source: sourceOf(link, passage), change, passage })).toBe('added');
    const db = openTwin(home), id = listSuggestions(db, 'waiting').at(-1)!.id; db.close();
    if (state === 'refused') refuse(home, [id]);
    else if (state !== 'waiting') { accept(home, [id]); if (state === 'undone') takeBack(home, id); }
    // Later ones start from an empty Waiting list; the ones that wait come last by their number.
  }
  asBefore();
  const before = count();
  const again = all.map(({ change, passage, state }) => `${state} ${change.do} ${change.name}: ${suggest(home, { source: sourceOf(link, passage), change, passage })}`);
  expect(again.filter(said => !said.endsWith('seen'))).toEqual([]);
  // Another wording of the same thing from the same line is not another ask.
  for (const state of ['accepted', 'waiting'] as const) expect(suggest(home, { source: sourceOf(link, line(state, 'glazing')), change: { do: 'fact', kind: 'skill', name: `Glazing ${state}`, summary: 'Glazes bowls' }, passage: line(state, 'glazing') })).toBe('seen');
  const dir = path.join(root, 'feed');
  const facts = all.flatMap(({ change, passage }) => change.do === 'fact' ? [{ kind: change.kind, name: change.name, passage, in: ['notes.txt'], ...(change.summary ? { summary: change.summary } : {}), ...(change.from ? { from: change.from } : {}), ...(change.to ? { to: change.to } : {}), ...(change.issuer ? { issuer: change.issuer } : {}) }] : []);
  writeForSosia(dir, { files: [{ name: 'notes.txt', text, kind: 'original' }], roles: [], items: facts });
  const report = await readGigradarFeed(home, dir);
  expect(report).toMatchObject({ suggested: 0, seen: facts.length });
  expect(count()).toBe(before);
});

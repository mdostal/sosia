// Opt-in, one-shot measurement on synthetic material; never reads SOSIA_HOME.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { makeDemo } from '../src/demo.ts';
import { openTwin } from '../src/home.ts';
import { listWaiting } from '../src/owner.ts';
import { readGigradarFeed, type Feed } from '../src/material/gigradar-profile.ts';
import { writeForSosia } from '../src/__tests__/fixtures/gigradar-writer.ts';
import { startServer, type AppServer } from '../src/app/server.ts';
import { Session } from '../src/app/launch.ts';
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sosia-feed-measure-'));
let server: AppServer | undefined;
try {
  const home = path.join(root, 'twin'), dir = path.join(root, 'export');
  makeDemo({ home, mode: 'own' });
  const feed: Feed = { files: [], roles: [], items: [] };
  for (let f = 0; f < 400; f++) {
    const name = `synthetic-${f}.txt`, employer = `Imaginary Workshop ${String(f % 20).padStart(2, '0')}`;
    const lines: string[] = [];
    for (const [i, kind] of ['skill', 'project', 'outcome', 'certificate', 'role'].entries()) {
      const passage = `Fictional ${kind} ${f}-${i} was used at ${employer} in 2020.`;
      lines.push(passage);
      if (kind === 'role') feed.roles.push({ title: `Made-up role ${f}`, employer, passage, in: [name], from: '2020' });
      else feed.items!.push({ kind, name: `Made-up ${kind} ${f}`, employer, passage, in: [name], from: '2020', ...(kind === 'certificate' ? { issuer: 'Imaginary Guild' } : {}) });
    }
    const prose = `Imaginary workshop ${f} kept fictional notes about the kiln, materials and practice. `.repeat(48);
    feed.files.push({ name, text: prose + '\n' + lines.join('\n'), kind: 'original' });
  }
  writeForSosia(dir, feed);
  let start = performance.now();
  const report = await readGigradarFeed(home, dir);
  const readMs = performance.now() - start;
  const db = openTwin(home);
  start = performance.now();
  const page = listWaiting(db, { limit: 100 });
  const waitingMs = performance.now() - start;
  db.close();
  const session = new Session(); server = await startServer({ home, session });
  start = performance.now();
  const response = await fetch(`http://127.0.0.1:${server.port}/api/review`, { headers: { authorization: `Bearer ${session.key}` } });
  await response.json();
  const reviewMs = performance.now() - start;
  const ok = report.suggested === 2000 && report.kept === 400 && page.items.length === 100 && response.ok && readMs < 30000 && waitingMs < 300 && reviewMs < 1000;
  console.log(JSON.stringify({ files: 400, suggestions: report.suggested, certificates: 400, employers: 20, readMs: Math.round(readMs), waitingMs: Math.round(waitingMs), reviewMs: Math.round(reviewMs), ok }, null, 2));
  if (!ok) process.exitCode = 1;
} finally { await server?.close(); fs.rmSync(root, { recursive: true, force: true }); }

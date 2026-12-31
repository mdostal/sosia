// The versioned GigRadar hand-over. All untrusted input is checked before writes.
// The owner must confirm every suggestion here, regardless of GigRadar's mark.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { getMeta, openTwin, setMeta } from '../home.ts';
import { CAREER_NODE_KINDS } from '../graph/schema.ts';
import { addFile, addTranscript, ChangeSchema, MirrorError, noteProgram, suggestIn, write, type Change } from '../record.ts';
import { readTranscript } from '../recordings.ts';
import { MAX_FILE_BYTES, readFile } from './read.ts';
import { findPassage } from './suggest.ts';

export const FEED_FORMAT = 1;
export const PROGRAM = 'gigradar' as const;
const MAX_JSON = 2 * 1024 * 1024;
const MAX_TOTAL = 100 * 1024 * 1024;
const MAX_ENTRIES = 2000;
const hashOf = (value: string | Uint8Array): string => createHash('sha256').update(value).digest('hex');
const squeeze = (text: string): string => text.replace(/\s+/g, ' ').trim();
const text = z.string().trim().min(1).max(4000);
const name = z.string().trim().min(1).max(200);
const plain = name.regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/).refine(x => x !== '.' && x !== '..');
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const date = ChangeSchema.options[0].shape.from;
const origin = { passage: text, in: z.array(name).max(100), confirmed: z.boolean().optional() };
const Role = z.object({ ...origin, employer: name, title: name, from: date, to: date }).strict();
const Item = z.object({ ...origin, kind: name, name, employer: name.optional(), usedIn: z.array(name).max(100).optional(),
  summary: text.optional(), from: date, to: date, issuer: name.optional(), credentialId: name.optional(), skills: z.array(name).max(100).optional(),
}).strict();
const Manifest = z.object({ format: z.literal(FEED_FORMAT), writtenAt: z.iso.datetime(), files: z.array(z.object({
  hash, name: name.refine(x => !/[\\/\x00-\x1f]/.test(x) && x !== '.' && x !== '..'),
  kind: z.enum(['original', 'resume']), copyOf: hash.optional(),
}).strict()).max(500), recordings: z.array(plain).max(500) }).strict();
const Profile = z.object({ roles: z.array(Role).max(2000), items: z.array(Item).max(2000).optional() }).strict();
const Recording = z.object({ id: plain, title: name, text: z.string().min(1).max(MAX_JSON), at: z.iso.datetime().nullable().optional() }).strict();
export type FeedRole = z.infer<typeof Role>;
export type FeedItem = z.infer<typeof Item>;
export type FeedRecording = z.infer<typeof Recording>;
export interface FeedFile { name: string; text?: string; bytes?: Uint8Array; kind: 'original' | 'resume'; copyOf?: string }
export interface Feed { writtenAt?: string; files: FeedFile[]; roles: FeedRole[]; items?: FeedItem[]; recordings?: FeedRecording[] }
export interface FeedReport { suggested: number; seen: number; kept: number; sources: number; recordings: number; unsupported: number; remaining: number }
const emptyReport = (): FeedReport => ({ suggested: 0, seen: 0, kept: 0, sources: 0, recordings: 0, unsupported: 0, remaining: 0 });

/** Distinct quoted passages, excluding tailored copies. Fileless claims are not evidence. */
export function sourceCount(feed: Feed): number {
  const originals = new Set(feed.files.filter(f => !f.copyOf).map(f => f.name));
  return new Set([...feed.roles, ...(feed.items ?? [])].filter(item => item.in.some(n => originals.has(n))).map(item => squeeze(item.passage))).size;
}

type Snapshot = Map<string, fs.Stats>;
function inspect(dir: string): Snapshot {
  const entries: Snapshot = new Map();
  const walk = (relative: string, depth: number): void => {
    if (depth > 20 || entries.size >= MAX_ENTRIES) throw new Error('Export has too many entries.');
    const stat = fs.lstatSync(path.join(dir, relative));
    if (stat.isSymbolicLink() || (!stat.isDirectory() && !stat.isFile()) || (stat.mode & 0o077) || (stat.isFile() && stat.nlink !== 1) || (process.getuid && stat.uid !== process.getuid())) throw new Error('Export must contain only private, owner-held files and directories, without links.');
    entries.set(relative, stat);
    if (stat.isDirectory()) for (const child of fs.readdirSync(path.join(dir, relative))) walk(path.join(relative, child), depth + 1);
  };
  walk('', 0);
  if (!entries.get('')!.isDirectory()) throw new Error('Export must be a directory.');
  return entries;
}
function unchanged(dir: string, entries: Snapshot): void {
  for (const [relative, old] of entries) {
    const stat = fs.lstatSync(path.join(dir, relative));
    if (stat.isSymbolicLink() || stat.dev !== old.dev || stat.ino !== old.ino || stat.size !== old.size || stat.mtimeMs !== old.mtimeMs || stat.mode !== old.mode) throw new Error('Export changed while being read.');
  }
}
function bytesAt(dir: string, entries: Snapshot, relative: string, max: number): Buffer {
  const stat = entries.get(relative);
  if (!stat?.isFile() || stat.size > max) throw new Error(`Missing or oversized export file: ${relative}`);
  const fd = fs.openSync(path.join(dir, relative), fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  try {
    const actual = fs.fstatSync(fd);
    if (actual.ino !== stat.ino || actual.dev !== stat.dev || actual.size !== stat.size) throw new Error('Export changed while being read.');
    const buffer = Buffer.alloc(stat.size + 1);
    let length = 0;
    while (length < buffer.length) {
      const n = fs.readSync(fd, buffer, length, buffer.length - length, null);
      if (!n) break;
      length += n;
    }
    if (length !== stat.size) throw new Error('Export changed while being read.');
    return buffer.subarray(0, length);
  } finally { fs.closeSync(fd); }
}

// A receipt in existing twin metadata makes cleanup restartable, even if unlink
// failed halfway through. The manifest goes last; unrelated paths never enter it.
type Receipt = { files: Record<string, string> };
function cleanup(dir: string, entries: Snapshot, receipt: Receipt): number {
  unchanged(dir, entries);
  for (const [relative, expected] of Object.entries(receipt.files)) {
    if (entries.has(relative) && hashOf(bytesAt(dir, entries, relative, MAX_FILE_BYTES)) !== expected) throw new Error('Completed export was changed; nothing removed.');
  }
  for (const relative of Object.keys(receipt.files).filter(x => x !== 'manifest.json')) if (entries.has(relative)) fs.unlinkSync(path.join(dir, relative));
  for (const folder of ['files', 'recordings']) {
    if (entries.get(folder)?.isDirectory() && fs.readdirSync(path.join(dir, folder)).length === 0) fs.rmdirSync(path.join(dir, folder));
  }
  fs.unlinkSync(path.join(dir, 'manifest.json'));
  const left = inspect(dir);
  return [...left.values()].filter(stat => stat.isFile()).length;
}

/** No real twin is opened implicitly: callers must supply an own twin's home. */
export async function readGigradarFeed(home: string, dir: string, opts: { now?: string } = {}): Promise<FeedReport> {
  const entries = inspect(dir);
  const exportPath = fs.realpathSync(dir), homePath = fs.realpathSync(home);
  const overlaps = (a: string, b: string) => a === b || a.startsWith(b + path.sep);
  if (overlaps(exportPath, homePath) || overlaps(homePath, exportPath)) throw new Error('Export and twin folders must be separate.');
  const report = emptyReport();
  const db = openTwin(home);
  try { if (getMeta(db, 'mode') !== 'own') throw new MirrorError(); } finally { db.close(); }
  if (!entries.has('manifest.json')) { report.remaining = [...entries.values()].filter(s => s.isFile()).length; return report; }
  const manifestBytes = bytesAt(dir, entries, 'manifest.json', MAX_JSON);
  const manifest = Manifest.parse(JSON.parse(manifestBytes.toString('utf8')));
  if (new Set(manifest.files.map(f => f.name)).size !== manifest.files.length || new Set(manifest.recordings).size !== manifest.recordings.length) throw new Error('Duplicate export names.');
  const receiptKey = `gigradar-feed:${hashOf(manifestBytes)}`;
  const check = openTwin(home);
  let previous: string | null;
  try { previous = getMeta(check, receiptKey); } finally { check.close(); }
  if (previous) { report.remaining = cleanup(dir, entries, JSON.parse(previous) as Receipt); return report; }
  const profileBytes = bytesAt(dir, entries, 'profile.json', MAX_JSON);
  const profile = Profile.parse(JSON.parse(profileBytes.toString('utf8')));
  const receipt: Receipt = { files: { 'manifest.json': hashOf(manifestBytes), 'profile.json': hashOf(profileBytes) } };
  const fileByName = new Map(manifest.files.map(f => [f.name, f]));
  const loaded = new Map<string, { bytes: Buffer; text: string }>();
  let total = manifestBytes.length + profileBytes.length;
  for (const file of manifest.files) {
    const relative = `files/${file.hash}`;
    if (loaded.has(file.name)) continue;
    const bytes = bytesAt(dir, entries, relative, MAX_FILE_BYTES);
    total += bytes.length;
    if (total > MAX_TOTAL) throw new Error('Export is larger than 100 MiB.');
    if (hashOf(bytes) !== file.hash) throw new Error('Original does not match its SHA-256 hash.');
    const read = await readFile(file.name, bytes);
    loaded.set(file.name, { bytes, text: read.text });
    receipt.files[relative] = file.hash;
  }
  const recordings = manifest.recordings.map(id => {
    const relative = `recordings/${id}.json`;
    const bytes = bytesAt(dir, entries, relative, MAX_JSON);
    total += bytes.length;
    if (total > MAX_TOTAL) throw new Error('Export is larger than 100 MiB.');
    const recording = Recording.parse(JSON.parse(bytes.toString('utf8')));
    if (recording.id !== id || !readTranscript(recording.text).length) throw new Error('Invalid export recording.');
    receipt.files[relative] = hashOf(bytes);
    return recording;
  });
  const aliases: Record<string, string> = { achievement: 'outcome', tool: 'skill', certificate: 'certification', talk: 'milestone' };
  const items: FeedItem[] = [...profile.roles.map(({ title, employer, ...rest }) => ({ ...rest, kind: 'role', name: `${title} at ${employer}`, employer })), ...(profile.items ?? [])];
  const ready: Array<{ item: FeedItem; change: Change; holders: string[] }> = [];
  const counted = new Set<string>();
  for (const item of items) {
    for (const name of item.in) {
      if (!fileByName.has(name)) throw new Error('Profile names a file absent from the manifest.');
      if (!findPassage(loaded.get(name)!.text, item.passage)) throw new Error('Profile passage is absent from its file.');
    }
    const kind = aliases[item.kind] ?? item.kind;
    if (!(CAREER_NODE_KINDS as readonly string[]).includes(kind)) { report.unsupported++; continue; }
    const holders = item.in.filter(n => !fileByName.get(n)!.copyOf);
    // Keep the original tailored bytes but do not promote their invented claims.
    if (item.in.length && !holders.length) { report.seen++; continue; }
    const { from, to, issuer, credentialId, skills, summary } = item;
    const change = ChangeSchema.parse({ do: 'fact', kind, name: item.name, from, to, issuer, credentialId, skills, summary });
    if (from && to && from.slice(0, Math.min(from.length, to.length)) > to.slice(0, Math.min(from.length, to.length))) throw new Error('Profile dates are reversed.');
    ready.push({ item, change, holders });
    if (holders.length) counted.add(squeeze(item.passage));
  }
  unchanged(dir, entries);
  // Every payload and every proposed change has now passed validation.
  const links = new Map<string, string>();
  for (const file of manifest.files) {
    const added = await addFile(home, { name: file.name, bytes: loaded.get(file.name)!.bytes }, opts);
    if (added.added) report.kept++;
    links.set(file.name, added.link);
    write(home, twin => {
      noteProgram(twin, added.link, PROGRAM);
      if (file.copyOf) setMeta(twin, `gigradar-copy:${file.hash}`, file.copyOf);
    });
  }
  for (const { item, change, holders } of ready) {
    const source = `gigradar:${hashOf(squeeze(item.passage))}`;
    const mark = item.confirmed === undefined ? 'owner confirmation unknown there' : item.confirmed ? 'owner confirmed there' : 'not confirmed there';
    const place = ['GigRadar', mark, item.employer, ...(item.usedIn ?? []), ...holders.map(n => `${n} (${links.get(n)})`)].filter(Boolean).join('; ');
    const said = write(home, twin => {
      const result = suggestIn(twin, { source, change, passage: item.passage, place, program: PROGRAM }, opts);
      // Certificate regrouping can replace IDs, so tag every retained source match.
      for (const row of twin.prepare("SELECT id, place, sources FROM suggestions WHERE from_source LIKE 'gigradar:%' OR sources LIKE '%gigradar:%'").all() as Array<{ id: number; place: string | null; sources: string }>) {
        const places = [row.place, ...(JSON.parse(row.sources) as Array<{ place: string | null }>).map(s => s.place)];
        noteProgram(twin, `sosia:suggestion/${row.id}`, PROGRAM, places.some(p => p?.includes('GigRadar; owner confirmed there;') || p === 'GigRadar; owner confirmed there'));
      }
      return result;
    });
    if (said === 'added') report.suggested++; else report.seen++;
  }
  for (const recording of recordings) {
    const added = addTranscript(home, { name: recording.title, text: recording.text, ...(recording.at ? { date: recording.at } : {}) }, opts);
    if (added.added) report.recordings++;
    write(home, twin => noteProgram(twin, added.link, PROGRAM));
  }
  report.sources = counted.size;
  write(home, twin => setMeta(twin, receiptKey, JSON.stringify(receipt)));
  report.remaining = cleanup(dir, entries, receipt);
  return report;
}

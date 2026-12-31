import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readdirSync, readFileSync } from 'node:fs';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { upsertCareerNode, addCareerEvidence, linkCareerNodes, upsertSkillVersion } from '../graph/index.ts';
import { importGigradar, importGigradarHourly } from '../import-gigradar.ts';
import * as backups from '../backup.ts';
import { makeBackup, checkSwitchBackup, makeVerifiedBackupLocked } from '../backup.ts';
import { openTwin, getMeta, BUSY_WAIT_MS, TWIN_FORMAT } from '../home.ts';
import { switchNow, switchBack, switchState } from '../switch.ts';
import { sayYesToFact } from '../record.ts';
import { listFacts } from '../owner.ts';
import { openChoices, addSide, setSourceSide } from '../choices.ts';
import { sideOf, sidesView, sourcePieces } from '../sides.ts';
import { othersView, chooseSourceSeen, seenOf } from '../for-others.ts';
import { addWriting, openWriting } from '../writing.ts';
import { BusyError, takeLock, lockHolder } from '../lock.ts';
import { upgradeTwin } from '../upgrade.ts';
import { forget } from '../forget.ts';
import { open } from '../twin.ts';

const now = new Date('2026-12-30T12:00:00Z');
const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
function capability(directory: string, body = 'console.log(JSON.stringify({keepsCollecting:true,version:1}))') {
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, 'package.json'), JSON.stringify({scripts:{'sosia:capabilities':'node capabilities.cjs'}}));
  writeFileSync(join(directory, 'capabilities.cjs'), body);
}
async function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'sosia-own-now-')); roots.push(root);
  const home = join(root, 'twin'), source = join(root, 'gigradar.db'), gigradar = join(root, 'gigradar');
  const db = new DatabaseSync(source);
  const skill = upsertCareerNode({kind:'skill',name:'Soldering',fluencyTier:'working',confirmationState:'owner_confirmed'}, {db});
  addCareerEvidence({nodeId:skill.id}, {sourceKind:'repo',source:'drone-board',passage:'Hand-soldered flight controller',ownerConfirmed:true}, {db});
  db.exec(`CREATE TABLE episodes (id INTEGER PRIMARY KEY, source TEXT NOT NULL, title TEXT NOT NULL, occurred_at TEXT NOT NULL, body TEXT NOT NULL, metadata TEXT NOT NULL);
    INSERT INTO episodes VALUES(1,'circleback','Kiln project','2026-10-02T15:00:00Z','# Call\n\n## Transcript\n\n- [0:05] **Robin Vale:** I rebuilt the kiln controller.\n','{}');`);
  db.exec("ALTER TABLE episodes ADD COLUMN external_id TEXT NOT NULL DEFAULT 'call-1'; ALTER TABLE episodes ADD COLUMN content_hash TEXT NOT NULL DEFAULT 'fixture-kiln-hash'; ALTER TABLE episodes ADD COLUMN file_path TEXT");
  db.close();
  importGigradar({source,home,ownerNames:['Robin Vale'],now:now.toISOString()});
  capability(gigradar);
  const {file:backup} = await makeBackup({home,to:join(root, 'fresh-backup'),now:new Date(now.getTime()-60000)});
  // This archive exercises validation only; switchNow must create its own new archive.
  return {root,home,source,gigradar,archivedBackup:backup,skill:skill.id};
}
function state(home: string) {
  const db = openTwin(home);
  try { return {mode:getMeta(db,'mode'), nodes:db.prepare('SELECT * FROM career_nodes ORDER BY id').all()}; }
  finally {db.close();}
}

function activeBytes(home: string) {
  return Object.fromEntries(readdirSync(home).filter(name => /\.db$|^switch.*\.json$/.test(name))
    .map(name => [name, readFileSync(join(home,name)).toString('base64')]));
}

describe('rt-11 own now', () => {
  it.each([5,6,7])('review 2: upgrades real format %s without identity through the actual predecessor steps', async (format) => {
    const f=await fixture();const file=join(f.home,'twin.db');const db=new DatabaseSync(file);
    db.exec("DROP TABLE piece_origin; DELETE FROM twin_meta WHERE key='twin_id'");
    if(format<7) db.exec('ALTER TABLE suggestions DROP COLUMN sources');
    if(format<6) db.exec('ALTER TABLE documents DROP COLUMN read_note');
    db.exec(`PRAGMA user_version=${format}`);
    const facts=db.prepare('SELECT * FROM career_nodes ORDER BY id').all(); db.close();
    const before=readFileSync(file);
    const result=upgradeTwin(f.home,{now});
    expect(result).toMatchObject({from:format,to:TWIN_FORMAT});
    expect(readFileSync(join(f.home,result!.snapshot))).toEqual(before);
    const upgraded=openTwin(f.home);
    try {
      expect(getMeta(upgraded,'twin_id')).toMatch(/^[a-f0-9]{32}$/);
      expect(upgraded.prepare('SELECT * FROM career_nodes ORDER BY id').all()).toEqual(facts);
      expect(upgraded.prepare("SELECT 1 FROM pragma_table_info('documents') WHERE name='read_note'").get()).toBeTruthy();
      expect(upgraded.prepare("SELECT 1 FROM pragma_table_info('suggestions') WHERE name='sources'").get()).toBeTruthy();
      expect(upgraded.prepare('SELECT count(*) AS n FROM piece_origin').get()).toMatchObject({n:0});
    } finally {upgraded.close();}
  });

  it('review 1: creates a fresh optional-destination backup including mutations after an old archive', async () => {
    const f = await fixture(); const old = readFileSync(f.archivedBackup);
    const source = new DatabaseSync(f.source); upsertCareerNode({kind:'skill',name:'Glazing'},{db:source}); source.close();
    importGigradar({home:f.home,source:f.source,ownerNames:['Robin Vale'],now:now.toISOString()});
    forget(f.home,'sosia:recording/1',{now:now.toISOString()});
    const writing = openWriting(f.home); addWriting(writing,{source:'sosia-chat',id:'fresh',kind:'chat',writtenAt:now.toISOString(),text:'I set the kiln temperature by hand.'}); writing.close();
    const destination = join(f.root,'new-switch-backup.sosia');
    await switchNow({...f,backup:destination,solid:true,now});
    expect(readFileSync(f.archivedBackup)).toEqual(old);
    const archive = new DatabaseSync(destination,{readOnly:true});
    try {
      for(const [name,query] of [['twin.db',"SELECT count(*) AS n FROM career_nodes WHERE name='Glazing'"],['choices.db','SELECT count(*) AS n FROM forgotten'],['writing.db',"SELECT count(*) AS n FROM pieces WHERE source='sosia-chat'"]] as const) {
        const row = archive.prepare('SELECT data FROM files WHERE path=?').get(name)!;
        const extracted = join(f.root,'checked-'+name); writeFileSync(extracted,row.data as Uint8Array);
        const db = new DatabaseSync(extracted,{readOnly:true});
        try {expect(Number(db.prepare(query!).get()!.n),name).toBeGreaterThan(0);} finally {db.close();}
      }
    } finally {archive.close();}
  });

  it('review 1: no backup argument creates its own archive under the folder lock', async () => {
    const f = await fixture();
    await switchNow({...f,solid:true,now});
    const archives = readdirSync(join(f.home,'backups')).filter(name=>name.endsWith('.sosia'));
    expect(archives).toHaveLength(1);
    expect(state(f.home).mode).toBe('own');
  });

  it.each(['choices.db','chats.db','writing.db','voice.db','nested/other.db'])('review 1: rejects corrupt archived SQLite %s even with matching manifest hashes', async (name) => {
    const f = await fixture(); const bytes=activeBytes(f.home);
    const corrupt=Buffer.from('SQLite format 3\0CORRUPT SIDECAR');
    const archive=new DatabaseSync(f.archivedBackup);
    archive.prepare('INSERT OR REPLACE INTO files(path,kind,mode,size,sha256,data) VALUES(?,?,?,?,?,?)').run(name,'file',384,corrupt.length,createHash('sha256').update(corrupt).digest('hex'),corrupt); archive.close();
    const db=openTwin(f.home);const id=getMeta(db,'twin_id');db.close();
    expect(()=>checkSwitchBackup(f.archivedBackup,id,now,f.home)).toThrow(/backup|damaged|database/i);
    expect(activeBytes(f.home)).toEqual(bytes);
  });

  it.each(['changed bytes','SQLite row content','added file','removed file'])('review 1: locked verification refuses live %s drift without relying on mtime', async (change) => {
    const f=await fixture();const note=join(f.home,'owner-note.txt');writeFileSync(note,'before');
    const originalTime=fs.statSync(note).mtime;const release=takeLock(f.home,'switch',now);
    try {
      await expect(makeVerifiedBackupLocked({home:f.home,to:join(f.root,'drift.sosia'),now,midway:()=>{
        expect(lockHolder(f.home)?.what).toBe('switch');
        if(change==='changed bytes') {writeFileSync(note,'after!');fs.utimesSync(note,originalTime,originalTime);}
        if(change==='SQLite row content') {const db=new DatabaseSync(join(f.home,'twin.db'));db.prepare('UPDATE career_nodes SET name=? WHERE id=?').run('Glazing',f.skill);db.close();}
        if(change==='added file') writeFileSync(join(f.home,'new-note.txt'),'new');
        if(change==='removed file') rmSync(note);
      }})).rejects.toThrow(/backup|changed|match|drift|file|count/i);
      expect(lockHolder(f.home)?.what).toBe('switch');
      expect(state(f.home).mode).toBe('mirror');
    } finally {release();}
  });

  it('review 1: the verified helper requires the existing switch lock', async () => {
    const f=await fixture();
    await expect(makeVerifiedBackupLocked({home:f.home,to:join(f.root,'unlocked.sosia'),now})).rejects.toThrow(/lock|switch/i);
  });

  it('review 1: switch refuses a failed fresh verification under its lock before final import', async () => {
    const f=await fixture();const bytes=activeBytes(f.home);
    const source=new DatabaseSync(f.source);upsertCareerNode({kind:'skill',name:'Unimported glazing'},{db:source});source.close();
    const checked=vi.spyOn(backups,'makeVerifiedBackupLocked').mockImplementation(async input=>{
      expect(input.home).toBe(f.home);expect(lockHolder(f.home)?.what).toBe('switch');
      throw new Error('backup live hashes do not match');
    });
    try {await expect(switchNow({...f,solid:true,now})).rejects.toThrow('backup live hashes do not match');expect(checked).toHaveBeenCalledOnce();}
    finally {checked.mockRestore();}
    expect(activeBytes(f.home)).toEqual(bytes);
  });

  it('review 1: backup refusal leaves every active database byte unchanged', async () => {
    const f=await fixture(); writeFileSync(join(f.home,'choices.db'),Buffer.from('SQLite format 3\0CORRUPT LIVE SIDECAR'));
    const bytes=activeBytes(f.home);
    await expect(switchNow({...f,backup:join(f.root,'refused.sosia'),solid:true,now})).rejects.toThrow();
    expect(activeBytes(f.home)).toEqual(bytes);
  });

  it('review 1: verification scratch stays private inside home', async () => {
    const f=await fixture();const db=openTwin(f.home);const id=getMeta(db,'twin_id');db.close();
    const calls:string[]=[];const modes:number[]=[];const original=fs.mkdirSync;
    const spy=vi.spyOn(fs,'mkdirSync').mockImplementation(((directory:fs.PathLike,...rest:unknown[])=>{
      const result=original(directory,...rest as []);
      if(String(directory).includes('.backup-check.part-')) {
        calls.push(String(directory));modes.push(fs.statSync(directory).mode & 0o777);
      }
      return result;
    }) as typeof fs.mkdirSync);
    try {checkSwitchBackup(f.archivedBackup,id,now,f.home);} finally {spy.mockRestore();}
    expect(calls.length).toBeGreaterThan(0);
    expect(modes.every(mode=>mode===0o700)).toBe(true);
    for(const directory of calls) expect(directory.startsWith(f.home+'/'),directory).toBe(true);
  });

  it('review 3: origin-backed GigRadar controls stay counted and editable after ownership', async () => {
    const f = await fixture(); let choices = openChoices(f.home);
    const side = addSide(choices,{name:'Work',tone:'Clear'});
    setSourceSide(choices,'gigradar',side.id); chooseSourceSeen(choices,'gigradar','described'); choices.close();
    await switchNow({...f,solid:true,now});
    const db = openTwin(f.home); choices = openChoices(f.home);
    try {
      const count = sourcePieces(db,choices,'gigradar').count;
      expect(count).toBeGreaterThan(0);
      expect(sidesView(db,choices).sources.find(row=>row.source==='gigradar')).toMatchObject({count,side:side.id});
      expect(othersView(db,choices).sources.find(row=>row.source==='gigradar')).toMatchObject({count,seen:'described',from:'you'});
      setSourceSide(choices,'gigradar',null); chooseSourceSeen(choices,'gigradar','private');
      expect(sideOf(db,choices,'sosia:recording/1').side).toBeNull();
      expect(seenOf(db,choices,'sosia:recording/1')).toMatchObject({seen:'private',from:'source'});
    } finally {db.close();choices.close();}
  });

  it('review 4: an immediate way-back preview has no phantom writes', async () => {
    const f = await fixture(); await switchNow({...f,solid:true,now});
    expect(switchBack({home:f.home,now}).writtenSince).toEqual([]);
  });

  it('review 4: names actual post-switch fact and edge writes once', async () => {
    const f = await fixture(); await switchNow({...f,solid:true,now});
    const db = new DatabaseSync(join(f.home,'twin.db'));
    const added = upsertCareerNode({kind:'project',name:'Fixture kiln'},{db});
    const edge = linkCareerNodes({fromId:added.id,toId:f.skill,relation:'uses_skill'},{db}); db.close();
    expect(switchBack({home:f.home,now}).writtenSince.sort()).toEqual([`sosia:fact/${added.id}`,`sosia:edge/${edge.id}`].sort());
  });

  it('review 4: an owner reconfirmation after the switch is a real named write', async () => {
    const f = await fixture(); await switchNow({...f,solid:true,now});
    sayYesToFact(f.home,f.skill,{now:now.toISOString()});
    expect(switchBack({home:f.home,now}).writtenSince.sort()).toEqual(['sosia:evidence/2',`sosia:fact/${f.skill}`].sort());
  });

  it('review 5: a held SQLite reader waits then reports BusyError without changing active bytes', async () => {
    const f = await fixture(); const bytes = activeBytes(f.home);
    const reader = new DatabaseSync(join(f.home,'twin.db'),{readOnly:true});
    reader.exec('BEGIN; SELECT * FROM twin_meta');
    const started = performance.now(); let caught: unknown;
    try {await switchNow({...f,solid:true,now});} catch(error) {caught=error;} finally {reader.exec('ROLLBACK');reader.close();}
    expect(caught).toBeInstanceOf(BusyError);
    expect(performance.now()-started).toBeGreaterThanOrEqual(BUSY_WAIT_MS-100);
    expect(activeBytes(f.home)).toEqual(bytes);
  },20000);

  it('keeps imported links, takes a final import and opens the fourteen day way back', async () => {
    const f = await fixture();
    const source = new DatabaseSync(f.source);
    const fresh = upsertCareerNode({kind:'skill',name:'Glazing'}, {db:source}); source.close();
    const result = await switchNow({...f,solid:true,now});
    expect(result.snapshot).toBeTruthy();
    expect(result.wayBackUntil).toBe('2027-01-13T12:00:00.000Z');
    const db = openTwin(f.home);
    try {
      expect(getMeta(db,'mode')).toBe('own');
      expect(db.prepare('SELECT id FROM career_nodes WHERE id IN (?,?) ORDER BY id').all(f.skill,fresh.id)).toHaveLength(2);
    } finally {db.close();}
  });

  it.each(['consent','missing sign'])(
    'refuses %s and leaves the mirror unchanged', async (reason) => {
      const f = await fixture(); let solid = true;
      if (reason === 'consent') solid = false;
      if (reason === 'missing sign') f.gigradar = join(f.root,'absent-program');
      const before = state(f.home); const bytes = activeBytes(f.home);
      await expect(switchNow({...f,solid,now})).rejects.toThrow(/owner|solid|backup|hour|fresh|GigRadar|collect|capabilit|sign|future|twin/i);
      expect(activeBytes(f.home)).toEqual(bytes);
      expect(state(f.home)).toEqual(before);
    });

  it.each([
    ['malformed','console.log("broken")'],
    ['extra output','console.log(JSON.stringify({keepsCollecting:true,version:1})); console.log("extra")'],
    ['nonzero','console.log(JSON.stringify({keepsCollecting:true,version:1})); process.exit(2)'],
    ['not collecting','console.log(JSON.stringify({keepsCollecting:false,version:1}))'],
    ['old version','console.log(JSON.stringify({keepsCollecting:true,version:0}))'],
    ['future version','console.log(JSON.stringify({keepsCollecting:true,version:2}))'],
  ])('refuses a %s capability without changing the twin', async (_name, body) => {
    const f = await fixture(); capability(f.gigradar,body); const before = state(f.home); const bytes = activeBytes(f.home);
    await expect(switchNow({...f,solid:true,now})).rejects.toThrow(/GigRadar|collect|capabilit|sign|version/i);
    expect(activeBytes(f.home)).toEqual(bytes);
    expect(state(f.home)).toEqual(before);
  });

  it('still refuses a link GigRadar holds that opens nothing, broken before or not', async () => {
    const f = await fixture(); const source = new DatabaseSync(f.source);
    source.exec("CREATE TABLE sosia_differences (id INTEGER PRIMARY KEY, matters INTEGER, asked_at TEXT, sosia_link TEXT); INSERT INTO sosia_differences VALUES (1,0,'2026-12-01T00:00:00Z','sosia:fact/999')"); source.close();
    const twin = new DatabaseSync(join(f.home,'twin.db')); twin.exec("INSERT INTO find_index (text, link, kind) VALUES ('ghost','sosia:fact/999','fact')"); twin.close();
    await expect(switchNow({...f,solid:true,now})).rejects.toThrow(/Links do not open: .*sosia:fact\/999/);
    expect(state(f.home).mode).toBe('mirror');
  });

  it('names evidence GigRadar left pointing at nothing and switches; a newly broken one refuses', async () => {
    const orphan = (f: {source: string}) => { const db = new DatabaseSync(f.source); db.exec('PRAGMA foreign_keys=OFF');
      db.exec("INSERT INTO career_evidence (target, source_kind, source, passage, created_at) SELECT 'edge:900', source_kind, 'old note', 'Said once', created_at FROM career_evidence LIMIT 1"); db.close(); };
    const known = await fixture(); orphan(known); importGigradar({source:known.source,home:known.home,ownerNames:['Robin Vale'],now:now.toISOString()});
    const done = await switchNow({...known,solid:true,now});
    expect(done.brokenBefore).toEqual(['sosia:evidence/2 → edge:900']);
    const db = openTwin(known.home);
    try { expect(db.prepare('SELECT passage FROM career_evidence WHERE id=2').get()).toEqual({passage:'Said once'}); } finally { db.close(); }

    const fresh = await fixture(); orphan(fresh); const bytes = activeBytes(fresh.home);
    await expect(switchNow({...fresh,solid:true,now})).rejects.toThrow(/Links do not open: sosia:evidence\/2 → edge:900/);
    expect(activeBytes(fresh.home)).toEqual(bytes);
  });

  it.each(['no log','an empty log'])('takes an older GigRadar with %s of asking, without starting it', async (log) => {
    const f = await fixture(); capability(f.gigradar,'process.exit(1)');
    if (log === 'an empty log') { const db = new DatabaseSync(f.source); db.exec('CREATE TABLE sosia_asks (id INTEGER PRIMARY KEY, asked INTEGER, answered INTEGER, asked_at TEXT)'); db.close(); }
    await switchNow({...f,gigradar:undefined,neverAsked:true,solid:true,now});
    expect(state(f.home).mode).toBe('own');
  });

  it.each(['asks','differences','switch state','both ways','an empty program','neither way'])('refuses never-asked for %s and changes nothing', async (reason) => {
    const f = await fixture(); const bytes = activeBytes(f.home); const db = new DatabaseSync(f.source);
    if (reason === 'asks') db.exec("CREATE TABLE sosia_asks (id INTEGER PRIMARY KEY, asked INTEGER, answered INTEGER, asked_at TEXT); INSERT INTO sosia_asks VALUES (1,1,0,'2026-12-01T00:00:00Z')");
    if (reason === 'differences') db.exec("CREATE TABLE sosia_differences (id INTEGER PRIMARY KEY, matters INTEGER, asked_at TEXT, sosia_link TEXT); INSERT INTO sosia_differences VALUES (1,0,'2026-12-01T00:00:00Z',NULL)");
    if (reason === 'switch state') db.exec("CREATE TABLE sosia_switch (id INTEGER PRIMARY KEY, mode TEXT, checked_at TEXT)");
    db.close();
    const files = readdirSync(f.home).sort(); const backup = join(f.root,'never-made');
    await expect(switchNow({...f,gigradar:reason === 'both ways' ? f.gigradar : reason === 'an empty program' ? '' : undefined,neverAsked:reason !== 'neither way',backup,solid:true,now})).rejects.toThrow(/nothing was changed/);
    expect(activeBytes(f.home)).toEqual(bytes);
    expect(readdirSync(f.home).sort()).toEqual(files);
    expect(readdirSync(f.root)).not.toContain('never-made');
  });

  it('lowers imported confirmation, retains its provenance, and accepts one owner yes', async () => {
    const f = await fixture(); await switchNow({...f,solid:true,now});
    let db = openTwin(f.home);
    try {
      expect(db.prepare('SELECT confirmation_state FROM career_nodes WHERE id=?').get(f.skill)).toMatchObject({confirmation_state:'proposed'});
      expect(listFacts(db, {waiting:true}).items.find(fact => fact.link === `sosia:fact/${f.skill}`)).toMatchObject({confirmed:false,saidByGigradar:true});
      expect(db.prepare('SELECT program,said_yes FROM piece_origin WHERE piece=?').get(`sosia:fact/${f.skill}`)).toMatchObject({program:'gigradar',said_yes:1});
    } finally {db.close();}
    sayYesToFact(f.home,f.skill,{now:now.toISOString()});
    db = openTwin(f.home);
    try { expect(db.prepare('SELECT confirmation_state FROM career_nodes WHERE id=?').get(f.skill)).toMatchObject({confirmation_state:'owner_confirmed'}); }
    finally {db.close();}
  });

  it.each(['imported','checked','snapshot','committed','published'] as const)('reopens wholly mirror or own after a crash at %s', async (stage) => {
    const f = await fixture();
    await expect(switchNow({...f,solid:true,now,stop:(at: string) => {if(at===stage) throw new Error('simulated crash');}})).rejects.toThrow('simulated crash');
    // Opening the public state reader must recover an interrupted publication.
    switchState(f.home,now);
    const db = openTwin(f.home);
    try {
      const mode = getMeta(db,'mode');
      const fact = db.prepare('SELECT confirmation_state FROM career_nodes WHERE id=?').get(f.skill);
      expect(['mirror','own']).toContain(mode);
      expect(fact).toMatchObject({confirmation_state:mode==='own'?'proposed':'owner_confirmed'});
      if(mode==='own') expect(db.prepare('SELECT count(*) AS n FROM piece_origin').get()).toMatchObject({n:expect.any(Number)});
    } finally {db.close();}
  });

  it('preserves source sides on imported recordings while new own facts have no imported origin', async () => {
    const f = await fixture(); const choices = openChoices(f.home);
    const side = addSide(choices,{name:'Work',tone:'Clear'}); setSourceSide(choices,'gigradar',side.id);
    let db = openTwin(f.home); const before = sideOf(db,choices,'sosia:recording/1'); expect(before).toMatchObject({side:side.id,from:'source'}); db.close(); choices.close();
    await switchNow({...f,solid:true,now});
    db = new DatabaseSync(join(f.home,'twin.db')); const afterChoices = openChoices(f.home);
    try {
      expect(sideOf(db,afterChoices,'sosia:recording/1')).toEqual(before);
      const own = upsertCareerNode({kind:'skill',name:'Weaving'}, {db});
      expect(db.prepare('SELECT * FROM piece_origin WHERE piece=?').get(`sosia:fact/${own.id}`)).toBeUndefined();
    } finally {db.close(); afterChoices.close();}
  });

  it('going back within fourteen days restores the mirror and names and keeps own additions', async () => {
    const f = await fixture(); const before = state(f.home);
    await switchNow({...f,solid:true,now});
    const db = new DatabaseSync(join(f.home,'twin.db')); const own = upsertCareerNode({kind:'skill',name:'Weaving'}, {db}); db.close();
    const result = await switchBack({home:f.home,yes:true,now:new Date('2027-01-05T12:00:00Z')});
    expect(result.done).toBe(true); expect(result.writtenSince.length).toBeGreaterThan(0);
    expect(result.keptAs).toBeTruthy(); expect(state(f.home)).toEqual(before);
    const kept = new DatabaseSync(join(f.home,result.keptAs!));
    try {expect(kept.prepare('SELECT id FROM career_nodes WHERE id=?').get(own.id)).toMatchObject({id:own.id});}
    finally {kept.close();}
  });

  it('opening a format five twin migrates to the current format and keeps a readable format five copy', async () => {
    const f = await fixture(); let db = new DatabaseSync(join(f.home,'twin.db'));
    db.exec("DROP TABLE IF EXISTS piece_origin; DELETE FROM twin_meta WHERE key = 'twin_id'; PRAGMA user_version=5"); db.close();
    db = openTwin(f.home);
    try {expect(db.prepare('PRAGMA user_version').get()).toMatchObject({user_version:TWIN_FORMAT});}
    finally {db.close();}
    const copy = readdirSync(f.home).find(name => name.startsWith('twin.db.before-format-5-'));
    expect(copy).toBeTruthy();
    const saved = new DatabaseSync(join(f.home,copy!));
    try {expect(saved.prepare('PRAGMA user_version').get()).toMatchObject({user_version:5});}
    finally {saved.close();}
  });

  it.each(['accepted','rejected'])('settled %s interviews do not block the step', async (status) => {
    const f = await fixture(); const db = new DatabaseSync(f.source);
    db.exec('CREATE TABLE interview_proposals (id INTEGER PRIMARY KEY, session_id INTEGER, status TEXT NOT NULL)');
    db.prepare('INSERT INTO interview_proposals VALUES(1,1,?)').run(status); db.close();
    await switchNow({...f,solid:true,now}); expect(state(f.home).mode).toBe('own');
  });

  it('an interview still waiting refuses before changing the mirror', async () => {
    const f = await fixture(); const db = new DatabaseSync(f.source);
    db.exec("CREATE TABLE interview_proposals (id INTEGER PRIMARY KEY, session_id INTEGER, status TEXT NOT NULL); INSERT INTO interview_proposals VALUES(1,1,'waiting')"); db.close();
    const before = state(f.home); const bytes = activeBytes(f.home);
    await expect(switchNow({...f,solid:true,now})).rejects.toThrow(/proposal|interview|waiting|open/i);
    expect(activeBytes(f.home)).toEqual(bytes);
    expect(state(f.home)).toEqual(before);
  });

  it.each(['imported','checked','snapshot','snapshot-created','origins','downgraded','mode','committed','renamed','published', ...Array.from({length:13},(_,i) => `write:${i+1}` as const)] as const)('survives actual SIGKILL at %s and can finish or roll back', async (stage) => {
    const f = await fixture();
    const script = `import {switchNow} from ${JSON.stringify(new URL('../switch.ts', import.meta.url).href)};
      await switchNow({...${JSON.stringify(f)},solid:true,now:new Date(${JSON.stringify(now.toISOString())}),stop:(at)=>{if(at===${JSON.stringify(stage)}) process.kill(process.pid,'SIGKILL')}});`;
    const child = spawnSync(process.execPath,['--input-type=module','--eval',script],{timeout:15000,encoding:'utf8'});
    expect(child.error).toBeUndefined(); expect(child.signal,child.stderr).toBe('SIGKILL');
    switchState(f.home,now);
    const db = openTwin(f.home);
    try {
      const own = getMeta(db,'mode') === 'own';
      expect(getMeta(db,'mode')).toBe(stage==='published'||stage==='renamed'?'own':'mirror');
      expect(db.prepare('SELECT confirmation_state FROM career_nodes WHERE id=?').get(f.skill)).toMatchObject({confirmation_state:own?'proposed':'owner_confirmed'});
      const origins = db.prepare('SELECT count(*) AS n FROM piece_origin').get()!;
      if(own) expect(Number(origins.n)).toBeGreaterThan(0); else expect(Number(origins.n)).toBe(0);
      for(const link of [`sosia:fact/${f.skill}`,'sosia:evidence/1','sosia:recording/1','sosia:recording/1#turn=0','sosia:recording/1#t=5']) expect(open(db,link),link).not.toBeNull();
    } finally {db.close();}
    if(stage!=='published'&&stage!=='renamed') await switchNow({...f,solid:true,now});
    expect(state(f.home).mode).toBe('own');
    expect((await switchBack({home:f.home,yes:true,now:new Date('2027-01-01T12:00:00Z')})).done).toBe(true);
    expect(state(f.home).mode).toBe('mirror');
  });

  it.each(['consent','capability','waiting'])('a format five refusal for %s preserves active bytes without migrating', async (reason) => {
    const f = await fixture(); const db = new DatabaseSync(join(f.home,'twin.db'));
    db.exec("DROP TABLE IF EXISTS piece_origin; DELETE FROM twin_meta WHERE key = 'twin_id'; PRAGMA user_version=5"); db.close();
    if(reason==='capability') capability(f.gigradar,'console.log("broken")');
    if(reason==='waiting') {const source=new DatabaseSync(f.source);source.exec("CREATE TABLE interview_proposals (id INTEGER PRIMARY KEY, session_id INTEGER, status TEXT NOT NULL); INSERT INTO interview_proposals VALUES(1,1,'waiting')");source.close();}
    const bytes = activeBytes(f.home);
    await expect(switchNow({...f,solid:reason!=='consent',now})).rejects.toThrow();
    expect(activeBytes(f.home)).toEqual(bytes);
    const raw = new DatabaseSync(join(f.home,'twin.db'),{readOnly:true});
    try {expect(raw.prepare('PRAGMA user_version').get()).toMatchObject({user_version:5});} finally {raw.close();}
  });

  it('opens every imported link class before and after ownership with unchanged recording content', async () => {
    const f = await fixture(); const links = [`sosia:fact/${f.skill}`,'sosia:evidence/1','sosia:recording/1','sosia:recording/1#turn=0','sosia:recording/1#t=5'];
    let db = openTwin(f.home); const before = links.map(link => open(db,link)); db.close();
    before.forEach((piece,index) => expect(piece,links[index]).not.toBeNull());
    await switchNow({...f,solid:true,now}); db = openTwin(f.home);
    try {
      links.forEach((link,index) => {
        const piece = open(db,link); expect(piece,link).not.toBeNull();
        if(link.startsWith('sosia:recording/')) expect(piece).toEqual(before[index]);
        else expect(piece?.link).toEqual(before[index]?.link);
      });
    } finally {db.close();}
  });

  it('forgotten source recordings stay excluded through the final import', async () => {
    const f = await fixture(); const link = 'sosia:recording/1';
    forget(f.home,link,{now:now.toISOString()});
    await switchNow({...f,solid:true,now});
    const db = openTwin(f.home);
    try {expect(open(db,link)).toBeNull(); expect(open(db,'sosia:recording/1#turn=0')).toBeNull();}
    finally {db.close();}
  });

  it('downgrades imported edges and evidence while preserving unconfirmed skill version provenance', async () => {
    const f = await fixture(); const source = new DatabaseSync(f.source);
    const project = upsertCareerNode({kind:'project',name:'Kiln Controller'},{db:source});
    const edge = linkCareerNodes({fromId:project.id,toId:f.skill,relation:'uses_skill',confirmationState:'owner_confirmed'},{db:source});
    const version = upsertSkillVersion({skillId:f.skill,version:'2'},{db:source});
    addCareerEvidence({versionId:version.id},{sourceKind:'repo',source:'kiln-code',passage:'Used soldering version 2',ownerConfirmed:true},{db:source});
    addCareerEvidence({edgeId:edge.id},{sourceKind:'repo',source:'kiln-code',passage:'Kiln used soldering',ownerConfirmed:true},{db:source});
    const evidenceIds = source.prepare('SELECT id FROM career_evidence ORDER BY id').all().map(row => Number(row.id)); source.close();
    await switchNow({...f,solid:true,now}); const db = openTwin(f.home);
    try {
      expect(db.prepare('SELECT confirmation_state FROM career_edges WHERE id=?').get(edge.id)).toMatchObject({confirmation_state:'proposed'});
      expect(db.prepare('SELECT id FROM career_skill_versions WHERE id=?').get(version.id)).toMatchObject({id:version.id});
      expect(db.prepare('SELECT said_yes FROM piece_origin WHERE piece=?').get(`sosia:edge/${edge.id}`)).toMatchObject({said_yes:1});
      expect(db.prepare('SELECT said_yes FROM piece_origin WHERE piece=?').get(`sosia:version/${version.id}`)).toMatchObject({said_yes:0});
      for(const id of evidenceIds) {
        expect(db.prepare('SELECT owner_confirmed FROM career_evidence WHERE id=?').get(id)).toMatchObject({owner_confirmed:0});
        expect(db.prepare('SELECT said_yes FROM piece_origin WHERE piece=?').get(`sosia:evidence/${id}`)).toMatchObject({said_yes:1});
      }
    } finally {db.close();}
  });

  it('normal import still refuses an own twin', async () => {
    const f = await fixture(); await switchNow({...f,solid:true,now});
    expect(() => importGigradar({home:f.home,source:f.source,ownerNames:['Robin Vale']})).toThrow(/own/i);
  });

  it('hourly import skips an own twin without needing the source', async () => {
    const f = await fixture(); await switchNow({...f,solid:true,now});
    expect(await importGigradarHourly({home:f.home,source:join(f.root,'does-not-exist.db'),ownerNames:['Robin Vale'],now:now.toISOString()})).toEqual({skipped:true});
    expect(state(f.home).mode).toBe('own');
  });
});

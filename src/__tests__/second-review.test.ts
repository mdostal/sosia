// PANT-4673 second review: synthetic twins only; each case owns its temporary folder.
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { cleanupBackupLeftovers } from '../backup-leftovers.ts';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { upsertCareerNode } from '../graph/index.ts';
import { importGigradar, importGigradarHourly } from '../import-gigradar.ts';
import { makeBackup, makeVerifiedBackupLocked } from '../backup.ts';
import { BUSY_WAIT_MS, getMeta, openTwin } from '../home.ts';
import { BusyError, takeLock } from '../lock.ts';
import { openChoices } from '../choices.ts';
import { switchNow, switchBack } from '../switch.ts';

const now = new Date('2026-12-30T12:00:00Z');
const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) fs.rmSync(root, {recursive:true,force:true}); });
function fixture() {
  const root=fs.mkdtempSync(join(tmpdir(),'sosia-second-review-')); roots.push(root);
  const home=join(root,'twin'), source=join(root,'gigradar.db'), gigradar=join(root,'gigradar');
  const db=new DatabaseSync(source);upsertCareerNode({kind:'skill',name:'Soldering',confirmationState:'owner_confirmed'},{db});db.exec("CREATE TABLE episodes (id INTEGER PRIMARY KEY, source TEXT NOT NULL, title TEXT NOT NULL, occurred_at TEXT NOT NULL, body TEXT NOT NULL, metadata TEXT NOT NULL)");db.close();
  importGigradar({source,home,ownerNames:['Robin Vale'],now:now.toISOString()});
  fs.mkdirSync(gigradar);fs.writeFileSync(join(gigradar,'package.json'),JSON.stringify({scripts:{'sosia:capabilities':'node capabilities.cjs'}}));
  fs.writeFileSync(join(gigradar,'capabilities.cjs'),'console.log(JSON.stringify({keepsCollecting:true,version:1}))');
  return {root,home,source,gigradar};
}
function mode(home:string) {const db=openTwin(home);try{return getMeta(db,'mode');}finally{db.close();}}
function integrity(file:string) {const db=new DatabaseSync(file,{readOnly:true});try{return Object.values(db.prepare('PRAGMA integrity_check').get()!)[0];}finally{db.close();}}
function names(home:string):string[] {return fs.readdirSync(home,{recursive:true}).map(String).sort();}

describe('second review backup publication',()=>{
  it.each([false,true])('missing identity refuses before any backup write (explicit destination=%s)',async explicit=>{
    const f=fixture();const db=new DatabaseSync(join(f.home,'twin.db'));db.exec("DELETE FROM twin_meta WHERE key='twin_id'");db.close();
    const before=names(f.home), bytes=fs.readFileSync(join(f.home,'twin.db'));const target=join(f.root,'refused.sosia');
    const release=takeLock(f.home,'switch',now);
    try{await expect(makeVerifiedBackupLocked({home:f.home,now,...(explicit?{to:target}:{})})).rejects.toThrow(/identity|upgrade/i);}finally{release();}
    expect(names(f.home)).toEqual(before);expect(fs.existsSync(target)).toBe(false);expect(fs.readFileSync(join(f.home,'twin.db'))).toEqual(bytes);
  });
  it('existing destination is refused without changing either twin or archive',async()=>{
    const f=fixture(), target=join(f.root,'prior.sosia');const prior=Buffer.from('previous good archive placeholder');fs.writeFileSync(target,prior);
    const bytes=fs.readFileSync(join(f.home,'twin.db'));const release=takeLock(f.home,'switch',now);
    try{await expect(makeVerifiedBackupLocked({home:f.home,to:target,now})).rejects.toThrow(/exist|new destination|overwrite/i);}finally{release();}
    expect(fs.readFileSync(target)).toEqual(prior);expect(fs.readFileSync(join(f.home,'twin.db'))).toEqual(bytes);
  });
  it('publishes from a process-identifiable part file only after successful verification',async()=>{
    const f=fixture(),target=join(f.root,'verified.sosia');const release=takeLock(f.home,'switch',now);
    const original=fs.renameSync;const publishedFrom:string[]=[];
    const spy=vi.spyOn(fs,'renameSync').mockImplementation((from,to)=>{if(String(to)===target)publishedFrom.push(String(from));original(from,to);});
    try{await makeVerifiedBackupLocked({home:f.home,to:target,now});}finally{spy.mockRestore();release();}
    expect(publishedFrom).toHaveLength(1);expect(publishedFrom[0]).toMatch(new RegExp('\\.part[-.]'+process.pid+'(?:[-.]|$)'));expect(integrity(target)).toBe('ok');
  });
  it('cleans killed backup SQLite companions while preserving live and unrelated files',async()=>{
    const f=fixture();
    const script=`import {makeVerifiedBackupLocked} from ${JSON.stringify(new URL('../backup.ts',import.meta.url).href)};
      import {takeLock} from ${JSON.stringify(new URL('../lock.ts',import.meta.url).href)};
      takeLock(${JSON.stringify(f.home)},'switch');
      await makeVerifiedBackupLocked({home:${JSON.stringify(f.home)},midway:()=>process.kill(process.pid,'SIGKILL')});`;
    const child=spawnSync(process.execPath,['--input-type=module','--eval',script],{encoding:'utf8',timeout:15000});
    expect(child.signal,child.stderr).toBe('SIGKILL');
    const directory=join(f.home,'backups');
    const owned=fs.readdirSync(directory).filter(name=>name.includes('.part-'));
    expect(owned.some(name=>name.endsWith('-journal'))).toBe(true);
    const base=owned.find(name=>!/-journal$|-wal$|-shm$/.test(name))!;expect(base).toBeTruthy();
    // SQLite may use rollback or WAL mode; cleanup must own all companion names.
    fs.writeFileSync(join(directory,base+'-wal'),'fixture WAL');fs.writeFileSync(join(directory,base+'-shm'),'fixture SHM');
    const live='automatic-'+randomUUID()+'.sosia.part-'+process.pid+'-'+randomUUID();
    const kept=[live,live+'-journal',live+'-wal',live+'-shm','owner-notes-journal','previous-good.sosia'];
    for(const name of kept)fs.writeFileSync(join(directory,name),'preserve '+name);
    cleanupBackupLeftovers(f.home);
    expect(fs.readdirSync(directory).filter(name=>name.startsWith(base))).toEqual([]);
    for(const name of kept)expect(fs.readFileSync(join(directory,name),'utf8')).toBe('preserve '+name);
  });
  it('failed verification never publishes the archive and cleans its PID staging file',async()=>{
    const f=fixture(),target=join(f.root,'new.sosia'),note=join(f.home,'note.txt');fs.writeFileSync(note,'before');
    const release=takeLock(f.home,'switch',now);
    try{await expect(makeVerifiedBackupLocked({home:f.home,to:target,now,midway:()=>fs.writeFileSync(note,'after')})).rejects.toThrow(/hash|differ|changed/i);}finally{release();}
    expect(fs.existsSync(target)).toBe(false);expect(fs.readdirSync(f.root).filter(n=>n.includes('.part'))).toEqual([]);
  });
});

describe('second look: a killed backup and linked folders',()=>{
  function killed(home:string,to?:string) {
    const script=`import {makeBackup} from ${JSON.stringify(new URL('../backup.ts',import.meta.url).href)};
      await makeBackup({home:${JSON.stringify(home)}${to?`,to:${JSON.stringify(to)}`:''},midway:()=>process.kill(process.pid,'SIGKILL')});`;
    const child=spawnSync(process.execPath,['--input-type=module','--eval',script],{encoding:'utf8',timeout:15000});
    expect(child.signal,child.stderr).toBe('SIGKILL');
  }
  it('a killed backup to another disk leaves no working copy there, and the next one clears its part',async()=>{
    const f=fixture(),disk=join(f.root,'disk');fs.mkdirSync(disk);fs.writeFileSync(join(disk,'mine.sosia.part-1-note'),'keep');
    killed(f.home,join(disk,'mine.sosia'));
    expect(fs.readdirSync(disk,{withFileTypes:true}).filter(e=>e.isDirectory())).toEqual([]);
    expect(fs.readdirSync(disk).length).toBeGreaterThan(1);
    await makeBackup({home:f.home,to:join(disk,'mine.sosia'),now});
    expect(fs.readdirSync(disk).sort()).toEqual(['mine.sosia','mine.sosia.part-1-note']);
    expect(fs.readdirSync(f.home).filter(n=>n.startsWith('.backup-check'))).toEqual([]);
  });
  it('a killed backup in the twin folder is cleared by the next one',async()=>{
    const f=fixture();killed(f.home);
    const made=await makeBackup({home:f.home,now});
    expect(fs.readdirSync(join(f.home,'backups')).map(n=>join(f.home,'backups',n))).toEqual([made.file]);
    expect(fs.readdirSync(f.home).filter(n=>n.startsWith('.backup-check'))).toEqual([]);
  });
  it.skipIf(process.platform==='win32').each(['missing leaf','below a link','dangling'])('refuses a linked folder higher up (%s) and writes nothing through it',async kind=>{
    const f=fixture(),other=join(f.root,'other'),link=join(f.root,'link');
    if(kind!=='dangling')fs.mkdirSync(other);
    if(kind==='below a link')fs.mkdirSync(join(other,'inner'));
    fs.symlinkSync(other,link);
    const release=takeLock(f.home,'switch',now);
    const to=kind==='dangling'?join(link,'new.sosia'):join(link,'inner','new.sosia');
    try{await expect(makeVerifiedBackupLocked({home:f.home,to,now})).rejects.toThrow(/link/i);}finally{release();}
    if(kind==='dangling')expect(fs.existsSync(other)).toBe(false);
    else expect(fs.readdirSync(other,{recursive:true})).toEqual(kind==='below a link'?['inner']:[]);
  });
  it.skipIf(process.platform==='win32')('a twin that itself lies below a linked folder can still be backed up',async()=>{
    const f=fixture(),link=join(f.root,'way');fs.symlinkSync(f.root,link);const home=join(link,'twin');
    const release=takeLock(home,'switch',now);
    try{const made=await makeVerifiedBackupLocked({home,now});expect(fs.existsSync(made.file)).toBe(true);
      await expect(makeVerifiedBackupLocked({home,to:join(f.home,'stray.sosia'),now})).rejects.toThrow(/backups or outside/);
    }finally{release();}
  });
  it.skipIf(process.platform==='win32')('a plain backup into a linked folder the owner chose stays in the folder it began in',async()=>{
    const f=fixture(),first=join(f.root,'first'),second=join(f.root,'second'),link=join(f.root,'chosen');
    fs.mkdirSync(first);fs.mkdirSync(second);fs.symlinkSync(first,link);
    await makeBackup({home:f.home,to:join(link,'copy.sosia'),now,midway:()=>{fs.unlinkSync(link);fs.symlinkSync(second,link);}});
    expect(fs.readdirSync(first)).toEqual(['copy.sosia']);expect(fs.readdirSync(second)).toEqual([]);
  });
  it('a folder swapped during the backup is refused and nothing in the new one is touched',async()=>{
    const f=fixture(),disk=join(f.root,'disk');fs.mkdirSync(disk);let mine='';
    await expect(makeBackup({home:f.home,to:join(disk,'copy.sosia'),now,midway:()=>{
      const part=fs.readdirSync(disk).find(n=>/\.part-[0-9]+-[0-9a-f-]{36}$/.test(n))!;
      fs.renameSync(disk,join(f.root,'moved'));fs.mkdirSync(disk);mine=join(disk,part);fs.writeFileSync(mine,'somebody else');
    }})).rejects.toThrow();
    expect(fs.readFileSync(mine,'utf8')).toBe('somebody else');
  });
  it('a writer in the way of a backup whose caller holds the lock gives a plain BusyError',async()=>{
    const f=fixture(),release=takeLock(f.home,'backup',now),db=new DatabaseSync(join(f.home,'twin.db'));db.exec('BEGIN EXCLUSIVE');
    try{await expect(makeBackup({home:f.home,now,alreadyLocked:true})).rejects.toBeInstanceOf(BusyError);}finally{db.exec('ROLLBACK');db.close();release();}
  },BUSY_WAIT_MS*4+15000);
});

describe('second review exclusive writers',()=>{
  it('switch cleanup under an exclusive writer waits and gives plain BusyError',async()=>{
    const f=fixture();let writer:DatabaseSync|undefined;let caught:unknown;let started=0;
    try{await switchNow({...f,solid:true,now,stop:stage=>{if(stage==='checked'){writer=new DatabaseSync(join(f.home,'twin.db'));writer.exec('BEGIN EXCLUSIVE');started=performance.now();throw new Error('fixture interrupted switch');}}});}
    catch(error){caught=error;}finally{writer?.exec('ROLLBACK');writer?.close();}
    expect(started).toBeGreaterThan(0);expect(caught).toBeInstanceOf(BusyError);expect(performance.now()-started).toBeGreaterThanOrEqual(BUSY_WAIT_MS-100);expect(mode(f.home)).toBe('mirror');
  },20000);
  it.each(['switch twin','switch choices','hourly twin','import twin','backup twin','backup choices'])('%s waits then gives plain BusyError',async route=>{
    const f=fixture();openChoices(f.home).close();const file=join(f.home,route.endsWith('choices')?'choices.db':'twin.db');
    const before=fs.readFileSync(join(f.home,'twin.db'));const writer=new DatabaseSync(file);writer.exec('BEGIN EXCLUSIVE');
    const release=route.startsWith('backup')?takeLock(f.home,'switch',now):()=>{};
    const started=performance.now();let caught:unknown;
    try {
      if(route.startsWith('switch'))await switchNow({...f,solid:true,now});
      else if(route.startsWith('backup'))await makeVerifiedBackupLocked({home:f.home,to:join(f.root,'busy.sosia'),now});
      else if(route.startsWith('hourly'))await importGigradarHourly({home:f.home,source:f.source,ownerNames:['Robin Vale'],now:now.toISOString()});
      else importGigradar({home:f.home,source:f.source,ownerNames:['Robin Vale'],now:now.toISOString()});
    }catch(error){caught=error;}finally{writer.exec('ROLLBACK');writer.close();release();}
    expect(caught).toBeInstanceOf(BusyError);expect(performance.now()-started).toBeGreaterThanOrEqual(BUSY_WAIT_MS-100);
    expect(fs.readFileSync(join(f.home,'twin.db'))).toEqual(before);
  },25000);
});

describe('second review rollback recovery',()=>{
  it('removes stale rollback journals instead of replaying them onto the restored mirror',async()=>{
    const f=fixture();await switchNow({...f,solid:true,now});
    const back=join(f.home,'twin.db.new');fs.copyFileSync(join(f.home,'twin.db'),back);
    const prepared=new DatabaseSync(back);prepared.exec("CREATE TABLE stale_padding (id INTEGER PRIMARY KEY, data BLOB); INSERT INTO stale_padding(data) VALUES(zeroblob(300000));");prepared.close();
    const script=`import {DatabaseSync} from 'node:sqlite';const db=new DatabaseSync(${JSON.stringify(back)});db.exec("PRAGMA cache_size=1; BEGIN IMMEDIATE; UPDATE stale_padding SET data=zeroblob(500000)");process.kill(process.pid,'SIGKILL');`;
    const child=spawnSync(process.execPath,['--input-type=module','--eval',script],{encoding:'utf8',timeout:15000});
    expect(child.signal,child.stderr).toBe('SIGKILL');expect(fs.statSync(back+'-journal').size).toBeGreaterThan(512);
    expect(switchBack({home:f.home,yes:true,now}).done).toBe(true);
    expect(integrity(join(f.home,'twin.db'))).toBe('ok');expect(fs.existsSync(back+'-journal')).toBe(false);
  });
  it('same-time retry after SIGKILL immediately after preserving owner copy succeeds',async()=>{
    const f=fixture();await switchNow({...f,solid:true,now});
    const script=`import fs from 'node:fs';import {switchBack} from ${JSON.stringify(new URL('../switch.ts',import.meta.url).href)};
      const original=fs.copyFileSync;fs.copyFileSync=(...args)=>{original(...args);if(String(args[1]).includes('.after-switch-'))process.kill(process.pid,'SIGKILL')};
      switchBack({home:${JSON.stringify(f.home)},yes:true,now:new Date(${JSON.stringify(now.toISOString())})});`;
    const child=spawnSync(process.execPath,['--input-type=module','--eval',script],{encoding:'utf8',timeout:15000});
    expect(child.signal,child.stderr).toBe('SIGKILL');
    expect(()=>switchBack({home:f.home,yes:true,now})).not.toThrow();expect(mode(f.home)).toBe('mirror');expect(integrity(join(f.home,'twin.db'))).toBe('ok');
  });
  it('removes only plain files of its own shape: a note, a link and a folder stay',async()=>{
    const f=fixture();await switchNow({home:f.home,source:f.source,solid:true,gigradar:f.gigradar,now});
    const dead='4194303-0123456789abcdef', outside=join(f.root,'outside.txt');fs.writeFileSync(outside,'owner');
    const note=join(f.home,`twin.db.after-switch-owner-note.part-${dead}`), folder=join(f.home,`twin.db.back-${dead}`), link=join(f.home,`twin.db.after-switch-2026-12-30T12-00-00Z-0123456789abcdef.part-${dead}`);
    const own=link.replace('T12','T11');
    fs.writeFileSync(note,'owner');fs.mkdirSync(folder);fs.symlinkSync(outside,link);fs.writeFileSync(own,'half');
    expect(switchBack({home:f.home,yes:true,now}).done).toBe(true);
    expect(fs.readFileSync(note,'utf8')).toBe('owner');expect(fs.lstatSync(folder).isDirectory()).toBe(true);
    expect(fs.lstatSync(link).isSymbolicLink()).toBe(true);expect(fs.readFileSync(outside,'utf8')).toBe('owner');expect(fs.existsSync(own)).toBe(false);
  },30000);
  it.each(['kept-created','kept','restored','meta:1','meta:2','meta:3','committed','checked','renamed','published'])('SIGKILL at rollback %s keeps a whole twin and permits same-time retry',async stage=>{
    const f=fixture();await switchNow({...f,solid:true,now});
    const db=new DatabaseSync(join(f.home,'twin.db'));upsertCareerNode({kind:'skill',name:'Post-switch glazing'},{db});db.close();
    const good=join(f.home,'twin.db.after-switch-previous-good');fs.copyFileSync(join(f.home,'twin.db'),good);const goodBytes=fs.readFileSync(good);
    const script=`import {switchBack} from ${JSON.stringify(new URL('../switch.ts',import.meta.url).href)};
      switchBack({home:${JSON.stringify(f.home)},yes:true,now:new Date(${JSON.stringify(now.toISOString())}),stop:at=>{if(at===${JSON.stringify(stage)})process.kill(process.pid,'SIGKILL')}});`;
    const child=spawnSync(process.execPath,['--input-type=module','--eval',script],{encoding:'utf8',timeout:15000});
    expect(child.signal,child.stderr).toBe('SIGKILL');expect(integrity(join(f.home,'twin.db'))).toBe('ok');
    expect(switchBack({home:f.home,yes:true,now}).done).toBe(true);
    expect(mode(f.home)).toBe('mirror');expect(integrity(join(f.home,'twin.db'))).toBe('ok');expect(fs.readFileSync(good)).toEqual(goodBytes);
    expect(names(f.home).filter(n=>/\.back-|\.part|twin\.db\.new(?:-|$)/.test(n))).toEqual([]);
    const kept=names(f.home).filter(n=>n.startsWith('twin.db.after-switch-')&&n!=='twin.db.after-switch-previous-good');
    expect(kept.length).toBeGreaterThan(0);for(const name of kept){expect(integrity(join(f.home,name))).toBe('ok');const copy=new DatabaseSync(join(f.home,name));try{expect(copy.prepare("SELECT name FROM career_nodes WHERE name='Post-switch glazing'").get()).toBeTruthy();}finally{copy.close();}}
  });
});

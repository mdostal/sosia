import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, afterEach, it, expect } from 'vitest';
import { makeDemo } from '../demo.ts';
import { openChoices } from '../choices.ts';
import { askForOthers, chooseSeen } from '../for-others.ts';
import { openTwin, twinDbPath } from '../home.ts';
import { accept, listSuggestions, refuse, suggest, type Change } from '../record.ts';
import { listWaiting } from '../owner.ts';
import { readAnswer } from '../material/suggest.ts';
import { addLinkedIn } from '../material/linkedin.ts';
import { makeZip } from './material/make.ts';
let home: string;
beforeEach(() => { home = fs.mkdtempSync(path.join(os.tmpdir(), 'sosia-compat-')); makeDemo({home, mode:'own'}); });
afterEach(() => fs.rmSync(home, {recursive:true,force:true}));
const rows = () => { const db=openTwin(home); try{return listSuggestions(db);} finally{db.close();} };
const cert = (more = {}): Change => ({do:'fact',kind:'certification',name:'Kiln Safety Certificate',...more});
const add = (source:string, change:Change) => suggest(home,{source,change,passage:source});
it('opens a format 5 twin with written dates in waiting, yes and no; accepts without rewriting stored words', () => {
 const db=new DatabaseSync(twinDbPath(home));
 for(const [i,state] of ['waiting','yes','no'].entries()) db.prepare('INSERT INTO suggestions (from_source,what,passage,fingerprint,state,made_at) VALUES (?,?,?,?,?,?)').run(`legacy:${i}`,JSON.stringify({do:'fact',kind:'role',name:`Kiln Tech ${i}`,from:['Mar 2019','Present','last spring'][i],to:'Present'}),'original words',`legacy-${i}`,state,'2020-01-01');
 db.exec('ALTER TABLE suggestions DROP COLUMN sources; PRAGMA user_version=5');db.close();
 expect(rows()).toHaveLength(3);
 const opened=openTwin(home); try{expect(listWaiting(opened).items.length).toBeGreaterThan(0);}finally{opened.close();}
 expect(add('new',cert())).toBe('added');
 accept(home,[rows().find(x=>x.source==='legacy:0')!.id]);
 expect(rows().find(x=>x.source==='legacy:0')!.change).toMatchObject({from:'Mar 2019',to:'Present'});
 const checked=openTwin(home); try{expect(checked.prepare("SELECT valid_from,valid_to FROM career_nodes WHERE name='Kiln Tech 0'").get()).toEqual({valid_from:'2019-03',valid_to:null});}finally{checked.close();}
});
it.each(['role','project','education','certification'] as const)('reads document written dates for %s while new program input is strict',kind=>{
 expect(readAnswer(JSON.stringify({suggestions:[{do:'fact',kind,name:'Example',from:'Mar 2019',to:'last spring',passage:'Example earned Mar 2019.'}]}))?.items[0]?.change).toMatchObject({from:'2019-03'});
 expect(readAnswer(JSON.stringify({suggestions:[{do:'fact',kind,name:'Example',to:'Present',passage:'Example.'}]}))?.items[0]?.change).not.toHaveProperty('to');
 expect(()=>add('strict',{do:'fact',kind,name:'Bad',from:'Mar 2019'})).toThrow();
});
it.each([{issuer:'Guild'},{credentialId:'ID-123'},{from:'2019'},{to:'2022'}])('asks about detail a refusal did not contain: %j',more=>{
 add('sparse',cert());refuse(home,[rows()[0]!.id]);
 expect(add('sparse-again',cert())).toBe('seen');
 expect(add('detailed',cert(more))).toBe('added');
});
it('a refusal covers equal or coarser detail',()=>{
 add('detailed',cert({issuer:'Guild',credentialId:'ID-123',from:'2019-03'}));refuse(home,[rows()[0]!.id]);
 expect(add('less',cert({issuer:'Guild',from:'2019'}))).toBe('seen');
});
it.each([['sparse','a','b'],['a','b','sparse']])('keeps ambiguous sparse sources separate in order %j',(...order)=>{
 for(const source of order) add(source,cert(source==='sparse'?{}:{issuer:source}));
 expect(rows().filter(x=>x.state==='waiting')).toHaveLength(3);
 expect(rows().map(x=>x.change).filter(x=>x.do==='fact'&&!x.issuer)).toHaveLength(1);
});
it('folds underscores and checks all source passages when LinkedIn is imported again',()=>{
 add('resume',{...cert(),name:'Kiln_Safety_Certificate'});
 const bytes=makeZip({'Certifications.csv':'Name,Authority,License Number,Started On,Finished On\nKiln Safety Certification,Guild,ID-123,2019,2022'});
 addLinkedIn(home,{name:'first.zip',bytes});expect(rows()).toHaveLength(1);
 accept(home,[rows()[0]!.id]);
 expect(addLinkedIn(home,{name:'again.zip',bytes})).toMatchObject({suggested:0,seen:1});
 expect(rows()).toHaveLength(1);
});

it.each(['Mar 2019', 'Present', 'last spring'])('accepts any legacy written date %s without guessing', date => {
 const db = new DatabaseSync(twinDbPath(home));
 for (const kind of ['role', 'project', 'education', 'certification']) db.prepare('INSERT INTO suggestions (from_source,what,passage,fingerprint,made_at) VALUES (?,?,?,?,?)').run(`legacy:${kind}`, JSON.stringify({do:'fact',kind,name:`Legacy ${kind}`,from:date,to:'Present'}), 'original', `old-${kind}`, '2020-01-01');
 db.exec('ALTER TABLE suggestions DROP COLUMN sources; PRAGMA user_version=5'); db.close();
 const ids = rows().map(row => row.id);
 accept(home, ids);
 expect(rows().every(row => row.change.do === 'fact' && row.change.from === date && row.change.to === 'Present')).toBe(true);
 const check = openTwin(home);
 try { expect(check.prepare("SELECT valid_from,valid_to FROM career_nodes WHERE name LIKE 'Legacy %'").all()).toEqual(Array(4).fill({valid_from:date === 'Mar 2019' ? '2019-03' : null,valid_to:null})); } finally { check.close(); }
});
it('regrouping retains every source and the same identities in both orders', () => {
 for (const source of ['sparse', 'a', 'b']) add(source, cert(source === 'sparse' ? {} : {issuer:source}));
 const first = rows().map(row => ({change:row.change, sources:(row.sources ?? [{source:row.source}]).map(s=>s.source).sort()})).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
 const db = new DatabaseSync(twinDbPath(home)); db.exec('DELETE FROM suggestions'); db.close();
 for (const source of ['a', 'b', 'sparse']) add(source, cert(source === 'sparse' ? {} : {issuer:source}));
 const second = rows().map(row => ({change:row.change, sources:(row.sources ?? [{source:row.source}]).map(s=>s.source).sort()})).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));
 expect(second).toEqual(first);
});
it('reimports a source under its original name in a newer LinkedIn document', () => {
 add('resume',cert({issuer:'Guild',credentialId:'ID-123',from:'2019-03-12',to:'2022-03-12'}));
 const csv='Name,Authority,License Number,Started On,Finished On\nKiln Safety Certification,Guild,ID-123,2019,2022';
 addLinkedIn(home,{name:'first.zip',bytes:makeZip({'Certifications.csv':csv})});
 accept(home,[rows()[0]!.id]);
 const result=addLinkedIn(home,{name:'newer.zip',bytes:makeZip({'Certifications.csv':csv,'Skills.csv':'Name\nNew skill'})});
 expect(result).toMatchObject({suggested:1,seen:1});
 expect(rows().filter(row=>row.state==='waiting').map(row=>row.change.kind)).toEqual(['skill']);
});

it.each(['role', 'project', 'education', 'certification'] as const)('accept validates edits against the stored %s dates', kind => {
 const db = new DatabaseSync(twinDbPath(home));
 const change = {do:'fact' as const,kind,name:`Edited ${kind}`,from:'Mar 2019',to:'Present'};
 const id = Number(db.prepare('INSERT INTO suggestions (from_source,what,passage,fingerprint,made_at) VALUES (?,?,?,?,?)').run('legacy:edit',JSON.stringify(change),'original words',`edit-${kind}`,'2020-01-01').lastInsertRowid);
 db.close();
 expect(() => accept(home,[id],{change:{...change,from:'last spring'}})).toThrow();
 expect(rows().find(row=>row.id===id)?.state).toBe('waiting');
 expect(() => accept(home,[id],{change:{...change,summary:'Clarified by owner'}})).not.toThrow();
 expect(rows().find(row=>row.id===id)?.state).toBe('yes');
});
it('the same source is not added twice to a waiting certificate with a written date', () => {
 add('old', cert({ from: '2019-03' }));
 const db = new DatabaseSync(twinDbPath(home));
 for (const field of ['what', 'sources']) db.exec(`UPDATE suggestions SET ${field} = replace(${field}, '2019-03', 'Mar 2019') WHERE from_source = 'old'`);
 db.close();
 expect(add('old', cert({ from: '2019-03' }))).toBe('seen');
 const after = openTwin(home); try { expect(JSON.parse((after.prepare("SELECT sources FROM suggestions WHERE from_source = 'old'").get() as { sources: string }).sources)).toHaveLength(1); } finally { after.close(); }
});
it('a certificate with only a name is shown to others without a dangling separator', () => {
 add('sparse', cert()); accept(home, [rows()[0]!.id]);
 const db = openTwin(home); const choices = openChoices(home);
 try {
  const { id } = db.prepare("SELECT id FROM career_nodes WHERE name = 'Kiln Safety Certificate'").get() as { id: number };
  const link = `sosia:fact/${id}`;
  chooseSeen(db, choices, link, 'public');
  for (const ask of [{ tool: 'open', link }, { tool: 'find', query: 'Kiln Safety Certificate' }] as const) {
   const { passages } = askForOthers(db, choices, ask);
   const mine = passages.find((p) => p.link === link);
   expect(mine?.text).toContain('Kiln Safety Certificate');
   expect(mine!.text).not.toMatch(/; $/);
  }
 } finally { choices.close(); db.close(); }
});

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, afterEach, expect, it } from 'vitest';
import { makeDemo } from '../demo.ts';
import { openTwin, twinDbPath, TWIN_FORMAT } from '../home.ts';
import { upsertCareerNode, listCareerNodes } from '../graph/index.ts';
import { accept, suggest, listSuggestions, takeBack, changeKey, type Change } from '../record.ts';
import { certificateKey, sameCertificate } from '../certificates.ts';
import { open } from '../twin.ts';
import { readAnswer } from '../material/suggest.ts';
let home: string;
beforeEach(() => { home = fs.mkdtempSync(path.join(os.tmpdir(), 'cert-identity-')); makeDemo({home, mode:'own'}); });
afterEach(() => fs.rmSync(home, {recursive:true,force:true}));
function read<T>(f:(db:DatabaseSync)=>T):T { const db=openTwin(home); try{return f(db);}finally{db.close();} }
const base = {do:'fact',kind:'certification',name:'Kiln Safety Certificate'} as const;
function add(source:string, more:Record<string,unknown>={}) { return suggest(home,{source:`https://example.invalid/${source}`,passage:`Evidence ${source}`,change:{...base,...more} as Change}); }
const waiting = () => read(db=>listSuggestions(db,'waiting'));
it('collects compatible missing fields, wording and precise dates with every source, including undo', () => {
  add('one',{issuer:'Ember Guild',from:'2019',to:'2022'});
  add('two',{name:'KILN-SAFETY Certified',credentialId:'EG-12',from:'2019-03',to:'2022-03'});
  expect(waiting()).toHaveLength(1);
  expect(waiting()[0]!.change).toMatchObject({issuer:'Ember Guild',credentialId:'EG-12',from:'2019-03',to:'2022-03'});
  const id=waiting()[0]!.id;
  accept(home,[id]);
  expect(read(db=>db.prepare("SELECT source FROM career_evidence WHERE source LIKE 'https://example.invalid/%'").all())).toHaveLength(2);
  takeBack(home,id);
  expect(read(db=>listCareerNodes({kind:'certification'},{db}))).toHaveLength(0);
});
it('keeps ambiguous, conflicting issuer, number, dates, level, version and exam separate',()=>{
  for(const [i,more] of [{issuer:'A'},{issuer:'B'},{}, {issuer:'A',credentialId:'id1'}, {issuer:'A',credentialId:'id2'}, {name:'Kiln Safety Associate Certificate'},{name:'Kiln Safety Professional Certificate'},{name:'Kiln Safety Certificate v2'},{name:'Kiln Safety Certificate exam 42'}].entries()) add(String(i),more);
  expect(waiting().length).toBeGreaterThanOrEqual(7);
});
it('preserves an existing certificate on yes and undo restores original',()=>{
  const db=new DatabaseSync(twinDbPath(home));
  const node=upsertCareerNode({kind:'certification',name:base.name,attributes:{issuer:'Ember Guild',start:'Mar 2019',end:'Mar 2022'}},{db});
  const original=db.prepare('SELECT * FROM career_nodes WHERE id=?').get(node.id); db.close();
  expect(read(db=>listCareerNodes({kind:'certification'},{db}))[0]).toMatchObject({validFrom:'2019-03',validTo:'2022-03',datesRead:true});
  add('new',{issuer:'Ember Guild',credentialId:'EG12',from:'2019'});
  expect(read(db=>db.prepare('SELECT * FROM career_nodes WHERE id=?').get(node.id))).toEqual(original);
  const id=waiting()[0]!.id; accept(home,[id]);
  expect(read(db=>listCareerNodes({kind:'certification'},{db}))).toHaveLength(1);
  expect(read(db=>listCareerNodes({kind:'certification'},{db}))[0]).toMatchObject({validFrom:'2019-03',attributes:{issuer:'Ember Guild',start:'Mar 2019',end:'Mar 2022'}});
  takeBack(home,id);
  expect(read(db=>db.prepare('SELECT * FROM career_nodes WHERE id=?').get(node.id))).toEqual(original);
});
it('a new source for an accepted certificate waits for another yes',()=>{
  add('one'); accept(home,[waiting()[0]!.id]); add('two',{issuer:'Ember Guild'});
  expect(waiting()).toHaveLength(1); accept(home,[waiting()[0]!.id]);
  expect(read(db=>listCareerNodes({kind:'certification'},{db}))).toHaveLength(1);
});
it.each(['today','2024-02-30','not a date'])('refuses invalid date %s before waiting',from=>{
  expect(()=>add('invalid',{from})).toThrow(/date/i); expect(waiting()).toHaveLength(0);
});
it.each([
 ['Kiln Safety Certificate, issued by Ember Guild in Mar 2019 (valid until Mar 2022).','2019-03','2022-03'],
 ['Kiln Safety Certificate — Ember Guild, 2019–2022','2019','2022'],
])('reads explicit prose dates in %s',(passage,from,to)=>{
 const result=readAnswer(JSON.stringify({suggestions:[{...base,from,to,passage}]}));
 expect(result?.items[0]?.change).toMatchObject({from,to});
});
it('ignores withdrawn certificates for name-only corrections',()=>{
 const db=new DatabaseSync(twinDbPath(home));
 const old=upsertCareerNode({kind:'certification',name:base.name,identityKey:'old'},{db});
 const current=upsertCareerNode({kind:'certification',name:base.name,identityKey:'current'},{db});
 db.prepare("UPDATE career_nodes SET invalidated_at='2026-01-01' WHERE id=?").run(old.id);
 expect(changeKey({do:'evidence',kind:'certification',name:base.name,stance:'denies'},db)).toBe(current.key);db.close();
});
it('upgrades format 5 without losing pending certificate sources',()=>{
 const db=new DatabaseSync(twinDbPath(home)); db.exec("ALTER TABLE suggestions DROP COLUMN sources; PRAGMA user_version=5");db.close();
 add('one'); add('two',{issuer:'Ember Guild'});
 expect(waiting()[0]?.sources).toHaveLength(2);
 expect(read(db=>db.prepare('PRAGMA user_version').get())).toEqual({user_version:TWIN_FORMAT});
});
it('forgetting a secondary document takes what it said out of the pending question, and the first one asks on',async()=>{
 const {addText,suggestFromLines}=await import('../record.ts');
 const {forget}=await import('../forget.ts');
 const first=addText(home,{name:'one',text:'certificate primary'});
 const second=addText(home,{name:'two',text:'certificate secondary'});
 suggestFromLines(home,{document:first.id,from:1,change:base});
 suggestFromLines(home,{document:second.id,from:1,change:{...base,credentialId:'private'}});
 expect(waiting()).toHaveLength(1);
 expect(waiting()[0]!.change).toMatchObject({credentialId:'private'});
 forget(home,`sosia:document/${second.id}`);
 expect(waiting()).toMatchObject([{source:`sosia:document/${first.id}#line=1`}]);
 expect(read(db=>JSON.stringify(db.prepare('SELECT * FROM suggestions').all()))).not.toContain('private');
 forget(home,`sosia:document/${first.id}`);
 expect(waiting()).toEqual([]);
});
it('withdrawing a secondary source removes the whole pending question',async()=>{
 const {withdraw}=await import('../record.ts');add('one');add('two',{issuer:'Ember Guild'});
 const db=new DatabaseSync(twinDbPath(home));expect(withdraw(db,'https://example.invalid/two').withdrawn).toBe(1);db.close();
 expect(waiting()).toHaveLength(0);
});
it('keeps combined contradictory date ranges separate and both remain acceptable',()=>{
 add('late',{from:'2019-12'});add('early',{to:'2019-03'});
 expect(waiting()).toHaveLength(2);
 expect(()=>accept(home,waiting().map(item=>item.id))).not.toThrow();
 expect(read(db=>listCareerNodes({kind:'certification'},{db}))).toHaveLength(2);
});
it('an ambiguous active match never reuses a name-only existing identity key',()=>{
 add('sparse');accept(home,[waiting()[0]!.id]);
 const db=new DatabaseSync(twinDbPath(home));upsertCareerNode({kind:'certification',name:base.name,identityKey:'other',attributes:{issuer:'B'}},{db});db.close();
 add('third');const [asked]=waiting();
 // It could be either of two, so it waits until the owner says which one it is, or that it is another one.
 expect(()=>accept(home,[asked!.id])).toThrow('could be more than one fact');
 expect(waiting().map(row=>row.id)).toEqual([asked!.id]);
 expect(read(db=>listCareerNodes({kind:'certification'},{db}))).toHaveLength(2);
 accept(home,[asked!.id],{target:'new'});
 expect(read(db=>listCareerNodes({kind:'certification'},{db}))).toHaveLength(3);
});

it('uses opaque deterministic certificate keys without copying the credential', () => {
 const identity={name:base.name,issuer:'Ember Guild',credentialId:'field-credential-9981',from:'2019'};
 const key=certificateKey(identity);
 expect(key).toMatch(/^certificate:[a-f0-9]{64}$/);
 expect(key).not.toContain(identity.credentialId);
 expect(certificateKey({...identity,name:'KILN SAFETY Certified',credentialId:'FIELD-CREDENTIAL-9981'})).toBe(key);
 expect(certificateKey({...identity,credentialId:'different'})).not.toBe(key);
});
it('matches legacy credential-bearing keys by attributes and omits the key at the program door', () => {
 const credentialId='legacy-credential-9981';
 const db=new DatabaseSync(twinDbPath(home));
 const node=upsertCareerNode({kind:'certification',name:base.name,identityKey:`certificate:["kiln safety certification","ember guild","${credentialId}","2019",""]`,attributes:{issuer:'Ember Guild',credentialId},validFrom:'2019'},{db});
 db.close();
 expect(JSON.stringify(read(db=>open(db,`sosia:fact/${node.id}`)))).not.toContain(credentialId);
 add('legacy-match',{issuer:'Ember Guild',credentialId,from:'2019'});
 accept(home,[waiting()[0]!.id]);
 const nodes=read(db=>listCareerNodes({kind:'certification'},{db}));
 expect(nodes).toHaveLength(1);
 expect(nodes[0]?.id).toBe(node.id);
 expect(nodes[0]?.key).toBe(node.key);
});

it('keeps versions apart in suggest() and joins versions only through sameCertificate(..., { versions: true }) when no number or date differs', () => {
 add('v4', { name: 'Harbour safety 4', issuer: 'Tidewell Institute' });
 add('v5', { name: 'Harbour safety 5', issuer: 'Tidewell Institute' });
 expect(waiting()).toHaveLength(2);
 expect(sameCertificate({ name: 'Harbour safety 4', issuer: 'Tidewell Institute' }, { name: 'Harbour safety 5', issuer: 'Tidewell Institute' })).toBe(false);
 expect(sameCertificate({ name: 'Harbour safety 4', issuer: 'Tidewell Institute' }, { name: 'Harbour safety 5', issuer: 'Tidewell Institute' }, { versions: true })).toBe(true);
 expect(sameCertificate({ name: 'Harbour safety 4', issuer: 'Tidewell Institute', credentialId: 'TI-204' }, { name: 'Harbour safety 5', issuer: 'Tidewell Institute', credentialId: 'TI-377' }, { versions: true })).toBe(false);
 expect(sameCertificate({ name: 'Harbour safety 4', issuer: 'Tidewell Institute', from: '2014' }, { name: 'Harbour safety 5', issuer: 'Tidewell Institute', from: '2019' }, { versions: true })).toBe(false);
 expect(sameCertificate({ name: 'Rigging Level 2', issuer: 'Tidewell Institute' }, { name: 'Rigging Level 3', issuer: 'Tidewell Institute' }, { versions: true })).toBe(false);
 expect(sameCertificate({ name: 'Safety course 2014', issuer: 'Tidewell Institute' }, { name: 'Safety course 2019', issuer: 'Tidewell Institute' }, { versions: true })).toBe(false);
 expect(sameCertificate({ name: 'Rigging II', issuer: 'Tidewell Institute' }, { name: 'Rigging III', issuer: 'Tidewell Institute' }, { versions: true })).toBe(false);
 expect(sameCertificate({ name: 'AZ-104', issuer: 'Tidewell Institute' }, { name: 'AZ-204', issuer: 'Tidewell Institute' }, { versions: true })).toBe(false);
});

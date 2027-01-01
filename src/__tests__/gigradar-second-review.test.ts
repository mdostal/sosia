import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { makeDemo } from '../demo.ts';
import { openTwin } from '../home.ts';
import { accept, addOwnFact, listSuggestions, refuse, sayNoToFact, suggest, write, type Change } from '../record.ts';
import { upsertCareerNode, linkCareerNodes, addCareerEvidence } from '../graph/index.ts';
import { careerCards } from '../career-cards.ts';
import { listWaiting, openSource } from '../owner.ts';
import { nextTalk } from '../review.ts';
import { forget } from '../forget.ts';
import { readGigradarFeed, type FeedItem } from '../material/gigradar-profile.ts';
import { writeForSosia } from './fixtures/gigradar-writer.ts';
let root: string, home: string, seq: number;
beforeEach(() => { root=fs.mkdtempSync(path.join(os.tmpdir(),'feed-second-')); home=path.join(root,'twin'); makeDemo({ home, mode:'own' }); seq=0; });
afterEach(() => fs.rmSync(root,{recursive:true,force:true}));
const read = <T,>(fn: (db: ReturnType<typeof openTwin>)=>T): T => { const db=openTwin(home); try{return fn(db);}finally{db.close();} };
const waiting = () => read(db=>listSuggestions(db,'waiting'));
const offer = (change: Change, source='made-up:'+ ++seq, now?:string) => suggest(home,{source,change,passage:'A fictional note.'},{now});
const fact = (name:string): Change => ({do:'fact',kind:'skill',name});
async function feed(item: Omit<FeedItem,'in'|'passage'>, file='notes.txt', passage='Fictional kiln work.'): Promise<void> {
  const dir=path.join(root,'export-'+ ++seq); writeForSosia(dir,{files:[{name:file,text:passage,kind:'original'}],roles:[],items:[{...item,in:[file],passage}]}); await readGigradarFeed(home,dir);
}
it('A: matches existing roles and unscoped projects without changing names; preserves titles containing at', async()=>{
  const role=write(home,db=>upsertCareerNode({kind:'role',name:'Potter at Northwind',validFrom:'2019',validTo:'2022',confirmationState:'owner_confirmed'},{db}));
  await feed({kind:'role',name:'Potter at Northwind',employer:'Northwind',from:'2019',to:'2022'});
  expect(read(db=>careerCards(db).cards.find(c=>c.employer==='Northwind')?.lines.find(l=>l.kind==='role')?.fact)).toMatchObject({id:role.id,confirmed:true,name:role.name});
  expect(read(db=>listWaiting(db).items.filter(x=>x.kind==='role'))).toEqual([]);
  expect(accept(home,[waiting()[0]!.id])[0]!.link).toBe(`sosia:fact/${role.id}`);
  const project=write(home,db=>upsertCareerNode({kind:'project',name:'Kiln',confirmationState:'owner_confirmed'},{db}));
  await feed({kind:'project',name:'Kiln',employer:'Northwind'});
  expect(accept(home,[waiting()[0]!.id])[0]!.link).toBe(`sosia:fact/${project.id}`);
  await feed({kind:'role',name:'Lead at Large at Northwind',employer:'Northwind',from:'2023'});
  const done=accept(home,[waiting()[0]!.id])[0]!;
  expect(read(db=>db.prepare('SELECT name FROM career_nodes WHERE id=?').get(Number(done.link.split('/')[1])))?.name).toBe('Lead at Large at Northwind');
});
it('A: identity scopes equal titles by employer and role start, including roles without employer', async()=>{
  for(const employer of ['Northwind','Southwind']) await feed({kind:'project',name:'Migration',employer});
  expect(read(db=>nextTalk(db))!.items.map(x=>x.name)).toEqual(['Migration (Northwind)', 'Migration (Southwind)']);
  accept(home,waiting().map(x=>x.id));
  for (const from of ['2019','2023']) await feed({kind:'role',name:'Potter',from});
  expect(waiting()).toHaveLength(2);
});
it('B: refusal scope follows what was asked; later owner confirmation wins',()=>{
  const no: Change={do:'evidence',kind:'skill',name:'Kiln craft',stance:'denies'};
  offer(no); refuse(home,[waiting()[0]!.id]);
  expect(offer(fact('Kiln craft'))).toBe('added');
  const level: Change={do:'level',kind:'skill',name:'Raku',level:'expert'};
  offer(level); refuse(home,[waiting().find(x=>x.change.name==='Raku')!.id]);
  expect(offer(level)).toBe('seen');
  expect(offer({...level,level:'entry'})).toBe('added');
  expect(offer({do:'test',kind:'skill',name:'Raku',level:'expert',test:'Kiln exam'})).toBe('added');
  offer(fact('Glazing'),'old','2020-01-01T00:00:00Z'); refuse(home,[waiting().find(x=>x.change.name==='Glazing')!.id],{now:'2020-01-02T00:00:00Z'});
  addOwnFact(home,{do:'fact',kind:'skill',name:'Glazing'},{now:'2021-01-01T00:00:00Z'});
  expect(offer({do:'level',kind:'skill',name:'Glazing',level:'entry'})).toBe('added');
});
it('B: withdrawal respects part_of employer; set-aside denial does not block',async()=>{
  write(home,db=>{ const employer=upsertCareerNode({kind:'employer',name:'Northwind Co'},{db}); const project=upsertCareerNode({kind:'project',name:'Migration'},{db}); linkCareerNodes({fromId:project.id,toId:employer.id,relation:'part_of'},{db}); });
  const id=read(db=>db.prepare("SELECT id FROM career_nodes WHERE kind='project' AND name='Migration'").get()!.id) as number; sayNoToFact(home,id);
  await feed({kind:'project',name:'Migration',employer:'Northwind Ltd.'}); expect(waiting()).toHaveLength(0);
  write(home,db=>{const n=upsertCareerNode({kind:'skill',name:'Glazing'},{db}); const e=addCareerEvidence({nodeId:n.id},{sourceKind:'owner',source:'owner',passage:'Not mine',ownerConfirmed:true,stance:'denies'},{db}); db.prepare('INSERT INTO evidence_set_aside (evidence_id,suggestion_id,at) VALUES (?, ?, ?)').run(e.id,1,'2020');});
  expect(offer(fact('Glazing'))).toBe('added');
});
it('C: later accepted-fact sources return once, retain alias/range, and group into one card',async()=>{
  await feed({kind:'employer',name:'Northwind Co',from:'2018',to:'2020'},'a.txt','First fictional work.'); accept(home,[waiting()[0]!.id]);
  await feed({kind:'employer',name:'Northwind GmbH',from:'2021',to:'2023'},'b.txt','Later fictional work.');
  expect(waiting()).toHaveLength(1);
  expect(read(db=>careerCards(db).cards.find(c=>c.employer==='Northwind Co')?.lines.find(l=>l.kind==='employer')?.fact)).toMatchObject({confirmed:true});
  expect(read(db=>listWaiting(db).items.filter(x=>x.kind==='employer'))).toEqual([]);
  await feed({kind:'employer',name:'Northwind GmbH',from:'2021',to:'2023'},'b.txt','Later fictional work.'); expect(waiting()).toHaveLength(1);
  await feed({kind:'employer',name:'Northwind GmbH',from:'2021',to:'2023'},'c.txt','Third fictional work.'); expect(waiting()).toHaveLength(1);
  expect(waiting()[0]!.sources).toHaveLength(2);
  accept(home,[waiting()[0]!.id]);
  await feed({kind:'employer',name:'Northwind GmbH',from:'2021',to:'2023'},'b.txt','Later fictional work.'); expect(waiting()).toHaveLength(0);
});
it.each(['project','certification'] as const)('D: explicit %s edits keep coarse dates and clear expiry before validation',kind=>{
  const n=write(home,db=>upsertCareerNode({kind,name:'Kiln safety',validFrom:'2019-03-01',validTo:'2021-03-01',confirmationState:'owner_confirmed'},{db}));
  offer({do:'fact',kind,name:'Kiln safety',from:'2019',to:'2021'});
  accept(home,[waiting()[0]!.id],{change:{do:'fact',kind,name:'Kiln safety',from:kind==='project'?'2022':'2019'}});
  expect(read(db=>db.prepare('SELECT valid_from,valid_to FROM career_nodes WHERE id=?').get(n.id))).toEqual({valid_from:kind==='project'?'2022':'2019',valid_to:null});
});
it('small: surviving source context remains after one grouped original is forgotten',async()=>{
  await feed({kind:'employer',name:'Northwind Co',from:'2018',to:'2020'},'a.txt','First imaginary work.');
  await feed({kind:'employer',name:'Northwind Ltd',from:'2021',to:'2023'},'b.txt','Later imaginary work.');
  const row=waiting()[0]!, result=accept(home,[row.id])[0]!;
  forget(home,row.source.split('#')[0]!);
  expect(JSON.stringify(read(db=>openSource(db,result.link)))).toContain('Northwind Ltd; 2021 to 2023');
});

it('small: inferred facts are shown as unconfirmed; withdrawn facts are not current values', () => {
  const node=write(home,db=>upsertCareerNode({kind:'project',name:'Unconfirmed kiln',summary:'Inferred words'},{db}));
  offer({do:'fact',kind:'project',name:'Unconfirmed kiln'});
  expect(read(db=>careerCards(db).cards.flatMap(c=>c.lines).find(l=>l.name==='Unconfirmed kiln')?.fact)).toMatchObject({id:node.id,confirmed:false});
  sayNoToFact(home,node.id);
  expect(read(db=>careerCards(db).cards.flatMap(c=>c.lines).find(l=>l.name==='Unconfirmed kiln')?.fact)).toBeNull();
  const skill=write(home,db=>upsertCareerNode({kind:'skill',name:'Unconfirmed glaze',summary:'Inferred words'},{db}));
  offer({do:'fact',kind:'skill',name:'Unconfirmed glaze'});
  expect(read(db=>listWaiting(db).items.find(x=>x.change?.name==='Unconfirmed glaze')?.existing)).toMatchObject({confirmed:false,summary:'Inferred words'});
  sayNoToFact(home,skill.id);
  expect(read(db=>listWaiting(db).items.find(x=>x.change?.name==='Unconfirmed glaze')?.existing)).toBeUndefined();
});
it('D: clearing legacy certificate dates does not fall back to imported written dates', () => {
  const n=write(home,db=>upsertCareerNode({kind:'certification',name:'Kiln safety',attributes:{start:'March 2019',end:'March 2021'}},{db}));
  offer({do:'fact',kind:'certification',name:'Kiln safety',from:'2019',to:'2021'});
  accept(home,[waiting()[0]!.id],{change:{do:'fact',kind:'certification',name:'Kiln safety',from:'2022'}});
  const opened=read(db=>openSource(db,`sosia:fact/${n.id}`));
  expect(opened && 'fact' in opened && opened.fact ? opened.fact.node.validTo : 'missing').toBeNull();
});
it('B: refusing a test leaves a different exam available, and a facet refusal leaves the fact available', () => {
  const exam: Change={do:'test',kind:'skill',name:'Kiln craft',level:'expert',test:'First exam'};
  offer(exam,'exam-source'); refuse(home,[waiting()[0]!.id]);
  expect(offer(exam,'other-source')).toBe('seen');
  expect(offer({...exam,test:'Second exam'},'exam-source')).toBe('added');
  write(home,db=>db.prepare("INSERT INTO suggestions (from_source,what,passage,fingerprint,made_at,state,decided_at) VALUES (?,?,?,?,?,'no',?)").run('old-interview',JSON.stringify({do:'facet',kind:'skill',name:'Glazing',facet:'summary',value:'Wrong words'}),'Wrong words','legacy-facet','2020','2020'));
  expect(offer(fact('Glazing'))).toBe('added');
});
it('B: resolving a dispute does not make the rejected denial a blanket refusal', () => {
  offer({do:'evidence',kind:'skill',name:'Glazing',stance:'affirms'},'affirm');
  offer({do:'evidence',kind:'skill',name:'Glazing',stance:'denies'},'deny');
  const [yes,no]=waiting(); accept(home,[yes!.id],{refuse:[no!.id]});
  expect(offer({do:'level',kind:'skill',name:'Glazing',level:'expert'})).toBe('added');
});

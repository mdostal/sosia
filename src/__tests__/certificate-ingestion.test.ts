import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { makeDemo } from '../demo.ts';
import { addLinkedIn, readLinkedIn } from '../material/linkedin.ts';
import { openChoices } from '../choices.ts';
import { chooseSourceSeen, forOthers } from '../for-others.ts';
import { forModel } from '../model/for-model.ts';
import { accept, addText, listSuggestions } from '../record.ts';
import { listFacts, listWaiting, openSource } from '../owner.ts';
import { bears, find, named, open, prove, resumeFacts } from '../twin.ts';
import { addCareerEvidence, linkCareerNodes, upsertCareerNode } from '../graph/index.ts';
import { makeCopy, planCopy } from '../public-copy.ts';
import { syncMeaning } from '../meaning.ts';
import { makeZip } from './material/make.ts';

let home: string;
beforeEach(() => { home = fs.mkdtempSync(path.join(os.tmpdir(), 'sosia-cert-ingestion-')); makeDemo({home, mode:'own'}); });
afterEach(() => fs.rmSync(home, {recursive:true, force:true}));

it('replaces only the credential field before keeping CSV, preserving quoted words and line positions', () => {
 const csv = '\uFEFFName,Authority,License Number,Started On,Finished On,Notes\r\n"Kiln, Safety Certificate","Ember ""Guild""",FIELD-9981,Mar 2019,Mar 2022,"First line\r\nSecond line FIELD-9981"\r\nForge Certificate,Guild,12,2019,2022,Plain  ';
 const got = readLinkedIn(makeZip({'Certifications.csv':csv}));
 expect(got.text).toBe('LinkedIn export: Certifications.csv\nName,Authority,License Number,Started On,Finished On,Notes\n"Kiln, Safety Certificate","Ember ""Guild""",[kept with the certificate],Mar 2019,Mar 2022,"First line\nSecond line FIELD-9981"\nForge Certificate,Guild,[kept with the certificate],2019,2022,Plain  ');
 expect(got.items.map(i=>[i.line,i.to,i.change.credentialId])).toEqual([[3,4,'FIELD-9981'],[5,5,'12']]);
 for (const item of got.items) expect(item.passage).toBe(got.text.split('\n').slice(item.line-1,item.to).join('\n'));
});

it('keeps escaped quotes, commas and line counts when the number itself is quoted', () => {
 const got=readLinkedIn(makeZip({'Certifications.csv':'Name,Authority,Credential ID\nKiln,Guild,"ID,""quoted""\n9981"\nForge,Guild,NEXT-1234'}));
 expect(got.items.map(i=>[i.line,i.to,i.change.credentialId])).toEqual([[3,4,'ID,"quoted"\n9981'],[5,5,'NEXT-1234']]);
 expect(got.text).not.toContain('9981');
 expect(got.text.split('\n')[4]).toBe('Forge,Guild,[kept with the certificate]');
});

const SECRET = 'field-credential-9981';
it('keeps a LinkedIn number only in owner metadata across program doors, index, meaning and public copy', async () => {
 const added=addLinkedIn(home,{name:'export.zip',bytes:makeZip({'Certifications.csv':`Name,Authority,License Number,Started On,Finished On\nKiln Safety Certificate,Ember Guild,${SECRET},2019,2022`})});
 const db=new DatabaseSync(path.join(home,'twin.db'));
 const choices=openChoices(home);
 try {
  // Certificates are reviewed on career cards (rt-63), while owner suggestion metadata keeps the credential number.
  expect(listWaiting(db).items.filter(i=>i.kind==='certification')).toEqual([]);
  expect(JSON.stringify(listSuggestions(db,'waiting'))).toContain(SECRET);
  accept(home,listSuggestions(db,'waiting').map(s=>s.id));
  const cert=db.prepare("SELECT id FROM career_nodes WHERE kind='certification'").get() as {id:number};
  const skill=db.prepare("SELECT id FROM career_nodes WHERE name='TypeScript'").get() as {id:number};
  linkCareerNodes({fromId:skill.id,toId:cert.id,relation:'evidenced_by',confirmationState:'owner_confirmed'},{db});
  const link=`sosia:fact/${cert.id}`;
  expect(JSON.stringify(listFacts(db,{kind:'certification'}))).toContain(SECRET);
  expect(JSON.stringify(openSource(db,link))).toContain(SECRET);
  for(const source of ['linkedin','facts','document'] as const) chooseSourceSeen(choices,source,'public');
  const calls = [
   {tool:'open' as const,result:open(db,link)},
   {tool:'open' as const,result:open(db,`sosia:document/${added.id}`)},
   {tool:'find' as const,result:find(db,'Kiln')},
   {tool:'prove' as const,result:prove(db,'TypeScript')},
  ];
  for(const call of calls) {
   expect(JSON.stringify(call.result)).not.toContain(SECRET);
   expect(JSON.stringify(forModel(call))).not.toContain(SECRET);
   expect(JSON.stringify(forOthers(db,choices,call))).not.toContain(SECRET);
  }
  for(const result of [named(db,'Kiln Safety Certificate'),bears(db,'TypeScript'),resumeFacts(db,'TypeScript')]) expect(JSON.stringify(result)).not.toContain(SECRET);
  expect(JSON.stringify(db.prepare('SELECT text FROM documents').all())).not.toContain(SECRET);
  expect(JSON.stringify(db.prepare('SELECT passage FROM career_evidence').all())).not.toContain(SECRET);
  expect(JSON.stringify(db.prepare('SELECT * FROM find_index').all())).not.toContain(SECRET);
  const sent: unknown[]=[];
  await syncMeaning(db,home,{address:'http://127.0.0.1:9999',check:async()=>{},lookup:async()=>({}),forget:async()=>true,save:async entries=>{sent.push(entries);return {saved:entries.length,replaced:0,failed:0};}});
  expect(JSON.stringify(sent)).toContain('[kept with the certificate]');
  expect(JSON.stringify(sent)).not.toContain(SECRET);
  const {Client}=await import('@modelcontextprotocol/sdk/client/index.js');
  const {InMemoryTransport}=await import('@modelcontextprotocol/sdk/inMemory.js');
  const {buildServer}=await import('../mcp.ts');
  for(const forOthers of [false,true]) {
   const server=buildServer(home,undefined,{forOthers}); const client=new Client({name:'certificate-fixture',version:'1'});
   const [a,b]=InMemoryTransport.createLinkedPair(); await server.connect(a); await client.connect(b);
   try { for(const [name,args] of [['twin_open',{link}],['twin_open',{link:`sosia:document/${added.id}`}],['twin_find',{query:'Kiln'}],['twin_prove',{skill:'TypeScript'}]] as const) expect(JSON.stringify(await client.callTool({name,arguments:args}))).not.toContain(SECRET); }
   finally { await client.close(); await server.close(); }
  }
 } finally {choices.close();db.close();}
 const copy=makeCopy(home,{yes:planCopy(home).print});
 expect(fs.readFileSync(copy.file).includes(Buffer.from(SECRET))).toBe(false);
});

it('omits direct graph credential metadata while leaving ordinary document words under normal visibility', () => {
 const db=new DatabaseSync(path.join(home,'twin.db')); const choices=openChoices(home);
 try {
  const cert=upsertCareerNode({kind:'certification',name:'Independent Certificate',attributes:{issuer:'Guild',credentialId:SECRET},confirmationState:'owner_confirmed'},{db});
  const link=`sosia:fact/${cert.id}`;
  expect(JSON.stringify(open(db,link))).not.toContain(SECRET);
  expect(JSON.stringify(openSource(db,link))).toContain(SECRET);
  const words=`Ordinary owner text: credential number ${SECRET}; https://example.test/${SECRET}`;
  const doc=addText(home,{name:'resume.txt',text:words});
  addCareerEvidence({nodeId:cert.id},{sourceKind:'document',source:doc.link,passage:words},{db});
  const evidence=db.prepare('SELECT id FROM career_evidence WHERE passage = ?').get(words) as {id:number};
  const call={tool:'open' as const,result:open(db,`sosia:evidence/${evidence.id}`)};
  expect(JSON.stringify(forModel(call))).toContain(words);
  expect(JSON.stringify(forOthers(db,choices,call))).not.toContain(SECRET);
  chooseSourceSeen(choices,'document','public');
  expect(JSON.stringify(forOthers(db,choices,call))).toContain(words);
 } finally {choices.close();db.close();}
});

it('keeps a recognized credential column private even when the certificate name column is missing', () => {
 const got=readLinkedIn(makeZip({'Certifications.csv':'Authority,License Number\nGuild,private-field-71'}));
 expect(got.items).toEqual([]);
 expect(got.text).toBe('LinkedIn export: Certifications.csv\nAuthority,License Number\nGuild,[kept with the certificate]');
});

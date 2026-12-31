import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { makeDemo } from '../demo.ts';
import { addCareerEvidence } from '../graph/index.ts';
import { openTwin } from '../home.ts';
import { openChoices } from '../choices.ts';
import { askForOthers, chooseSourceSeen } from '../for-others.ts';
import { addLinkedIn } from '../material/linkedin.ts';
import { accept, listSuggestions } from '../record.ts';
import { makeCopy, planCopy } from '../public-copy.ts';
import { makeZip } from './material/make.ts';
let home: string;
beforeEach(() => { home = fs.mkdtempSync(path.join(os.tmpdir(), 'sosia-cert-privacy-')); makeDemo({home, mode:'own'}); });
afterEach(() => fs.rmSync(home, {recursive:true, force:true}));
it.each(['accepted', 'waiting', 'withdrawn'].flatMap(state => ['linkedin', 'document'].map(source => ({state, source}))))('removes $state certificate numbers from $source passages and copies', ({state, source}) => {
 const secret='SECRET-CERT-9981';
 addLinkedIn(home, {name:'export.zip', bytes:makeZip({'Certifications.csv':`Name,Authority,License Number,Started On,Finished On\nKiln Safety Certificate,Ember Guild,${secret},Mar 2019,Mar 2022`})});
 let db=openTwin(home); const id=listSuggestions(db,'waiting')[0]!.id; db.close();
 if(state!=='waiting') accept(home,[id]);
 const writer=new DatabaseSync(path.join(home,'twin.db'));
 // Waiting numbers must also be scrubbed from independently public evidence, including its source.
 const skill=writer.prepare("SELECT id FROM career_nodes WHERE kind='skill' LIMIT 1").get() as {id:number};
 addCareerEvidence({nodeId:skill.id},{sourceKind:source as 'linkedin' | 'document',source:`https://example.test/${secret}`,passage:`Kiln evidence ${secret}`},{db:writer});
 if(state==='withdrawn') writer.exec("UPDATE career_nodes SET invalidated_at='2026-01-01' WHERE kind='certification'");
 writer.close(); db=openTwin(home); const choices=openChoices(home); chooseSourceSeen(choices,'linkedin','public'); chooseSourceSeen(choices,'document','public'); chooseSourceSeen(choices,'facts','public');
 const links=(db.prepare('SELECT id FROM career_evidence').all() as {id:number}[]).map(r=>`sosia:evidence/${r.id}`);
 for(const link of links) expect(JSON.stringify(askForOthers(db,choices,{tool:'open',link}))).not.toContain(secret);
 expect(JSON.stringify(askForOthers(db,choices,{tool:'find',query:'Kiln'}))).not.toContain(secret);
 expect(askForOthers(db,choices,{tool:'find',query:secret}).passages).toEqual([]);
 if(state==='accepted') {
 const cert=db.prepare("SELECT id FROM career_nodes WHERE kind='certification'").get() as {id:number};
 const answer=JSON.stringify(askForOthers(db,choices,{tool:'open',link:`sosia:fact/${cert.id}`}));
 expect(answer).toContain('Ember Guild'); expect(answer).toContain('2019-03'); expect(answer).toContain('2022-03'); expect(answer).not.toContain(secret);
 }
 choices.close(); db.close();
 const plan=planCopy(home); const copy=makeCopy(home,{yes:plan.print});
 expect(fs.readFileSync(copy.file).includes(Buffer.from(secret))).toBe(false);
 if(state==='accepted') { const publicDb=new DatabaseSync(copy.file); const row=publicDb.prepare("SELECT words,date FROM pieces WHERE title='certification: Kiln Safety Certificate'").get() as {words:string,date:string}; expect(row.words).toContain('Ember Guild'); expect(row.words).toContain('2022-03'); expect(row.date).toBe('2019-03'); publicDb.close(); }
});
it('MCP reads redact numbers and do not expose a private linked certificate', async () => {
 const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
 const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js');
 const { buildServer } = await import('../mcp.ts');
 const { suggest } = await import('../record.ts');
 const { upsertCareerNode } = await import('../graph/index.ts');
 const secret='SECRET-MCP-443';
 const writer=new DatabaseSync(path.join(home,'twin.db'));
 upsertCareerNode({kind:'skill',name:'Kiln safety',confirmationState:'owner_confirmed'},{db:writer}); writer.close();
 suggest(home,{source:'document:fixture',change:{do:'fact',kind:'certification',name:'Kiln Safety Certificate',issuer:'Ember Guild',credentialId:secret,from:'2019',to:'2022',skills:['Kiln safety']},passage:`Kiln Safety Certificate,Ember Guild,${secret},2019,2022`});
 let db=openTwin(home); const waiting=listSuggestions(db,'waiting'); db.close(); accept(home,waiting.map(s=>s.id));
 db=openTwin(home); const cert=db.prepare("SELECT id FROM career_nodes WHERE kind='certification'").get() as {id:number}; const skill=db.prepare("SELECT id FROM career_nodes WHERE name='Kiln safety'").get() as {id:number};
 const choices=openChoices(home); choices.close(); db.close();
 const server=buildServer(home,undefined,{forOthers:true}); const client=new Client({name:'test',version:'1'}); const [a,b]=InMemoryTransport.createLinkedPair(); await server.connect(a); await client.connect(b);
 try {
  for(const [name,args] of [['twin_find',{query:'Kiln'}],['twin_open',{link:`sosia:fact/${skill.id}`}],['twin_prove',{skill:'Kiln safety'}],['twin_prove',{skill:secret}],['twin_find',{query:secret}]] as const) {
   const result=JSON.stringify(await client.callTool({name,arguments:args})); expect(result).not.toContain(secret);
  }
  const hidden=JSON.stringify(await client.callTool({name:'twin_prove',arguments:{skill:'Kiln safety'}})); expect(hidden).not.toContain('Ember Guild');
  const choices=openChoices(home); chooseSourceSeen(choices,'facts','public'); choices.close();
  for(const [name,args] of [['twin_open',{link:`sosia:fact/${cert.id}`}],['twin_open',{link:`sosia:fact/${skill.id}`}],['twin_prove',{skill:'Kiln safety'}]] as const) {
   const result=JSON.stringify(await client.callTool({name,arguments:args})); expect(result).not.toContain(secret); expect(result).toContain('Ember Guild'); expect(result).toContain('2022');
  }
 } finally { await client.close(); await server.close(); }
});

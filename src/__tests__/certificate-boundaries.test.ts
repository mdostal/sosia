import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { makeDemo } from '../demo.ts';
import { addLinkedIn } from '../material/linkedin.ts';
import { accept, listSuggestions } from '../record.ts';
import { makeZip } from './material/make.ts';
import { certificateNumbers, scrubCertificateNumbers, scrubCertificateText } from '../certificate-privacy.ts';
import { forModel } from '../model/for-model.ts';
import { find, open, resumeFacts } from '../twin.ts';
import { linkCareerNodes } from '../graph/index.ts';
let home: string;
let db: DatabaseSync;
beforeEach(() => { home=fs.mkdtempSync(path.join(os.tmpdir(),'sosia-boundaries-')); makeDemo({home,mode:'own'}); db=new DatabaseSync(path.join(home,'twin.db')); });
afterEach(() => { db.close(); fs.rmSync(home,{recursive:true,force:true}); });
function certificate(number: string) {
 addLinkedIn(home,{name:'export.zip',bytes:makeZip({'Certifications.csv':`Name,Authority,License Number,Started On,Finished On\n"Kiln, Safety Certificate","Ember, Guild",${number},Mar 2019,Mar 2022`})});
 accept(home,listSuggestions(db,'waiting').map(s=>s.id));
 const cert=db.prepare("SELECT id FROM career_nodes WHERE kind='certification'").get() as {id:number};
 const skill=db.prepare("SELECT id FROM career_nodes WHERE name='TypeScript'").get() as {id:number};
 linkCareerNodes({fromId:skill.id,toId:cert.id,relation:'evidenced_by',confirmationState:'owner_confirmed'},{db});
 return cert.id;
}
it('redacts whole credential tokens only in prose, preserving structure and ordinary substrings',()=>{
 const value={link:'sosia:fact/2019',date:'2019-03',url:'https://example.test/ABCD',pieces:['sosia:fact/2019'],text:'ABCD XABCDY abcd; https://example.test/ABCD; earned 2019; since 2019-03',nested:[{says:'number ABCD',id:'ABCD'}]};
 expect(scrubCertificateNumbers(value,['ABCD','2019'])).toEqual({...value,text:'[certificate number] XABCDY [certificate number]; https://example.test/ABCD; earned 2019; since 2019-03',nested:[{says:'number [certificate number]',id:'ABCD'}]});
});
it.each(['1','12','123'])('short credential %s needs its LinkedIn field or a label',number=>{
 certificate(number);
 const numbers=certificateNumbers(db);
 expect(scrubCertificateText(`I have ${number} years. number ${number}; no. ${number}; ID: ${number}; licence ${number}; credential ${number}`,numbers)).toBe(`I have ${number} years. number [certificate number]; no. [certificate number]; ID: [certificate number]; licence [certificate number]; credential [certificate number]`);
 expect(scrubCertificateText(`"Kiln, Safety Certificate","Ember, Guild",${number},Mar 2019,Mar 2022`,numbers)).toBe('"Kiln, Safety Certificate","Ember, Guild",[certificate number],Mar 2019,Mar 2022');
 expect(scrubCertificateText(`unrelated,other,${number},quantity`,numbers)).toBe(`unrelated,other,${number},quantity`);
});
it('scrubs model, resume and default MCP answers while keeping the owner record',async()=>{
 const secret='SECRET-LEAK-7744'; const id=certificate(secret);
 // Owner views retain numbers; model and program boundaries scrub their prose.
 expect(JSON.stringify(forModel(db, {tool:'open',result:open(db,`sosia:fact/${id}`)}))).not.toContain(secret);
 expect(JSON.stringify(forModel(db, {tool:'find',result:find(db,'Kiln')}))).not.toContain(secret);
 expect(JSON.stringify(resumeFacts(db,'TypeScript'))).not.toContain(secret);
 expect(JSON.stringify(open(db,`sosia:fact/${id}`))).toContain(secret);
 const {Client}=await import('@modelcontextprotocol/sdk/client/index.js'); const {InMemoryTransport}=await import('@modelcontextprotocol/sdk/inMemory.js'); const {buildServer}=await import('../mcp.ts');
 const server=buildServer(home); const client=new Client({name:'fixture',version:'1'}); const [a,b]=InMemoryTransport.createLinkedPair(); await server.connect(a); await client.connect(b);
 try { for(const [name,args] of [['twin_find',{query:'Kiln'}],['twin_open',{link:`sosia:fact/${id}`}],['twin_prove',{skill:'TypeScript'}]] as const) expect(JSON.stringify(await client.callTool({name,arguments:args}))).not.toContain(secret); }
 finally { await client.close(); await server.close(); }
});

it('keeps dates and links when the number is a year, including a second scrub',()=>{
 addLinkedIn(home,{name:'year.zip',bytes:makeZip({'Certifications.csv':'Name,Authority,License Number,Started On,Finished On\nKiln Certificate,Ember Guild,2019,2019,2022'})});
 const numbers=certificateNumbers(db);
 const row='Kiln Certificate,Ember Guild,2019,2019,2022';
 const clean='Kiln Certificate,Ember Guild,[certificate number],2019,2022';
 expect(scrubCertificateText(row,numbers)).toBe(clean);
 expect(scrubCertificateText(clean,numbers)).toBe(clean);
 expect(scrubCertificateNumbers({link:'sosia:fact/2019',text:'earned 2019; number 2019',date:'2019',where:'https://example.test/2019'},numbers)).toEqual({link:'sosia:fact/2019',text:'earned 2019; number [certificate number]',date:'2019',where:'https://example.test/2019'});
});
it('scrubs quoted short IDs and imported CSV prefixes clipped by program answers',()=>{
 const note='Long note '.repeat(300);
 const row=`Kiln Certificate,Guild,123,2019,2022,${note}`;
 addLinkedIn(home,{name:'long.zip',bytes:makeZip({'Certifications.csv':`Name,Authority,License Number,Started On,Finished On,Notes\n${row}`})});
 accept(home,listSuggestions(db,'waiting').map(s=>s.id));
 const cert=db.prepare("SELECT id FROM career_nodes WHERE kind='certification'").get() as {id:number};
 const skill=db.prepare("SELECT id FROM career_nodes WHERE name='TypeScript'").get() as {id:number};
 linkCareerNodes({fromId:skill.id,toId:cert.id,relation:'evidenced_by',confirmationState:'owner_confirmed'},{db});
 const numbers=certificateNumbers(db);
 for(const length of [200,400,2000]) expect(scrubCertificateText(row.slice(0,length-1)+'…',numbers)).not.toContain(',123,');
 expect(JSON.stringify(forModel(db,{tool:'find',result:find(db,'Kiln')}))).not.toContain(',123,');
 expect(JSON.stringify(resumeFacts(db,'TypeScript'))).not.toContain(',123,');
 expect(scrubCertificateText('Credential ID: "123"; no. “123”',numbers)).toBe('Credential ID: "[certificate number]"; no. “[certificate number]”');
});
it('does not mistake a registered CSV credential prefix for a longer field',()=>{
 certificate('123');
 const text='"Kiln, Safety Certificate","Ember, Guild",1234,Mar 2019,Mar 2022';
 expect(scrubCertificateText(text,certificateNumbers(db))).toBe(text);
});
it('still scrubs credential words in other columns of a registered LinkedIn row',()=>{
 const row='Kiln Certificate,Guild,123,2019,2022,Credential ID: 123; other number SECRET-OTHER-9981';
 addLinkedIn(home,{name:'note.zip',bytes:makeZip({'Certifications.csv':`Name,Authority,License Number,Started On,Finished On,Notes\n${row}\nForge Certificate,Guild,SECRET-OTHER-9981,2019,2022,`})});
 expect(scrubCertificateText(row,certificateNumbers(db))).toBe('Kiln Certificate,Guild,[certificate number],2019,2022,Credential ID: [certificate number]; other number [certificate number]');
});
it('keeps date columns stable when credential words also occur before their own field',async()=>{
 const row='Kiln SECRET-OTHER-9981 Certificate,Guild,2019,2019,2022';
 addLinkedIn(home,{name:'compound.zip',bytes:makeZip({'Certifications.csv':`Name,Authority,License Number,Started On,Finished On\n${row}\nForge Certificate,Guild,SECRET-OTHER-9981,2019,2022`})});
 const numbers=certificateNumbers(db);
 const expected='Kiln [certificate number] Certificate,Guild,[certificate number],2019,2022';
 expect(scrubCertificateText(row,numbers)).toBe(expected);
 expect(scrubCertificateText(expected,numbers)).toBe(expected);
 accept(home,listSuggestions(db,'waiting').map(s=>s.id));
 const {Client}=await import('@modelcontextprotocol/sdk/client/index.js'); const {InMemoryTransport}=await import('@modelcontextprotocol/sdk/inMemory.js'); const {buildServer}=await import('../mcp.ts');
 const server=buildServer(home); const client=new Client({name:'compound-fixture',version:'1'}); const [a,b]=InMemoryTransport.createLinkedPair(); await server.connect(a); await client.connect(b);
 try { expect(JSON.stringify(await client.callTool({name:'twin_find',arguments:{query:'Kiln'}}))).toContain(expected); }
 finally { await client.close(); await server.close(); }
});

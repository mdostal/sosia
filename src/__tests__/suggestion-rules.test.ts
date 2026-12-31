import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, afterEach, it, expect } from 'vitest';
import { makeDemo } from '../demo.ts';
import { openTwin } from '../home.ts';
import { accept, addOwnFact, refuse, suggest, listSuggestions, write, type Change } from '../record.ts';
import { upsertCareerNode, linkCareerNodes, addCareerEvidence } from '../graph/index.ts';
import { listWaiting } from '../owner.ts';
import { nextTalk } from '../review.ts';
import { forget } from '../forget.ts';
import { prove } from '../twin.ts';
import { readGigradarFeed } from '../material/gigradar-profile.ts';
import { writeForSosia } from './fixtures/gigradar-writer.ts';
let root: string, home: string;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'suggestion-rules-')); home = path.join(root, 'twin'); makeDemo({ home, mode: 'own' }); });
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));
const read = <T,>(fn: (db: ReturnType<typeof openTwin>) => T) => { const db = openTwin(home); try {
    return fn(db);
}
finally {
    db.close();
} };
const waiting = () => read(db => listSuggestions(db, 'waiting'));
const offer = (change: Change, source = 'fiction:a') => suggest(home, { source, change, passage: 'Fictional evidence.' });
const fact: Change = { do: 'fact', kind: 'skill', name: 'Woodfiring' };
it.each([
    ['other source', { ...fact }, 'fiction:c', 'added'],
    ['level', { do: 'level', kind: 'skill', name: 'Woodfiring', level: 'expert' }, 'fiction:a', 'added'],
    ['test', { do: 'test', kind: 'skill', name: 'Woodfiring', level: 'expert', test: 'Kiln exam' }, 'fiction:a', 'added'],
    ['same claim and source', { ...fact }, 'fiction:b', 'seen'],
] as const)('B1 refusal table: %s', (_label, change, source, result) => {
    addOwnFact(home, fact, { now: '2020-01-01T00:00:00Z' });
    offer(fact, 'fiction:b');
    refuse(home, [waiting()[0]!.id]);
    expect(offer(change, source)).toBe(result);
});
it('B1 edge denial never becomes a node denial', () => {
    write(home, db => { const n = upsertCareerNode({ kind: 'employer', name: 'Imaginary Works' }, { db }); db.prepare("INSERT INTO career_evidence (target,source_kind,source,passage,owner_confirmed,stance,created_at) VALUES (?, 'owner','fiction:edge','Not this edge',1,'denies','2020')").run(`edge:${n.id}`); });
    expect(offer({ do: 'fact', kind: 'employer', name: 'Imaginary Works' })).toBe('added');
});
it.each([
    ['other employer', 'Southwind', '2019', false], ['same employer', 'Northwind', '2019', true], ['shared date precision', 'Northwind', '2019-03', true], ['different start', 'Northwind', '2018', false],
] as const)('B2 identity table: %s', (_label, employer, from, same) => {
    const n = write(home, db => { const e = upsertCareerNode({ kind: 'employer', name: 'Northwind' }, { db }); const n = upsertCareerNode({ kind: 'role', name: 'Staff Potter', validFrom: '2019', confirmationState: 'owner_confirmed' }, { db }); linkCareerNodes({ fromId: n.id, toId: e.id, relation: 'role_at' }, { db }); return n; });
    offer({ do: 'fact', kind: 'role', name: 'Staff Potter', employer, from });
    const result = accept(home, [waiting()[0]!.id])[0]!;
    expect(result.link === `sosia:fact/${n.id}`).toBe(same);
});
it('B3 owner rename updates one node, including its key', () => {
    const n = addOwnFact(home, { do: 'fact', kind: 'project', name: 'Kiln' });
    offer({ do: 'fact', kind: 'project', name: 'Kiln' });
    expect(accept(home, [waiting()[0]!.id], { change: { do: 'fact', kind: 'project', name: 'Wood-fired kiln' } })[0]!.link).toBe(n.link);
    expect(read(db => db.prepare("SELECT name,key FROM career_nodes WHERE id=?").get(Number(n.link.split('/')[1])))).toMatchObject({ name: 'Wood-fired kiln', key: 'wood fired kiln' });
});
it('B5 forget one grouped source preserves owner evidence', async () => {
    for (const [name, text] of [['a.txt', 'First fictional kiln work.'], ['b.txt', 'Second fictional kiln work.']]) {
        const dir = path.join(root, name!);
        writeForSosia(dir, { files: [{ name: name!, text: text!, kind: 'original' }], roles: [], items: [{ kind: 'skill', name: 'Woodfiring', in: [name!], passage: text! }] });
        await readGigradarFeed(home, dir);
    }
    const s = waiting()[0]!;
    const n = accept(home, [s.id])[0]!;
    expect(read(db=>prove(db,'Woodfiring')).answer).toBe('proven');
    forget(home, s.source.split('#')[0]!);
    expect(read(db=>prove(db,'Woodfiring')).answer).toBe('proven');
    expect(read(db => db.prepare("SELECT count(*) AS n FROM career_evidence WHERE target=? AND source_kind='owner'").get(`node:${n.link.split('/')[1]}`))?.n).toBe(1);
});
it('B6 unconfirmed existing details are shown and yes keeps the shown proposal', () => {
    const n = write(home, db => upsertCareerNode({ kind: 'project', name: 'Kiln', summary: 'Old', validFrom: '2018', validTo: '2019' }, { db }));
    offer({ do: 'fact', kind: 'project', name: 'Kiln', summary: 'Updated', from: '2019', to: '2022' });
    expect(read(db => listWaiting(db)).items[0]!.existing?.summary).toBe('Old');
    accept(home, [waiting()[0]!.id]);
    expect(read(db => db.prepare('SELECT summary,valid_from,valid_to FROM career_nodes WHERE id=?').get(n.id))).toMatchObject({ summary: 'Updated', valid_from: '2019', valid_to: '2022' });
});
it('B7 denial on the same node is shown and excluded from bulk yes', () => {
    addOwnFact(home, { do: 'fact', kind: 'project', name: 'Kiln' });
    offer({ do: 'fact', kind: 'project', name: 'Kiln', employer: 'Northwind' });
    offer({ do: 'evidence', kind: 'project', name: 'Kiln', stance: 'denies' }, 'fiction:no');
    expect(read(db => listWaiting(db)).items.filter(x => x.type === 'suggestion').every(x => x.against.length > 0)).toBe(true);
    expect(read(db => nextTalk(db))).toBeNull();
});
it('B2 employer aliases resolve through the employer node; titles never supply an employer', () => {
    const n = write(home, db => { const e = upsertCareerNode({ kind: 'employer', name: 'Northwind', attributes: { aliases: ['Old Wind'] } }, { db }); const n = upsertCareerNode({ kind: 'role', name: 'Lead at Large', validFrom: '2019' }, { db }); linkCareerNodes({ fromId: n.id, toId: e.id, relation: 'role_at' }, { db }); return n; });
    offer({ do: 'fact', kind: 'role', name: 'Lead at Large', employer: 'Old Wind', from: '2019-03' });
    expect(accept(home, [waiting()[0]!.id])[0]!.link).toBe(`sosia:fact/${n.id}`);
    offer({ do: 'fact', kind: 'role', name: 'Lead at Large at Northwind', employer: 'Northwind', from: '2019' });
    expect(accept(home, [waiting()[0]!.id])[0]!.link).not.toBe(`sosia:fact/${n.id}`);
});
it('B2 accepting employer context prevents the next employer from sharing a project', () => {
    const n = addOwnFact(home, { do: 'fact', kind: 'project', name: 'Kiln' });
    offer({ do: 'fact', kind: 'project', name: 'Kiln', employer: 'Northwind' });
    expect(accept(home, [waiting()[0]!.id])[0]!.link).toBe(n.link);
    offer({ do: 'fact', kind: 'project', name: 'Kiln', employer: 'Southwind' }, 'fiction:b');
    expect(accept(home, [waiting()[0]!.id])[0]!.link).not.toBe(n.link);
});
it('B2 a changed start frees the old identity without breaking links', () => {
    const n = addOwnFact(home, { do: 'fact', kind: 'role', name: 'Potter', employer: 'Northwind', from: '2019' });
    offer({ do: 'fact', kind: 'role', name: 'Potter', employer: 'Northwind', from: '2019' });
    accept(home, [waiting()[0]!.id], { change: { do: 'fact', kind: 'role', name: 'Potter', employer: 'Northwind', from: '2018-09' } });
    offer({ do: 'fact', kind: 'role', name: 'Potter', employer: 'Northwind', from: '2019' }, 'fiction:b');
    expect(accept(home, [waiting()[0]!.id])[0]!.link).not.toBe(n.link);
});
it('B2 ambiguous matches show both and cannot be accepted or bulk confirmed', () => {
    for (const employer of ['Northwind', 'Southwind'])
        addOwnFact(home, { do: 'fact', kind: 'project', name: 'Kiln', employer });
    offer({ do: 'fact', kind: 'project', name: 'Kiln' });
    const row = read(db => listWaiting(db)).items[0]!;
    expect(row.matches).toHaveLength(2);
    expect(() => accept(home, [row.id])).toThrow(/more than one fact/);
    expect(read(db => nextTalk(db))).toBeNull();
});
it('B3 same-key spelling edit is saved and a conflicting rename is refused explicitly', () => {
    const n = addOwnFact(home, { do: 'fact', kind: 'employer', name: 'Northwind Co' });
    offer({ do: 'fact', kind: 'employer', name: 'Northwind GmbH' });
    accept(home, [waiting()[0]!.id], { change: { do: 'fact', kind: 'employer', name: 'Northwind Limited' } });
    expect(read(db => db.prepare('SELECT name FROM career_nodes WHERE id=?').get(Number(n.link.split('/')[1])))?.name).toBe('Northwind Limited');
    addOwnFact(home, { do: 'fact', kind: 'employer', name: 'Southwind' });
    offer({ do: 'fact', kind: 'employer', name: 'Northwind Co' }, 'fiction:b');
    expect(() => accept(home, [waiting()[0]!.id], { change: { do: 'fact', kind: 'employer', name: 'Southwind' } })).toThrow(/already identify another fact/);
});
it('B2 shared role start precision groups sources before acceptance', async () => {
    for (const from of ['2019', '2019-03']) {
        const dir = path.join(root, from);
        writeForSosia(dir, { files: [], roles: [{ title: 'Potter', employer: 'Northwind', from, in: [], passage: 'Imaginary ' + from }], items: [] });
        await readGigradarFeed(home, dir);
    }
    expect(waiting()).toHaveLength(1);
    expect(waiting()[0]!.sources).toHaveLength(2);
});
it.each(['unsupported', 'copy-only'])('small: reversed dates fail even for %s claims', async (which) => {
    const dir = path.join(root, 'bad');
    writeForSosia(dir, { files: which === 'copy-only' ? [{ name: 'a.txt', text: 'Fictional copy.', kind: 'resume', copyOf: 'a'.repeat(64) }] : [], roles: [], items: [{ kind: which === 'unsupported' ? 'unrecognized' : 'project', name: 'Kiln', from: '2022', to: '2020', in: which === 'copy-only' ? ['a.txt'] : [], passage: 'Fictional copy.' }] });
    await expect(readGigradarFeed(home, dir)).rejects.toThrow(/dates are reversed/);
    expect(fs.existsSync(path.join(dir, 'manifest.json'))).toBe(true);
});
it('small: identical bytes with conflicting readers are rejected, not counted seen', async () => {
    const dir = path.join(root, 'bad');
    writeForSosia(dir, { files: [{ name: 'a.txt', text: '<p>Imaginary kiln</p>', kind: 'original' }, { name: 'a.html', text: '<p>Imaginary kiln</p>', kind: 'original' }], roles: [], items: [] });
    await expect(readGigradarFeed(home, dir)).rejects.toThrow(/same reader extension/);
});
it.each(['broken', 'version', 'fields'])('small: %s JSON gives plain words and preserves the folder', async (kind) => {
    const dir = path.join(root, 'bad');
    writeForSosia(dir, { files: [], roles: [], items: [] });
    const p = path.join(dir, 'manifest.json'), manifest = JSON.parse(fs.readFileSync(p, 'utf8'));
    if (kind === 'version')
        manifest.format = 2;
    if (kind === 'fields')
        manifest.unrecognized = true;
    fs.writeFileSync(p, kind === 'broken' ? '{' : JSON.stringify(manifest));
    await expect(readGigradarFeed(home, dir)).rejects.toThrow(/export (contains unreadable JSON|format is not supported|has invalid)/);
    expect(fs.existsSync(p)).toBe(true);
});
it('B1 a later different claim from the refused source is still offered',()=>{
 addOwnFact(home,{do:'fact',kind:'project',name:'Kiln'});
 offer({do:'fact',kind:'project',name:'Kiln',summary:'Wrong words'},'fiction:source');refuse(home,[waiting()[0]!.id]);
 expect(offer({do:'fact',kind:'project',name:'Kiln',summary:'Corrected words'},'fiction:source')).toBe('added');
});
it('B2 a withdrawn role stays withdrawn alongside the same title at another employer',()=>{
 const ids=write(home,db=>['Northwind','Southwind'].map(employer=>{const e=upsertCareerNode({kind:'employer',name:employer},{db});const n=upsertCareerNode({kind:'role',name:'Potter',identityKey:employer,validFrom:'2019'},{db});linkCareerNodes({fromId:n.id,toId:e.id,relation:'role_at'},{db});return n.id;}));
 write(home,db=>db.prepare("UPDATE career_nodes SET invalidated_at='2020-01-01' WHERE id=?").run(ids[0]!));
 expect(offer({do:'fact',kind:'role',name:'Potter',employer:'Northwind',from:'2019-03'})).toBe('seen');expect(offer({do:'fact',kind:'role',name:'Potter',employer:'Southwind',from:'2019'})).toBe('added');
});
it('B2 the owner can select one ambiguous record, but cannot nominate an unrelated node',()=>{
 const first=addOwnFact(home,{do:'fact',kind:'project',name:'Kiln',employer:'Northwind'});
 addOwnFact(home,{do:'fact',kind:'project',name:'Kiln',employer:'Southwind'});
 offer({do:'fact',kind:'project',name:'Kiln'});const id=waiting()[0]!.id;
 expect(()=>accept(home,[id],{target:1})).toThrow(/not one of the matching facts/);
 expect(accept(home,[id],{target:Number(first.link.split('/')[1])})[0]!.link).toBe(first.link);
});
it('B3 renaming an employer keeps scoped work attached to that employer node',()=>{
 const employer=addOwnFact(home,{do:'fact',kind:'employer',name:'Northwind'});
 const role=addOwnFact(home,{do:'fact',kind:'role',name:'Potter',employer:'Northwind',from:'2019'});
 offer({do:'fact',kind:'employer',name:'Northwind'});
 expect(accept(home,[waiting()[0]!.id],{change:{do:'fact',kind:'employer',name:'Eastwind'}})[0]!.link).toBe(employer.link);
 offer({do:'fact',kind:'role',name:'Potter',employer:'Eastwind',from:'2019'},'fiction:renamed');
 expect(accept(home,[waiting()[0]!.id])[0]!.link).toBe(role.link);
});

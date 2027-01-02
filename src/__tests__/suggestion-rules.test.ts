import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, afterEach, it, expect } from 'vitest';
import { makeDemo } from '../demo.ts';
import { openTwin } from '../home.ts';
import { accept, addOwnFact, refuse, suggest, takeBack, listSuggestions, write, type Change } from '../record.ts';
import { upsertCareerNode, linkCareerNodes, addCareerEvidence } from '../graph/index.ts';
import { careerCards } from '../career-cards.ts';
import { listWaiting } from '../owner.ts';
import { employerOf, factChoices, factIdentities } from '../suggestion-identity.ts';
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
    const n = write(home, db => upsertCareerNode({ kind: 'skill', name: 'Kiln craft', summary: 'Old', validFrom: '2018', validTo: '2019' }, { db }));
    offer({ do: 'fact', kind: 'skill', name: 'Kiln craft', summary: 'Updated', from: '2019', to: '2022' });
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
    const row = waiting()[0]!;
    expect(read(db => factChoices(row.change, factIdentities(db)))).toHaveLength(2);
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
it('B1 a reworded summary from a refused source stays no, while a different claim is still offered',()=>{
 addOwnFact(home,{do:'fact',kind:'project',name:'Kiln'});
 offer({do:'fact',kind:'project',name:'Kiln',summary:'Wrong words'},'fiction:source');refuse(home,[waiting()[0]!.id]);
 expect(offer({do:'fact',kind:'project',name:'Kiln',summary:'Corrected words'},'fiction:source')).toBe('seen');
 expect(offer({do:'fact',kind:'project',name:'Kiln',from:'2022',summary:'Corrected words'},'fiction:source')).toBe('added');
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
const nodeOf = (link: string) => Number(link.split('/')[1]);
const potter = (more: object = {}): Change => ({ do: 'fact', kind: 'role', name: 'Potter', employer: 'Northwind', ...more } as Change);
const withdraw = (link: string) => write(home, db => db.prepare("UPDATE career_nodes SET invalidated_at='2030-01-01' WHERE id=?").run(nodeOf(link)));
it('a withdrawn record is no choice, and does not refuse what may be about the one still there', () => {
    const [north, south] = ['Northwind', 'Southwind'].map(employer => addOwnFact(home, { do: 'fact', kind: 'project', name: 'Kiln', employer }));
    withdraw(north!.link);
    expect(offer({ do: 'fact', kind: 'project', name: 'Kiln' })).toBe('added');
    expect(read(db => listWaiting(db)).items[0]!.matches).toBeUndefined();
    expect(accept(home, [waiting()[0]!.id])[0]!.link).toBe(south!.link);
    withdraw(south!.link);
    expect(offer({ do: 'fact', kind: 'project', name: 'Kiln' }, 'fiction:b')).toBe('seen');
});
it('a no to a role without a start says nothing about one with a start, nor the other way round', () => {
    offer(potter()); refuse(home, [waiting()[0]!.id]);
    expect(offer(potter(), 'fiction:b')).toBe('seen');
    expect(offer(potter({ from: '2024' }), 'fiction:b')).toBe('added');
    refuse(home, [waiting()[0]!.id]);
    expect(offer(potter({ from: '2024-02' }), 'fiction:c')).toBe('seen');
    offer(potter({ name: 'Glazer', from: '2019' })); refuse(home, [waiting()[0]!.id]);
    expect(offer(potter({ name: 'Glazer' }), 'fiction:b')).toBe('added');
});
it('a role on file is never joined by itself when a start is missing on one side', () => {
    const dated = addOwnFact(home, potter({ from: '2019' }) as never);
    offer(potter());
    const row = waiting()[0]!, id = row.id;
    expect(read(db => factChoices(row.change, factIdentities(db)).map(n => ({ link: `sosia:fact/${n.id}`, employer: employerOf(n.id, factIdentities(db)), from: n.valid_from })))).toMatchObject([{ link: dated.link, employer: 'Northwind', from: '2019' }]);
    expect(read(db => nextTalk(db))).toBeNull();
    expect(() => accept(home, [id])).toThrow(/more than one fact/);
    expect(() => accept(home, [id], { change: potter({ summary: 'Threw pots' }) })).toThrow(/more than one fact/);
    const fresh = accept(home, [id], { target: 'new' })[0]!;
    expect(fresh.link).not.toBe(dated.link);
    expect(read(db => db.prepare('SELECT valid_from FROM career_nodes WHERE id=?').get(nodeOf(dated.link)))).toMatchObject({ valid_from: '2019' });
});
it('the feed keeps roles without a start apart from those with one, and keeps their dates', async () => {
    for (const [i, from] of [undefined, '2019', '2022'].entries()) {
        const dir = path.join(root, `feed-${i}`);
        writeForSosia(dir, { files: [], roles: [{ title: 'Potter', employer: 'Northwind', ...(from ? { from } : {}), in: [], passage: `Imaginary ${i}` }], items: [] });
        await readGigradarFeed(home, dir);
    }
    expect(waiting().map(row => (row.change as { from?: string }).from)).toEqual([undefined, '2019', '2022']);
});
it('editing a role keeps the employer its links name, so the same title elsewhere can be edited too', () => {
    const ids = write(home, db => ['Northwind', 'Southwind'].map(employer => {
        const e = upsertCareerNode({ kind: 'employer', name: employer }, { db });
        const n = upsertCareerNode({ kind: 'role', name: 'Potter', identityKey: `old:${employer}`, validFrom: '2019' }, { db });
        linkCareerNodes({ fromId: n.id, toId: e.id, relation: 'role_at' }, { db });
        return n.id;
    }));
    for (const [i, employer] of ['Northwind', 'Southwind'].entries()) {
        offer(potter({ employer, from: '2019' }), `fiction:${employer}`);
        const { employer: _gone, ...edit } = potter({ from: '2019', summary: `At ${employer}` }) as Record<string, unknown>;
        expect(accept(home, [waiting()[0]!.id], { change: edit as Change })[0]!.link).toBe(`sosia:fact/${ids[i]}`);
        expect(read(db => db.prepare('SELECT key,summary FROM career_nodes WHERE id=?').get(ids[i]!))).toEqual({ key: `old:${employer}`, summary: `At ${employer}` });
    }
    offer(potter({ from: '2019' }), 'fiction:later');
    expect(accept(home, [waiting()[0]!.id])[0]!.link).toBe(`sosia:fact/${ids[0]}`);
});
it('a denial that cannot name an employer is set beside every ask with that name', () => {
    offer({ do: 'fact', kind: 'project', name: 'NewKiln', employer: 'Northwind' });
    expect(read(db => nextTalk(db))?.items).toHaveLength(1);
    offer({ do: 'evidence', kind: 'project', name: 'New-kiln', stance: 'denies' }, 'fiction:other');
    offer({ do: 'evidence', kind: 'project', name: 'NewKiln', stance: 'denies' }, 'fiction:no');
    const rows = read(db => listWaiting(db)).items;
    expect(rows.find(row => row.from === 'fiction:no')!.against.map(side => side.source)).toEqual(['fiction:a']);
    const projectLine = read(db => careerCards(db).cards.find(c => c.employer === 'Northwind')?.lines.find(l => l.name === 'NewKiln'))!;
    expect(projectLine.against).toBe(true);
    expect(projectLine.places.filter(p => p.against)).toHaveLength(1);
    expect(JSON.stringify(read(db => nextTalk(db)))).not.toContain('NewKiln');
});
it('a denial with more than one record on file keeps them all out of a bulk yes, and shows what they rest on', () => {
    for (const employer of ['Northwind', 'Southwind']) addOwnFact(home, { do: 'fact', kind: 'project', name: 'Kiln', employer });
    offer({ do: 'evidence', kind: 'project', name: 'Kiln', stance: 'denies' }, 'fiction:no');
    offer({ do: 'fact', kind: 'project', name: 'Kiln', employer: 'Eastwind' });
    expect(read(db => listWaiting(db)).items[0]!.against.filter(side => side.stance === 'affirms').length).toBeGreaterThanOrEqual(3);
    expect(read(db => nextTalk(db))).toBeNull();
});
it('an unclear ask can be changed into another fact', () => {
    const links = ['Northwind', 'Southwind'].map(employer => addOwnFact(home, { do: 'fact', kind: 'project', name: 'Kiln', employer }).link);
    offer({ do: 'fact', kind: 'project', name: 'Kiln' });
    const made = accept(home, [waiting()[0]!.id], { change: { do: 'fact', kind: 'project', name: 'Kiln', employer: 'Eastwind' } })[0]!.link;
    expect(links).not.toContain(made);
    offer({ do: 'fact', kind: 'project', name: 'Kiln' }, 'fiction:b');
    expect(accept(home, [waiting()[0]!.id], { change: { do: 'fact', kind: 'project', name: 'Kiln', employer: 'Southwind' } })[0]!.link).toBe(links[1]);
});
it('a certificate card shows the dates its own file gives', () => {
    addOwnFact(home, { do: 'fact', kind: 'certification', name: 'Kiln Safety', issuer: 'Guild', from: '2020-01', to: '2023-01' });
    offer({ do: 'fact', kind: 'certification', name: 'Kiln Safety', issuer: 'Guild', from: '2020', to: '2023' });
    const card = read(db => careerCards(db).cards.find(c => c.of === 'giver' && c.employer === 'Guild'))!;
    expect(card.lines[0]).toMatchObject({ kind: 'certification', name: 'Kiln Safety', from: [{ at: '2020-01', sources: 1 }], to: [{ at: '2023-01', sources: 1 }] }); // The owner typed the other one: their own word is no source.
    accept(home, [waiting()[0]!.id]);
    expect(read(db => db.prepare("SELECT valid_from,valid_to FROM career_nodes WHERE kind='certification' AND name='Kiln Safety'").all())).toEqual([{ valid_from: '2020-01', valid_to: '2023-01' }]);
});
const linked = (kind: 'role' | 'project' = 'role') => write(home, db => {
    const [north, south] = ['Northwind', 'Southwind'].map(name => upsertCareerNode({ kind: 'employer', name }, { db }).id);
    const id = upsertCareerNode({ kind, name: 'Potter', summary: 'Threw pots', validFrom: '2019', validTo: '2021', confirmationState: 'owner_confirmed' }, { db }).id;
    linkCareerNodes({ fromId: id, toId: north!, relation: kind === 'role' ? 'role_at' : 'part_of' }, { db });
    return { id, north: north!, south: south! };
});
const links = (id: number) => read(db => (db.prepare('SELECT to_id FROM career_edges WHERE from_id=? AND invalidated_at IS NULL ORDER BY to_id').all(id) as Array<{ to_id: number }>).map(row => row.to_id));
it('an edit replaces only the employer that was shown, and leaves the links of a skill alone', () => {
    const { id, north, south } = linked(), change = { do: 'fact', kind: 'role', name: 'Potter', employer: 'Northwind', from: '2019' } as const;
    write(home, db => linkCareerNodes({ fromId: id, toId: south, relation: 'role_at' }, { db }));
    offer(change);
    accept(home, [waiting()[0]!.id], { change: { ...change, employer: null } });
    expect(links(id)).toEqual([south]);
    const skill = write(home, db => { const made = upsertCareerNode({ kind: 'skill', name: 'Woodfiring' }, { db }).id; linkCareerNodes({ fromId: made, toId: north, relation: 'part_of' }, { db }); return made; });
    offer({ ...fact, employer: 'Northwind' } as Change);
    accept(home, [waiting()[0]!.id], { change: { ...fact, employer: null } as never });
    expect(links(skill)).toEqual([north]);
});
const filed = (id: number) => read(db => db.prepare('SELECT name,summary,valid_from,valid_to FROM career_nodes WHERE id=?').get(id));
it('an unclear ask that is changed into a confirmed fact takes none of its details away', () => {
    const { id, south } = linked('project');
    addOwnFact(home, { do: 'fact', kind: 'project', name: 'Potter', employer: 'Southwind' });
    offer({ do: 'fact', kind: 'project', name: 'Potter' });
    expect(south).toBeGreaterThan(0);
    accept(home, [waiting()[0]!.id], { change: { do: 'fact', kind: 'project', name: 'Potter', employer: 'Northwind' } });
    expect(filed(id)).toEqual({ name: 'Potter', summary: 'Threw pots', valid_from: '2019', valid_to: '2021' });
});
it('an unclear ask that is changed into an unconfirmed fact fills it in and keeps the rest', () => {
    const { id } = linked('project');
    write(home, db => db.prepare("UPDATE career_nodes SET confirmation_state='proposed' WHERE id=?").run(id));
    addOwnFact(home, { do: 'fact', kind: 'project', name: 'Potter', employer: 'Southwind' });
    offer({ do: 'fact', kind: 'project', name: 'Potter' });
    accept(home, [waiting()[0]!.id], { change: { do: 'fact', kind: 'project', name: 'Potter', employer: 'Northwind', summary: 'Glazed pots' } });
    expect(filed(id)).toEqual({ name: 'Potter', summary: 'Glazed pots', valid_from: '2019', valid_to: '2021' });
});
it.each(['role', 'project'] as const)('changing the employer of a %s moves its link, and taking the yes back restores it', kind => {
    const { id, north, south } = linked(kind), change = { do: 'fact', kind, name: 'Potter', employer: 'Northwind', from: '2019' } as Change;
    offer(change);
    const row = waiting()[0]!;
    expect(read(db => employerOf(id, factIdentities(db)))).toBe('Northwind');
    accept(home, [row.id], { change: { ...change, employer: 'Southwind' } as Change });
    expect(links(id)).toEqual([south]);
    takeBack(home, row.id);
    expect(links(id)).toEqual([north]);
    accept(home, [row.id], { change: { ...change, employer: 'Southwind' } as Change });
    expect(links(id)).toEqual([south]);
    offer({ ...change, employer: 'Southwind' } as Change, 'fiction:later');
    expect(read(db => employerOf(id, factIdentities(db)))).toBe('Southwind');
    expect(accept(home, [waiting()[0]!.id])[0]!.link).toBe(`sosia:fact/${id}`);
});
it('an employer that is not on file closes the old link, makes a proposed employer with an edge, and an emptied one is taken away', () => {
    const { id, north } = linked(), change = { do: 'fact', kind: 'role', name: 'Potter', employer: 'Northwind', from: '2019' } as const;
    offer(change);
    const ask = waiting()[0]!.id;
    accept(home, [ask], { change: { ...change, employer: 'Eastwind' } });
    const eastwind = read(db => db.prepare("SELECT id, confirmation_state FROM career_nodes WHERE kind='employer' AND name='Eastwind'").get() as { id: number; confirmation_state: string });
    expect(eastwind).toMatchObject({ confirmation_state: 'proposed' });
    expect(links(id)).toEqual([eastwind.id]);
    expect(read(db => employerOf(id, factIdentities(db)))).toBe('Eastwind');
    takeBack(home, ask);
    expect(links(id)).toEqual([north]);
    expect(read(db => db.prepare("SELECT id FROM career_nodes WHERE kind='employer' AND name='Eastwind'").all())).toEqual([]);
    accept(home, [ask], { change: { ...change, employer: null } });
    expect(links(id)).toEqual([]);
    expect(read(db => employerOf(id, factIdentities(db)))).toBeNull();
    takeBack(home, ask);
    expect(read(db => employerOf(id, factIdentities(db)))).toBe('Northwind');
    accept(home, [ask], { change: { do: 'fact', kind: 'role', name: 'Potter', from: '2019' } });
    expect(links(id)).toEqual([north]);
});
it('a later yes to the fact does not reopen a level, a test or a source that was refused', () => {
    const level = { do: 'level', kind: 'skill', name: 'Woodfiring', level: 'expert' } as const, exam = { ...level, do: 'test', test: 'Kiln exam' } as const;
    addOwnFact(home, fact, { now: '2020-01-01T00:00:00Z' });
    offer(level); offer(exam); offer(fact, 'fiction:b');
    refuse(home, waiting().map(row => row.id), { now: '2021-01-01T00:00:00Z' });
    offer(fact, 'fiction:c');
    accept(home, [waiting()[0]!.id], { now: '2022-01-01T00:00:00Z' });
    expect([offer(level, 'fiction:d'), offer(exam, 'fiction:d'), offer(fact, 'fiction:b')]).toEqual(['seen', 'seen', 'seen']);
});
it.each(['owner_confirmed', 'proposed'] as const)('an unclear ask never gives a %s fact an end before its start', state => {
    const { id } = linked('project');
    write(home, db => db.prepare('UPDATE career_nodes SET confirmation_state=?,valid_from=?,valid_to=NULL WHERE id=?').run(state, '2022', id));
    addOwnFact(home, { do: 'fact', kind: 'project', name: 'Potter', employer: 'Southwind', from: '2020' });
    offer({ do: 'fact', kind: 'project', name: 'Potter', to: '2020' });
    expect(() => accept(home, [waiting()[0]!.id], { change: { do: 'fact', kind: 'project', name: 'Potter', employer: 'Northwind', to: '2020' } })).toThrow(/on file from 2022/);
    expect(filed(id)).toMatchObject({ valid_from: '2022', valid_to: null });
    expect(waiting()).toHaveLength(1);
});
it('a level or test refused before the skill was confirmed stays refused after another level is', () => {
    const level = (name: string) => ({ do: 'level', kind: 'skill', name: 'Woodfiring', level: name }) as Change;
    const exam = { ...level('expert'), do: 'test', test: 'Kiln exam' } as Change;
    offer(level('expert')); offer(exam);
    refuse(home, waiting().map(row => row.id), { now: '2021-01-01T00:00:00Z' });
    offer(level('intermediate'), 'fiction:c');
    accept(home, [waiting()[0]!.id], { now: '2022-01-01T00:00:00Z' });
    expect([offer(level('expert'), 'fiction:d'), offer(exam, 'fiction:d')]).toEqual(['seen', 'seen']);
    write(home, db => db.prepare("UPDATE suggestions SET undo=json_set(undo,'$.refusal.whole',json('true')) WHERE state='no'").run());
    expect([offer(level('expert'), 'fiction:e'), offer(exam, 'fiction:e')]).toEqual(['seen', 'seen']);
});
it('an employer is not changed into one that has the same role under an older key', () => {
    const ids = write(home, db => ['Northwind', 'Southwind'].map(employer => {
        const e = upsertCareerNode({ kind: 'employer', name: employer }, { db });
        const n = upsertCareerNode({ kind: 'role', name: 'Potter', identityKey: `old:${employer}`, validFrom: '2019' }, { db });
        linkCareerNodes({ fromId: n.id, toId: e.id, relation: 'role_at' }, { db });
        return n.id;
    }));
    offer(potter({ employer: 'Northwind', from: '2019' }));
    const before = links(ids[0]!);
    expect(() => accept(home, [waiting()[0]!.id], { change: potter({ employer: 'Southwind', from: '2019' }) })).toThrow(/already identify another fact/);
    expect(links(ids[0]!)).toEqual(before);
});

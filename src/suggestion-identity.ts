// Matching is centralized here. Titles are words, never parsed for an employer.
import type { DatabaseSync } from 'node:sqlite';
import { careerNodeKey } from './graph/index.ts';
import { datesOf } from './graph/dates.ts';
import { certificateKey, sameCertificate, type CertificateIdentity } from './certificates.ts';
import type { Change } from './record.ts';
const SCOPED = new Set(['role', 'project', 'outcome']);
export interface Identity {
    kind: Change['kind'];
    key: string;
    employer: string | null;
    start: string | null;
}
export function suggestionIdentity(change: Change, facts?: FactIdentities): Identity {
    const employer = change.do === 'fact' && SCOPED.has(change.kind) ? change.employer : undefined;
    const key = employer ? careerNodeKey('employer', employer) : null;
    return { kind: change.kind, key: careerNodeKey(change.kind, change.name), employer: key ? facts?.employerKeys.get(key) ?? key : null, start: change.kind === 'role' && change.do === 'fact' ? change.from ?? null : null };
}
export const identityKey = (id: Identity): string => JSON.stringify([id.kind, id.key, id.employer, id.start]);
export const suggestionKey = (change: Change, facts?: FactIdentities): string => identityKey(suggestionIdentity(change, facts));
export const graphKey = (change: Change): string => { const id = suggestionIdentity(change); return id.employer || id.start ? `scope:${identityKey(id)}` : id.key; };
export type FactRow = {
    id: number;
    kind: Change['kind'];
    key: string;
    name: string;
    attributes: string;
    valid_from: string | null;
    valid_to: string | null;
    invalidated_at: string | null;
    confirmation_state: string;
    summary: string | null;
    said_at: string | null;
};
type Entry = {
    row: FactRow;
    identity: Identity;
};
export interface FactIdentities {
    entries: Entry[];
    byKey: Map<string, Entry[]>;
    byId: Map<number, Entry[]>;
    employerKeys: Map<string, string>;
}
export function factIdentities(db: DatabaseSync): FactIdentities {
    const rows = db.prepare('SELECT n.*, y.said_at FROM career_nodes n LEFT JOIN owner_yes y ON y.node_id=n.id').all() as FactRow[];
    const employerKeys = new Map<string, string>();
    for (const row of rows.filter(r => r.kind === 'employer')) {
        const attr = JSON.parse(row.attributes), aliases = Array.isArray(attr.aliases) ? attr.aliases : [];
        for (const name of [row.name, ...aliases])
            if (typeof name === 'string')
                employerKeys.set(careerNodeKey('employer', name), `node:${row.id}`);
    }
    const employers = new Map<number, string[]>();
    for (const row of db.prepare("SELECT e.from_id,e.to_id FROM career_edges e JOIN career_nodes n ON n.id=e.to_id WHERE e.relation IN ('part_of','role_at') AND n.kind='employer' AND e.invalidated_at IS NULL").all() as Array<{
        from_id: number;
        to_id: number;
    }>) {
        const list = employers.get(row.from_id) ?? [];
        list.push(`node:${row.to_id}`);
        employers.set(row.from_id, list);
    }
    const facts: FactIdentities = { entries: [], byKey: new Map(), byId: new Map(), employerKeys };
    for (const row of rows) {
        const attr = JSON.parse(row.attributes);
        const identity = suggestionIdentity({ do: 'fact', kind: row.kind, name: row.name, employer: attr.suggestionEmployer, from: row.valid_from ?? undefined }, facts);
        const storedEmployer=typeof attr.suggestionEmployerId==='number' && rows.some(n=>n.id===attr.suggestionEmployerId&&n.kind==='employer') ? `node:${attr.suggestionEmployerId}` : identity.employer;
        const scopes = SCOPED.has(row.kind) ? employers.get(row.id) ?? [storedEmployer] : [null];
        for (const employer of new Set(scopes)) {
            const entry = { row, identity: { ...identity, employer } };
            facts.entries.push(entry);
            const byId = facts.byId.get(row.id) ?? [];
            byId.push(entry);
            facts.byId.set(row.id, byId);
            const key = `${identity.kind}:${identity.key}`, byKey = facts.byKey.get(key) ?? [];
            byKey.push(entry);
            facts.byKey.set(key, byKey);
        }
    }
    return facts;
}
export const sameStart = (a: string | null, b: string | null): boolean => !a || !b || a.slice(0, Math.min(a.length, b.length)) === b.slice(0, Math.min(a.length, b.length));
export function certificateIdentity(row: Pick<FactRow, 'name' | 'attributes' | 'valid_from' | 'valid_to'>): CertificateIdentity {
    const attributes=JSON.parse(row.attributes);
    const dates=datesOf({kind:'certification',validFrom:row.valid_from,validTo:row.valid_to,attributes});
    return {name:row.name, ...(typeof attributes.issuer==='string'?{issuer:attributes.issuer}:{}), ...(typeof attributes.credentialId==='string'?{credentialId:attributes.credentialId}:{}), ...(dates.from?{from:dates.from}:{}), ...(dates.to?{to:dates.to}:{})};
}
export function matchingFacts(change: Change, facts: FactIdentities): FactRow[] {
    const wanted = suggestionIdentity(change, facts);
    if (change.kind === 'certification')
        return facts.entries.filter(e => e.row.kind === 'certification' && sameCertificate(change.do === 'fact' ? change : { name: change.name }, certificateIdentity(e.row))).map(e => e.row);
    const candidates = facts.byKey.get(`${wanted.kind}:${wanted.key}`) ?? [];
    const compatible = candidates.filter(({ identity: id }) => (!wanted.employer || !id.employer || id.employer === wanted.employer) && sameStart(id.start, wanted.start));
    return [...new Map(compatible.map(e => [e.row.id, e.row])).values()];
}
export function matchingFact(change: Change, facts: FactIdentities): FactRow | undefined { const rows = matchingFacts(change, facts); return rows.length === 1 ? rows[0] : undefined; }
/** Active certificates, including legacy keys and written dates. */
export function activeCertificates(db: DatabaseSync): Array<CertificateIdentity & {
    key: string;
}> {
    return (db.prepare("SELECT key, name, attributes, valid_from, valid_to FROM career_nodes WHERE kind = 'certification' AND invalidated_at IS NULL").all() as Array<{
        key: string;
        name: string;
        attributes: string;
        valid_from: string | null;
        valid_to: string | null;
    }>).map((node) => {
        return {key:node.key,...certificateIdentity(node)};
    });
}
/** The graph key used by a suggestion and the waiting list's conflict lookup. */
export function changeKey(change: Change, db?: DatabaseSync, facts?: FactIdentities): string | null {
    if (change.kind !== "certification")
        return db ? matchingFact(change, facts ?? factIdentities(db))?.key ?? graphKey(change) : graphKey(change);
    if (!db)
        return change.do === "fact" ? certificateKey(change) : null;
    const matches = matchingFacts(change, facts ?? factIdentities(db)).filter(node => !node.invalidated_at);
    if (matches.length === 1)
        return matches[0]!.key;
    if (change.do !== "fact")
        return null;
    const base = certificateKey(change);
    let key = base;
    for (let suffix = 2; db.prepare("SELECT 1 FROM career_nodes WHERE kind = 'certification' AND key = ?").get(key); suffix++)
        key = `${base}:${suffix}`;
    return key;
}
/** Coarse bucket only; callers still compare full identities at shared precision. */
export function suggestionBucket(change: Change, facts: FactIdentities): string { return identityKey({ ...suggestionIdentity(change, facts), start: null }); }
export function sameSuggestionIdentity(a: Change, b: Change, facts: FactIdentities): boolean {
    if (a.kind === 'certification' && b.kind === 'certification')
        return sameCertificate(a.do === 'fact' ? a : { name: a.name }, b.do === 'fact' ? b : { name: b.name });
    const x = suggestionIdentity(a, facts), y = suggestionIdentity(b, facts);
    return x.kind === y.kind && x.key === y.key && x.employer === y.employer && sameStart(x.start, y.start);
}

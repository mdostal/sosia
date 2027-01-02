// Matching is centralized here. Titles are words, except the one glued-title
// rule for older LinkedIn roles ("<title> at <employer>" on the last whole-word
// "at"): it matches a role with that title and employer only when one is on
// file or waits, never renames any fact on file, and never guesses.
import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { careerNodeKey } from './graph/index.ts';
import { datesOf, readWrittenDate } from './graph/dates.ts';
import { certificateKey, certificateNameKey, sameCertificate, type CertificateIdentity } from './certificates.ts';
import type { Change } from './record.ts';
import { sameTie, tieKey, type Tie } from './ties.ts';
import { edgesShown, factHidden, statesFor } from './state.ts';
export const SCOPED = new Set(['role', 'project', 'outcome']);
export interface Identity {
    kind: Change['kind'];
    key: string;
    employer: string | null;
    start: string | null;
}
/** Interpret old written dates without rewriting the kept suggestion. */
export function normalizedDates(change: Change): Change {
    if (change.do !== 'fact')
        return change;
    const result = { ...change };
    for (const field of ['from', 'to'] as const) {
        const read = readWrittenDate(result[field]);
        if (read && 'at' in read)
            result[field] = read.at;
        else
            delete result[field];
    }
    return result;
}
const GLUED_AT = /(?<=\s)at(?=\s)/gi;
/**
 * Splits an older glued role name ("<title> at <employer>") on the last whole-word
 * "at" surrounded by whitespace. Only used when a matching role/employer is on file
 * or waits — never to invent an employer or rename a fact.
 */
export function splitGluedRole(name: string): { title: string; employer: string } | null {
    const trimmed = name.trim();
    if (trimmed.length < 6)
        return null;
    let lastAt = -1;
    for (const match of trimmed.matchAll(GLUED_AT))
        lastAt = match.index!;
    if (lastAt < 0)
        return null;
    const title = trimmed.slice(0, lastAt).trim();
    const employer = trimmed.slice(lastAt + 2).trim();
    return title && employer ? { title, employer } : null;
}
export function gluedRoleIdentity(change: Change, facts?: FactIdentities): Identity | null {
    if (change.kind !== 'role' || (change.do === 'fact' && change.employer))
        return null;
    const parts = splitGluedRole(change.name);
    if (!parts)
        return null;
    const key = careerNodeKey('role', parts.title);
    const rawEmployer = careerNodeKey('employer', parts.employer);
    if (!key || !rawEmployer)
        return null;
    return {
        kind: 'role',
        key,
        employer: facts?.employerKeys.get(rawEmployer) ?? rawEmployer,
        start: change.do === 'fact' ? (normalizedDates(change) as typeof change).from ?? null : null,
    };
}
export function suggestionIdentity(change: Change, facts?: FactIdentities): Identity {
    const employer = change.do === 'fact' && SCOPED.has(change.kind) ? change.employer : undefined;
    const key = employer ? careerNodeKey('employer', employer) : null;
    return { kind: change.kind, key: careerNodeKey(change.kind, change.name), employer: key ? facts?.employerKeys.get(key) ?? key : null, start: change.kind === 'role' && change.do === 'fact' ? (normalizedDates(change) as typeof change).from ?? null : null };
}
export const identityKey = (id: Identity): string => JSON.stringify([id.kind, id.key, id.employer, id.start]);
export const suggestionKey = (change: Change, facts?: FactIdentities): string => identityKey(suggestionIdentity(change, facts));
/**
 * One-way print of what a suggestion says (kind and folded names only, never a plain name or source).
 * Stored in `undone.print` (D51, D52, rt-67). Stable across employer creation; aliases, glued roles
 * and undated ties are matched alongside this print via `saysTheSame` / `sameTie` (D82).
 */
export function undonePrint(change: Change): string {
    let payload: unknown;
    switch (change.do) {
        case 'tie':
            payload = ['tie', tieKey(change)];
            break;
        case 'fact':
            if (change.kind === 'certification') {
                payload = ['fact', 'certification', certificateKey(normalizedDates(change) as Extract<Change, { do: 'fact' }>)];
            } else {
                const id = suggestionIdentity(change);
                payload = ['fact', id.kind, id.key, id.employer, id.start];
            }
            break;
        case 'level':
            payload = ['level', change.kind, careerNodeKey(change.kind, change.name), change.level];
            break;
        case 'test':
            payload = ['test', change.kind, careerNodeKey(change.kind, change.name), change.level, change.test];
            break;
        case 'evidence':
            payload = ['evidence', change.kind, careerNodeKey(change.kind, change.name), change.stance];
            break;
        case 'facet':
            payload = ['facet', change.kind, careerNodeKey(change.kind, change.name), change.facet, change.value];
            break;
    }
    return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}
/** The name of what a claim is about, folded as the comparisons below fold it: two claims with another one never say the same. */
export function namedKey({ kind, name }: Change | Tie, facts: FactIdentities): string {
    const key = kind === 'certification' ? certificateNameKey(name) : careerNodeKey(kind, name);
    return `${kind}:${kind === 'employer' ? facts.employerKeys.get(key) ?? key : key}`;
}
/** What is claimed of it, the kind of change first. A summary, the dates and the skills of a fact are its wording. */
const claimed = (change: Change): string => JSON.stringify([change.do, ...(change.do === 'level' ? [change.level] : change.do === 'test' ? [change.level, change.test] : change.do === 'evidence' ? [change.stance] : change.do === 'facet' ? [change.facet, change.value] : [])]);
/**
 * Whether two suggestions say the same, for what the owner undid: forgetting asks it (forget-twin.ts), and so must the
 * rules of a pass. A tie is compared whole, with sameTie; every other claim is about the same thing by
 * sameSuggestionIdentity, and claims the same of it. That one alone also puts a no beside the fact it denies, which is
 * what its callers need. One more difference, on purpose: an employer under its other name on file is the same here,
 * as it is for a tie and for a job there. There it is not, because it decides what a no covers: a no to one spelling
 * of an employer is no no to the employer. Compare pairs; never group by it.
 */
export function saysTheSame(a: Change | Tie, b: Change | Tie, facts: FactIdentities): boolean {
    if (a.do === 'tie' || b.do === 'tie')
        return a.do === 'tie' && b.do === 'tie' && sameTie(a, b, facts);
    if (claimed(a) !== claimed(b))
        return false;
    return a.kind === 'employer' ? namedKey(a, facts) === namedKey(b, facts) : sameSuggestionIdentity(a, b, facts);
}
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
    gluedByKey?: Map<string, Entry[]>;
    employerKeys: Map<string, string>;
    /** Active `drop_id`s joined into another fact (never treated as owner refusals). */
    joinedDrops?: Set<number>;
    /** Active `drop_id -> final keep_id` mapping. */
    joinedTo?: Map<number, number>;
    /** `${kind}:${dropKey}` -> Set of `keep_id`s matched via an active join (never renamed on unedited accept). */
    joinedAliasOf?: Map<string, Set<number>>;
    /**
     * Whether a fact was known only from held sources when this was read. It is no match for anything the owner sees
     * or says: a yes makes a fact of its own beside it, and same-name.ts asks whether the two are one once the source
     * is let go. A fact made after the read is never one.
     */
    hidden: (id: number) => boolean;
    /** Whether the owner said no to a fact when this was read, withdrawn or not. A certificate like that is no match for a new yes. */
    denied: (id: number) => boolean;
    /** The folded names only held employers have, aliases too, each with one's id: a fact that carries one has no employer that is known. */
    heldEmployerNames: ReadonlyMap<string, number>;
}
function parseAttr(raw: string): Record<string, unknown> {
    if (raw === '{}') return {};
    try {
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
    } catch {
        return {};
    }
}
export function factIdentities(db: DatabaseSync, shows?: (edgeId: number) => boolean, states = statesFor(db)): FactIdentities {
    shows ??= edgesShown(db, 'owner', undefined, states);
    const rows = db.prepare('SELECT n.id, n.kind, n.key, n.name, n.attributes, n.valid_from, n.valid_to, n.invalidated_at, n.confirmation_state, n.summary, y.said_at FROM career_nodes n LEFT JOIN owner_yes y ON y.node_id=n.id').all() as FactRow[];
    const rowsById = new Map<number, FactRow>(rows.map(r => [r.id, r]));
    const hidden = (id: number): boolean => rowsById.has(id) && factHidden(states, id);
    const denied = (id: number): boolean => rowsById.has(id) && states({ nodeId: id }).state === 'denied';
    const joinedTo = new Map<number, number>();
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'joins'").get()) {
        const direct = new Map<number, number>();
        for (const j of db.prepare('SELECT drop_id, keep_id FROM joins WHERE undone_at IS NULL ORDER BY id').all() as Array<{ drop_id: number; keep_id: number }>) {
            direct.set(Number(j.drop_id), Number(j.keep_id));
        }
        for (const dropId of direct.keys()) {
            let cur = dropId, target: number | null = null;
            const seen = new Set<number>([dropId]);
            while (direct.has(cur)) {
                const next = direct.get(cur)!;
                if (seen.has(next)) break;
                seen.add(next);
                target = next;
                cur = next;
            }
            if (target !== null && rowsById.has(target)) joinedTo.set(dropId, target);
        }
    }
    const joinedDrops = new Set<number>(joinedTo.keys());
    const joinedAliasOf = new Map<string, Set<number>>();
    const noteJoinAlias = (aliasKey: string, keepId: number): void => {
        let set = joinedAliasOf.get(aliasKey);
        if (!set) { set = new Set(); joinedAliasOf.set(aliasKey, set); }
        set.add(keepId);
    };

    const employerKeys = new Map<string, string>(), heldEmployerNames = new Map<string, number>();
    const employerRows = rows.filter(r => r.kind === 'employer');
    for (const row of employerRows) {
        // A held employer gives its names to nobody. One the owner withdrew keeps them: that was a no, and a no stands.
        if (joinedTo.has(row.id)) continue;
        const attr = parseAttr(row.attributes), aliases = Array.isArray(attr.aliases) ? attr.aliases : [];
        const held = !row.invalidated_at && hidden(row.id);
        for (const name of [row.name, ...aliases]) {
            if (typeof name !== 'string') continue;
            if (held) heldEmployerNames.set(careerNodeKey('employer', name), row.id);
            else employerKeys.set(careerNodeKey('employer', name), `node:${row.id}`);
        }
    }
    for (const row of employerRows) {
        const target = joinedTo.get(row.id);
        if (target === undefined || hidden(target)) continue;
        const attr = parseAttr(row.attributes), aliases = Array.isArray(attr.aliases) ? attr.aliases : [];
        for (const name of [row.name, ...aliases]) {
            if (typeof name !== 'string') continue;
            const key = careerNodeKey('employer', name);
            if (!employerKeys.has(key)) employerKeys.set(key, `node:${target}`);
            noteJoinAlias(`employer:${key}`, target);
        }
    }
    for (const key of employerKeys.keys()) heldEmployerNames.delete(key);
    // A held or denied edge names no employer: not on a card, not in a question, and not as the reason one is asked. Whoever decides reads the same.
    const employers = new Map<number, string[]>();
    for (const row of db.prepare("SELECT e.id,e.from_id,e.to_id FROM career_edges e JOIN career_nodes n ON n.id=e.to_id WHERE e.relation IN ('part_of','role_at') AND n.kind='employer' AND e.invalidated_at IS NULL").all() as Array<{
        id: number;
        from_id: number;
        to_id: number;
    }>) {
        if (!shows(row.id)) continue;
        const list = employers.get(row.from_id) ?? [];
        list.push(`node:${row.to_id}`);
        employers.set(row.from_id, list);
    }
    const facts: FactIdentities = { entries: [], byKey: new Map(), byId: new Map(), gluedByKey: new Map(), employerKeys, joinedDrops, joinedTo, joinedAliasOf, hidden, denied, heldEmployerNames };
    for (const row of rows) {
        const attr = parseAttr(row.attributes);
        const identity = suggestionIdentity({ do: 'fact', kind: row.kind, name: row.name, employer: typeof attr.suggestionEmployer === 'string' ? attr.suggestionEmployer : undefined, from: datesOf({ kind: row.kind, validFrom: row.valid_from, validTo: row.valid_to, attributes: attr }).from ?? undefined }, facts);
        const rawEmpId = typeof attr.suggestionEmployerId === 'number' ? (joinedTo.get(attr.suggestionEmployerId) ?? attr.suggestionEmployerId) : null;
        const storedEmployer = rawEmpId !== null && rowsById.get(rawEmpId)?.kind === 'employer' && !hidden(rawEmpId) ? `node:${rawEmpId}` : identity.employer !== null && heldEmployerNames.has(identity.employer) ? null : identity.employer;
        const scopes = SCOPED.has(row.kind) ? employers.get(row.id) ?? [storedEmployer] : [null];
        const glued = row.kind === 'role' ? gluedRoleIdentity({ do: 'fact', kind: 'role', name: row.name }, facts) : null;
        for (const employer of new Set(scopes)) {
            const entry = { row, identity: { ...identity, employer } };
            facts.entries.push(entry);
            const byId = facts.byId.get(row.id) ?? [];
            byId.push(entry);
            facts.byId.set(row.id, byId);
            const key = `${identity.kind}:${identity.key}`, byKey = facts.byKey.get(key) ?? [];
            byKey.push(entry);
            facts.byKey.set(key, byKey);
            if (glued && (employer === null || employer === glued.employer)) {
                const gluedEntries = facts.gluedByKey!.get(glued.key) ?? [];
                gluedEntries.push({ row, identity: { ...identity, key: glued.key, employer: glued.employer } });
                facts.gluedByKey!.set(glued.key, gluedEntries);
            }
        }
    }
    // Map every actively joined drop's name onto its kept fact so later suggestions, ties and papers find `keep` without renaming it.
    for (const [dropId, keepId] of joinedTo) {
        const dropRow = rowsById.get(dropId);
        const keepEntries = facts.byId.get(keepId);
        if (!dropRow || !keepEntries?.length) continue;
        const dropKey = careerNodeKey(dropRow.kind, dropRow.name);
        const aliasMapKey = `${dropRow.kind}:${dropKey}`;
        const list = facts.byKey.get(aliasMapKey) ?? [];
        for (const keepEntry of keepEntries) {
            if (!list.some(e => e.row.id === keepEntry.row.id && e.identity.employer === keepEntry.identity.employer)) {
                list.push({ row: keepEntry.row, identity: { ...keepEntry.identity, key: dropKey } });
            }
        }
        facts.byKey.set(aliasMapKey, list);
        noteJoinAlias(aliasMapKey, keepId);
        if (dropRow.kind === 'role') {
            const dropGlued = gluedRoleIdentity({ do: 'fact', kind: 'role', name: dropRow.name }, facts);
            if (dropGlued) {
                const gluedList = facts.gluedByKey!.get(dropGlued.key) ?? [];
                for (const keepEntry of keepEntries) {
                    const emp = keepEntry.identity.employer ?? dropGlued.employer;
                    if (!gluedList.some(e => e.row.id === keepEntry.row.id && e.identity.employer === emp)) {
                        gluedList.push({ row: keepEntry.row, identity: { ...keepEntry.identity, key: dropGlued.key, employer: emp } });
                    }
                }
                facts.gluedByKey!.set(dropGlued.key, gluedList);
                noteJoinAlias(`role:${dropGlued.key}`, keepId);
            }
        }
    }
    return facts;
}
/** The first and the last day a date can mean: `2019` is any day of that year. */
export const firstDay = (date: string): string => `${date}${'-01-01'.slice(date.length - 4)}`;
export const lastDay = (date: string): string => `${date}${'-12-31'.slice(date.length - 4)}`;
type Dates = { from?: string | null | undefined; to?: string | null | undefined };
/** Two stays: both have a start and an end, and no day is in both. A date that is not known never sets them apart. */
export function datesApart(a: Dates, b: Dates): boolean {
    return !!a.from && !!a.to && !!b.from && !!b.to && (lastDay(a.to) < firstDay(b.from) || lastDay(b.to) < firstDay(a.from));
}
export const startsMeet = (a: string, b: string): boolean => a.slice(0, Math.min(a.length, b.length)) === b.slice(0, Math.min(a.length, b.length));
/** No date is unknown, not equal: a role with a start and one without are the same only when the owner says so. */
const sameStart = (a: string | null, b: string | null): boolean => a === null || b === null ? a === b : startsMeet(a, b);
const maybeSameStart = (a: string | null, b: string | null): boolean => a === null || b === null || startsMeet(a, b);
/** Evidence and levels have no field for a start, so they do not say that it is unknown. */
const saysStart = (change: Change): boolean => change.do === 'fact';
export function certificateIdentity(row: Pick<FactRow, 'name' | 'attributes' | 'valid_from' | 'valid_to'>): CertificateIdentity {
    const attributes=JSON.parse(row.attributes);
    const dates=datesOf({kind:'certification',validFrom:row.valid_from,validTo:row.valid_to,attributes});
    return {name:row.name, ...(typeof attributes.issuer==='string'?{issuer:attributes.issuer}:{}), ...(typeof attributes.credentialId==='string'?{credentialId:attributes.credentialId}:{}), ...(dates.from?{from:dates.from}:{}), ...(dates.to?{to:dates.to}:{})};
}
/**
 * The facts on file a suggestion is about. `sure`: name, employer and start
 * agree. `maybe`: also those where only a start is missing on one side; the
 * owner is asked which it is. Withdrawn facts take part only when asked for, and so do held ones (FactIdentities.hidden):
 * only a rule that stays silent about them may ask. A certificate the owner said no to counts as withdrawn: a yes never
 * brings its details back, it makes a new one.
 */
export function factMatches(change: Change, facts: FactIdentities, opts: { withdrawn?: boolean; held?: boolean } = {}): { sure: FactRow[]; maybe: FactRow[] } {
    const here = (row: FactRow): boolean => !facts.joinedDrops?.has(row.id) && (!!opts.withdrawn || !row.invalidated_at) && (!!opts.held || !facts.hidden(row.id));
    if (change.kind === 'certification') {
        const wanted = change.do === 'fact' ? normalizedDates(change) as CertificateIdentity : { name: change.name };
        const sure = facts.entries.filter(e => e.row.kind === 'certification' && sameCertificate(wanted, certificateIdentity(e.row)) && here(e.row) && (!!opts.withdrawn || !facts.denied(e.row.id))).map(e => e.row);
        return { sure, maybe: sure };
    }
    const wanted = suggestionIdentity(change, facts);
    const direct = (facts.byKey.get(`${wanted.kind}:${wanted.key}`) ?? []).filter(({ row, identity: id }) => (!wanted.employer || !id.employer || id.employer === wanted.employer) && (!saysStart(change) || maybeSameStart(id.start, wanted.start)) && here(row));
    const gluedOnFile = wanted.kind === 'role' && wanted.employer
        ? (facts.gluedByKey?.get(wanted.key) ?? []).filter(({ row, identity: id }) => id.employer === wanted.employer && (!saysStart(change) || maybeSameStart(id.start, wanted.start)) && here(row))
        : [];
    const glued = gluedRoleIdentity(change, facts);
    const splitOnFile = glued
        ? (facts.byKey.get(`role:${glued.key}`) ?? []).filter(({ row, identity: id }) => id.employer === glued.employer && (!saysStart(change) || maybeSameStart(id.start, glued.start)) && here(row))
        : [];
    const maybe = [...direct, ...gluedOnFile, ...splitOnFile];
    const rowsOf = (entries: Entry[]): FactRow[] => [...new Map(entries.map(e => [e.row.id, e.row])).values()];
    return { sure: rowsOf(maybe.filter(e => !saysStart(change) || sameStart(e.identity.start, wanted.start))), maybe: rowsOf(maybe) };
}
/** The held facts a yes to this stands beside, by id. Kept with the yes, never shown. */
export function heldBeside(change: Change, facts: FactIdentities): number[] {
    const ids = new Set(factMatches(change, facts, { held: true }).maybe.filter(row => facts.hidden(row.id)).map(row => row.id));
    const named = change.kind === 'employer' ? facts.heldEmployerNames.get(careerNodeKey('employer', change.name)) : undefined;
    if (named !== undefined) ids.add(named);
    return [...ids];
}
/** The one fact on file this is about, when that is certain. */
export function matchingFact(change: Change, facts: FactIdentities): FactRow | undefined { const { sure } = factMatches(change, facts); return sure.length === 1 ? sure[0] : undefined; }
/** The facts the owner has to choose from; empty when it is clear which one it is, or that it is a new one. */
export function factChoices(change: Change, facts: FactIdentities): FactRow[] {
    const { sure, maybe } = factMatches(change, facts);
    return sure.length === 1 ? [] : sure.length ? sure : maybe;
}
/** The employer a fact on file belongs to, through its links first. A name when the employer is on file. */
export function employerOf(id: number, facts: FactIdentities): string | null {
    const entry = facts.byId.get(id)?.[0], key = entry?.identity.employer;
    if (!entry || !key)
        return null;
    if (key.startsWith('node:') && facts.hidden(Number(key.slice(5))))
        return null;
    return key.startsWith('node:') ? facts.byId.get(Number(key.slice(5)))?.[0]?.row.name ?? null : JSON.parse(entry.row.attributes).suggestionEmployer ?? key;
}
/** Active certificates, including legacy keys and written dates. One known only from held sources, or denied, is not among them. */
export function activeCertificates(db: DatabaseSync, states = statesFor(db)): Array<CertificateIdentity & {
    key: string;
}> {
    return (db.prepare("SELECT id, key, name, attributes, valid_from, valid_to FROM career_nodes WHERE kind = 'certification' AND invalidated_at IS NULL").all() as Array<{
        id: number;
        key: string;
        name: string;
        attributes: string;
        valid_from: string | null;
        valid_to: string | null;
    }>).filter((node) => !factHidden(states, node.id) && states({ nodeId: node.id }).state !== 'denied').map((node) => {
        return {key:node.key,...certificateIdentity(node)};
    });
}
/** The graph key used by a suggestion and the waiting list's conflict lookup. */
export function changeKey(change: Change, db?: DatabaseSync, known?: FactIdentities): string | null {
    if (!db)
        return change.kind !== 'certification' ? graphKey(change) : change.do === 'fact' ? certificateKey(change) : null;
    const facts = known ?? factIdentities(db);
    const match = matchingFact(change, facts);
    if (match)
        return match.key;
    if (change.kind !== 'certification') {
        // The owner's yes can bring back a withdrawn fact, when nothing on file is this one.
        const { sure } = factMatches(change, facts, { withdrawn: true });
        return sure.length === 1 ? sure[0]!.key : freeKey(change, db);
    }
    return change.do === 'fact' ? freeKey(change, db) : null;
}
/** Whether a stored key is this one, or this one with the number freeKey gave it beside another fact. */
export const isKeyOf = (key: string, base: string): boolean => key === base || (key.startsWith(`${base}:`) && /^\d+$/.test(key.slice(base.length + 1)));
/** A key for a new fact; one that another fact holds is never shared. */
export function freeKey(change: Change, db: DatabaseSync): string {
    const base = change.kind === 'certification' && change.do === 'fact' ? certificateKey(change) : graphKey(change);
    let key = base;
    for (let suffix = 2; db.prepare('SELECT 1 FROM career_nodes WHERE kind = ? AND key = ?').get(change.kind, key); suffix++)
        key = `${base}:${suffix}`;
    return key;
}
/** Coarse bucket only; callers still compare full identities at shared precision. */
export function suggestionBucket(change: Change, facts: FactIdentities): string { return identityKey({ ...suggestionIdentity(change, facts), start: null }); }
export function sameSuggestionIdentity(a: Change, b: Change, facts: FactIdentities): boolean {
    if (a.do === 'tie' || b.do === 'tie')
        return false;
    if (a.kind === 'certification' && b.kind === 'certification')
        return sameCertificate(a.do === 'fact' ? normalizedDates(a) as CertificateIdentity : { name: a.name }, b.do === 'fact' ? normalizedDates(b) as CertificateIdentity : { name: b.name });
    const x = suggestionIdentity(a, facts), y = suggestionIdentity(b, facts);
    const startOk = saysStart(a) && saysStart(b) ? sameStart : maybeSameStart;
    if (x.kind === y.kind && x.key === y.key && x.employer === y.employer && startOk(x.start, y.start))
        return true;
    if (x.kind === 'role' && y.kind === 'role' && startOk(x.start, y.start)) {
        const gx = gluedRoleIdentity(a, facts);
        if (gx && y.employer && gx.key === y.key && gx.employer === y.employer)
            return true;
        const gy = gluedRoleIdentity(b, facts);
        if (gy && x.employer && gy.key === x.key && gy.employer === x.employer)
            return true;
    }
    return false;
}

/** Whether two fact claims agree on everything except their summary wording (D23). */
export function sameFactExceptSummary(a: Extract<Change, { do: 'fact' }>, b: Extract<Change, { do: 'fact' }>, facts: FactIdentities): boolean {
    const x = normalizedDates(a) as Extract<Change, { do: 'fact' }>;
    const y = normalizedDates(b) as Extract<Change, { do: 'fact' }>;
    const idX = suggestionIdentity(x, facts), idY = suggestionIdentity(y, facts);
    let sameIdentity = idX.kind === idY.kind && idX.key === idY.key && idX.employer === idY.employer;
    if (!sameIdentity && idX.kind === 'role' && idY.kind === 'role') {
        const gx = gluedRoleIdentity(x, facts);
        const gy = gluedRoleIdentity(y, facts);
        sameIdentity =
            (!!gx && !!idY.employer && gx.key === idY.key && gx.employer === idY.employer)
            || (!!gy && !!idX.employer && gy.key === idX.key && gy.employer === idX.employer);
    }
    return sameIdentity
        && (x.from ?? null) === (y.from ?? null)
        && (x.to ?? null) === (y.to ?? null)
        && (x.issuer ?? null) === (y.issuer ?? null)
        && (x.credentialId ?? null) === (y.credentialId ?? null);
}

export interface WaitingFactCandidate<T = unknown> {
    row: T;
    change: Change;
}

/** Whether two facts' dates rule each other out: a role's starts disagree, or one ends before the other starts. */
function datesExclude(kind: Change['kind'], a: Extract<Change, { do: 'fact' }>, b: Extract<Change, { do: 'fact' }>): boolean {
    const x = normalizedDates(a) as Extract<Change, { do: 'fact' }>;
    const y = normalizedDates(b) as Extract<Change, { do: 'fact' }>;
    if (kind === 'role' && x.from && y.from && !startsMeet(x.from, y.from))
        return true;
    if (x.to && y.from && lastDay(x.to) < firstDay(y.from))
        return true;
    if (y.to && x.from && lastDay(y.to) < firstDay(x.from))
        return true;
    return false;
}

/**
 * The single waiting row that can be meant when an incoming scoped fact gains an employer,
 * or null when none or more than one (including another waiting row or an active visible fact
 * on file) could be meant. Callers pass only visible (unheld) waiting rows.
 */
export function oneMeant<T>(
    incoming: Change,
    waiting: readonly WaitingFactCandidate<T>[],
    facts: FactIdentities,
    opts: { visible?: (nodeId: number) => boolean } = {},
): WaitingFactCandidate<T> | null {
    if (incoming.do !== 'fact' || !SCOPED.has(incoming.kind) || !incoming.employer)
        return null;
    const wanted = suggestionIdentity(incoming, facts);
    const onFile = factMatches(incoming, facts).maybe.filter(node => {
        if (opts.visible && !opts.visible(node.id))
            return false;
        const d = datesOf({ kind: node.kind, validFrom: node.valid_from, validTo: node.valid_to, attributes: parseAttr(node.attributes) });
        return !datesExclude(incoming.kind, incoming, {
            do: 'fact',
            kind: node.kind,
            name: node.name,
            ...(d.from ? { from: d.from } : {}),
            ...(d.to ? { to: d.to } : {}),
        });
    });
    if (onFile.length > 0)
        return null;
    const matches: Array<{ candidate: WaitingFactCandidate<T>; gluedMatch: boolean }> = [];
    for (const candidate of waiting) {
        if (candidate.change.do !== 'fact' || candidate.change.kind !== incoming.kind)
            continue;
        const id = suggestionIdentity(candidate.change, facts);
        const directMatch = id.key === wanted.key && (id.employer === null || id.employer === wanted.employer);
        const glued = !directMatch && candidate.change.kind === 'role' ? gluedRoleIdentity(candidate.change, facts) : null;
        const gluedMatch = !!glued && glued.key === wanted.key && glued.employer === wanted.employer;
        if (!directMatch && !gluedMatch)
            continue;
        if (datesExclude(incoming.kind, incoming, candidate.change))
            continue;
        matches.push({ candidate, gluedMatch });
    }
    if (matches.length !== 1)
        return null;
    const only = matches[0]!;
    return !only.gluedMatch && only.candidate.change.do === 'fact' && !only.candidate.change.employer ? only.candidate : null;
}

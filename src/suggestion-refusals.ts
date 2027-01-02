// The only refusal policy: a typed target, its claim and its source.
import { evidenceSetAside } from './held.ts';
import type { DatabaseSync } from 'node:sqlite';
import { careerNodeKey } from './graph/index.ts';
import type { Change } from './record.ts';
import { factIdentities, factMatches, firstDay, gluedRoleIdentity, lastDay, matchingFact, normalizedDates, sameFactExceptSummary, sameSuggestionIdentity, suggestionIdentity, type FactIdentities, type FactRow } from './suggestion-identity.ts';
import { certificateCovers, type CertificateIdentity } from './certificates.ts';
import { endOnFile, relationOf, sameTie, type Tie, type TieEnd } from './ties.ts';
type Refusal = {
    change: Change;
    source: string;
    at: string;
    target: string | null;
    whole: boolean;
    line?: LineRefusal;
};
/** A no to a tie: kept apart from `found` so it never points at either end. */
export interface TieRefusal { tie: Tie; at: string; source: string }
/** A no to a line of a career card: the dates the line covered, and the fact on file it was about. */
export interface LineRefusal { from: string | null; to: string | null; fact: number | null }
/** A no to a level, test or source never covers the fact. A no to the fact covers all of it only when nothing the owner confirmed could be meant. */
function reach(change: Change, facts: FactIdentities): { target: string | null; whole: boolean } {
    const node = matchingFact(change, facts);
    return { target: node ? `node:${node.id}` : null, whole: change.do === 'fact' && !factMatches(change, facts).maybe.some(row => row.confirmation_state === 'owner_confirmed') };
}
const edgeRelationGroup = (relation: string): string =>
    relation === 'uses_skill' || relation === 'practiced_in' ? 'uses_skill' : relation;
const edgePairKey = (a: number, b: number, relation: string): string =>
    `${Math.min(a, b)}:${Math.max(a, b)}:${edgeRelationGroup(relation)}`;
/** What the owner could read when they said no, kept when a source of the suggestion was held: the no covers these words only. */
interface SaidThen { change: Change; sources: Array<{ source: string; change?: Change }> }
export function recordRefusal(db: DatabaseSync, id: number, now: string, opts: { line?: LineRefusal; facts?: FactIdentities; said?: SaidThen } = {}): void {
    const row = db.prepare('SELECT what FROM suggestions WHERE id=?').get(id) as {
        what: string;
    };
    const change = opts.said?.change ?? JSON.parse(row.what) as Change;
    const reached = change.do === 'tie' ? { target: null, whole: false } : reach(change, opts.facts ?? factIdentities(db));
    const refusal = { ...reached, ...(opts.line ? { line: opts.line } : {}), ...(opts.said ? { said: opts.said } : {}) };
    db.prepare("UPDATE suggestions SET state='no',decided_at=?,undo=? WHERE id=?").run(now, JSON.stringify({ refusal }), id);
}
export function refusalIndex(db: DatabaseSync, knownFacts?: FactIdentities) {
    const facts = knownFacts ?? factIdentities(db), found: Refusal[] = [], ties: TieRefusal[] = [];
    for (const row of db.prepare("SELECT what,from_source,sources,decided_at,undo FROM suggestions WHERE state='no'").all() as Array<{
        what: string;
        from_source: string;
        sources: string;
        decided_at: string;
        undo: string | null;
    }>) {
        const saved = row.undo ? JSON.parse(row.undo).refusal : undefined, said = saved?.said as SaidThen | undefined;
        const change = said?.change ?? JSON.parse(row.what) as Change;
        const sources = said?.sources ?? JSON.parse(row.sources ?? '[]') as SaidThen['sources'];
        if (change.do === 'tie') {
            for (const source of sources.length ? sources : [{ source: row.from_source, change }])
                ties.push({ tie: change, at: row.decided_at, source: source.source });
            continue;
        }
        const now = reach(change, facts);
        for (const source of sources.length ? sources : [{ source: row.from_source, change }])
            found.push({ change: source.change ?? change, source: source.source, at: row.decided_at, target: saved?.target ?? now.target, whole: change.do === 'fact' && (saved?.whole ?? now.whole), ...(saved?.line ? { line: saved.line } : {}) });
    }
    for (const { row } of facts.entries)
        if (row.invalidated_at && !facts.joinedDrops?.has(row.id))
            found.push({ change: { do: 'fact', kind: row.kind, name: row.name }, source: 'owner', at: row.invalidated_at, target: `node:${row.id}`, whole: true });
    const aside = evidenceSetAside(db);
    for (const row of db.prepare("SELECT e.id,e.target,e.created_at FROM career_evidence e WHERE e.target LIKE 'node:%' AND e.owner_confirmed=1 AND e.stance='denies'").all() as Array<{
        id: number;
        target: string;
        created_at: string;
    }>) {
        if (aside.has(Number(row.id)))
            continue;
        const node = facts.byId.get(Number(row.target.slice(5)))?.[0]?.row;
        if (node)
            found.push({ change: { do: 'fact', kind: node.kind, name: node.name }, source: 'owner', at: row.created_at, target: row.target, whole: true });
    }
    const deniedEdges = new Set<number>();
    for (const row of db.prepare("SELECT e.id,e.target FROM career_evidence e WHERE e.target LIKE 'edge:%' AND e.owner_confirmed=1 AND e.stance='denies'").all() as Array<{
        id: number;
        target: string;
    }>) {
        if (!aside.has(Number(row.id)))
            deniedEdges.add(Number(row.target.slice(5)));
    }
    const livePairs = new Set<string>(), withdrawnPairs = new Set<string>();
    for (const row of db.prepare('SELECT id,from_id,to_id,relation,invalidated_at FROM career_edges').all() as Array<{
        id: number;
        from_id: number;
        to_id: number;
        relation: string;
        invalidated_at: string | null;
    }>) {
        const key = edgePairKey(Number(row.from_id), Number(row.to_id), row.relation);
        if (row.invalidated_at || deniedEdges.has(Number(row.id)))
            withdrawnPairs.add(key);
        else
            livePairs.add(key);
    }
    const withdrawnEdges = new Set<string>();
    for (const key of withdrawnPairs)
        if (!livePairs.has(key))
            withdrawnEdges.add(key);
    return { facts, found, ties, withdrawnEdges };
}
function refusalCovers(no: Refusal, change: Change, index: ReturnType<typeof refusalIndex>, source?: string, node?: FactRow): boolean {
    if (no.target ? no.target !== `node:${node?.id}` : !sameSuggestionIdentity(no.change, change, index.facts))
        return false;
    // A later yes to the fact settles a no to the fact itself, never a no to one level, test or source of it.
    if (no.whole && node && !node.invalidated_at && node.said_at && Date.parse(node.said_at) > Date.parse(no.at))
        return false;
    const kept = no.change;
    if (kept.do === 'fact' && no.whole)
        return kept.kind !== 'certification' || (change.do === 'fact' && certificateCovers(normalizedDates(kept) as CertificateIdentity, change));
    if (kept.do !== change.do)
        return false;
    if (kept.do === 'level' && change.do === 'level')
        return kept.level === change.level;
    if (kept.do === 'test' && change.do === 'test')
        return kept.level === change.level && kept.test === change.test;
    if (kept.do === 'fact' && change.do === 'fact') {
        const sameSource = no.source === source || (source !== undefined && /^sosia:document\/\d+(?:#|$)/.test(no.source) && no.source.split('#')[0] === source.split('#')[0]);
        return sameSource && (kept.kind === 'certification' ? certificateCovers(normalizedDates(kept) as CertificateIdentity, change) : sameFactExceptSummary(kept, change, index.facts));
    }
    return no.source === source && JSON.stringify(kept) === JSON.stringify(change);
}
/** The facts a no could have been said of: what the owner sees, and else the held ones, so a no they gave before the source was held still counts. */
function answerable(change: Change, facts: FactIdentities): ReturnType<typeof factMatches> {
    const seen = factMatches(change, facts, { withdrawn: true });
    return seen.maybe.length ? seen : factMatches(change, facts, { withdrawn: true, held: true });
}
function refusedIn(change: Change, index: ReturnType<typeof refusalIndex>, source?: string): boolean {
    if (index.found.some(no => no.line && lineCovers(no, no.line, change, index.facts)))
        return true;
    // Every fact it could be about has to be covered: one that is still open keeps the question open.
    const nodes = answerable(change, index.facts).sure;
    return nodes.length ? nodes.every(node => index.found.some(no => refusalCovers(no, change, index, source, node))) : index.found.some(no => refusalCovers(no, change, index, source));
}
export function refusedAcross(db: DatabaseSync, change: Change, index = refusalIndex(db), source?: string): boolean {
    return refusedIn(change, index, source);
}
function refusedEnd(end: TieEnd, index: ReturnType<typeof refusalIndex>): boolean {
    const fact: Extract<Change, { do: 'fact' }> = {
        do: 'fact',
        kind: end.kind,
        name: end.name,
        ...(end.employer ? { employer: end.employer } : {}),
        ...(end.from ? { from: end.from } : {}),
        ...(end.issuer ? { issuer: end.issuer } : {}),
        ...(end.credentialId ? { credentialId: end.credentialId } : {}),
    };
    if (refusedIn(fact, index))
        return true;
    if (end.employer && refusedEnd({ kind: 'employer', name: end.employer }, index))
        return true;
    if (end.kind === 'employer') {
        const mapped = index.facts.employerKeys.get(careerNodeKey('employer', end.name));
        if (mapped?.startsWith('node:')) {
            const node = index.facts.byId.get(Number(mapped.slice(5)))?.[0]?.row;
            if (node && node.name !== end.name && refusedIn({ do: 'fact', kind: 'employer', name: node.name }, index))
                return true;
        }
    }
    const { sure, maybe } = answerable(fact, index.facts);
    if (!sure.length && maybe.length && maybe.every(node => index.found.some(no => refusalCovers(no, fact, index, undefined, node))))
        return true;
    return false;
}
/**
 * Whether a tie is already answered with a no: the same pair was refused from any source
 * (compared by `sameTie`, never `tieKey` alone — D82), either end or its employer is refused,
 * or the edge between its ends on file is withdrawn.
 */
export function refusedTie(tie: Tie, index: ReturnType<typeof refusalIndex>): boolean {
    if (index.ties.some(no => sameTie(no.tie, tie, index.facts)))
        return true;
    const nearEnd: TieEnd = { kind: tie.kind, name: tie.name, ...(tie.employer ? { employer: tie.employer } : {}) };
    if (refusedEnd(nearEnd, index) || refusedEnd(tie.to, index))
        return true;
    const rel = relationOf(tie.kind, tie.to.kind);
    if (!rel)
        return false;
    const near = endOnFile(nearEnd, index.facts);
    const far = endOnFile(tie.to, index.facts);
    if (typeof near === 'object' && typeof far === 'object' && index.withdrawnEdges.has(edgePairKey(near.id, far.id, rel.relation)))
        return true;
    return false;
}
/**
 * The owner said no to a whole line, so any file that says that line again is answered: same kind,
 * name and employer, unless its dates show another stay. It does not reach a fact the owner said
 * yes to: another one than the line was about, or that one after the no.
 */
function sameLineIdentity(a: Change, b: Change, facts: FactIdentities): boolean {
    const x = suggestionIdentity(a, facts), y = suggestionIdentity(b, facts);
    if (x.kind !== y.kind)
        return false;
    if (x.key === y.key && x.employer === y.employer)
        return true;
    if (x.kind === 'role') {
        const gx = gluedRoleIdentity(a, facts);
        if (gx && y.employer && gx.key === y.key && gx.employer === y.employer)
            return true;
        const gy = gluedRoleIdentity(b, facts);
        if (gy && x.employer && gy.key === x.key && gy.employer === x.employer)
            return true;
    }
    return false;
}
function lineCovers(no: Refusal, line: LineRefusal, change: Change, facts: FactIdentities): boolean {
    if (change.do !== 'fact' && !(change.do === 'evidence' && change.stance === 'affirms'))
        return false;
    if (!sameLineIdentity(no.change, change, facts))
        return false;
    const dates = change.do === 'fact' ? normalizedDates(change) as typeof change : {};
    if (change.kind === 'role' && anotherStay(line, dates))
        return false;
    return !factMatches(change, facts).sure.some(row => row.confirmation_state === 'owner_confirmed' && (row.id !== line.fact || (!!row.said_at && Date.parse(row.said_at) > Date.parse(no.at))));
}
/** It starts after the refused line ended, or ended before that started. One date is enough to show it: wrongly asking costs a question, wrongly refusing loses a job. */
const anotherStay = (line: LineRefusal, asked: { from?: string | undefined; to?: string | undefined }): boolean =>
    (!!asked.from && !!line.to && firstDay(asked.from) > lastDay(line.to)) || (!!asked.to && !!line.from && lastDay(asked.to) < firstDay(line.from));

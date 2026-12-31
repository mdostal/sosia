// The only refusal policy: a typed target, its claim and its source.
import type { DatabaseSync } from 'node:sqlite';
import type { Change } from './record.ts';
import { factIdentities, factMatches, matchingFact, normalizedDates, sameSuggestionIdentity, type FactIdentities, type FactRow } from './suggestion-identity.ts';
import { certificateCovers, type CertificateIdentity } from './certificates.ts';
type Refusal = {
    change: Change;
    source: string;
    at: string;
    target: string | null;
    whole: boolean;
};
/** A no to a level, test or source never covers the fact. A no to the fact covers all of it only when nothing the owner confirmed could be meant. */
function reach(change: Change, facts: FactIdentities): { target: string | null; whole: boolean } {
    const node = matchingFact(change, facts);
    return { target: node ? `node:${node.id}` : null, whole: change.do === 'fact' && !factMatches(change, facts).maybe.some(row => row.confirmation_state === 'owner_confirmed') };
}
export function recordRefusal(db: DatabaseSync, id: number, now: string): void {
    const row = db.prepare('SELECT what FROM suggestions WHERE id=?').get(id) as {
        what: string;
    };
    const refusal = reach(JSON.parse(row.what) as Change, factIdentities(db));
    db.prepare("UPDATE suggestions SET state='no',decided_at=?,undo=? WHERE id=?").run(now, JSON.stringify({ refusal }), id);
}
export function refusalIndex(db: DatabaseSync) {
    const facts = factIdentities(db), found: Refusal[] = [];
    for (const row of db.prepare("SELECT what,from_source,sources,decided_at,undo FROM suggestions WHERE state='no'").all() as Array<{
        what: string;
        from_source: string;
        sources: string;
        decided_at: string;
        undo: string | null;
    }>) {
        const change = JSON.parse(row.what) as Change, now = reach(change, facts), saved = row.undo ? JSON.parse(row.undo).refusal : undefined;
        const sources = JSON.parse(row.sources ?? '[]') as Array<{
            source: string;
            change?: Change;
        }>;
        for (const source of sources.length ? sources : [{ source: row.from_source, change }])
            found.push({ change: source.change ?? change, source: source.source, at: row.decided_at, target: saved?.target ?? now.target, whole: change.do === 'fact' && (saved?.whole ?? now.whole) });
    }
    for (const { row } of facts.entries)
        if (row.invalidated_at)
            found.push({ change: { do: 'fact', kind: row.kind, name: row.name }, source: 'owner', at: row.invalidated_at, target: `node:${row.id}`, whole: true });
    for (const row of db.prepare("SELECT e.target,e.created_at FROM career_evidence e WHERE e.target LIKE 'node:%' AND e.owner_confirmed=1 AND e.stance='denies' AND NOT EXISTS(SELECT 1 FROM evidence_set_aside a WHERE a.evidence_id=e.id)").all() as Array<{
        target: string;
        created_at: string;
    }>) {
        const node = facts.byId.get(Number(row.target.slice(5)))?.[0]?.row;
        if (node)
            found.push({ change: { do: 'fact', kind: node.kind, name: node.name }, source: 'owner', at: row.created_at, target: row.target, whole: true });
    }
    return { facts, found };
}
export function refusedAcross(db: DatabaseSync, change: Change, index = refusalIndex(db), source?: string): boolean {
    const covers = (no: Refusal, node?: FactRow): boolean => {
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
        return no.source === source && JSON.stringify(kept) === JSON.stringify(change);
    };
    // Every fact it could be about has to be covered: one that is still open keeps the question open.
    const nodes = factMatches(change, index.facts, { withdrawn: true }).sure;
    return nodes.length ? nodes.every(node => index.found.some(no => covers(no, node))) : index.found.some(no => covers(no));
}

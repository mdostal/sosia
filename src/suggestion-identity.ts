// One identity for matching, grouping and refusals. Display names never carry keys.
import type { DatabaseSync } from 'node:sqlite';
import { careerNodeKey } from './graph/index.ts';
import type { Change } from './record.ts';
const SCOPED = new Set(['role', 'project', 'outcome']);
export interface Identity { kind: Change['kind']; key: string; employer: string | null; start: string | null }
export function suggestionIdentity(change: Change): Identity {
  let name = change.name;
  let employer = change.do === 'fact' && SCOPED.has(change.kind) ? change.employer : undefined;
  // Legacy role names contain the employer. Only the final suffix is context.
  if (!employer && change.kind === 'role' && name.includes(' at ')) {
    const at = name.lastIndexOf(' at '); employer = name.slice(at + 4); name = name.slice(0, at);
  } else if (employer && name.endsWith(` at ${employer}`)) name = name.slice(0, -(` at ${employer}`).length);
  return { kind: change.kind, key: careerNodeKey(change.kind, name), employer: employer ? careerNodeKey('employer', employer) : null, start: change.kind === 'role' && change.do === 'fact' ? change.from ?? null : null };
}
export const identityKey = (identity: Identity): string => JSON.stringify([identity.kind, identity.key, identity.employer, identity.start]);
export const suggestionKey = (change: Change): string => identityKey(suggestionIdentity(change));
export const graphKey = (change: Change): string => {
  const id = suggestionIdentity(change);
  return id.employer || id.start ? `scope:${identityKey(id)}` : id.key;
};
export type FactRow = { id: number; kind: Change['kind']; key: string; name: string; attributes: string; valid_from: string | null; valid_to: string | null; invalidated_at: string | null; confirmation_state: string; summary: string | null; said_at: string | null };
export function factIdentities(db: DatabaseSync) {
  const rows = db.prepare('SELECT n.*, y.said_at FROM career_nodes n LEFT JOIN owner_yes y ON y.node_id = n.id').all() as FactRow[];
  const employers = new Map<number,string[]>();
  for (const row of db.prepare("SELECT e.from_id, n.name FROM career_edges e JOIN career_nodes n ON n.id = e.to_id WHERE e.relation = 'part_of' AND n.kind = 'employer' AND e.invalidated_at IS NULL").all() as Array<{from_id:number;name:string}>) {
    const list=employers.get(row.from_id)??[]; list.push(row.name); employers.set(row.from_id,list);
  }
  const byKey = new Map<string, Array<{row:FactRow; identity:Identity}>>();
  const byId = new Map<number, Array<{row:FactRow; identity:Identity}>>();
  const entries = rows.flatMap(row => {
    const attr=JSON.parse(row.attributes);
    let names=SCOPED.has(row.kind) ? employers.get(row.id) ?? (typeof attr.suggestionEmployer === 'string' ? [attr.suggestionEmployer] : []) : [];
    if (!names.length && SCOPED.has(row.kind)) {
      // A legacy project/outcome can also end in the exact employer name.
      const tail=rows.find(e=>e.kind==='employer' && row.name.endsWith(` at ${e.name}`));
      if(tail) names=[tail.name];
    }
    return (names.length ? names : [undefined]).map(employer=>{
      const identity=suggestionIdentity({do:'fact',kind:row.kind,name:row.name,employer,from:row.valid_from??undefined});
      const entry={row,identity};
      const identities=byId.get(row.id)??[]; identities.push(entry); byId.set(row.id,identities);
      const key=`${identity.kind}:${identity.key}`;
      const list=byKey.get(key)??[]; list.push(entry); byKey.set(key,list); return entry;
    });
  });
  return { entries, byKey, byId };
}
export type FactIdentities = ReturnType<typeof factIdentities>;
export function matchingFact(change: Change, facts: FactIdentities): FactRow | undefined {
  const wanted=suggestionIdentity(change), candidates=facts.byKey.get(`${wanted.kind}:${wanted.key}`)??[];
  const exact=candidates.filter(e=>identityKey(e.identity)===identityKey(wanted));
  if(exact.length===1) return exact[0]!.row;
  // A source can supply missing context, but must not choose between two jobs.
  const compatible=candidates.filter(({identity:id})=>(id.employer===wanted.employer || !id.employer) && (id.start===wanted.start || !id.start));
  return compatible.length===1 ? compatible[0]!.row : undefined;
}

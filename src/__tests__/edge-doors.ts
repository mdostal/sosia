// A small made-up job with one edge of every kind that a reader takes, and every door such an edge can speak through:
// a name, a year, a count, a line for a model. The marker test and the test of the states walk the same list, so a new
// reader of edges is one line here.
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { openChoices } from "../choices.ts";
import { connections } from "../connections.ts";
import { lookInTwin } from "../draft/claims.ts";
import { askForOthers, chooseSourceSeen } from "../for-others.ts";
import { addCareerEvidence, linkCareerNodes, upsertCareerNode, type CareerEdgeRelation } from "../graph/index.ts";
import { snapshotOf } from "../interview/session.ts";
import { forModel } from "../model/for-model.ts";
import { addNeighbour, openNeighbours } from "../neighbours.ts";
import { listEvidence, listFacts, openSource } from "../owner.ts";
import { planCopy } from "../public-copy.ts";
import { noteProgram } from "../record.ts";
import { skillsFor } from "../skills.ts";
import { spans } from "../spans.ts";
import type { Reader } from "../state.ts";
import { factIdentities } from "../suggestion-identity.ts";
import { bears, find, open, resumeFacts } from "../twin.ts";

const NOW = "2026-07-01T10:00:00.000Z";
export const PASSAGE = "Kept the night book at the long kiln";
export interface EdgeIds { job: number; part: number; uses: number; carries: number }

/** The facts are the owner's and free; only the edges rest on `source`, or on nothing. `from`: the program that brought them. */
export function addEdges(db: DatabaseSync, opts: { source?: string; from?: string | null; confirmed?: boolean } = {}): EdgeIds {
  const at = { db, now: NOW }, yes = { confirmationState: "owner_confirmed" as const };
  const employer = upsertCareerNode({ kind: "employer", name: "Ember Works", ...yes }, at);
  const role = upsertCareerNode({ kind: "role", name: "Stoker", ...yes }, at);
  const project = upsertCareerNode({ kind: "project", name: "Night firing", validFrom: "2015-01", validTo: "2019-01", ...yes }, at);
  const skill = upsertCareerNode({ kind: "skill", name: "Kiln watching", fluencyTier: "working", ...yes }, at);
  const domain = upsertCareerNode({ kind: "domain", name: "Heat care", ...yes }, at);
  const link = (from: { id: number }, to: { id: number }, relation: CareerEdgeRelation, rationale?: string): number => {
    const { id } = linkCareerNodes({ fromId: from.id, toId: to.id, relation, ...(rationale ? { rationale } : {}), ...(opts.confirmed ? yes : {}) }, at);
    if (opts.source) addCareerEvidence({ edgeId: id }, { sourceKind: "document", source: opts.source, passage: PASSAGE }, at);
    if (opts.from !== null) noteProgram(db, `sosia:edge/${id}`, opts.from ?? "gigradar");
    return id;
  };
  return {
    job: link(role, employer, "role_at"),
    part: link(project, employer, "part_of"),
    uses: link(project, skill, "uses_skill"),
    carries: link(skill, domain, "cross_knowledge", "A kiln is watched as a boiler is"),
  };
}

export const homeOf = (db: DatabaseSync): string => path.dirname(db.location()!);
export const factLink = (db: DatabaseSync, name: string): string => `sosia:fact/${(db.prepare("SELECT id FROM career_nodes WHERE name = ?").get(name) as { id: number }).id}`;
/** Everybody may see facts, papers and recordings, so what stays hidden stays hidden for another reason. */
export function letAllSee(home: string): void {
  const choices = openChoices(home);
  try { for (const source of ["facts", "recordings", "document"] as const) chooseSourceSeen(choices, source, "public"); } finally { choices.close(); }
}
const factNamed = (db: DatabaseSync, text: string) => listFacts(db, { text, limit: 200 }).items[0]!;
const edgeEvidenceLink = (db: DatabaseSync): string | null => {
  const row = db.prepare("SELECT id FROM career_evidence WHERE target LIKE 'edge:%' AND passage = ? ORDER BY id LIMIT 1").get(PASSAGE) as { id: number } | undefined;
  return row ? `sosia:evidence/${row.id}` : null;
};

/** The door, who asks there, and whether it tells of an edge now. `needs`: it gives only the words of an edge's evidence. */
export const EDGE_DOORS: Array<{ name: string; reader: Reader; needs?: "evidence"; tells: (db: DatabaseSync) => boolean }> = [
  { name: "the employer in listFacts", reader: "owner", tells: (db) => factNamed(db, "Stoker").employers.length > 0 },
  // Years are counted for everybody, so an edge that only waits gives none.
  { name: "the years in listFacts", reader: "program", tells: (db) => factNamed(db, "Kiln watching").years !== null },
  { name: "listEvidence of one fact", reader: "owner", needs: "evidence", tells: (db) => ["Stoker", "Ember Works"].some((name) => listEvidence(db, { fact: factLink(db, name) }).items.length > 0) },
  { name: "connections", reader: "owner", tells: (db) => connections(db).some((one) => [one.a.name, one.b.name].includes("Kiln watching") && one.reasons.some((reason) => reason.why === "edge")) },
  { name: "the edges in open", reader: "owner", tells: (db) => { const it = open(db, factLink(db, "Stoker")); return Boolean(it && "fact" in it && it.fact!.edges.length); } },
  { name: "the edges in openSource", reader: "owner", tells: (db) => { const it = openSource(db, factLink(db, "Ember Works")); return Boolean(it && "fact" in it && it.fact!.edges.length); } },
  { name: "the edges an interview asks from", reader: "owner", tells: (db) => { const now = snapshotOf(db), ids = new Set(now.nodes.filter((node) => ["Stoker", "Night firing"].includes(node.name)).map((node) => node.id)); return now.edges.some((edge) => ids.has(edge.fromId)); } },
  { name: "the employer a suggestion is matched by", reader: "owner", tells: (db) => (factIdentities(db).byId.get(Number(factLink(db, "Stoker").split("/")[1])) ?? []).some((one) => one.identity.employer !== null) },
  { name: "the lines for a model", reader: "model", tells: (db) => forModel({ tool: "open", result: open(db, factLink(db, "Stoker")) }).passages.some((one) => one.text.startsWith("Linked:") || one.text === PASSAGE) },
  { name: "an edge's words in find for a model", reader: "model", needs: "evidence", tells: (db) => JSON.stringify(forModel({ tool: "find", result: find(db, "night book") })).includes(PASSAGE) },
  { name: "an edge's words opened directly for a model", reader: "model", needs: "evidence", tells: (db) => { const link = edgeEvidenceLink(db); return Boolean(link && JSON.stringify(forModel({ tool: "open", result: open(db, link) })).includes(PASSAGE)); } },
  { name: "what a draft may rest on", reader: "model", tells: (db) => { const it = lookInTwin(db)(factLink(db, "Night firing")); return it.state === "here" && it.texts.some((text) => text.startsWith("Linked:") || text === PASSAGE); } },
  { name: "an edge's words for others", reader: "neighbour", needs: "evidence", tells: (db) => { const choices = openChoices(homeOf(db)); try { return JSON.stringify(askForOthers(db, choices, { tool: "open", link: factLink(db, "Stoker") })).includes("evidence/"); } finally { choices.close(); } } },
  { name: "an edge's words in find for others", reader: "neighbour", needs: "evidence", tells: (db) => { const choices = openChoices(homeOf(db)); try { return JSON.stringify(askForOthers(db, choices, { tool: "find", query: "night book" })).includes(PASSAGE); } finally { choices.close(); } } },
  { name: "an edge's words opened directly for others", reader: "neighbour", needs: "evidence", tells: (db) => { const choices = openChoices(homeOf(db)); try { const link = edgeEvidenceLink(db); return Boolean(link && JSON.stringify(askForOthers(db, choices, { tool: "open", link })).includes(PASSAGE)); } finally { choices.close(); } } },
  { name: "an edge's words in the public copy", reader: "public", needs: "evidence", tells: (db) => planCopy(homeOf(db)).pieces.some((piece) => piece.words.includes(PASSAGE)) },
  { name: "how a skill was used, for others", reader: "neighbour", tells: (db) => {
    const store = openNeighbours(homeOf(db));
    try {
      const said = skillsFor(homeOf(db), addNeighbour(store, { name: `Reader ${Math.random()}`, reads: ["skills"] }).neighbour, {});
      return "skills" in said && said.skills!.some((one) => one.state === "present" && one.name === "Kiln watching" && one.how.length > 0);
    } finally { store.close(); }
  } },
  { name: "resumeFacts", reader: "resume", tells: (db) => { const it = resumeFacts(db, "Kiln watching wanted"); return it.edges.length > 0 || it.facts.some((fact) => fact.name === "Night firing"); } },
  { name: "bears", reader: "program", tells: (db) => { const it = bears(db, "Heat care"); return it.transfers.length > 0 || it.held > 0; } },
  { name: "the spans of a skill", reader: "owner", tells: (db) => spans(db).spans.some((span) => span.viaName === "Night firing") },
];

/**
 * Everything the doors answer about the whole twin, without what differs by the day or by the caller, as one string. An
 * edge's `state` (rt-51) and `employerStates` (rt-52) were not told before and are left out, so the same can be asked
 * of the code from before them.
 */
export function everyDoor(db: DatabaseSync): string {
  const links = (db.prepare("SELECT id FROM career_nodes ORDER BY id").all() as Array<{ id: number }>).map(({ id }) => `sosia:fact/${id}`);
  const home = homeOf(db), choices = openChoices(home), store = openNeighbours(home);
  try {
    const skills = skillsFor(home, addNeighbour(store, { name: `Reader ${Math.random()}`, reads: ["skills"] }).neighbour, {});
    return JSON.stringify({
      listFacts: listFacts(db, { limit: 200 }).items.map(({
        fresh: _fresh,
        sources: _sources,
        state: _state,
        takenIn: _takenIn,
        from: _from,
        to: _to,
        useSpans: _useSpans,
        projects: _projects,
        clients: _clients,
        technologies: _technologies,
        forWhom: _forWhom,
        where: _where,
        technologyList: _technologyList,
        presence: _presence,
        ...rest
      }) => rest),
      listEvidence: links.map((fact) => listEvidence(db, { fact })),
      connections: connections(db),
      open: links.map((link) => openSource(db, link)),
      snapshotOf: snapshotOf(db),
      model: links.map((link) => forModel({ tool: "open", result: open(db, link) })),
      draft: links.map((link) => lookInTwin(db)(link)),
      others: links.map((link) => askForOthers(db, choices, { tool: "open", link })),
      skills: "skills" in skills ? skills.skills : skills,
      resume: resumeFacts(db, "Kiln watching wanted"),
      bears: bears(db, "Heat care"),
    }, (key, value: unknown) => (["state", "employerStates", "freshness", "fresh", "daysSince", "key"].includes(key) ? undefined : value));
  } finally { store.close(); choices.close(); }
}

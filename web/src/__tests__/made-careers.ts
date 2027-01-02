// Made-up careers for record-says.test.tsx: what was written is kept beside the twin, so that every sentence can be
// checked against it and not against the code that made the sentence. The core is loaded by computed paths, so that
// the window's typecheck does not follow it.
import path from "node:path";

import type { FactRow } from "../api.ts";
import type { Opened } from "../parts/Page.tsx";

const core = (file: string): Promise<any> => import(/* @vite-ignore */ new URL(`../../../src/${file}`, import.meta.url).href);

export type Kind =
  | "employer" | "role" | "project" | "client" | "outcome" | "skill" | "concept" | "methodology"
  | "certification" | "education" | "coursework" | "domain" | "deployment" | "milestone";
/** "plain": confirmed, no paper. "paper": an open one. "sealed": confirmed, its paper held. The rest as named. */
export type Fate = "plain" | "paper" | "sealed" | "waits" | "held" | "denied" | "gone";
export interface MadeNode {
  id: number;
  kind: Kind;
  name: string;
  fate: Fate;
  from: string | null;
  to: string | null;
  /** Has a summary on file: "Words about <name>." */
  built: boolean;
  /** Also has a paper that is held: one fact made of two, and the held one's paper held again. */
  alsoSealed?: boolean;
  /** The owner said yes while its paper was held: that yes covers none of its details, and nobody else says them. */
  blind?: boolean;
}
export interface MadeTie {
  from: number;
  to: number;
  relation: string;
  fate: Fate;
}
/** A line that waits for the owner's yes: a technology or a client, at a piece on file. */
export interface Waiting {
  /** The piece on file it would be tied to. */
  at: number;
  kind: Kind;
  name: string;
}
export interface Career {
  /** Which of the careers it is: the same number makes the same one. */
  n: number;
  nodes: Map<number, MadeNode>;
  ties: MadeTie[];
  waiting: Waiting[];
  names: string[];
  pieces: Array<{ id: number; kind: Kind; page: Opened | null; row: FactRow | undefined }>;
}

const DATES: Array<[string | null, string | null]> = [
  [null, null], ["2011", null], [null, "2013"], [null, "2031"], ["2012-03", "2014-05"], ["2016", "going"], ["2018", "2018"], [null, null],
];

export async function* careers(dir: string, first: number, count: number): AsyncGenerator<Career> {
  const [store, home, openedMod, owner, holdMod, record, sameName, yes] = await Promise.all(
    ["graph/store.ts", "home.ts", "opened.ts", "owner.ts", "paper-hold.ts", "record.ts", "same-name.ts", "yes.ts"].map(core),
  );
  const { DatabaseSync } = await import("node:sqlite");
  for (let n = first; n < first + count; n += 1) {
    let seed = 7919 * (n + 1) + 13;
    const roll = (m: number) => {
      seed = (seed * 48271) % 2147483647;
      return seed % m;
    };
    const dir_ = path.join(dir, `c${n}`);
    home.createTwin(home.twinDbPath(dir_), "own").close();
    const db = new DatabaseSync(home.twinDbPath(dir_));
    home.setMeta(db, "owner_names", JSON.stringify(["Marlo Quill"]));
    const doc = (name: string, text: string) => record.addDocument(dir_, { name: `${name}.txt`, text });
    const open = doc("open", "Seen at work.");
    const sealed = doc("sealed", "Kept away.");
    const against = doc("against", "Not so.");

    const nodes = new Map<number, MadeNode>();
    const ties: MadeTie[] = [];
    const waiting: Waiting[] = [];
    let serial = 0;
    // Most pieces are plain; one in three of the others meets one of the fates.
    const fateOf = (): Fate => (["plain", "plain", "plain", "plain", "plain", "plain", "paper", "paper", "sealed", "waits", "held", "held", "denied", "gone"] as const)[roll(14)]!;
    const evidence = (target: object, fate: Fate) => {
      const paper = fate === "paper" ? open : fate === "sealed" || fate === "held" ? sealed : fate === "denied" ? against : null;
      if (!paper) return;
      const passage = paper === open ? "Seen at work." : paper === sealed ? "Kept away." : "Not so.";
      store.addCareerEvidence(target, { sourceKind: "document", source: `${paper.link}#line=1`, passage, ...(fate === "denied" ? { stance: "denies" } : { ownerConfirmed: fate === "paper" || fate === "sealed" }) }, { db });
    };
    const confirmed = (fate: Fate) => (fate === "plain" || fate === "paper" || fate === "sealed" || fate === "gone" ? { confirmationState: "owner_confirmed" } : {});
    const NAMES: Record<string, string> = { employer: "Loomworks", role: "Weaver", project: "Shuttle", client: "Tansy", outcome: "Fewer knots", skill: "Rust", concept: "Queues", methodology: "Pairing", certification: "Knot badge", education: "Dye school", coursework: "Knots course", domain: "Textiles", deployment: "Mill floor", milestone: "First bolt" };
    const node = (kind: Kind): number => {
      const fate = fateOf();
      let [from, to] = DATES[roll(DATES.length)]!;
      if (to === "going" && !["role", "employer", "client", "project", "education", "certification"].includes(kind)) to = null;
      const numbered = `${NAMES[kind]} ${(serial += 1)}`;
      // A number at the end of a certificate's name is its version, so every other one has none (rt-104).
      const name = kind === "certification" && serial % 2 ? `${numbered} pin` : numbered;
      const built = serial % 3 !== 0;
      const id: number = store.upsertCareerNode(
        { kind, name, identityKey: `k${serial}`, ...(built ? { summary: `Words about ${name}.` } : {}), ...(from ? { validFrom: from } : {}), ...(to && to !== "going" ? { validTo: to } : {}), ...(to === "going" ? { attributes: { end: "present" } } : {}), ...confirmed(fate) },
        { db },
      ).id;
      evidence({ nodeId: id }, fate);
      // The owner had the details before them when they said yes: its paper is held only later.
      if (kind === "certification" && "confirmationState" in confirmed(fate)) yes.sayYes(db, id);
      // Every other one got its yes when the paper was held already, and nothing of it was shown.
      const blind = fate === "sealed" && serial % 2 === (kind === "certification" ? 1 : 0);
      if (blind) db.prepare("UPDATE career_nodes SET attributes = json_set(attributes, '$.ownerSaw', json('[]')) WHERE id = ?").run(id);
      if (fate === "gone") db.prepare("UPDATE career_nodes SET invalidated_at = '2026-01-01T00:00:00Z' WHERE id = ?").run(id);
      nodes.set(id, { id, kind, name, fate, from, to, built, ...(blind ? { blind } : {}) });
      return id;
    };
    const join = (from: number, to: number, relation: string, chance = 2) => {
      if (roll(chance + 1) === 0 || ties.some((t) => t.from === from && t.to === to && t.relation === relation)) return;
      const fate = fateOf();
      const id: number = store.linkCareerNodes({ fromId: from, toId: to, relation, ...confirmed(fate) }, { db }).id;
      evidence({ edgeId: id }, fate);
      if (fate === "gone") store.invalidateCareerEdge(id, { db });
      ties.push({ from, to, relation, fate });
    };
    const some = (most: number, kind: Kind) => Array.from({ length: roll(most + 1) }, () => node(kind));

    db.exec("BEGIN");
    // One career in four has work only under its roles; one in three a role at two employers.
    const employers = some(2, "employer");
    const roles = [node("role"), ...(roll(2) ? [node("role")] : [])];
    const projects = some(3, "project");
    const underRolesOnly = roll(4) === 0;
    roles.forEach((role, i) => {
      for (const emp of employers) if (i === 0 || roll(2)) join(role, emp, "role_at", 5);
    });
    for (const project of projects) {
      for (const role of roles) join(project, role, "part_of", 1);
      if (!underRolesOnly) for (const emp of employers) join(project, emp, "part_of", 1);
    }
    const parents = [...roles, ...(underRolesOnly ? [] : employers), ...projects];
    const clients = some(2, "client");
    for (const client of clients) for (const parent of parents) {
      if (roll(2)) join(parent, client, "client_of", 1);
      else if (nodes.get(parent)!.kind === "project") join(parent, client, "part_of", 1);
    }
    const techs = [...some(2, "skill"), ...some(1, "concept"), ...some(1, "methodology")];
    for (const tech of techs) for (const parent of parents) join(parent, tech, "uses_skill", 1);
    for (const cert of some(2, "certification")) {
      for (const tech of techs) join(cert, tech, "evidenced_by", 1);
      for (const emp of employers) join(emp, cert, "evidenced_by", 1);
    }
    for (const result of some(1, "outcome")) for (const parent of parents) join(parent, result, "achieved", 1);
    for (const kind of ["education", "coursework", "domain", "deployment", "milestone"] as const) {
      if (roll(6) === 0) {
        const id = node(kind);
        for (const tech of techs) join(tech, id, "learned_in", 2);
      }
    }
    db.exec("COMMIT");
    db.close();

    // Waiting lines, each quoting its own line of a source: at jobs, projects and clients, some of what is on file already.
    const passages: string[] = [];
    const standing = (ids: number[]) => ids.map((id) => nodes.get(id)!).filter((x) => !["gone", "denied", "held"].includes(x.fate));
    /** One line of the paper, kept only where the matcher has such a tie. */
    const propose = (change: any, line: Waiting) => {
      const passage = `Marlo Quill: ${change.name} at ${change.to.name}.`;
      const lines = doc(`waiting-${passages.push(passage)}`, passage);
      if (record.suggest(dir_, { source: `${lines.link}#line=1`, passage, change: { do: "tie", ...change } }) === "added") waiting.push(line);
    };
    const end = (place: MadeNode) => {
      const employer = standing(employers).find((e) => ties.some((t) => t.from === place.id && t.to === e.id && t.fate !== "gone"));
      return { kind: place.kind, name: place.name, ...(employer ? { employer: employer.name } : {}) };
    };
    const places = standing([...roles, ...projects, ...employers]);
    if (places.length && roll(2)) {
      const place = places[roll(places.length)]!;
      for (const name of ["Hemp", "Flax", "Jute"].slice(0, 2 + roll(2))) propose({ kind: "skill", name, to: end(place) }, { at: place.id, kind: "skill", name });
    }
    for (const tech of standing(techs)) {
      if (places.length && roll(3) === 0) {
        const place = places[roll(places.length)]!;
        propose({ kind: tech.kind, name: tech.name, to: end(place) }, { at: place.id, kind: tech.kind, name: tech.name });
      }
    }
    for (const client of standing(clients)) {
      const at = standing(employers);
      if (at.length && roll(3) === 0) {
        const place = at[roll(at.length)]!;
        propose({ kind: "client", name: client.name, to: { kind: "employer", name: place.name } }, { at: place.id, kind: "client", name: client.name });
      }
    }
    for (const project of standing(projects)) {
      if (roll(4) === 0) {
        const client = standing(clients)[0];
        const name = client && roll(2) ? client.name : "Sorrel";
        propose({ kind: "project", name: project.name, to: { kind: "client", name } }, { at: project.id, kind: "client", name });
      }
    }
    holdMod.holdPaper(dir_, sealed.id);

    // One career in three: a fact held, said again from a free paper, let go, made "one" with it, and held again (#299).
    const joined: string[] = [];
    if (n % 3 === 1) {
      const kind: Kind = n % 2 ? "skill" : "employer";
      const name = `Twice ${n}`;
      const then = doc("then", `${name}, as it was.`), now = doc("now", `${name}, as it is.`);
      const write = (work: (db: any) => number): number => {
        const db = new DatabaseSync(home.twinDbPath(dir_));
        try {
          return work(db);
        } finally {
          db.close();
        }
      };
      // A job has one employer: "one" never writes a second, so that tie goes to a job with none.
      const job = standing(roles).find((role) => kind === "skill" || !write((db) => Number(db.prepare("SELECT COUNT(*) AS c FROM career_edges WHERE from_id = ? AND relation = 'role_at' AND invalidated_at IS NULL").get(role.id).c)));
      const paper = { sourceKind: "document", source: `${then.link}#line=1`, passage: `${name}, as it was.` };
      const other = write((db) => {
        const id: number = store.upsertCareerNode({ kind, name, identityKey: `then${n}`, validFrom: "2009", confirmationState: "inferred" }, { db }).id;
        store.addCareerEvidence({ nodeId: id }, paper, { db });
        if (job) {
          const edge = store.linkCareerNodes({ fromId: job.id, toId: id, relation: kind === "skill" ? "uses_skill" : "role_at", confirmationState: "proposed" }, { db }).id;
          store.addCareerEvidence({ edgeId: edge }, paper, { db });
        }
        return id;
      });
      holdMod.holdPaper(dir_, then.id);
      if (record.suggest(dir_, { source: `${now.link}#line=1`, passage: `${name}, as it is.`, change: { do: "fact", kind, name } }) !== "added") throw new Error(`not asked: ${name}`);
      const asked = write((db) => record.listSuggestions(db, "waiting").at(-1).id);
      record.accept(dir_, [asked]);
      const own = write((db) => Number(db.prepare("SELECT id FROM career_nodes WHERE name = ? AND id <> ?").get(name, other).id));
      holdMod.releasePaper(dir_, then.id);
      sameName.answerSameName(dir_, own, other, true);
      holdMod.holdPaper(dir_, then.id);
      nodes.set(own, { id: own, kind, name, fate: "paper", from: null, to: null, built: false, alsoSealed: true });
      nodes.set(other, { id: other, kind, name, fate: "gone", from: "2009", to: null, built: false });
      if (job) ties.push({ from: job.id, to: own, relation: kind === "skill" ? "uses_skill" : "role_at", fate: "held" });
      joined.push(name, `${name}, as it was.`, `${name}, as it is.`, "then.txt", "now.txt");
    }

    const r = home.openTwin(dir_);
    const pieces: Career["pieces"] = [];
    try {
      for (const made of nodes.values()) {
        pieces.push({ id: made.id, kind: made.kind, page: openedMod.opened(r, made.id), row: owner.listFacts(r, { one: made.id }).items[0] });
      }
    } finally {
      r.close();
    }
    const names = [...joined, ...[...nodes.values()].map((x) => x.name), "Hemp", "Flax", "Jute", "Sorrel", "waiting.txt", "open.txt", "against.txt", "sealed.txt", "Seen at work.", "Kept away.", "Not so.", ...passages, ...passages.map((_, i) => `waiting-${i + 1}.txt`)];
    yield { n, nodes, ties, waiting, names, pieces };
  }
}

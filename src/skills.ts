// rt-22: a neighbour's complete, resumable skill list. Only fingerprints and
// opaque handles are persisted; every page is rebuilt under today's choices.
import { createHash, randomBytes } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { factsShown } from "./fact-shown.ts";
import { backsDirectly, getCareerNode, getCareerNodeDetail, listCareerNodes } from "./graph/index.ts";
import { proveFor, withinSide, seenLimit, scrubText, unnamedClients } from "./for-others.ts";
import { proveNode } from "./twin.ts";
import { evidenceHolds, evidenceSetAside, originOf } from "./held.ts";
import { attributesShown } from "./held-names.ts";
import { sourceHolds } from "./recording-hold.ts";
import { openChoices } from "./choices.ts";
import { ownSeen } from "./kept-names.ts";
import { sideLimit } from "./sides.ts";
import { edgesShown, statesFor } from "./state.ts";
import { openTwinOrSay } from "./twin-problem.ts";
import { openNeighbours, type Neighbour } from "./neighbours.ts";
import { lifeOf } from "./graph/life.ts";
import { joinedTrail } from "./joined.ts";

const PAGE_SIZE = 100;
const LIFETIME = 7 * 24 * 60 * 60 * 1000;
const MAX_SNAPSHOTS = 64;
const MAX_SKILLS = 100_000;
const HOW = ["job", "project", "course", "certificate", "self-taught", "hobby", "talk"] as const;
const id = () => randomBytes(24).toString("base64url");
const print = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
type Present = {
  link: string; state: "present"; name: string; otherNames: string[];
  kind: "skill" | "concept" | "method"; life: "work" | "outside" | "both" | null; how: string[];
  lastUsed: string | null; level: string | null; proof: number | null;
  proofMeans: string | null; confirmed: boolean | null; disputed: boolean; usedWith: string[];
};
type Withdrawn = { link: string; state: "withdrawn"; joinedInto?: string };
/** Kept in neighbours.db, so its shape is numbered: one this Sosia does not know is left alone and never used. */
const SNAPSHOT = 1;
type Snapshot = { v: typeof SNAPSHOT; scope: string; at: number; complete: boolean; since: string | null; rows: Record<string, string>; changes: string; cursors: string[] };
const strings = (value: unknown): string[] => Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
function otherNamesOf(name: string, names: string[]): string[] {
  const seen = new Set([name.trim().toLowerCase(), ""]);
  return names.map(n => n.trim()).filter(n => !seen.has(n.toLowerCase()) && !!seen.add(n.toLowerCase()));
}
function readSnapshot(value: string): Snapshot | null {
  let s: Partial<Snapshot> | null;
  try { s = JSON.parse(value) as Partial<Snapshot> | null; } catch { return null; }
  const known = s?.v === SNAPSHOT && typeof s.scope === "string" && Number.isFinite(s.at) && typeof s.complete === "boolean"
    && (s.since === null || typeof s.since === "string") && typeof s.changes === "string"
    && !!s.rows && typeof s.rows === "object" && !Array.isArray(s.rows) && Array.isArray(s.cursors) && s.cursors.every(c => typeof c === "string");
  return known ? s as Snapshot : null;
}
/** What the owner did, with something to see behind it. A link that only says two things are alike is no use. */
const USED = new Set(["uses_skill", "practiced_in", "learned_in", "evidenced_by"]);
/** Kinds of source whose own words may show two skills used together. Any other kind stays out. */
const SHARED_WORDS = new Set(["repo", "site", "linkedin", "document"]);

function visibleSkills(db: DatabaseSync, choices: DatabaseSync, neighbour: Neighbour): Present[] {
  const states = statesFor(db);
  const side = neighbour.side === null ? undefined : sideLimit(db, choices, neighbour.side);
  // The same limits as twin_prove, made once for the whole list.
  const limit = side ? withinSide(seenLimit(db, choices, states), side) : seenLimit(db, choices, states);
  const visible = (link: string) => limit(link) !== "private";
  const clients = unnamedClients(db, choices);
  const clean = (text: string) => scrubText(text, clients);
  const result: Present[] = [];
  const shared = new Map<string, Set<string>>();
  const addPiece = (piece: string, skill: string) => {
    const skills = shared.get(piece) ?? new Set<string>();
    skills.add(skill); shared.set(piece, skills);
  };
  const aside = evidenceSetAside(db);
  const nodes = listCareerNodes({ current: true }, { db }).filter(n => ["skill", "concept", "methodology"].includes(n.kind));
  const sources = sourceHolds(db), holds = evidenceHolds(db, sources), shows = edgesShown(db, "neighbour", visible, states);
  const told = factsShown(db, { evHolds: holds, aside });
  for (const onFile of nodes) {
    const node = told.node(onFile), link = `sosia:fact/${node.id}`;
    if (!visible(link)) continue;
    const raw = proveNode(db, node.name, node, { mentions: false });
    // A denied skill is absent, never a claim a learner should keep.
    if (raw.answer === "denied by the owner" || raw.answer === "withdrawn" || raw.answer === "unknown") continue;
    const proof = proveFor(db, raw, limit, "", states).answer!;
    // Sources disagree: it is said as twin_prove says it, and nobody's yes stands beside it.
    const disputed = proof.answer === "disputed";
    const detail = getCareerNodeDetail(node.id, { db })!;
    const how = new Set(strings(node.attributes.how).filter(v => (HOW as readonly string[]).includes(v)));
    const said = [...detail.evidence, ...detail.versions.flatMap(v => v.evidence)];
    for (const edge of detail.edges) {
      if (!shows(edge.id) || !USED.has(edge.relation)) continue;
      const edgeState = states({ edgeId: edge.id }).state;
      // Only an edge with the owner's yes or from GigRadar sets how (e.g. "job") or co-use (rt-53).
      if (edgeState !== "yes" && edgeState !== "gigradar") continue;
      said.push(...edge.evidence);
      const kindHow: Record<string, string> = { role: "job", employer: "job", project: "project", coursework: "course", education: "course", certification: "certificate" };
      if (kindHow[edge.other.kind]) how.add(kindHow[edge.other.kind]!);
      if (!["skill", "concept", "methodology"].includes(edge.other.kind)) addPiece(`sosia:fact/${edge.other.id}`, link);
    }
    // Shared evidence must itself be visible for both skills. A common private
    // source address or an unbacked skill-to-skill edge is not co-use.
    for (const item of said) {
      if (!backsDirectly(item) || aside.has(item.id)) continue;
      if (holds(item) || !visible(`sosia:evidence/${item.id}`)) continue;
      const origin = originOf(db, item);
      if (origin.from === "recording" && "link" in origin) {
        if (visible(origin.link)) addPiece(origin.link, link);
      } else if (SHARED_WORDS.has(origin.from) && item.passage.trim()) addPiece(JSON.stringify([item.sourceKind, item.source, item.passage.normalize("NFC").replace(/\s+/g, " ").trim()]), link);
    }
    const { otherNames, aliases } = node.attributes, names = otherNames || aliases ? attributesShown(db, node.name, { otherNames, aliases }, states, sources) : {};
    result.push({ link, state: "present", name: clean(node.name), otherNames: otherNamesOf(clean(node.name), [...strings(names.otherNames), ...strings(names.aliases)].map(clean)),
      kind: node.kind === "methodology" ? "method" : node.kind as "skill" | "concept", life: lifeOf(node.attributes), how: HOW.filter(h => how.has(h)),
      lastUsed: node.lastPracticedAt ?? node.validTo ?? null, level: proof.level ?? null, proof: proof.proof ?? null,
      proofMeans: proof.proofMeans ?? null, confirmed: disputed ? false : proof.confirmed ?? null, disputed, usedWith: [] });
  }
  const byLink = new Map(result.map(row => [row.link, row]));
  for (const links of shared.values()) for (const link of links) {
    const row = byLink.get(link)!;
    row.usedWith.push(...[...links].filter(other => other !== link && byLink.has(other)));
  }
  for (const row of result) row.usedWith = [...new Set(row.usedWith)].sort();
  return result.sort((a, b) => Number(a.link.split("/")[1]) - Number(b.link.split("/")[1]));
}

/** Caller authentication/permission is checked by MCP before this function. */
export function skillsFor(home: string, neighbour: Neighbour, input: { since?: string | null; page?: string | null }) {
  const opened: DatabaseSync[] = [];
  const keep = (db: DatabaseSync) => { opened.push(db); return db; };
  try {
    const db = keep(openTwinOrSay(home)), choices = keep(openChoices(home)), store = keep(openNeighbours(home));
    const unknown = { error: "mark_unknown" };
    // Removed since it was let in: nothing is told or kept. Its next call is refused at the door.
    const auth = store.prepare("SELECT token_hash FROM neighbours WHERE id = ?").get(neighbour.id);
    if (!auth) return unknown;
    // A side made later can get the same number, so when it was made counts too.
    const side = neighbour.side === null ? null : choices.prepare("SELECT made_at FROM sides WHERE id = ?").get(neighbour.side);
    if (side === undefined) return { error: "side_gone" };
    const current = visibleSkills(db, choices, neighbour);
    if (current.length > MAX_SKILLS) return { error: "skills_limit" };
    const rows = Object.fromEntries(current.map(row => [row.link, print(row)]));
    const scope = print([neighbour.id, auth.token_hash, neighbour.madeAt, neighbour.side, side?.made_at ?? null]);
    const prefix = `skills:${neighbour.id}:`;
    const since = input.since ?? null;
    const saved = store.prepare("SELECT key, value FROM settings WHERE key LIKE ?").all(prefix + "%") as Array<{ key: string; value: string }>;
    const snapshots = new Map<string, Snapshot>();
    for (const row of saved) {
      const snapshot = readSnapshot(row.value);
      if (!snapshot) continue;
      if (snapshot.at < Date.now() - LIFETIME) store.prepare("DELETE FROM settings WHERE key = ?").run(row.key);
      else snapshots.set(row.key, snapshot);
    }
    const previous = since === null ? undefined : snapshots.get(prefix + since);
    if (since !== null && (!previous || previous.scope !== scope || !previous.complete)) return unknown;
    const changes: Array<Present | Withdrawn> = current.filter(row => previous?.rows[row.link] !== rows[row.link]);
    if (previous) for (const link of Object.keys(previous.rows)) {
      if (rows[link]) continue;
      const old = getCareerNode(Number(link.split("/")[1]), { db });
      const resolved = old?.invalidatedAt ? joinedTrail(db, old.id) : null;
      const survivor =
        resolved !== null
          ? { id: resolved.target }
          : old?.invalidatedAt
            ? db.prepare("SELECT id FROM career_nodes WHERE supersedes_id = ? AND invalidated_at IS NULL ORDER BY id LIMIT 1").get(old.id)
            : undefined;
      // Private wins: a skill the owner closed is not told to have gone into another.
      const onSide = neighbour.side === null ? null : sideLimit(db, choices, neighbour.side);
      const seen = seenLimit(db, choices), own = ownSeen(db, choices);
      const trailLinks = resolved ? resolved.trail.map((nodeId) => `sosia:fact/${nodeId}`) : [link];
      const closed = trailLinks.some(
        (step) => (own(step, "") !== null && seen(step) === "private") || (onSide !== null && onSide(step) !== "here"),
      );
      const joinedInto = survivor && !closed ? `sosia:fact/${survivor.id}` : null;
      changes.push({ link, state: "withdrawn", ...(joinedInto && rows[joinedInto] ? { joinedInto } : {}) });
    }
    let mark: string;
    let snapshot: Snapshot;
    let offset = 0;
    if (input.page !== undefined && input.page !== null) {
      const found = [...snapshots].find(([key, value]) => key.startsWith(prefix) && value.cursors.includes(input.page!));
      if (!found) return unknown;
      [mark, snapshot] = [found[0].slice(prefix.length), found[1]];
      if (snapshot.scope !== scope || snapshot.since !== since || print(snapshot.rows) !== print(rows) || snapshot.changes !== print(changes)) return unknown;
      offset = (snapshot.cursors.indexOf(input.page) + 1) * PAGE_SIZE;
    } else {
      mark = id();
      snapshot = { v: SNAPSHOT, scope, at: Date.now(), complete: false, since, rows, changes: print(changes), cursors: Array.from({ length: Math.max(0, Math.ceil(changes.length / PAGE_SIZE) - 1) }, id) };
    }
    const next = snapshot.cursors[offset / PAGE_SIZE] ?? null;
    if (next === null) snapshot.complete = true;
    store.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)").run(prefix + mark, JSON.stringify(snapshot));
    // Bounded for each neighbour, oldest first. An evicted/expired mark requires a fresh load.
    const ordered = [...snapshots].filter(([key]) => key !== prefix + mark).sort((a, b) => a[1].at - b[1].at);
    for (const [key] of ordered.slice(0, Math.max(0, ordered.length + 1 - MAX_SNAPSHOTS))) store.prepare("DELETE FROM settings WHERE key = ?").run(key);
    return { format: "sosia.skills/1", mark, next, skills: changes.slice(offset, offset + PAGE_SIZE) };
  } finally {
    for (const db of opened.reverse()) db.close();
  }
}

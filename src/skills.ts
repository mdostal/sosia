// rt-22: a neighbour's complete, resumable skill list. Only fingerprints and
// opaque handles are persisted; every page is rebuilt under today's choices.
import { createHash, randomBytes } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { getCareerNode, getCareerNodeDetail, listCareerNodes } from "./graph/index.ts";
import { forOthers, seenLimit, scrubText, unnamedClients } from "./for-others.ts";
import { proveNode } from "./twin.ts";
import { evidenceHold } from "./held.ts";
import { getSide, openChoices } from "./choices.ts";
import { sideLimit, pieceOf } from "./sides.ts";
import { openTwin } from "./home.ts";
import { openNeighbours, type Neighbour } from "./neighbours.ts";

const PAGE_SIZE = 100;
const LIFETIME = 7 * 24 * 60 * 60 * 1000;
const MAX_SNAPSHOTS = 64;
const MAX_SKILLS = 100_000;
const HOW = ["job", "project", "course", "certificate", "self-taught", "hobby", "talk"] as const;
const id = () => randomBytes(24).toString("base64url");
const print = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
type Present = {
  link: string; state: "present"; name: string; otherNames: string[];
  kind: "skill" | "concept" | "method"; life: null; how: string[];
  lastUsed: string | null; level: string | null; proof: number | null;
  proofMeans: string | null; confirmed: boolean | null; usedWith: string[];
};
type Withdrawn = { link: string; state: "withdrawn"; joinedInto?: string };
type Snapshot = { scope: string; at: number; complete: boolean; since: string | null; rows: Record<string, string>; changes: string; cursors: string[] };
const strings = (value: unknown): string[] => Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];

function visibleSkills(db: DatabaseSync, choices: DatabaseSync, neighbour: Neighbour): Present[] {
  const side = neighbour.side === null ? undefined : sideLimit(db, choices, neighbour.side);
  const seen = seenLimit(db, choices);
  const visible = (link: string) => seen(link) !== "private" && (!side || side(link) === "here");
  const clients = unnamedClients(db, choices);
  const clean = (text: string) => scrubText(text, clients);
  const result: Present[] = [];
  const shared = new Map<string, Set<string>>();
  const addPiece = (piece: string, skill: string) => {
    const skills = shared.get(piece) ?? new Set<string>();
    skills.add(skill); shared.set(piece, skills);
  };
  const nodes = listCareerNodes({ current: true }, { db }).filter(n => ["skill", "concept", "methodology"].includes(n.kind));
  for (const node of nodes) {
    const link = `sosia:fact/${node.id}`;
    if (!visible(link)) continue;
    const raw = proveNode(db, node.name, node);
    // A denied skill is absent, never a claim a learner should keep.
    if (raw.answer === "denied by the owner" || raw.answer === "withdrawn" || raw.answer === "unknown") continue;
    const proof = forOthers(db, choices, { tool: "prove", result: raw }, side).answer!;
    const detail = getCareerNodeDetail(node.id, { db })!;
    const how = new Set(strings(node.attributes.how).filter(v => (HOW as readonly string[]).includes(v)));
    for (const edge of detail.edges) {
      const other = getCareerNode(edge.other.id, { db });
      const otherLink = `sosia:fact/${edge.other.id}`;
      if (edge.invalidatedAt || !other || other.invalidatedAt || !visible(otherLink)) continue;
      const usage = ["uses_skill", "practiced_in", "learned_in", "evidenced_by"].includes(edge.relation);
      if (!usage) continue;
      const kindHow: Record<string, string> = { role: "job", employer: "job", project: "project", coursework: "course", education: "course", certification: "certificate" };
      if (kindHow[other.kind]) how.add(kindHow[other.kind]!);
      if (!["skill", "concept", "methodology"].includes(other.kind)) addPiece(otherLink, link);
    }
    // Shared evidence must itself be visible for both skills. A common private
    // source address or an unbacked skill-to-skill edge is not co-use.
    for (const item of [...detail.evidence, ...detail.versions.flatMap(v => v.evidence), ...detail.edges.filter(e => !e.invalidatedAt).flatMap(e => e.evidence)]) {
      if (evidenceHold(db, item.id) || !visible(`sosia:evidence/${item.id}`)) continue;
      const source = pieceOf(item.source);
      if (source && visible(source)) addPiece(source, link);
      else if (item.passage.trim()) addPiece(JSON.stringify([item.sourceKind, item.source, item.passage.normalize("NFC").replace(/\s+/g, " ").trim()]), link);
    }
    result.push({ link, state: "present", name: clean(node.name), otherNames: [...new Set([...strings(node.attributes.otherNames), ...strings(node.attributes.aliases)].map(clean))],
      kind: node.kind === "methodology" ? "method" : node.kind as "skill" | "concept", life: null, how: HOW.filter(h => how.has(h)),
      lastUsed: node.lastPracticedAt ?? node.validTo ?? null, level: proof.level ?? null, proof: proof.proof ?? null,
      proofMeans: proof.proofMeans ?? null, confirmed: proof.confirmed ?? null, usedWith: [] });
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
  const db = openTwin(home);
  const choices = openChoices(home);
  const store = openNeighbours(home);
  try {
    if (neighbour.side !== null && !getSide(choices, neighbour.side)) return { error: "side_gone" };
    const current = visibleSkills(db, choices, neighbour);
    if (current.length > MAX_SKILLS) return { error: "skills_limit" };
    const rows = Object.fromEntries(current.map(row => [row.link, print(row)]));
    const auth = store.prepare("SELECT token_hash FROM neighbours WHERE id = ?").get(neighbour.id);
    const scope = print([neighbour.id, auth?.token_hash, neighbour.madeAt, neighbour.side]);
    const prefix = `skills:${neighbour.id}:`;
    const since = input.since ?? null;
    const unknown = { error: "mark_unknown" };
    const saved = store.prepare("SELECT key, value FROM settings WHERE key LIKE 'skills:%'").all() as Array<{ key: string; value: string }>;
    const snapshots = new Map<string, Snapshot>();
    for (const row of saved) {
      const snapshot = JSON.parse(row.value) as Snapshot;
      if (snapshot.at < Date.now() - LIFETIME) store.prepare("DELETE FROM settings WHERE key = ?").run(row.key);
      else snapshots.set(row.key, snapshot);
    }
    const previous = since === null ? undefined : snapshots.get(prefix + since);
    if (since !== null && (!previous || previous.scope !== scope || !previous.complete)) return unknown;
    const changes: Array<Present | Withdrawn> = current.filter(row => previous?.rows[row.link] !== rows[row.link]);
    if (previous) for (const link of Object.keys(previous.rows)) {
      if (rows[link]) continue;
      const old = getCareerNode(Number(link.split("/")[1]), { db });
      const survivor = old?.invalidatedAt ? db.prepare("SELECT id FROM career_nodes WHERE supersedes_id = ? AND invalidated_at IS NULL ORDER BY id LIMIT 1").get(old.id) : undefined;
      const joinedInto = survivor ? `sosia:fact/${survivor.id}` : null;
      changes.push({ link, state: "withdrawn", ...(joinedInto && rows[joinedInto] ? { joinedInto } : {}) });
    }
    let mark: string;
    let snapshot: Snapshot;
    let offset = 0;
    if (input.page) {
      const found = [...snapshots].find(([key, value]) => key.startsWith(prefix) && value.cursors.includes(input.page!));
      if (!found) return unknown;
      [mark, snapshot] = [found[0].slice(prefix.length), found[1]];
      if (snapshot.scope !== scope || snapshot.since !== since || print(snapshot.rows) !== print(rows) || snapshot.changes !== print(changes)) return unknown;
      offset = (snapshot.cursors.indexOf(input.page) + 1) * PAGE_SIZE;
    } else {
      mark = id();
      snapshot = { scope, at: Date.now(), complete: false, since, rows, changes: print(changes), cursors: Array.from({ length: Math.max(0, Math.ceil(changes.length / PAGE_SIZE) - 1) }, id) };
    }
    const next = snapshot.cursors[offset / PAGE_SIZE] ?? null;
    if (next === null) snapshot.complete = true;
    store.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)").run(prefix + mark, JSON.stringify(snapshot));
    // Bounded cache, oldest first. An evicted/expired mark requires a fresh load.
    const ordered = [...snapshots].filter(([key]) => key !== prefix + mark).sort((a, b) => a[1].at - b[1].at);
    for (const [key] of ordered.slice(0, Math.max(0, ordered.length + 1 - MAX_SNAPSHOTS))) store.prepare("DELETE FROM settings WHERE key = ?").run(key);
    return { format: "sosia.skills/1", mark, next, skills: changes.slice(offset, offset + PAGE_SIZE) };
  } finally {
    store.close(); choices.close(); db.close();
  }
}

// Every role, project and outcome that names an employer gets its employer edge:
// at the format-10 upgrade for what is on file, and at each later yes (story rt-41).
// Imports neither record.ts nor home.ts, so upgrade.ts never closes an import circle.
import type { DatabaseSync } from "node:sqlite";

import {
  addCareerEvidence,
  careerNodeKey,
  linkCareerNodes,
  removeCareerEdge,
  upsertCareerNode,
  type CareerEdgeRelation,
  type CareerEvidence,
} from "./graph/index.ts";
import { holdEvidence } from "./held.ts";
import { sameEvidence, sameNumber } from "./own-marks.ts";
import { factIdentities, freeKey, SCOPED, suggestionIdentity, type FactIdentities, type FactRow } from "./suggestion-identity.ts";

/** One employer edge touched by a yes, kept in Undo.employerEdges. */
export interface EmployerEdge {
  id: number;
  /** Undefined when a yes created the edge; null or a withdrawal date when the edge pre-existed or was closed/reopened. */
  was?: string | null;
  /** Confirmation state before the yes touched a pre-existing edge, so take-back restores it row for row. */
  wasState?: string;
  /** updated_at before this yes modified the edge, so take-back restores it row for row. */
  wasUpdatedAt?: string;
  /** Copied evidence row ids added onto this edge by this yes. */
  added?: number[];
}

/** An employer node created as `proposed` when not yet on file, kept in Undo.madeEmployer. */
export interface MadeEmployer {
  id: number;
  /** Copied evidence row ids added onto this employer node by this yes. */
  added: number[];
}

/** Minimal shape of a suggestions row needed by writeEmployerEdge. */
export interface EmployerEdgeSuggestion {
  id: number;
  from_source: string;
  what: string;
  passage: string;
  sources?: string;
  undo?: string | null;
  accepted_by?: "owner" | "auto" | null;
}

/** Minimal shape of Undo needed by takeBackEmployer. */
export interface EmployerUndo {
  nodeId?: number;
  employerEdges?: EmployerEdge[];
  madeEmployer?: MadeEmployer;
}

interface RawEvidenceRow {
  id: number;
  source_kind: CareerEvidence["sourceKind"];
  source: string;
  passage: string;
  offset: number | null;
  document_hash: string | null;
  owner_confirmed: number;
  stance: CareerEvidence["stance"];
}

interface StoredSource {
  source: string;
  passage: string;
  change?: unknown;
}

function parseJson(raw: string | null | undefined): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function parseSources(raw: string | null | undefined): StoredSource[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StoredSource[]) : [];
  } catch {
    return [];
  }
}

function employerOfChange(change: unknown): string | null {
  if (!change || typeof change !== "object") return null;
  const obj = change as Record<string, unknown>;
  if (obj.do !== "fact" || typeof obj.employer !== "string") return null;
  const trimmed = obj.employer.trim();
  return trimmed || null;
}

function matchesEmployerKey(name: string, targetKeys: ReadonlySet<string>, employerKeys: ReadonlyMap<string, string>): boolean {
  const key = careerNodeKey("employer", name);
  const mapped = employerKeys.get(key) ?? key;
  return targetKeys.has(mapped) || targetKeys.has(key);
}

/**
 * Checks whether a yes names this employer (via stored `what`, `sources[].change`, `undo.change`,
 * or an explicit `extraChange`), and returns the source passages of the yes that name it.
 */
export function yesEmployerPassages(
  yes: EmployerEdgeSuggestion,
  targetKeys: ReadonlySet<string>,
  employerKeys: ReadonlyMap<string, string>,
  extraChange?: unknown,
): { names: boolean; passages: Array<{ source: string; passage: string }> } {
  const what = parseJson(yes.what);
  const undoObj = parseJson(yes.undo);
  const undoChange = undoObj?.change;
  const namesWhat = (() => { const emp = employerOfChange(what); return emp !== null && matchesEmployerKey(emp, targetKeys, employerKeys); })();
  const namesUndo = (() => { const emp = employerOfChange(undoChange); return emp !== null && matchesEmployerKey(emp, targetKeys, employerKeys); })();
  const namesExtra = (() => { const emp = employerOfChange(extraChange); return emp !== null && matchesEmployerKey(emp, targetKeys, employerKeys); })();
  const editedToThis = (namesExtra || namesUndo) && !namesWhat;
  const fallback = namesWhat || namesUndo || namesExtra;

  const stored = parseSources(yes.sources);
  if (stored.length > 0) {
    const passages: Array<{ source: string; passage: string }> = [];
    for (const entry of stored) {
      if (typeof entry.source !== "string" || typeof entry.passage !== "string") continue;
      if (editedToThis) {
        passages.push({ source: entry.source, passage: entry.passage });
      } else if (entry.change !== undefined) {
        const emp = employerOfChange(entry.change);
        if (emp !== null && matchesEmployerKey(emp, targetKeys, employerKeys)) {
          passages.push({ source: entry.source, passage: entry.passage });
        }
      } else if (fallback) {
        passages.push({ source: entry.source, passage: entry.passage });
      }
    }
    return { names: passages.length > 0 || fallback, passages };
  }
  return {
    names: fallback,
    passages: fallback ? [{ source: yes.from_source, passage: yes.passage }] : [],
  };
}

/** Other accepted yeses on `fact` (or across the twin if fact is omitted) that list `edgeId` in `undo.employerEdges`. */
function otherYesesListingEdge(
  db: DatabaseSync,
  fact: number | undefined,
  edgeId: number,
  excludeSuggestionId: number,
): Array<{ id: number; acceptedBy: string | null; entry: EmployerEdge }> {
  const rows = (
    fact !== undefined
      ? db
          .prepare("SELECT id, accepted_by, undo FROM suggestions WHERE state = 'yes' AND id <> ? AND json_extract(undo, '$.nodeId') = ? ORDER BY id")
          .all(excludeSuggestionId, fact)
      : db
          .prepare("SELECT id, accepted_by, undo FROM suggestions WHERE state = 'yes' AND id <> ? AND undo IS NOT NULL ORDER BY id")
          .all(excludeSuggestionId)
  ) as Array<{ id: number; accepted_by: string | null; undo: string | null }>;
  const found: Array<{ id: number; acceptedBy: string | null; entry: EmployerEdge }> = [];
  for (const row of rows) {
    const parsed = parseJson(row.undo);
    const edges = parsed?.employerEdges;
    if (!Array.isArray(edges)) continue;
    for (const item of edges as EmployerEdge[]) {
      if (item && typeof item.id === "number" && item.id === edgeId) {
        found.push({ id: Number(row.id), acceptedBy: row.accepted_by, entry: item });
        break;
      }
    }
  }
  return found;
}

/** Copies original evidence rows onto `target`, recording each new copy in `piece_copy`. Returns newly added copy ids. */
function copyEvidenceTo(
  db: DatabaseSync,
  originals: readonly RawEvidenceRow[],
  target: { edgeId: number } | { nodeId: number },
  now: string,
  suggestion: number,
): number[] {
  const targetStr = "edgeId" in target ? `edge:${target.edgeId}` : `node:${target.nodeId}`;
  const findExisting = db.prepare("SELECT id FROM career_evidence WHERE target = ? AND source = ? AND passage = ?");
  const rootOf = db.prepare("SELECT original_id FROM piece_copy WHERE copy_id = ?");
  const linkCopy = db.prepare("INSERT OR IGNORE INTO piece_copy (copy_id, original_id) VALUES (?, ?)");
  const added: number[] = [];
  for (const orig of originals) {
    const passage = orig.passage.trim();
    if (!passage) continue;
    if (findExisting.get(targetStr, orig.source, passage)) continue;
    const copy = addCareerEvidence(
      target,
      {
        sourceKind: orig.source_kind,
        source: orig.source,
        passage,
        offset: orig.offset,
        documentHash: orig.document_hash,
        ownerConfirmed: orig.owner_confirmed === 1,
        stance: orig.stance,
      },
      { db, now },
    );
    copy.id = sameEvidence(db, copy.id, "edgeId" in target ? "edge" : "employer", [suggestion]);
    const rootRow = rootOf.get(orig.id) as { original_id: number } | undefined;
    linkCopy.run(copy.id, rootRow ? Number(rootRow.original_id) : orig.id);
    added.push(copy.id);
  }
  return added;
}

/**
 * Resolves the employer node for a scoped fact, checking `suggestionEmployerId` first
 * and then `factIdentities().employerKeys`. Returns the row (even if withdrawn) or undefined. One that is `hidden`
 * (known only from held sources) is not given back: the fact gets an employer of its own beside it.
 */
export function resolveEmployerRow(
  db: DatabaseSync,
  employerName: string,
  factAttributes: Record<string, unknown> | null,
  employerKeys: ReadonlyMap<string, string>,
  hidden: (id: number) => boolean = () => false,
): { id: number; name: string; confirmation_state: string; invalidated_at: string | null } | undefined {
  const wantedKey = careerNodeKey("employer", employerName);
  const attrEmployer = typeof factAttributes?.suggestionEmployer === "string" ? factAttributes.suggestionEmployer.trim() : null;
  const idMatchesName = !attrEmployer || careerNodeKey("employer", attrEmployer) === wantedKey;
  if (typeof factAttributes?.suggestionEmployerId === "number" && Number.isInteger(factAttributes.suggestionEmployerId) && idMatchesName) {
    const byId = db
      .prepare("SELECT id, name, confirmation_state, invalidated_at FROM career_nodes WHERE id = ? AND kind = 'employer'")
      .get(factAttributes.suggestionEmployerId) as { id: number; name: string; confirmation_state: string; invalidated_at: string | null } | undefined;
    if (byId && !hidden(byId.id)) return byId;
  }
  const mapped = employerKeys.get(wantedKey);
  if (mapped?.startsWith("node:")) {
    return db
      .prepare("SELECT id, name, confirmation_state, invalidated_at FROM career_nodes WHERE id = ? AND kind = 'employer'")
      .get(Number(mapped.slice(5))) as { id: number; name: string; confirmation_state: string; invalidated_at: string | null } | undefined;
  }
  return undefined;
}

/**
 * Ensures a role, project or outcome has its employer edge (`role_at` or `part_of`),
 * creates a `proposed` employer when missing, copies this yes's passages + "owner said it"
 * onto the edge (and onto a made employer) with `piece_copy` rows, and runs `holdEvidence`
 * over the copies. Returns null when nothing should be written (non-scoped, withdrawn employer,
 * or fact already linked to another employer).
 */
export function writeEmployerEdge(
  db: DatabaseSync,
  fact: number,
  employerName: string,
  yes: EmployerEdgeSuggestion,
  by: "owner" | "auto",
  now: string,
  opts?: { change?: unknown; facts?: FactIdentities; deferHold?: boolean; madeEmployerIds?: Set<number> },
): { edge: EmployerEdge; madeEmployer?: MadeEmployer; createdEmployer?: boolean; createdEdge?: boolean; employerName?: string } | null {
  const trimmedName = employerName.trim();
  if (!trimmedName) return null;

  const factRow = db
    .prepare("SELECT id, kind, attributes, invalidated_at FROM career_nodes WHERE id = ?")
    .get(fact) as { id: number; kind: string; attributes: string; invalidated_at: string | null } | undefined;
  if (!factRow || factRow.invalidated_at || !SCOPED.has(factRow.kind)) return null;

  const relation: CareerEdgeRelation = factRow.kind === "role" ? "role_at" : "part_of";
  const identities = opts?.facts ?? factIdentities(db);
  const attr = parseJson(factRow.attributes);
  let employerRow = resolveEmployerRow(db, trimmedName, attr, identities.employerKeys, identities.hidden);
  if (employerRow?.invalidated_at) return null;

  // Never add a second live employer edge to another employer. An edge to a held one is not seen, so it does not count.
  const liveEmployerEdges = (db
    .prepare(
      `SELECT e.id, e.to_id FROM career_edges e
       JOIN career_nodes n ON n.id = e.to_id
       WHERE e.from_id = ? AND e.relation IN ('role_at', 'part_of') AND n.kind = 'employer' AND e.invalidated_at IS NULL`,
    )
    .all(fact) as Array<{ id: number; to_id: number }>).filter((edge) => !identities.hidden(Number(edge.to_id)));
  if (employerRow) {
    if (liveEmployerEdges.some((e) => Number(e.to_id) !== Number(employerRow!.id))) return null;
  } else if (liveEmployerEdges.length > 0) {
    return null;
  }

  let createdEmployer = false;
  if (!employerRow) {
    const added = upsertCareerNode(
      {
        kind: "employer",
        name: trimmedName,
        identityKey: freeKey({ do: "fact", kind: "employer", name: trimmedName }, db),
        confirmationState: "proposed",
        ...(by === "auto" ? { attributes: { autoMadeEmployer: true } } : {}),
      },
      { db, now },
    );
    const made = { ...added, id: sameNumber(db, Number(added.id), { do: "fact", kind: "employer", name: trimmedName }, [], identities) };
    employerRow = { id: made.id, name: made.name, confirmation_state: made.confirmationState, invalidated_at: made.invalidatedAt };
    createdEmployer = true;
    const empKey = careerNodeKey("employer", trimmedName);
    const empRef = `node:${made.id}`;
    identities.employerKeys.set(empKey, empRef);
    opts?.madeEmployerIds?.add(Number(made.id));
    if (opts?.facts) {
      for (const entry of identities.entries) {
        if (entry.identity.employer === empKey) entry.identity.employer = empRef;
      }
      if (identities.gluedByKey) {
        for (const list of identities.gluedByKey.values()) {
          for (const entry of list) {
            if (entry.identity.employer === empKey) entry.identity.employer = empRef;
          }
        }
      }
      const row = db.prepare("SELECT n.*, NULL AS said_at FROM career_nodes n WHERE n.id = ?").get(made.id) as FactRow | undefined;
      if (row) {
        const id = suggestionIdentity({ do: "fact", kind: "employer", name: row.name }, identities);
        const entry = { row, identity: { ...id, employer: null } };
        identities.entries.push(entry);
        const byId = identities.byId.get(made.id) ?? [];
        byId.push(entry);
        identities.byId.set(made.id, byId);
        const key = `${id.kind}:${id.key}`;
        const byKey = identities.byKey.get(key) ?? [];
        byKey.push(entry);
        identities.byKey.set(key, byKey);
      }
    }
  }
  const employerId = Number(employerRow.id);

  const isMadeEmployer =
    createdEmployer ||
    (opts?.madeEmployerIds
      ? opts.madeEmployerIds.has(employerId)
      : Boolean(
          db
            .prepare("SELECT 1 FROM suggestions WHERE state = 'yes' AND id <> ? AND json_extract(undo, '$.madeEmployer.id') = ? LIMIT 1")
            .get(yes.id, employerId),
        )) ||
    (employerRow.confirmation_state === "proposed" &&
      Boolean(
        db
          .prepare("SELECT 1 FROM career_nodes WHERE id = ? AND json_extract(attributes, '$.autoMadeEmployer') = 1 LIMIT 1")
          .get(employerId),
      ));

  const existingEdge = db
    .prepare("SELECT id, confirmation_state, invalidated_at, updated_at FROM career_edges WHERE from_id = ? AND to_id = ? AND relation = ?")
    .get(fact, employerId, relation) as
    | { id: number; confirmation_state: string; invalidated_at: string | null; updated_at: string }
    | undefined;

  let edgeId: number;
  let edgeEntry: EmployerEdge;
  let createdEdge = false;
  if (!existingEdge) {
    const created = linkCareerNodes(
      { fromId: fact, toId: employerId, relation, confirmationState: by === "owner" ? "owner_confirmed" : "proposed" },
      { db, now },
    );
    edgeId = created.id;
    edgeEntry = { id: edgeId };
    createdEdge = true;
  } else if (existingEdge.invalidated_at !== null) {
    if (by === "auto") return null;
    db.prepare("UPDATE career_edges SET invalidated_at = NULL, confirmation_state = 'owner_confirmed', updated_at = ? WHERE id = ?").run(now, existingEdge.id);
    edgeId = Number(existingEdge.id);
    edgeEntry = {
      id: edgeId,
      was: existingEdge.invalidated_at,
      wasState: existingEdge.confirmation_state,
      wasUpdatedAt: existingEdge.updated_at,
    };
  } else {
    edgeId = Number(existingEdge.id);
    const otherYeses = otherYesesListingEdge(db, fact, edgeId, yes.id);
    const madeByYes = otherYeses.some((other) => other.entry.was === undefined);
    const upgraded = by === "owner" && existingEdge.confirmation_state !== "owner_confirmed";
    if (upgraded) {
      db.prepare("UPDATE career_edges SET confirmation_state = 'owner_confirmed', updated_at = ? WHERE id = ?").run(now, edgeId);
    }
    if (madeByYes) {
      edgeEntry = upgraded ? { id: edgeId, wasUpdatedAt: existingEdge.updated_at } : { id: edgeId };
    } else {
      const prior = otherYeses.find((other) => other.entry.was !== undefined)?.entry;
      edgeEntry = {
        id: edgeId,
        was: existingEdge.invalidated_at,
        wasState: prior?.wasState ?? existingEdge.confirmation_state,
        ...(upgraded ? { wasUpdatedAt: existingEdge.updated_at } : {}),
      };
    }
  }

  if (opts?.facts) {
    const empRef = `node:${employerId}`;
    for (const entry of identities.byId.get(fact) ?? []) {
      if (SCOPED.has(entry.row.kind) && entry.identity.employer === null) {
        entry.identity.employer = empRef;
      }
    }
  }

  // Copy this yes's passages and "owner said it" row when this yes names this employer.
  const targetKeys = new Set<string>([`node:${employerId}`, careerNodeKey("employer", trimmedName)]);
  const { names, passages } = yesEmployerPassages(yes, targetKeys, identities.employerKeys, opts?.change);
  const originals: RawEvidenceRow[] = [];
  const seenOrig = new Set<number>();
  if (names) {
    const nodeTarget = `node:${fact}`;
    const findPassage = db.prepare(
      "SELECT id, source_kind, source, passage, offset, document_hash, owner_confirmed, stance FROM career_evidence WHERE target = ? AND source = ? AND passage = ?",
    );
    for (const item of passages) {
      const row = findPassage.get(nodeTarget, item.source, item.passage.trim()) as RawEvidenceRow | undefined;
      if (row && !seenOrig.has(Number(row.id))) {
        seenOrig.add(Number(row.id));
        originals.push({ ...row, id: Number(row.id) });
      }
    }
    const ownerRows = db
      .prepare("SELECT id, source_kind, source, passage, offset, document_hash, owner_confirmed, stance FROM career_evidence WHERE target = ? AND source = ? ORDER BY id")
      .all(nodeTarget, `sosia:suggestion/${yes.id}`) as unknown as RawEvidenceRow[];
    for (const row of ownerRows) {
      if (!seenOrig.has(Number(row.id))) {
        seenOrig.add(Number(row.id));
        originals.push({ ...row, id: Number(row.id) });
      }
    }
  }

  const edgeAdded = originals.length ? copyEvidenceTo(db, originals, { edgeId }, now, yes.id) : [];
  const employerAdded = isMadeEmployer && originals.length ? copyEvidenceTo(db, originals, { nodeId: employerId }, now, yes.id) : [];
  const allAdded = [...edgeAdded, ...employerAdded];
  if (allAdded.length > 0 && !opts?.deferHold) holdEvidence(db, allAdded);
  if (edgeAdded.length > 0) edgeEntry.added = edgeAdded;

  return {
    edge: edgeEntry,
    ...(isMadeEmployer ? { madeEmployer: { id: employerId, added: employerAdded } } : {}),
    ...(createdEmployer ? { createdEmployer: true } : {}),
    ...(createdEdge ? { createdEdge: true } : {}),
    employerName: employerRow.name,
  };
}

function deleteCopiedEvidence(db: DatabaseSync, evidenceId: number, target: string): void {
  db.prepare("DELETE FROM career_evidence WHERE id = ? AND target = ?").run(evidenceId, target);
  db.prepare("DELETE FROM piece_copy WHERE copy_id = ?").run(evidenceId);
  db.prepare("DELETE FROM held_evidence WHERE evidence_id = ?").run(evidenceId);
  db.prepare("DELETE FROM piece_origin WHERE piece = ?").run(`sosia:evidence/${evidenceId}`);
  db.prepare("DELETE FROM evidence_set_aside WHERE evidence_id = ?").run(evidenceId);
  db.prepare("DELETE FROM find_index WHERE link = ?").run(`sosia:evidence/${evidenceId}`);
}

function deleteTargetEvidence(db: DatabaseSync, target: string): void {
  const ids = (db.prepare("SELECT id FROM career_evidence WHERE target = ?").all(target) as Array<{ id: number }>).map((row) => Number(row.id));
  for (const id of ids) deleteCopiedEvidence(db, id, target);
}

/**
 * Undoes the employer edges and made employer recorded by a yes.
 * Removes only the evidence in this yes's own `added` lists. An edge without `was` goes
 * only when no other yes lists it; if it stays, it is `owner_confirmed` only while an
 * owner's yes rests on it. A made employer goes only when no other yes lists it, no other
 * edge reaches it, and the owner has said no yes to it; otherwise it stays as `proposed`.
 */
export function takeBackEmployer(db: DatabaseSync, suggestion: number, undo: EmployerUndo): void {
  const touchedEmployers = new Set<number>();
  for (const edge of undo.employerEdges ?? []) {
    const edgeRow = db.prepare("SELECT to_id FROM career_edges WHERE id = ?").get(edge.id) as { to_id: number } | undefined;
    if (edgeRow) touchedEmployers.add(Number(edgeRow.to_id));
    const edgeTarget = `edge:${edge.id}`;
    for (const evId of edge.added ?? []) deleteCopiedEvidence(db, evId, edgeTarget);

    const others = otherYesesListingEdge(db, undo.nodeId, edge.id, suggestion);
    if (edge.was !== undefined) {
      if (edge.was !== null || others.length === 0) {
        db.prepare(
          "UPDATE career_edges SET invalidated_at = ?, confirmation_state = COALESCE(?, confirmation_state), updated_at = COALESCE(?, updated_at) WHERE id = ?",
        ).run(edge.was, edge.wasState ?? null, edge.wasUpdatedAt ?? null, edge.id);
      } else {
        const hasOwnerYes = others.some((other) => other.acceptedBy !== "auto");
        const state = hasOwnerYes ? "owner_confirmed" : (edge.wasState ?? "proposed");
        db.prepare(
          "UPDATE career_edges SET invalidated_at = NULL, confirmation_state = ?, updated_at = COALESCE(?, updated_at) WHERE id = ?",
        ).run(state, edge.wasUpdatedAt ?? null, edge.id);
      }
    } else if (others.length === 0) {
      deleteTargetEvidence(db, edgeTarget);
      removeCareerEdge(edge.id, { db });
    } else {
      const hasOwnerYes = others.some((other) => other.acceptedBy !== "auto");
      db.prepare(
        "UPDATE career_edges SET confirmation_state = ?, updated_at = COALESCE(?, updated_at) WHERE id = ?",
      ).run(hasOwnerYes ? "owner_confirmed" : "proposed", edge.wasUpdatedAt ?? null, edge.id);
    }
  }

  if (undo.madeEmployer) {
    const empId = undo.madeEmployer.id;
    const empTarget = `node:${empId}`;
    for (const evId of undo.madeEmployer.added) deleteCopiedEvidence(db, evId, empTarget);

    const otherYesLists = db
      .prepare("SELECT 1 FROM suggestions WHERE state = 'yes' AND id <> ? AND json_extract(undo, '$.madeEmployer.id') = ? LIMIT 1")
      .get(suggestion, empId);
    const anyEdgeReaches = db.prepare("SELECT 1 FROM career_edges WHERE from_id = ? OR to_id = ? LIMIT 1").get(empId, empId);
    const empRow = db
      .prepare("SELECT confirmation_state, invalidated_at, summary, valid_from, valid_to, attributes FROM career_nodes WHERE id = ?")
      .get(empId) as
      | {
          confirmation_state: string;
          invalidated_at: string | null;
          summary: string | null;
          valid_from: string | null;
          valid_to: string | null;
          attributes: string | null;
        }
      | undefined;
    const empAttrs = parseJson(empRow?.attributes);
    const ownerEdited =
      !empRow ||
      empRow.confirmation_state === "owner_confirmed" ||
      empRow.invalidated_at !== null ||
      empRow.summary !== null ||
      empRow.valid_from !== null ||
      empRow.valid_to !== null ||
      (empAttrs !== null && Object.keys(empAttrs).some((k) => k !== "autoMadeEmployer")) ||
      Boolean(db.prepare("SELECT 1 FROM owner_yes WHERE node_id = ? LIMIT 1").get(empId)) ||
      Boolean(db.prepare("SELECT 1 FROM career_facets WHERE node_id = ? LIMIT 1").get(empId)) ||
      Boolean(db.prepare("SELECT 1 FROM piece_origin WHERE piece = ? AND program = 'gigradar' LIMIT 1").get(`sosia:fact/${empId}`)) ||
      Boolean(db.prepare("SELECT 1 FROM career_evidence WHERE target = ? LIMIT 1").get(empTarget)) ||
      Boolean(db.prepare("SELECT 1 FROM suggestions WHERE state = 'yes' AND id <> ? AND json_extract(undo, '$.nodeId') = ? LIMIT 1").get(suggestion, empId)) ||
      (Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'auto_accepts'").get()) &&
        Boolean(db.prepare("SELECT 1 FROM auto_accepts WHERE state = 'active' AND target = ? LIMIT 1").get(empTarget)));

    if (!otherYesLists && !anyEdgeReaches && !ownerEdited) {
      db.prepare("DELETE FROM career_nodes WHERE id = ?").run(empId);
      db.prepare("DELETE FROM piece_origin WHERE piece = ?").run(`sosia:fact/${empId}`);
      db.prepare("DELETE FROM find_index WHERE link = ?").run(`sosia:fact/${empId}`);
    }
  }

  for (const empId of touchedEmployers) {
    pruneEmptyAutoMadeEmployer(db, empId);
  }
}

/**
 * Removes an auto-created `proposed` `madeEmployer` placeholder once nothing rests on it:
 * no remaining edges, no remaining evidence, no active `auto_accepts` row, no remaining `yes`
 * suggestions, and never confirmed or edited by the owner.
 */
export function pruneEmptyAutoMadeEmployer(db: DatabaseSync, empId: number): boolean {
  const row = db
    .prepare("SELECT kind, confirmation_state, invalidated_at, summary, valid_from, valid_to, attributes FROM career_nodes WHERE id = ?")
    .get(empId) as
    | {
        kind: string;
        confirmation_state: string;
        invalidated_at: string | null;
        summary: string | null;
        valid_from: string | null;
        valid_to: string | null;
        attributes: string | null;
      }
    | undefined;
  if (!row || row.kind !== "employer" || row.confirmation_state !== "proposed" || row.invalidated_at !== null) return false;
  if (row.summary !== null || row.valid_from !== null || row.valid_to !== null) return false;
  const attrs = parseJson(row.attributes);
  if (!attrs || attrs.autoMadeEmployer !== true) return false;
  if (Object.keys(attrs).some((k) => k !== "autoMadeEmployer")) return false;
  if (db.prepare("SELECT 1 FROM owner_yes WHERE node_id = ? LIMIT 1").get(empId)) return false;
  if (db.prepare("SELECT 1 FROM career_facets WHERE node_id = ? LIMIT 1").get(empId)) return false;
  if (db.prepare("SELECT 1 FROM piece_origin WHERE piece = ? AND program = 'gigradar' LIMIT 1").get(`sosia:fact/${empId}`)) return false;
  if (db.prepare("SELECT 1 FROM career_edges WHERE from_id = ? OR to_id = ? LIMIT 1").get(empId, empId)) return false;
  if (db.prepare("SELECT 1 FROM career_evidence WHERE target = ? LIMIT 1").get(`node:${empId}`)) return false;
  if (
    db
      .prepare("SELECT 1 FROM suggestions WHERE state = 'yes' AND (json_extract(undo, '$.nodeId') = ? OR json_extract(undo, '$.madeEmployer.id') = ?) LIMIT 1")
      .get(empId, empId)
  ) {
    return false;
  }
  if (
    Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'auto_accepts'").get()) &&
    db.prepare("SELECT 1 FROM auto_accepts WHERE state = 'active' AND target = ? LIMIT 1").get(`node:${empId}`)
  ) {
    return false;
  }
  db.prepare("DELETE FROM career_nodes WHERE id = ?").run(empId);
  db.prepare("DELETE FROM piece_origin WHERE piece = ?").run(`sosia:fact/${empId}`);
  db.prepare("DELETE FROM find_index WHERE link = ?").run(`sosia:fact/${empId}`);
  return true;
}

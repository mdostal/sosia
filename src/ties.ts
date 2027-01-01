// A tie (rt-46a, rt-46b): the claim that one thing was used at, or belongs to,
// another. Its shape, the edge its two kinds give, its key, when two are the
// same, and how an end or edge is looked up on file. Never opens a database of
// its own, and never imports the record.
//
// Both are kept for years. The shape is frozen with format 10, and the key goes
// into the fingerprint of every suggested tie: change either and a tie the owner
// refused comes back. docs/ARCHITECTURE.md, "The tie", says what is in the key.
import { z } from "zod";

import { sameCertificate } from "./certificates.ts";
import { datesOf, readWrittenDate } from "./graph/dates.ts";
import { careerNodeKey, type CareerEdge, type DbOption } from "./graph/index.ts";
import { CAREER_NODE_KINDS, type CareerEdgeRelation, type CareerNodeKind, type ConfirmationState } from "./graph/schema.ts";
import type { Holds } from "./recording-hold.ts";
import { splitGluedRole, type FactIdentities, type FactRow } from "./suggestion-identity.ts";

// As at the top of record.ts.
const kind = z.enum(CAREER_NODE_KINDS);
const name = z.string().trim().min(1);
const date = z.string().trim().refine((value) => {
  const read = readWrittenDate(value);
  return !!read && "at" in read && read.at === value;
}, "Must be a valid ISO date such as 2019, 2019-03 or 2019-03-12");

/** The far end, by name. `from` tells two stays of one title apart; `issuer` and `credentialId` two certificates of one name. */
const End = z.object({ kind, name, employer: name.optional(), from: date.optional(), issuer: name.optional(), credentialId: name.optional() }).strict();
/** The near end is `kind`, `name` and `employer`. There is no relation field: the two kinds decide it (relationOf). */
export const TieSchema = z.object({ do: z.literal("tie"), kind, name, employer: name.optional(), to: End }).strict();
export type Tie = z.infer<typeof TieSchema>;

/** The edge between two kinds, and whether it goes from the near end to the far one. Null: these two have no tie. */
export function relationOf(near: CareerNodeKind, far: CareerNodeKind): { relation: CareerEdgeRelation; fromNear: boolean } | null {
  if (near === "skill" || near === "concept" || near === "methodology") {
    if (far === "role" || far === "project" || far === "employer") return { relation: "uses_skill", fromNear: false };
    if (far === "client") return { relation: "practiced_in", fromNear: true };
    if (near === "skill" && far === "certification") return { relation: "evidenced_by", fromNear: true };
  }
  if (near === "client" && far === "employer") return { relation: "client_of", fromNear: true };
  if (near === "project" && far === "client") return { relation: "part_of", fromNear: true };
  return null;
}

const employerKey = (employer: string | undefined): string => (employer === undefined ? "" : careerNodeKey("employer", employer));

/** Words that differ only in how they were typed or read from a page are one. Punctuation stays. In the key, so frozen with it. */
const fold = (words: string): string => words.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();

/** The tie's words as one string; "" stands for what it does not say. Takes no facts, so it stays the same when an employer comes on file. Names and employers are folded by careerNodeKey, which goes further. Whether a tie was refused, undone or already said is asked with sameTie, never by this alone. */
export function tieKey({ kind, name, employer, to }: Tie): string {
  return JSON.stringify([
    kind, careerNodeKey(kind, name), employerKey(employer),
    to.kind, careerNodeKey(to.kind, to.name), employerKey(to.employer),
    to.from ?? "", fold(to.issuer ?? ""), fold(to.credentialId ?? ""),
  ]);
}

/**
 * Whether two ties claim the same. What only one of them says never sets them
 * apart, so this is not an equivalence: a tie without a start is the same as
 * the one from 2009 and as the one from 2014, which differ. Compare pairs;
 * never group by it.
 */
export function sameTie(a: Tie, b: Tie, facts: FactIdentities): boolean {
  const nameKey = (kind: CareerNodeKind, name: string): string => {
    const key = careerNodeKey(kind, name);
    return kind === "employer" ? facts.employerKeys.get(key) ?? key : key;
  };
  const sameEnd = (x: Pick<Tie, "kind" | "name" | "employer">, y: Pick<Tie, "kind" | "name" | "employer">): boolean =>
    x.kind === y.kind && nameKey(x.kind, x.name) === nameKey(y.kind, y.name)
    && (x.employer === undefined || y.employer === undefined || nameKey("employer", x.employer) === nameKey("employer", y.employer));
  // Giver, credential number and start compare as they do for certificates on file; the names were compared above.
  const details = ({ from, issuer, credentialId }: Tie["to"]) => ({ name: "", ...(from && { from }), ...(issuer && { issuer: fold(issuer) }), ...(credentialId && { credentialId: fold(credentialId) }) });
  return sameEnd(a, b) && sameEnd(a.to, b.to) && sameCertificate(details(a.to), details(b.to));
}

/** One end of a tie, as either the near end or `to` carries it. */
export type TieEnd = {
  kind: CareerNodeKind;
  name: string;
  employer?: string | undefined;
  from?: string | undefined;
  issuer?: string | undefined;
  credentialId?: string | undefined;
};

const startsAgree = (a: string, b: string): boolean => {
  const shared = Math.min(a.length, b.length);
  return a.slice(0, shared) === b.slice(0, shared);
};

function parseAttr(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** Whether a live certification row on file matches a tie's certificate end (optionally across versions). */
export function certRowMatchesTieEnd(row: FactRow, end: TieEnd, opts?: { versions?: boolean }): boolean {
  if (row.kind !== "certification" || row.invalidated_at || end.kind !== "certification") return false;
  const attr = parseAttr(row.attributes);
  const dates = datesOf({ kind: "certification", validFrom: row.valid_from, validTo: row.valid_to, attributes: attr });
  const wanted = {
    name: end.name,
    ...(end.from ? { from: end.from } : {}),
    ...(end.issuer ? { issuer: end.issuer } : {}),
    ...(end.credentialId ? { credentialId: end.credentialId } : {}),
  };
  const onFile = {
    name: row.name,
    ...(typeof attr.issuer === "string" && attr.issuer.trim() ? { issuer: attr.issuer.trim() } : {}),
    ...(typeof attr.credentialId === "string" && attr.credentialId.trim() ? { credentialId: attr.credentialId.trim() } : {}),
    ...(dates.from ? { from: dates.from } : {}),
    ...(dates.to ? { to: dates.to } : {}),
  };
  return sameCertificate(wanted, onFile, opts);
}

/**
 * The live fact on file that one end of a tie names: its row when exactly one
 * live fact fits, "none" when none is live (missing or withdrawn), or "several"
 * when more than one live fact fits (such as two stays of one title without a start).
 */
export function endOnFile(
  end: TieEnd,
  facts: FactIdentities,
  opts?: { visible?: (nodeId: number) => boolean },
): FactRow | "none" | "several" {
  const shown = (row: FactRow): boolean => !row.invalidated_at && (!opts?.visible || opts.visible(row.id));
  if (end.kind === "employer") {
    const key = careerNodeKey("employer", end.name);
    const mapped = facts.employerKeys.get(key);
    const entries = [
      ...(mapped?.startsWith("node:") ? (facts.byId.get(Number(mapped.slice(5))) ?? []) : []),
      ...(facts.byKey.get(`employer:${key}`) ?? []),
    ];
    const live = [...new Map(entries.filter(({ row }) => shown(row)).map(({ row }) => [row.id, row])).values()];
    return live.length === 1 ? live[0]! : live.length > 1 ? "several" : "none";
  }
  if (end.kind === "certification") {
    const seen = new Map<number, FactRow>();
    for (const { row } of facts.entries) {
      if (row.kind !== "certification" || !shown(row) || seen.has(row.id)) continue;
      if (certRowMatchesTieEnd(row, end)) seen.set(row.id, row);
    }
    const live = [...seen.values()];
    return live.length === 1 ? live[0]! : live.length > 1 ? "several" : "none";
  }
  const key = careerNodeKey(end.kind, end.name);
  const rawEmp = end.employer ? careerNodeKey("employer", end.employer) : null;
  const wantedEmployer = rawEmp ? facts.employerKeys.get(rawEmp) ?? rawEmp : null;
  const wantedStart = end.from ?? null;
  const matches = [
    ...(facts.byKey.get(`${end.kind}:${key}`) ?? []),
    ...(end.kind === "role" && wantedEmployer ? (facts.gluedByKey?.get(key) ?? []) : []),
  ].filter(({ row, identity }) => {
    if (!shown(row)) return false;
    if (wantedEmployer && identity.employer && identity.employer !== wantedEmployer) return false;
    if (wantedStart) {
      let rowStart = identity.start;
      if (rowStart === null && end.kind !== "role") {
        rowStart = datesOf({ kind: end.kind, validFrom: row.valid_from, validTo: row.valid_to, attributes: parseAttr(row.attributes) }).from;
      }
      if (rowStart !== null && !startsAgree(rowStart, wantedStart)) return false;
    }
    return true;
  });
  const live = [...new Map(matches.map(({ row }) => [row.id, row])).values()];
  return live.length === 1 ? live[0]! : live.length > 1 ? "several" : "none";
}

type EdgeRow = {
  id: number;
  from_id: number;
  to_id: number;
  relation: CareerEdgeRelation;
  rationale: string | null;
  bridge_ref: string | null;
  valid_from: string | null;
  valid_to: string | null;
  recorded_at: string | null;
  invalidated_at: string | null;
  supersedes_id: number | null;
  evidence_refs: string | null;
  confidence: number | null;
  confirmation_state: ConfirmationState;
  created_at: string;
  updated_at: string;
};

function parseRefs(text: string | null): string[] {
  try {
    const value = JSON.parse(text ?? "[]") as unknown;
    return Array.isArray(value) ? value.filter((ref): ref is string => typeof ref === "string") : [];
  } catch {
    return [];
  }
}

/**
 * The edge already between two facts, in either direction. `uses_skill` and
 * `practiced_in` count as one relation; no other pair does. A withdrawn edge
 * is given back too (after any live one), so the owner can revive it instead
 * of making a second edge.
 */
export function liveEdge(
  db: NonNullable<DbOption["db"]>,
  nearId: number,
  farId: number,
  relation: CareerEdgeRelation,
): CareerEdge | null {
  const skillPair = relation === "uses_skill" || relation === "practiced_in";
  const row = (
    skillPair
      ? db
          .prepare(
            `SELECT * FROM career_edges
             WHERE ((from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?))
               AND relation IN ('uses_skill', 'practiced_in')
             ORDER BY invalidated_at IS NOT NULL, relation <> ?, id
             LIMIT 1`,
          )
          .get(nearId, farId, farId, nearId, relation)
      : db
          .prepare(
            `SELECT * FROM career_edges
             WHERE ((from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?))
               AND relation = ?
             ORDER BY invalidated_at IS NOT NULL, id
             LIMIT 1`,
          )
          .get(nearId, farId, farId, nearId, relation)
  ) as EdgeRow | undefined;
  if (!row) return null;
  return {
    id: row.id,
    fromId: row.from_id,
    toId: row.to_id,
    relation: row.relation,
    rationale: row.rationale,
    bridgeRef: row.bridge_ref,
    validFrom: row.valid_from,
    validTo: row.valid_to,
    recordedAt: row.recorded_at ?? row.created_at,
    invalidatedAt: row.invalidated_at,
    supersedesId: row.supersedes_id,
    evidenceRefs: parseRefs(row.evidence_refs),
    confidence: row.confidence,
    confirmationState: row.confirmation_state,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** One fact on file that waiting ties may point to (or originate from, for `project -> client`). */
export interface WaitingTieTarget {
  id: number;
  kind: CareerNodeKind;
  name: string;
  /** Additional spellings (e.g. employer aliases). */
  aliases?: readonly string[];
  /** Employer names/aliases that own this role/project/outcome. */
  employerNames?: readonly string[];
  /** Start date on file, used to tell two stays of one role title apart. */
  from?: string | null;
}

/** One free (unheld) source passage backing a waiting tie. */
export interface WaitingTieSource {
  source: string;
  passage: string;
  link: string;
}

/** One waiting tie matched to a requested target fact. */
export interface WaitingTieHit {
  targetId: number;
  matched: "far" | "near";
  otherKind: CareerNodeKind;
  otherName: string;
  suggestionId: number;
  sources: WaitingTieSource[];
}

/** Waiting ties matching any of the requested targets, plus how many unique held ties were left out. */
export interface WaitingTiesResult {
  hits: WaitingTieHit[];
  held: number;
  /** Dedup keys (`<targetId>|<matched>|<otherKind>|<otherKey>`) for held waiting ties. */
  heldKeys: Set<string>;
}

const VALID_KINDS = new Set<string>(CAREER_NODE_KINDS);
const ISO_DATE_RE = /^\d{4}(?:-\d{2}(?:-\d{2})?)?$/;

function trimNonEmpty(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) return false;
  const read = readWrittenDate(value);
  return !!read && "at" in read && read.at === value;
}

/** Fast structural equivalent of `TieSchema` (avoids Zod overhead when scanning tens of thousands of waiting rows). */
function parseFastTie(raw: unknown): Tie | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (obj.do !== "tie" || typeof obj.kind !== "string" || !VALID_KINDS.has(obj.kind)) return null;
  for (const k in obj) {
    if (k !== "do" && k !== "kind" && k !== "name" && k !== "employer" && k !== "to") return null;
  }
  const nearName = trimNonEmpty(obj.name);
  if (!nearName) return null;
  let nearEmployer: string | undefined;
  if (obj.employer !== undefined) {
    const emp = trimNonEmpty(obj.employer);
    if (!emp) return null;
    nearEmployer = emp;
  }
  const toRaw = obj.to;
  if (!toRaw || typeof toRaw !== "object" || Array.isArray(toRaw)) return null;
  const to = toRaw as Record<string, unknown>;
  if (typeof to.kind !== "string" || !VALID_KINDS.has(to.kind)) return null;
  for (const k in to) {
    if (k !== "kind" && k !== "name" && k !== "employer" && k !== "from" && k !== "issuer" && k !== "credentialId") return null;
  }
  const farName = trimNonEmpty(to.name);
  if (!farName) return null;
  let farEmployer: string | undefined;
  if (to.employer !== undefined) {
    const emp = trimNonEmpty(to.employer);
    if (!emp) return null;
    farEmployer = emp;
  }
  let farFrom: string | undefined;
  if (to.from !== undefined) {
    const f = trimNonEmpty(to.from);
    if (!f || !isValidIsoDate(f)) return null;
    farFrom = f;
  }
  let issuer: string | undefined;
  if (to.issuer !== undefined) {
    const iss = trimNonEmpty(to.issuer);
    if (!iss) return null;
    issuer = iss;
  }
  let credentialId: string | undefined;
  if (to.credentialId !== undefined) {
    const cid = trimNonEmpty(to.credentialId);
    if (!cid) return null;
    credentialId = cid;
  }
  const nearKind = obj.kind as CareerNodeKind;
  const farKind = to.kind as CareerNodeKind;
  if (!relationOf(nearKind, farKind)) return null;
  return {
    do: "tie",
    kind: nearKind,
    name: nearName,
    ...(nearEmployer !== undefined ? { employer: nearEmployer } : {}),
    to: {
      kind: farKind,
      name: farName,
      ...(farEmployer !== undefined ? { employer: farEmployer } : {}),
      ...(farFrom !== undefined ? { from: farFrom } : {}),
      ...(issuer !== undefined ? { issuer } : {}),
      ...(credentialId !== undefined ? { credentialId } : {}),
    },
  };
}

interface RawStoredSource {
  source?: unknown;
  passage?: unknown;
  change?: unknown;
}

/** Optional visibility callbacks for `waitingTiesByFarEnd`, reusing the caller's single-pass state/edge maps. */
export interface WaitingTiesOptions {
  /** Whether a live node id is visible (not held and not denied). Defaults to all non-invalidated nodes. */
  visible?: (nodeId: number) => boolean;
  /** Whether a live edge id is visible (not held and not denied). Defaults to all non-invalidated edges. */
  shows?: (edgeId: number) => boolean;
}

/**
 * Reads waiting tie suggestions whose far end (or near end, for `project -> client`) matches one of `targets`,
 * in a single read-only scan over `suggestions`. Held sources are filtered with `holds` matching `saidFreely`
 * semantics so a held source never leaks words or names, and unique held ties are counted only in `held`/`heldKeys`.
 */
export function waitingTiesByFarEnd(
  db: NonNullable<DbOption["db"]>,
  targets: readonly WaitingTieTarget[],
  holds: Holds,
  opts?: WaitingTiesOptions,
): WaitingTiesResult {
  const hits: WaitingTieHit[] = [];
  const heldKeys = new Set<string>();
  if (!targets.length) return { hits, held: 0, heldKeys };

  const hasTable = Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'suggestions'").get());
  if (!hasTable) return { hits, held: 0, heldKeys };

  interface IndexedTarget {
    id: number;
    kind: CareerNodeKind;
    from: string | null;
    employerKeys: Set<string>;
    gluedEmpKey?: string;
  }
  const byKindKey = new Map<string, IndexedTarget[]>();
  const gluedRoleByKey = new Map<string, IndexedTarget[]>();
  const employerKeysAll = new Set<string>();
  const targetIds = new Set<number>();
  const nonEmployerKinds = new Set<CareerNodeKind>();
  const pushTo = (map: Map<string, IndexedTarget[]>, key: string, entry: IndexedTarget): void => {
    const list = map.get(key);
    if (list) {
      if (!list.some((item) => item.id === entry.id)) list.push(entry);
    } else {
      map.set(key, [entry]);
    }
  };
  const addTarget = (kind: CareerNodeKind, rawName: string, entry: IndexedTarget): void => {
    pushTo(byKindKey, `${kind}|${careerNodeKey(kind, rawName)}`, entry);
  };

  for (const target of targets) {
    targetIds.add(target.id);
    const empKeys = new Set<string>();
    if (target.kind === "employer") {
      const k = careerNodeKey("employer", target.name);
      empKeys.add(k);
      employerKeysAll.add(k);
      for (const alias of target.aliases ?? []) {
        const ak = careerNodeKey("employer", alias);
        empKeys.add(ak);
        employerKeysAll.add(ak);
      }
    } else {
      nonEmployerKinds.add(target.kind);
      for (const emp of target.employerNames ?? []) {
        const ek = careerNodeKey("employer", emp);
        empKeys.add(ek);
        employerKeysAll.add(ek);
      }
    }
    const entry: IndexedTarget = {
      id: target.id,
      kind: target.kind,
      from: target.from ?? null,
      employerKeys: empKeys,
    };
    addTarget(target.kind, target.name, entry);
    if (target.kind === "employer") {
      for (const alias of target.aliases ?? []) addTarget("employer", alias, entry);
    } else if (target.kind === "role") {
      const glued = splitGluedRole(target.name);
      if (glued) {
        const gEmp = careerNodeKey("employer", glued.employer);
        if (empKeys.size === 0 || empKeys.has(gEmp)) {
          entry.gluedEmpKey = gEmp;
          pushTo(gluedRoleByKey, careerNodeKey("role", glued.title), entry);
        }
      }
    }
  }

  const keyCache = new Map<string, string>();
  const cachedKey = (kind: CareerNodeKind, rawName: string): string => {
    const cacheId = `${kind}\0${rawName}`;
    let found = keyCache.get(cacheId);
    if (found === undefined) {
      found = careerNodeKey(kind, rawName);
      keyCache.set(cacheId, found);
    }
    return found;
  };

  // Index other live visible nodes of the same (kind, key) across the twin so unscoped or
  // multi-stay ties matching another live node elsewhere are treated as ambiguous (matching endOnFile).
  const otherByKindKey = new Map<string, IndexedTarget[]>();
  const otherGluedRoleByKey = new Map<string, IndexedTarget[]>();
  if (nonEmployerKinds.size > 0) {
    interface LiveOtherRow {
      id: number;
      kind: CareerNodeKind;
      name: string;
      attributes: string;
      valid_from: string | null;
      valid_to: string | null;
    }
    const liveRows = db
      .prepare(
        `SELECT id, kind, name, attributes, valid_from, valid_to
         FROM career_nodes
         WHERE invalidated_at IS NULL
           AND kind IN (SELECT value FROM json_each(?))`,
      )
      .all(JSON.stringify([...nonEmployerKinds])) as unknown as LiveOtherRow[];

    const colliding: Array<{
      row: LiveOtherRow;
      rowId: number;
      directKey: string;
      gluedTitleKey: string | null;
      gluedEmpKey: string | null;
    }> = [];
    for (const row of liveRows) {
      const rowId = Number(row.id);
      if (targetIds.has(rowId)) continue;
      if (opts?.visible && !opts.visible(rowId)) continue;
      const directKey = cachedKey(row.kind, row.name);
      let gluedTitleKey: string | null = null;
      let gluedEmpKey: string | null = null;
      if (row.kind === "role") {
        const glued = splitGluedRole(row.name);
        if (glued) {
          gluedTitleKey = cachedKey("role", glued.title);
          gluedEmpKey = cachedKey("employer", glued.employer);
        }
      }
      const touchesTarget =
        byKindKey.has(`${row.kind}|${directKey}`) ||
        (row.kind === "role" && gluedRoleByKey.has(directKey)) ||
        (gluedTitleKey !== null && (byKindKey.has(`role|${gluedTitleKey}`) || gluedRoleByKey.has(gluedTitleKey)));
      if (!touchesTarget) continue;
      colliding.push({ row, rowId, directKey, gluedTitleKey, gluedEmpKey });
    }

    if (colliding.length > 0) {
      const otherEmpKeys = new Map<number, Set<string>>();
      const empEdges = db
        .prepare(
          `SELECT e.id AS edge_id, e.from_id, n.id AS emp_id, n.name AS emp_name, n.attributes AS emp_attr
           FROM career_edges e
           JOIN career_nodes n ON n.id = e.to_id
           WHERE e.invalidated_at IS NULL
             AND n.invalidated_at IS NULL
             AND n.kind = 'employer'
             AND e.relation IN ('role_at', 'part_of')
             AND e.from_id IN (SELECT value FROM json_each(?))`,
        )
        .all(JSON.stringify(colliding.map((c) => c.rowId))) as unknown as Array<{
        edge_id: number;
        from_id: number;
        emp_id: number;
        emp_name: string;
        emp_attr: string;
      }>;
      for (const link of empEdges) {
        if (opts?.shows && !opts.shows(Number(link.edge_id))) continue;
        if (opts?.visible && !opts.visible(Number(link.emp_id))) continue;
        const fromId = Number(link.from_id);
        let set = otherEmpKeys.get(fromId);
        if (!set) {
          set = new Set();
          otherEmpKeys.set(fromId, set);
        }
        set.add(cachedKey("employer", link.emp_name));
        const empAttr = parseAttr(link.emp_attr);
        if (Array.isArray(empAttr.aliases)) {
          for (const alias of empAttr.aliases) {
            if (typeof alias === "string" && alias.trim()) {
              set.add(cachedKey("employer", alias));
            }
          }
        }
      }

      for (const { row, rowId, directKey, gluedTitleKey, gluedEmpKey } of colliding) {
        const attr = parseAttr(row.attributes);
        const empKeys = otherEmpKeys.get(rowId) ?? new Set<string>();
        const from = datesOf({ kind: row.kind, validFrom: row.valid_from, validTo: row.valid_to, attributes: attr }).from;
        const entry: IndexedTarget = {
          id: rowId,
          kind: row.kind,
          from,
          employerKeys: empKeys,
        };
        pushTo(otherByKindKey, `${row.kind}|${directKey}`, entry);
        if (gluedTitleKey !== null && gluedEmpKey !== null && (empKeys.size === 0 || empKeys.has(gluedEmpKey))) {
          entry.gluedEmpKey = gluedEmpKey;
          pushTo(otherGluedRoleByKey, gluedTitleKey, entry);
        }
      }
    }
  }

  const matchesCandidate = (
    cand: IndexedTarget,
    wantedEmpKey: string | null,
    endFrom: string | undefined,
    viaGlued: boolean,
  ): boolean => {
    if (wantedEmpKey && cand.kind !== "employer") {
      if (viaGlued) {
        const ok = cand.employerKeys.size > 0 ? cand.employerKeys.has(wantedEmpKey) : cand.gluedEmpKey === wantedEmpKey;
        if (!ok) return false;
      } else if (!cand.employerKeys.has(wantedEmpKey)) {
        return false;
      }
    }
    if (endFrom && cand.from !== null && !startsAgree(cand.from, endFrom)) {
      return false;
    }
    return true;
  };

  const matchEnd = (end: TieEnd): IndexedTarget | null => {
    const directKey = cachedKey(end.kind, end.name);
    const explicitEmpKey = end.employer ? cachedKey("employer", end.employer) : null;
    const glued = end.kind === "role" && !explicitEmpKey ? splitGluedRole(end.name) : null;
    const gluedEmpKey = glued ? cachedKey("employer", glued.employer) : null;
    const useGluedEnd = glued !== null && gluedEmpKey !== null && employerKeysAll.has(gluedEmpKey);
    const unwrappedKey = useGluedEnd ? cachedKey("role", glued.title) : null;

    const matchedTargets = new Map<number, IndexedTarget>();
    for (const cand of byKindKey.get(`${end.kind}|${directKey}`) ?? []) {
      if (matchesCandidate(cand, explicitEmpKey, end.from, false)) matchedTargets.set(cand.id, cand);
    }
    if (end.kind === "role" && explicitEmpKey) {
      for (const cand of gluedRoleByKey.get(directKey) ?? []) {
        if (matchesCandidate(cand, explicitEmpKey, end.from, true)) matchedTargets.set(cand.id, cand);
      }
    }
    if (useGluedEnd && unwrappedKey !== null) {
      for (const cand of byKindKey.get(`role|${unwrappedKey}`) ?? []) {
        if (matchesCandidate(cand, gluedEmpKey, end.from, false)) matchedTargets.set(cand.id, cand);
      }
      for (const cand of gluedRoleByKey.get(unwrappedKey) ?? []) {
        if (matchesCandidate(cand, gluedEmpKey, end.from, true)) matchedTargets.set(cand.id, cand);
      }
    }
    if (matchedTargets.size !== 1) return null;

    if (otherByKindKey.size > 0 || otherGluedRoleByKey.size > 0) {
      for (const other of otherByKindKey.get(`${end.kind}|${directKey}`) ?? []) {
        if (matchesCandidate(other, explicitEmpKey, end.from, false)) return null;
      }
      if (end.kind === "role" && explicitEmpKey) {
        for (const other of otherGluedRoleByKey.get(directKey) ?? []) {
          if (matchesCandidate(other, explicitEmpKey, end.from, true)) return null;
        }
      }
      if (useGluedEnd && unwrappedKey !== null) {
        for (const other of otherByKindKey.get(`role|${unwrappedKey}`) ?? []) {
          if (matchesCandidate(other, gluedEmpKey, end.from, false)) return null;
        }
        for (const other of otherGluedRoleByKey.get(unwrappedKey) ?? []) {
          if (matchesCandidate(other, gluedEmpKey, end.from, true)) return null;
        }
      }
    }

    return matchedTargets.values().next().value!;
  };

  const matchTie = (tie: Tie): Array<{ targetId: number; matched: "far" | "near"; otherKind: CareerNodeKind; otherName: string }> => {
    const out: Array<{ targetId: number; matched: "far" | "near"; otherKind: CareerNodeKind; otherName: string }> = [];
    const farMatch = matchEnd(tie.to);
    if (farMatch) {
      out.push({ targetId: farMatch.id, matched: "far", otherKind: tie.kind, otherName: tie.name });
    }
    if (tie.kind === "project" && tie.to.kind === "client") {
      const nearMatch = matchEnd({ kind: tie.kind, name: tie.name, ...(tie.employer ? { employer: tie.employer } : {}) });
      if (nearMatch) {
        out.push({ targetId: nearMatch.id, matched: "near", otherKind: tie.to.kind, otherName: tie.to.name });
      }
    }
    return out;
  };

  const stmt = db.prepare(
    `SELECT id, from_source, what, passage, sources
     FROM suggestions
     WHERE state = 'waiting'
       AND (instr(what, '"tie"') > 0 OR instr(what, '\\u') > 0)
     ORDER BY id`,
  );
  stmt.setReturnArrays(true);
  const rows = stmt.all() as unknown as Array<[number, string, string, string, string | null]>;

  const freeKeys = new Set<string>();
  const toLink = (source: string, id: number): string =>
    /^(?:sosia:|https?:)/.test(source) ? source : `sosia:suggestion/${id}`;

  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i]!;
    const id = Number(row[0]);
    const fromSource = row[1];
    const whatRaw = row[2];
    const passage = row[3];
    const sourcesJson = row[4];

    let parsedRaw: unknown;
    try {
      parsedRaw = JSON.parse(whatRaw);
    } catch {
      continue;
    }
    const ownTie = parseFastTie(parsedRaw);
    if (!ownTie) continue;

    // Fast reject before parsing `sources` or checking holds ONLY when `sources` cannot supply an
    // alternate `change` (e.g. a free source supplying `to.from` when `row.what` came from a held source).
    const roughMatches = matchTie(ownTie);
    const mayHaveSourceChange = Boolean(
      sourcesJson && sourcesJson !== "[]" && (sourcesJson.includes('"change"') || sourcesJson.includes("\\u")),
    );
    if (!roughMatches.length && !mayHaveSourceChange) continue;

    let stored: RawStoredSource[] = [];
    if (sourcesJson && sourcesJson !== "[]") {
      try {
        const parsed = JSON.parse(sourcesJson) as unknown;
        if (Array.isArray(parsed)) stored = parsed as RawStoredSource[];
      } catch {
        stored = [];
      }
    }

    interface SourceEntry {
      source: string;
      passage: string;
      change?: Tie;
    }
    const allSources: SourceEntry[] = [];
    if (stored.length === 1) {
      const s = stored[0]!;
      if (typeof s.source === "string" && typeof s.passage === "string") {
        const sc = s.change !== undefined ? parseFastTie(s.change) ?? ownTie : ownTie;
        allSources.push({ source: s.source, passage: s.passage, change: sc });
      }
    } else if (stored.length > 1) {
      for (const s of stored) {
        if (typeof s.source !== "string" || typeof s.passage !== "string") continue;
        const sc = s.change !== undefined ? parseFastTie(s.change) ?? undefined : undefined;
        allSources.push({ source: s.source, passage: s.passage, ...(sc ? { change: sc } : {}) });
      }
    }
    if (!allSources.length) {
      allSources.push({ source: fromSource, passage, change: ownTie });
    }

    const freeSources = allSources.filter((s) => holds(s.source) === null);
    let effectiveTie: Tie | null = null;
    if (freeSources.length === allSources.length) {
      effectiveTie = ownTie;
    } else if (freeSources.length > 0) {
      const speak = freeSources.filter((s): s is SourceEntry & { change: Tie } => s.change !== undefined);
      const lead = speak.find((s) => s.source === fromSource) ?? speak[0];
      if (lead) effectiveTie = lead.change;
    }

    if (!effectiveTie) {
      const heldMatches =
        roughMatches.length > 0
          ? roughMatches
          : allSources.flatMap((s) => (s.change && s.change !== ownTie ? matchTie(s.change) : []));
      for (const m of heldMatches) {
        heldKeys.add(`${m.targetId}|${m.matched}|${m.otherKind}|${careerNodeKey(m.otherKind, m.otherName)}`);
      }
      continue;
    }

    const matches = effectiveTie === ownTie ? roughMatches : matchTie(effectiveTie);
    if (!matches.length) continue;

    const cleanSources: WaitingTieSource[] = freeSources.map((s) => ({
      source: s.source,
      passage: s.passage,
      link: toLink(s.source, id),
    }));
    for (const m of matches) {
      const key = `${m.targetId}|${m.matched}|${m.otherKind}|${careerNodeKey(m.otherKind, m.otherName)}`;
      freeKeys.add(key);
      hits.push({
        targetId: m.targetId,
        matched: m.matched,
        otherKind: m.otherKind,
        otherName: m.otherName,
        suggestionId: id,
        sources: cleanSources,
      });
    }
  }

  // If a tie is also backed by a free suggestion for the same target & other end, do not count it as held.
  for (const key of freeKeys) heldKeys.delete(key);

  return { hits, held: heldKeys.size, heldKeys };
}

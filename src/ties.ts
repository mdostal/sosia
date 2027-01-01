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
import type { FactIdentities, FactRow } from "./suggestion-identity.ts";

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

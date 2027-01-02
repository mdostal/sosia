import type { DatabaseSync } from "node:sqlite";
import { certificatesShown } from "./certificate-shown.ts";
import { getCareerNode, getCareerNodes } from "./graph/index.ts";

export interface LinkedCertificate {
  link: string;
  name: string;
  issuer: string | null;
  validFrom: string | null;
  validTo: string | null;
  /** A paper on the certificate is held: a giver or a date it does not show is not said to be missing. */
  datesHeld?: boolean;
}

/**
 * Earned proof stays on file after expiry; withdrawn or unaccepted links prove nothing. Does not ask `edgesShown`:
 * only links with the owner's own yes count here, between two facts that are there, and those are never held.
 */
export function linkedCertificatesFor(db: DatabaseSync, nodeIds: number[]): Map<number, LinkedCertificate[]> {
  const ids = db.prepare(`SELECT DISTINCT n.id, e.from_id FROM career_edges e JOIN career_nodes n ON n.id = e.to_id
    JOIN career_nodes skill ON skill.id = e.from_id
    WHERE e.from_id IN (SELECT value FROM json_each(?)) AND e.relation = 'evidenced_by' AND e.invalidated_at IS NULL
    AND e.confirmation_state = 'owner_confirmed' AND n.kind = 'certification'
    AND n.confirmation_state = 'owner_confirmed' AND n.invalidated_at IS NULL AND skill.invalidated_at IS NULL`).all(JSON.stringify(nodeIds)) as Array<{ id: number; from_id: number }>;
  if (!ids.length) return new Map();
  // What only a held paper says of it is not told here either, also after the owner's yes.
  const shown = certificatesShown(db);
  const certificates = new Map(getCareerNodes([...new Set(ids.map(row => row.id))], { db }).map((node): [number, LinkedCertificate] => {
    const { issuer, from, to, held } = shown(node);
    return [node.id, { link: `sosia:fact/${node.id}`, name: node.name, issuer, validFrom: from, validTo: to, ...(held && !(issuer && from && to) ? { datesHeld: true } : {}) }];
  }));
  const result = new Map<number, LinkedCertificate[]>();
  for (const row of ids) {
    const certificate = certificates.get(row.id);
    if (certificate) result.set(row.from_id, [...(result.get(row.from_id) ?? []), certificate]);
  }
  return result;
}
export function linkedCertificates(db: DatabaseSync, nodeId: number): LinkedCertificate[] {
  return linkedCertificatesFor(db, [nodeId]).get(nodeId) ?? [];
}
export const certificateWords = (certificate: LinkedCertificate): string => {
  const missing = certificate.datesHeld ? "not shown" : "not on file";
  return `${certificate.name}; giver: ${certificate.issuer ?? missing}; earned ${certificate.validFrom ?? `date ${missing}`}; ${certificate.validTo ? `ran out in ${certificate.validTo}` : `expiry ${missing}`}`;
};

/** Explicit allowlist: never serialize certificate attributes into outward answers. */
export function certificateDetails(db: DatabaseSync, id: number): { words: string; date: string | null } | null {
  const node = getCareerNode(id, { db });
  if (!node || node.kind !== "certification") return null;
  const { issuer, from, to } = certificatesShown(db)(node);
  return { words: [issuer ? `Given by ${issuer}` : "", from ? `Earned ${from}` : "", to ? `Ran out in ${to}` : ""].filter(Boolean).join("; "), date: from };
}

import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

// A certificate's qualifiers stay in its name: level, version and exam number
// cannot disappear when two files are compared.
export interface CertificateIdentity {
  name: string;
  issuer?: string;
  credentialId?: string;
  from?: string;
  to?: string;
}
const words = (value: string): string => value.normalize("NFKC").toLowerCase().replace(/_/g, " ").replace(/\b(?:certificate|certification|certified)\b/g, "certification").match(/[\p{L}\p{N}]+/gu)?.join(" ") ?? "";
export const certificateNameKey = words;
const number = (value: string): string => value.normalize("NFKC").trim().toLowerCase();
const dateCompatible = (a?: string, b?: string): boolean => !a || !b || a.startsWith(b) || b.startsWith(a);
export function sameCertificate(a: CertificateIdentity, b: CertificateIdentity): boolean {
  const combined = exactCertificate(a, b);
  const chronological = !combined.from || !combined.to || combined.from.slice(0, Math.min(combined.from.length, combined.to.length)) <= combined.to.slice(0, Math.min(combined.from.length, combined.to.length));
  return chronological && words(a.name) === words(b.name)
    && (!a.issuer || !b.issuer || words(a.issuer) === words(b.issuer))
    && (!a.credentialId || !b.credentialId || number(a.credentialId) === number(b.credentialId))
    && dateCompatible(a.from, b.from) && dateCompatible(a.to, b.to);
}
export function exactCertificate<T extends CertificateIdentity>(a: T, b: CertificateIdentity): T {
  const result = { ...a };
  for (const field of ["issuer", "credentialId", "from", "to"] as const) {
    const old = a[field], next = b[field];
    if (next && (!old || ((field === "from" || field === "to") && next.length > old.length))) result[field] = next;
  }
  return result;
}
export function certificateKey(c: CertificateIdentity): string {
  const identity = JSON.stringify([words(c.name), words(c.issuer ?? ""), number(c.credentialId ?? ""), c.from ?? "", c.to ?? ""]);
  return `certificate:${createHash("sha256").update(identity).digest("hex")}`;
}

/** A refusal covers only the same detail or less; new detail needs a new yes. */
export function certificateCovers(known: CertificateIdentity, incoming: CertificateIdentity): boolean {
  return sameCertificate(known, incoming) && (["issuer", "credentialId", "from", "to"] as const).every((field) => {
    const next = incoming[field], old = known[field];
    return !next || (!!old && ((field !== "from" && field !== "to") || old.startsWith(next)));
  });
}

/**
 * Skills backed by a certificate on file, read from confirmed `evidenced_by` edges.
 * Works identically for skills linked via `skill -> certification` ties and older `skills` rows.
 */
export function certificateSkills(db: DatabaseSync, certId: number): string[] {
  const rows = db
    .prepare(
      `SELECT n.name
       FROM career_edges e
       JOIN career_nodes n ON n.id = e.from_id
       WHERE e.to_id = ?
         AND e.relation = 'evidenced_by'
         AND e.invalidated_at IS NULL
         AND e.confirmation_state = 'owner_confirmed'
         AND n.kind = 'skill'
         AND n.invalidated_at IS NULL
       ORDER BY n.name, n.id`,
    )
    .all(certId) as Array<{ name: string }>;
  return [...new Set(rows.map((row) => row.name))];
}

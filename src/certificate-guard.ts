// One certificate, once on file. Whoever takes something back goes through `certificateTwins` before and after
// (keepCertificatesOne in record.ts): what was undone must not put a certificate beside another one that says the same.
import type { DatabaseSync } from "node:sqlite";

import { certificateNameKey, sameCertificate, type CertificateIdentity } from "./certificates.ts";
import { saidTwo } from "./same-name-key.ts";
import { factHidden, statesFor } from "./state.ts";
import { certificateIdentity } from "./suggestion-identity.ts";

const hasTable = (db: DatabaseSync, name: string): boolean => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name));

/** The certificates a new one may be compared with: not withdrawn, not denied, and not known only from a held source. */
export function shownCertificates(db: DatabaseSync, states = statesFor(db)): Array<{ id: number; is: CertificateIdentity }> {
  return (
    db.prepare("SELECT id, name, attributes, valid_from, valid_to FROM career_nodes WHERE kind = 'certification' AND invalidated_at IS NULL ORDER BY id").all() as Array<
      { id: number } & Parameters<typeof certificateIdentity>[0]
    >
  )
    .filter((row) => !factHidden(states, Number(row.id)) && states({ nodeId: Number(row.id) }).state !== "denied")
    .map((row) => ({ id: Number(row.id), is: certificateIdentity(row) }));
}

/**
 * The pairs of shown certificates that say the same, as `low|high`. Left out: two that the owner said are two
 * (`Undo.apart`, or "two" to "are these one?"), and two of which that question is or can be asked (`Undo.beside`).
 */
export function certificateTwins(db: DatabaseSync): Set<string> {
  const byName = new Map<string, Array<{ id: number; is: CertificateIdentity }>>();
  for (const one of shownCertificates(db)) {
    const key = certificateNameKey(one.is.name), list = byName.get(key);
    if (list) list.push(one);
    else byName.set(key, [one]);
  }
  const twins = new Set<string>();
  for (const list of byName.values()) {
    for (const [at, a] of list.entries()) for (const b of list.slice(at + 1)) if (sameCertificate(a.is, b.is)) twins.add(`${a.id}|${b.id}`);
  }
  if (!twins.size || !hasTable(db, "suggestions")) return twins;
  const two = saidTwo(db), drop = (a: number, b: number): boolean => twins.delete(`${Math.min(a, b)}|${Math.max(a, b)}`);
  for (const pair of [...twins]) {
    const [a, b] = pair.split("|").map(Number) as [number, number];
    if (two(a, b)) twins.delete(pair);
  }
  for (const row of db
    .prepare("SELECT json_extract(undo, '$.nodeId') AS node, json_extract(undo, '$.apart') AS apart, json_extract(undo, '$.beside') AS beside FROM suggestions WHERE state = 'yes' AND (json_type(undo, '$.apart') = 'array' OR json_type(undo, '$.beside') = 'array')")
    .all() as Array<{ node: number; apart: string | null; beside: string | null }>) {
    for (const other of row.apart ? (JSON.parse(row.apart) as number[]) : []) drop(Number(row.node), other);
    for (const [own, held] of row.beside ? (JSON.parse(row.beside) as Array<[number, number]>) : []) drop(own, held);
  }
  return twins;
}

// The details of a certificate that may be shown while one of its papers is held (rt-104): its giver, number and dates.
// The rule itself is the one of every fact (detail-shown.ts); what a yes covered is in owner-saw.ts.
import type { DatabaseSync } from "node:sqlite";

import { judging, type Judge, type ShownReading } from "./detail-shown.ts";
import { evidenceHolds, evidenceSetAside } from "./evidence-held.ts";
import { type CareerNode, getCareerNode } from "./graph/index.ts";
import { detailsOf, type Details, keepSaw, OWNER_SAW, type Says } from "./owner-saw.ts";

export type { ShownReading } from "./detail-shown.ts";

export interface CertificateDetails {
  issuer: string | null;
  credentialId: string | null;
  from: string | null;
  to: string | null;
}
export type Fact = CertificateDetails & { id: number; name: string };
export interface ShownDetails extends CertificateDetails {
  /** A source of it is held, so a detail that is missing here is "not shown", never "not on file". */
  held: boolean;
}
const text = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : null);

/** For one read, as `evidenceHolds`: the judge of these holds, so that a list prepares it once. */
const judges = new WeakMap<ShownReading["evHolds"], Judge>();
export function judgeOf(db: DatabaseSync, read: ShownReading): Judge {
  let judge = judges.get(read.evHolds);
  if (!judge) judges.set(read.evHolds, (judge = judging(db, () => read)));
  return judge;
}

/** The details of a certificate that may be shown. `also`: what the owner sees or types at this moment. */
export function detailsShown(db: DatabaseSync, fact: Fact, read: ShownReading, also: readonly Says[] = [], judge: Judge = judgeOf(db, read)): ShownDetails {
  const { issuer, credentialId, from, to } = fact, node = getCareerNode(fact.id, { db });
  const judged = node && judge(node, also);
  if (!judged?.held) return { issuer, credentialId, from, to, held: false };
  return { issuer: judged.detail("issuer", issuer), credentialId: judged.detail("credentialId", credentialId), from: judged.detail("from", from), to: judged.detail("to", to), held: true };
}

/** detailsShown() for certificates on file. For one read, as `evidenceHolds`. */
export function certificatesShown(db: DatabaseSync, read: ShownReading = { evHolds: evidenceHolds(db), aside: evidenceSetAside(db) }): (node: CareerNode) => ShownDetails {
  return (node) => detailsShown(db, { id: node.id, name: node.name, issuer: text(node.attributes.issuer), credentialId: text(node.attributes.credentialId), from: node.validFrom, to: node.validTo }, read);
}

/** The details of one fact as they are shown at this moment, or null when nothing of it is held. */
export function shownNow(db: DatabaseSync, id: number): Details | null {
  const node = getCareerNode(id, { db }), read = { evHolds: evidenceHolds(db), aside: evidenceSetAside(db) }, judged = node && judging(db, () => read)(node);
  return judged?.held ? Object.fromEntries(Object.entries(detailsOf(node!)).map(([field, value]) => [field, judged.detail(field, value ?? null)])) : null;
}

/**
 * Keeps what a yes of the owner covers, inside the write of that yes, for every kind of fact: the details that are shown
 * now, and those of `also`, what stood on the card or was typed. What is held back now is not in it, so it stays "not
 * shown" after the yes, until its paper is let go. `by`: the suggestion they said yes to, 0 for the fact itself. `firm`: it had the owner's yes before this one.
 */
export function keepWhatOwnerSaw(db: DatabaseSync, id: number, by: number, firm: boolean, also: readonly Says[] = [], was?: Details): void {
  const onRecord = getCareerNode(id, { db });
  if (!onRecord) return;
  // This yes itself is no older one.
  const node = firm || onRecord.attributes[OWNER_SAW] !== undefined ? onRecord : { ...onRecord, attributes: { ...onRecord.attributes, [OWNER_SAW]: [] } };
  const read = { evHolds: evidenceHolds(db), aside: evidenceSetAside(db) }, judged = judging(db, () => read)(node, also), onFile = detailsOf(node);
  const shown: Details = Object.fromEntries(Object.entries(onFile).map(([field, value]) => {
    const said = judged.detail(field, value ?? null);
    // Where an open source says another one, the owner saw that one, not what is on file.
    return [field, said !== null && (said === value || (value ?? "").startsWith(said)) ? said : null];
  }));
  keepSaw(db, node, by, shown, was);
}

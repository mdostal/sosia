// What a certificate's row and page say of it (rt-104): its version, who gave it, its own paper, and the open question
// which version it is. A held paper is never named, nor what only it says: then it is "not shown", never "not on file".
import type { DatabaseSync } from "node:sqlite";

import { conflictsForEmployerFacts, type Place, type ScopedConflictsShared } from "./career-cards.ts";
import { detailsShown } from "./certificate-shown.ts";
import { paperOf, versionIn } from "./certificates.ts";
import { heldOnRecord } from "./evidence-held.ts";
import type { Seen } from "./presence.ts";

/** The open question which version it is: the versions, and a waiting suggestion whose card asks it. */
export interface WhichVersion {
  versions: string[];
  card: number | null;
}

export interface CertificateSaid {
  version: string | null;
  issuer: string | null;
  credentialId: string | null;
  from: string | null;
  to: string | null;
  /** The certificate itself, at the line where it says so. Null when it is not on file, and when it is held: `seen` tells. */
  paper: Place | null;
  /** How many of its sources are only the owner having typed it: their own word, and no paper. */
  typed: number;
  seen: Record<"version" | "issuer" | "number" | "paper", Seen>;
}

/** A source that is the owner's own typing (`addOwnFact`). */
export const OWN_TYPING = /^sosia:owner\//;

/**
 * One certificate that is shown. While one of its papers is held, a detail is given only where detailsShown()
 * (src/certificate-shown.ts) says so, also after the owner's yes: it covers what they were shown.
 */
export function certificateSaid(
  db: DatabaseSync,
  fact: { id: number; name: string; issuer: string | null; credentialId: string | null; from: string | null; to: string | null; /** Withdrawn, or the owner said no to it: nothing is said to be missing. */ quiet: boolean },
  read: Pick<ScopedConflictsShared, "evHolds" | "aside" | "nameOf">,
): CertificateSaid {
  const evidence = db
    .prepare("SELECT id, source, passage, stance FROM career_evidence WHERE target = ? ORDER BY id")
    .all(`node:${fact.id}`) as Array<{ id: number; source: string; passage: string; stance: string | null }>;
  const open = evidence.filter((e) => read.evHolds(e) === null && !read.aside.has(Number(e.id)) && e.stance !== "denies");
  // A source that is gone is not held: what nobody says any more is not on file.
  const held = evidence.some((e) => heldOnRecord(read.evHolds, e));
  const { issuer, credentialId, from, to } = detailsShown(db, fact, read);

  const link = paperOf(db, fact.id);
  const at = link === null || link === "held" ? undefined : open.filter((e) => e.source === link || e.source.startsWith(`${link}#`)).sort((a, b) => Number(b.source.includes("#")) - Number(a.source.includes("#")))[0];
  const version = versionIn(fact.name);
  const seen = (there: boolean, kept = held): Seen => (there || fact.quiet ? "there" : kept ? "not_shown" : "none");
  return {
    version,
    issuer,
    credentialId,
    from,
    to,
    paper: at ? { link: at.source, name: read.nameOf(at.source), passage: at.passage } : null,
    typed: new Set(open.map((e) => e.source).filter((one) => OWN_TYPING.test(one))).size,
    seen: { version: seen(version !== null), issuer: seen(issuer !== null), number: seen(credentialId !== null), paper: seen(at !== undefined, link === "held") },
  };
}

/** For each of these certificates whose sources say two versions, the question as Waiting asks it. */
export function versionQuestions(db: DatabaseSync, ids: readonly number[], shared: ScopedConflictsShared) {
  const at = (label: string) => Number(versionIn(label) ?? Infinity);
  return new Map(
    [...conflictsForEmployerFacts(db, [], new Set(ids), shared)].flatMap(([id, question]) =>
      // The lower version first, as the words of the question say them.
      question.kind === "version" ? [[id, { ...question, choices: [...question.choices].sort((a, b) => at(a.label) - at(b.label) || 0) }] as const] : [],
    ),
  );
}

export function whichVersion(question: { choices: ReadonlyArray<{ choice: string; label: string }> }): WhichVersion {
  const versions = [...new Set(question.choices.flatMap((c) => versionIn(c.label) ?? []))].sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  const card = question.choices.map((c) => /^s(\d+)$/.exec(c.choice)?.[1]).find(Boolean);
  return { versions, card: card ? Number(card) : null };
}

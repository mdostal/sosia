// What a certificate's row and page say of it (rt-104): its version, who gave it, its own paper, and the open question
// which version it is. A held paper is never named, nor what only it says: then it is "not shown", never "not on file".
import type { DatabaseSync } from "node:sqlite";

import { conflictsForEmployerFacts, type Place, type ScopedConflictsShared } from "./career-cards.ts";
import { certificateNameKey, paperOf, versionIn } from "./certificates.ts";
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

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/** A date as far as these words say it: to the month, only the year, or not at all. */
function dateIn(words: string, date: string | null): string | null {
  if (date === null || !new RegExp(`(?<!\\d)${date.slice(0, 4)}(?!\\d)`).test(words)) return null;
  const month = Number(date.slice(5, 7));
  if (!month) return date;
  const two = date.slice(5, 7), year = date.slice(0, 4), name = MONTHS[month - 1]!;
  const named = new RegExp(`\\b${name.slice(0, 3)}(?:${name.slice(3)}|t)?\\b[^\\n]{0,8}${year}`, "i");
  const written = new RegExp(`${year}[-/.]${two}(?!\\d)|(?<!\\d)0?${month}[-/.](?:\\d{1,2}[-/.])?${year}`);
  return named.test(words) || written.test(words) ? date.slice(0, 7) : year;
}

/**
 * One certificate that is shown. While one of its papers is held and the owner has not said yes, a detail is given only
 * where a paper that is shown says it too; after their yes the details are the owner's own word.
 */
export function certificateSaid(
  db: DatabaseSync,
  fact: { id: number; name: string; issuer: string | null; credentialId: string | null; from: string | null; to: string | null; confirmed: boolean; /** Withdrawn, or the owner said no to it: nothing is said to be missing. */ quiet: boolean },
  read: Pick<ScopedConflictsShared, "evHolds" | "aside" | "nameOf">,
): CertificateSaid {
  const evidence = db
    .prepare("SELECT id, source, passage, stance FROM career_evidence WHERE target = ? ORDER BY id")
    .all(`node:${fact.id}`) as Array<{ id: number; source: string; passage: string; stance: string | null }>;
  const open = evidence.filter((e) => read.evHolds(e) === null && !read.aside.has(Number(e.id)) && e.stance !== "denies");
  const held = evidence.some((e) => read.evHolds(e) !== null);

  let { issuer, credentialId, from, to } = fact;
  if (held && !fact.confirmed) {
    const text = db.prepare("SELECT text FROM documents WHERE id = ?");
    const words = open
      .flatMap((e) => {
        const document = /^sosia:document\/(\d+)/.exec(e.source);
        return [e.passage, (document && (text.get(Number(document[1])) as { text: string } | undefined)?.text) || ""];
      })
      .join("\n");
    const key = ` ${certificateNameKey(words)} `;
    const says = (value: string | null) => (value !== null && key.includes(` ${certificateNameKey(value)} `) ? value : null);
    issuer = says(issuer);
    credentialId = says(credentialId);
    from = dateIn(words, from);
    to = dateIn(words, to);
  }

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

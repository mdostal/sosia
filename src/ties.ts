// A tie (rt-46a): the claim that one thing was used at, or belongs to, another.
// Its shape, the edge its two kinds give, its key and when two are the same.
// Pure code: no database call, and nothing from record.ts, which will import
// this file.
//
// Both are kept for years. The shape is frozen with format 10, and the key goes
// into the fingerprint of every suggested tie: change either and a tie the owner
// refused comes back. docs/ARCHITECTURE.md, "The tie", says what is in the key.
import { z } from "zod";

import { sameCertificate } from "./certificates.ts";
import { readWrittenDate } from "./graph/dates.ts";
import { careerNodeKey } from "./graph/index.ts";
import { CAREER_NODE_KINDS, type CareerEdgeRelation, type CareerNodeKind } from "./graph/schema.ts";
import type { FactIdentities } from "./suggestion-identity.ts";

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

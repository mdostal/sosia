// What a question on a job card is known by: a one-way print of everything in it (card-questions.ts asks, question-sides.ts
// says what a forget leaves of it). No imports of Sosia's own.
import { createHash } from "node:crypto";

const hashPrint = (parts: unknown): string => createHash("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 32);
const sortedUnique = <T extends string | number>(values: Iterable<T>): T[] =>
  [...new Set(values)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

export function employerSpellingPrint(normalizedEmployerKeys: readonly string[]): string {
  return hashPrint(["employer_spelling", sortedUnique(normalizedEmployerKeys)]);
}

export function oneOrTwoPrint(
  employerKey: string,
  normalizedTitleKeys: readonly string[],
  fromYears: readonly string[],
  toYears: readonly string[],
): string {
  return hashPrint(["one_or_two", employerKey, sortedUnique(normalizedTitleKeys), sortedUnique(fromYears), sortedUnique(toYears)]);
}

export function datesPrint(scopeKey: string, fromYears: readonly string[], toYears: readonly string[]): string {
  return hashPrint(["dates", scopeKey, sortedUnique(fromYears), sortedUnique(toYears)]);
}

export function versionPrint(scopeKey: string, normalizedCertNames: readonly string[]): string {
  return hashPrint(["version", scopeKey, sortedUnique(normalizedCertNames)]);
}

export function whichStayPrint(
  tieKind: string,
  tieNameKey: string,
  farKind: string,
  farNameKey: string,
  employerKey: string,
  stayNodeIds: readonly number[],
): string {
  return hashPrint(["which_stay", tieKind, tieNameKey, farKind, farNameKey, employerKey, sortedUnique(stayNodeIds)]);
}

export function sourceNoPrint(scopeKey: string, denialKeys: readonly string[] = []): string {
  return hashPrint(["source_no", scopeKey, sortedUnique(denialKeys)]);
}

// Whether the summary of a fact ("what was built") may be shown while one of its papers is held (rt-81). It is shown when
// somebody who may speak gives these words: a shown source that was read to say them, a shown passage that has them, or
// the owner, who typed them. It is also shown when every held paper was read and gave no summary. Else it is not shown.
import type { DatabaseSync } from "node:sqlite";

import { type Said, saidOf, type ShownReading } from "./certificate-shown.ts";
import { heldOnRecord } from "./evidence-held.ts";
import { foldText } from "./graph/text-key.ts";
import { activeJoinedSources } from "./joined.ts";

/** What Sosia wrote down about a yes: it repeats the words of every source of that yes, held ones too. */
const OWN_NOTE = /^sosia:(?:suggestion|fact)\//;

/** A piece of a fact's evidence, as the rules for what may be shown read it. */
export interface ShownPiece { id: number; source: string; passage: string; stance: string | null }

/** What may be said of a fact's summary: the words, "held" where there are some that may not be shown, or null for none on file. */
export function summaryShown(db: DatabaseSync, fact: { id: number; summary: string | null }, read: ShownReading, given?: { pieces: readonly ShownPiece[]; yeses: readonly Said[] }): { words: string } | "held" | null {
  const words = fact.summary?.trim();
  if (!words) return null;
  const evidence = given?.pieces ?? (db.prepare("SELECT id, source, passage, stance FROM career_evidence WHERE target = ?").all(`node:${fact.id}`) as unknown as ShownPiece[]);
  const held = evidence.filter((e) => heldOnRecord(read.evHolds, e) && !OWN_NOTE.test(e.source));
  if (!held.length && !evidence.some((e) => heldOnRecord(read.evHolds, e))) return { words };

  const these = foldText(words).trim(), same = (said: unknown): boolean => typeof said === "string" && foldText(said).trim() === these;
  const open = evidence.filter((e) => read.evHolds(e) === null && !read.aside.has(Number(e.id)) && e.stance !== "denies" && !OWN_NOTE.test(e.source));
  if (open.some((e) => foldText(e.passage).includes(these))) return { words };

  const shown = new Set(open.map((e) => e.source));
  const yeses = given?.yeses ?? saidOf(db, [fact.id, ...activeJoinedSources(db, fact.id)]);
  const summaryOf = (change: unknown): unknown => (change as { summary?: unknown } | null | undefined)?.summary;
  for (const { undo, each } of yeses) {
    if (each.some((one) => shown.has(one.source) && same(summaryOf(one.change)))) return { words };
    // The words of the yes that no source of it has, and that were not on file before: the owner typed them. A source
    // whose own words were not kept may have said them, so then nobody knows.
    if (same(summaryOf(undo.change)) && !same(summaryOf(undo.node)) && each.every((one) => Boolean(one.change) && !same(summaryOf(one.change)))) return { words };
  }
  const readOf = (source: string): unknown[] => yeses.flatMap(({ each }) => each.filter((one) => one.source === source).map((one) => one.change));
  const gaveNone = (source: string): boolean => {
    const changes = readOf(source);
    return changes.length > 0 && changes.every((change) => Boolean(change) && !summaryOf(change));
  };
  return held.length > 0 && held.every((e) => gaveNone(e.source)) ? { words } : "held";
}

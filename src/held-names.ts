// The names only held sources give, for what would carry one without being the
// fact: an attribute, a version, a question Sosia worded. A name that a fact
// the owner sees has too is not one of them: it says nothing of the held one.
import type { DatabaseSync } from "node:sqlite";

import { withoutSaw } from "./owner-saw.ts";
import { evidenceSetAside, heldOnRecord, type EvidenceHolds } from "./evidence-held.ts";
import { foldText, keyTokens } from "./graph/text-key.ts";
import { factHidden, type Piece, type Stated } from "./state.ts";

type States = (piece: Piece) => Stated;
const words = (text: string): string => ` ${keyTokens(foldText(text)).join(" ")} `;
const folded = (text: string): string => foldText(text).trim();

/** Every name in `text` that only held facts have. The names are looked for first, so few states are asked. */
export function heldNamesIn(db: DatabaseSync, states: States, text: string): string[] {
  if (!text.trim()) return [];
  const rows = db
    .prepare(
      `SELECT id, name FROM career_nodes WHERE instr(lower(?1), lower(name)) > 0 OR instr(?1, name) > 0
       UNION SELECT n.id, a.value FROM career_nodes n, json_each(iif(json_valid(n.attributes), n.attributes, '{}'), '$.aliases') a
       WHERE n.kind = 'employer' AND a.type = 'text' AND instr(lower(?1), lower(a.value)) > 0`,
    )
    .all(text) as Array<{ id: number; name: string }>;
  const held = new Set<string>(), seen = new Set<string>();
  for (const { id, name } of rows) (factHidden(states, Number(id)) ? held : seen).add(folded(name));
  return [...held].filter((name) => name && !seen.has(name));
}

/** Whether a text is one of these names, or has it as whole words. */
export function namesOne(text: string, names: readonly string[]): boolean {
  if (!names.length) return false;
  const whole = folded(text), said = words(text);
  return names.some((name) => whole === name || (words(name).trim() !== "" && said.includes(words(name))));
}

const FACT = /^sosia:fact\/(\d+)$/, NODE_ID = /(?:^id|Ids?)$/;

/**
 * The attributes of a fact without what would tell of a held one: a name only held facts have, a link to one or to a
 * source that is held, and the number of one (suggestionEmployerId). A list keeps its other items.
 */
export function attributesShown(db: DatabaseSync, name: string, attributes: Record<string, unknown>, states: States, holds: (source: string) => string | null): Record<string, unknown> {
  const names = heldNamesIn(db, states, JSON.stringify(attributes)).filter((one) => !namesOne(name, [one]));
  const there = db.prepare("SELECT 1 FROM career_nodes WHERE id = ?");
  const heldFact = (id: number): boolean => there.get(id) !== undefined && factHidden(states, id);
  const quiet = (value: unknown, key: string): boolean => {
    if (typeof value === "number") return NODE_ID.test(key) && Number.isInteger(value) && heldFact(value);
    if (typeof value !== "string") return false;
    const fact = FACT.exec(value);
    if (fact) return heldFact(Number(fact[1]));
    return (value.startsWith("sosia:") && holds(value) !== null) || namesOne(value, names);
  };
  const clean = (value: unknown, key: string): unknown => {
    if (Array.isArray(value)) return value.filter((item) => !quiet(item, key)).map((item) => clean(item, key));
    if (value === null || typeof value !== "object") return value;
    return Object.fromEntries(Object.entries(value).filter(([k, v]) => !quiet(v, k) && !namesOne(k, names)).map(([k, v]) => [k, clean(v, k)]));
  };
  // What the owner's yeses covered is for the rule alone (owner-saw.ts): nobody reads it.
  return clean(withoutSaw(attributes), "") as Record<string, unknown>;
}

/** The versions of a skill without those known only from held sources, by the same rule as a fact (`factHidden`), whatever the owner said of the skill. */
export function versionsShown<T extends { evidence: ReadonlyArray<{ id: number; source: string }> }>(db: DatabaseSync, versions: readonly T[], holds: EvidenceHolds): T[] {
  if (!versions.length) return [];
  const aside = evidenceSetAside(db);
  return versions.filter(({ evidence }) => !evidence.some((item) => heldOnRecord(holds, item)) || evidence.some((item) => !heldOnRecord(holds, item) && !aside.has(item.id)));
}

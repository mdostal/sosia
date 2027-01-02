// Made-up twins for "Say where" and "These two are one" (rt-85, PANT-4881). Every person, firm and paper here is made up.
import { DatabaseSync } from "node:sqlite";

import { addCareerEvidence, linkCareerNodes, upsertCareerNode, type CareerEdgeRelation, type CareerNodeKind } from "../../src/graph/index.ts";
import { createTwin, setMeta, twinDbPath } from "../../src/home.ts";
import { checkPapers, holdPaper } from "../../src/paper-hold.ts";
import { addDocument, reindexFact, write } from "../../src/record.ts";
import { sayYes } from "../../src/yes.ts";

const NOW = "2026-06-01T09:00:00.000Z";
/** Stands in every held piece: seen in a form, it has leaked. */
export const HELD_WORD = "QUIETLANTERN";
const MANY: Array<[firm: string, title: string, from: string, to: string | null]> = [
  ["Corrigan & Vale Print", "Order desk", "2006", "2009"],
  ["Hollowbrook Millwork", "Shop lead", "2021-03", null],
  ["Tansy & Rook", "Label printer", "2009", "2010"],
  ["Ostler & Finch", "Consultant", "2010", "2011"],
  ["Pennywhistle Labs", "Toolmaker", "2011", "2012"],
  ["Thistledown Tools", "Workshop manager", "2018", "2019"],
  ["Copperbeech Allotments", "Board treasurer with a long title that has to break over more than one line", "2019", "2020"],
];

/** `many`: ten places and more. `none`: no job and no project. `copy`: a copy of what GigRadar holds. */
export async function makePlaces(home: string, more: { many?: boolean; none?: boolean; copy?: boolean } = {}): Promise<Record<string, string>> {
  const first = createTwin(twinDbPath(home), "own");
  setMeta(first, "owner_names", JSON.stringify(["Marlo Quill"]));
  first.close();
  const notes = addDocument(home, { name: "tile-handover.txt", text: "PressTools for the tile service\nPress tools, cleaned weekly" }).link;
  const quiet = addDocument(home, { name: "quiet-paper.txt", text: `${HELD_WORD} Works and ${HELD_WORD} tools, 1999 to 2000` }).link;
  await checkPapers(home, { now: NOW });
  const ids: Record<string, number> = {};
  write(home, (db) => {
    const on = { db, now: NOW };
    const piece = (name: string, kind: CareerNodeKind, from: string | null = null, to: string | null = null, yes = true, attributes?: Record<string, string>) => {
      ids[name] = upsertCareerNode({ kind, name, validFrom: from, validTo: to, ...(attributes ? { attributes } : {}), confirmationState: yes ? "owner_confirmed" : "inferred" }, on).id;
      if (yes) {
        sayYes(db, ids[name]!, { now: NOW });
        reindexFact(db, ids[name]!, []);
      }
      return ids[name]!;
    };
    const tie = (from: string, to: string, relation: CareerEdgeRelation, yes = true) => linkCareerNodes({ fromId: ids[from]!, toId: ids[to]!, relation, confirmationState: yes ? "owner_confirmed" : "inferred" }, on).id;
    const say = (target: { nodeId: number } | { edgeId: number }, source: string, passage: string) => addCareerEvidence(target, { sourceKind: "document", source, passage }, on);
    const job = (firm: string, title: string, from: string, to: string | null) => {
      piece(firm, "employer");
      piece(title, "role", from, to, true, to === null ? { end: "Present" } : undefined);
      tie(title, firm, "role_at");
    };
    piece("Press tools", "skill");
    say({ nodeId: ids["Press tools"]! }, `${notes}#line=2`, "Press tools, cleaned weekly");
    if (more.none) return;
    job("Larkspur Maps", "Map developer", "2012-09", "2018-02");
    job("Harrow & Finch", "Night clerk", "2020", "2021");
    piece("Map tile service", "project", "2014", "2016");
    tie("Map tile service", "Larkspur Maps", "part_of");
    piece("Tide charts", "project", "2022", "2024");
    if (more.many) {
      for (const one of MANY) job(...one);
      tie("Tide charts", "Hollowbrook Millwork", "part_of");
    }
    piece("PressTools", "skill", null, null, false);
    say({ nodeId: ids["PressTools"]! }, `${notes}#line=1`, "PressTools for the tile service");
    tie("Map tile service", "PressTools", "uses_skill");
    for (const name of ["Orderbase", "Fennelscript"]) piece(name, "skill");
    piece("Map Guild Certificate", "certification", "2014-03");
    const shut = [`${quiet}#line=1`, `${HELD_WORD} Works and ${HELD_WORD} tools, 1999 to 2000`] as const;
    say({ nodeId: piece(`${HELD_WORD} Works`, "employer", null, null, false) }, ...shut);
    say({ nodeId: piece(`${HELD_WORD} tools`, "skill", null, null, false) }, ...shut);
    say({ edgeId: tie(`${HELD_WORD} Works`, "Fennelscript", "uses_skill", false) }, ...shut);
  });
  holdPaper(home, Number(/document\/(\d+)/.exec(quiet)![1]));
  if (more.copy) {
    const db = new DatabaseSync(twinDbPath(home));
    setMeta(db, "mode", "mirror");
    db.close();
  }
  return Object.fromEntries(Object.entries(ids).map(([name, id]) => [name, `sosia:fact/${id}`]));
}

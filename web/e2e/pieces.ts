// One made-up twin with a piece for every state of the opened page (rt-81, PANT-4876).
// Every person, firm, product, paper and talk here is made up.
import type { DatabaseSync } from "node:sqlite";

import { addCareerEvidence, linkCareerNodes, upsertCareerNode, type CareerEdgeRelation, type CareerNodeKind } from "../../src/graph/index.ts";
import { createTwin, setMeta, twinDbPath } from "../../src/home.ts";
import { checkPapers, holdPaper } from "../../src/paper-hold.ts";
import { addDocument, suggest, write } from "../../src/record.ts";
import { tieKey, TieSchema, type Tie } from "../../src/ties.ts";
import { sayYes } from "../../src/yes.ts";

const NOW = "2026-06-01T09:00:00.000Z";
/** Stands in every held piece: seen on a page, it has leaked. */
export const HELD_WORD = "QUIETLANTERN";
/** What was built in "Print orders". */
export const PRINT_ORDERS = "Built the order desk that prints map labels for forty shops. Each shop sends its list in the evening, and the labels leave with the first van.\nAlso moved nine years of paper orders into it.";

/** Fills an empty folder and gives each piece's address by its name. */
export async function makePieces(home: string): Promise<Record<string, string>> {
  const first = createTwin(twinDbPath(home), "own");
  setMeta(first, "owner_names", JSON.stringify(["Marlo Quill"]));
  first.close();

  const paper = (name: string, ...lines: string[]) => addDocument(home, { name, text: lines.join("\n") }).link;
  const resume = paper("resume-2019.txt", "Marlo Quill", "Corrigan & Vale Print, 2009 to 2012: order desk in Orderbase", "Larkspur Maps, 2012 to 2018: Map developer", "Print orders, 2016 to 2017, in Orderbase and Fennelscript");
  const notes = paper("project-notes.txt", "Print orders for Tansy & Rook at Larkspur Maps", "Half the turnaround on print orders", "Shelf labels for Tansy & Rook at Larkspur Maps, 2014");
  const guild = paper("map-guild-certificate.txt", "Map Guild", "Map Guild Certificate, number MG-77, earned March 2014", "Covers Orderbase");
  const letter = paper("harrow-letter.txt", "Orderbase at Harrow & Finch", "Platewise as Map developer at Larkspur Maps");
  const other = paper("other-notes.txt", "Harbour tables is a project at Larkspur Maps, 2015", "No: Night dispatch was not a project of Marlo Quill", "Kiln diary, 2013 to 2014", "They came from a Scrimscript shop, but never used it at Larkspur Maps");
  const conflict = paper("kiln-letter.txt", "Kiln diary ran from 2012");
  const quiet = paper("quiet-paper.txt", `${HELD_WORD} survey for ${HELD_WORD} client in Orderbase and Wayfinder, 1999 to 2000`);
  await checkPapers(home, { now: NOW });

  const ids: Record<string, number> = {};
  write(home, (db) => {
    const on = { db, now: NOW };
    const say = (target: { nodeId: number } | { edgeId: number }, source: string, passage: string, stance?: "denies") =>
      addCareerEvidence(target, { sourceKind: "document", source, passage, ...(stance ? { stance } : {}) }, on);
    const piece = (name: string, kind: CareerNodeKind, from: string | null = null, to: string | null = null, more: { waits?: true; attributes?: Record<string, string>; summary?: string } = {}) => {
      ids[name] = upsertCareerNode({ kind, name, validFrom: from, validTo: to, summary: more.summary ?? null, ...(more.attributes ? { attributes: more.attributes } : {}), confirmationState: more.waits ? "inferred" : "owner_confirmed" }, on).id;
      if (!more.waits) sayYes(db, ids[name]!, { now: NOW });
      return ids[name]!;
    };
    const tie = (from: string, to: string, relation: CareerEdgeRelation, source?: [string, string], waits = false) => {
      const edge = linkCareerNodes({ fromId: ids[from]!, toId: ids[to]!, relation, confirmationState: waits ? "inferred" : "owner_confirmed" }, on).id;
      if (source) say({ edgeId: edge }, ...source);
      return edge;
    };

    // Two jobs, a project in the second, and a third place that only waits.
    piece("Corrigan & Vale Print", "employer");
    say({ nodeId: piece("Order desk", "role", "2009", "2012") }, `${resume}#line=2`, "Corrigan & Vale Print, 2009 to 2012: order desk in Orderbase");
    tie("Order desk", "Corrigan & Vale Print", "role_at");
    piece("Larkspur Maps", "employer");
    say({ nodeId: piece("Map developer", "role", "2012-09", "2018-02") }, `${resume}#line=3`, "Larkspur Maps, 2012 to 2018: Map developer");
    tie("Map developer", "Larkspur Maps", "role_at");
    piece("Harrow & Finch", "employer");
    piece("Night clerk", "role", "2020", "2021");
    tie("Night clerk", "Harrow & Finch", "role_at");

    say({ nodeId: piece("Orderbase", "skill") }, `${resume}#line=2`, "order desk in Orderbase");
    piece("Fennelscript", "skill");
    tie("Order desk", "Orderbase", "uses_skill", [`${resume}#line=2`, "order desk in Orderbase"]);
    say({ nodeId: piece("Print orders", "project", "2016", "2017", { waits: true, summary: PRINT_ORDERS }) }, `${resume}#line=4`, "Print orders, 2016 to 2017, in Orderbase and Fennelscript");
    say({ nodeId: ids["Print orders"]! }, `${notes}#line=1`, "Print orders for Tansy & Rook at Larkspur Maps");
    const auto = [tie("Print orders", "Larkspur Maps", "part_of", [`${notes}#line=1`, "Print orders for Tansy & Rook at Larkspur Maps"], true)];
    piece("Tansy & Rook", "client");
    auto.push(tie("Print orders", "Tansy & Rook", "part_of", [`${notes}#line=1`, "Print orders for Tansy & Rook at Larkspur Maps"], true));
    auto.push(tie("Print orders", "Orderbase", "uses_skill", [`${resume}#line=4`, "Print orders, 2016 to 2017, in Orderbase and Fennelscript"], true));
    auto.push(tie("Print orders", "Fennelscript", "uses_skill", [`${resume}#line=4`, "Print orders, 2016 to 2017, in Orderbase and Fennelscript"], true));
    say({ nodeId: piece("Half the turnaround on print orders", "outcome") }, `${notes}#line=2`, "Half the turnaround on print orders");
    tie("Print orders", "Half the turnaround on print orders", "achieved", [`${notes}#line=2`, "Half the turnaround on print orders"]);
    say({ nodeId: piece("Shelf labels", "project", "2014", "2014") }, `${notes}#line=3`, "Shelf labels for Tansy & Rook at Larkspur Maps, 2014");
    tie("Shelf labels", "Larkspur Maps", "part_of");
    tie("Shelf labels", "Tansy & Rook", "part_of");
    takenIn(db, [`node:${ids["Print orders"]}`, ...auto.map((id) => `edge:${id}`)]);
    waitingTie(db, `${letter}#line=1`, "Orderbase at Harrow & Finch", { do: "tie", kind: "skill", name: "Orderbase", to: { kind: "employer", name: "Harrow & Finch" } });

    // On no fact yet: it has no page, and its bar opens the paper.
    waitingTie(db, `${letter}#line=2`, "Platewise as Map developer at Larkspur Maps", { do: "tie", kind: "skill", name: "Platewise", to: { kind: "role", name: "Map developer", employer: "Larkspur Maps" } });

    say({ nodeId: piece("Map Guild Certificate", "certification", "2014-03", "2019-03", { attributes: { issuer: "Map Guild", credentialId: "MG-77" } }) }, `${guild}#line=2`, "Map Guild Certificate, number MG-77, earned March 2014");
    tie("Orderbase", "Map Guild Certificate", "evidenced_by", [`${guild}#line=3`, "Covers Orderbase"]);

    // One piece per state.
    piece("Press tools", "skill");
    piece("Bare Certificate", "certification");
    piece("Quillnote", "project");
    say({ nodeId: piece("Harbour tables", "project", "2015", null, { waits: true }) }, `${other}#line=1`, "Harbour tables is a project at Larkspur Maps, 2015");
    tie("Harbour tables", "Larkspur Maps", "part_of", [`${other}#line=1`, "Harbour tables is a project at Larkspur Maps, 2015"], true);
    piece("Scrimscript", "skill");
    say({ edgeId: tie("Map developer", "Scrimscript", "uses_skill", [`${resume}#line=3`, "Larkspur Maps, 2012 to 2018: Map developer"], true) }, `${other}#line=4`, "They came from a Scrimscript shop, but never used it at Larkspur Maps", "denies");
    say({ nodeId: piece("Night dispatch", "project") }, `${resume}#line=4`, "Night dispatch");
    say({ nodeId: ids["Night dispatch"]! }, `${other}#line=2`, "No: Night dispatch was not a project of Marlo Quill", "denies");
    say({ nodeId: piece("Kiln diary", "project", "2013", "2014", { waits: true }) }, `${other}#line=3`, "Kiln diary, 2013 to 2014");
    piece("Atlas night", "milestone", "2017");
    tie("Atlas night", "Larkspur Maps", "part_of");

    // Held: a place, a client and a project that only a held paper names.
    piece("Wayfinder", "skill");
    tie("Map developer", "Wayfinder", "uses_skill", [`${resume}#line=3`, "Map developer"]);
    const shut: [string, string] = [`${quiet}#line=1`, `${HELD_WORD} survey for ${HELD_WORD} client in Orderbase and Wayfinder, 1999 to 2000`];
    say({ nodeId: piece(`${HELD_WORD} survey`, "project", "1999", "2000", { waits: true }) }, ...shut);
    say({ nodeId: piece(`${HELD_WORD} client`, "client", null, null, { waits: true }) }, ...shut);
    tie(`${HELD_WORD} survey`, `${HELD_WORD} client`, "part_of", shut, true);
    tie(`${HELD_WORD} survey`, "Wayfinder", "uses_skill", shut, true);

    // Its summary is known, and an open paper names it, but the words may be the held one's.
    say({ nodeId: piece("Quay ledger", "project", "2015", "2015", { summary: `${HELD_WORD} built it for the harbour.` }) }, `${other}#line=1`, "Harbour tables is a project at Larkspur Maps, 2015");
    say({ nodeId: ids["Quay ledger"]! }, ...shut);
    tie("Quay ledger", "Larkspur Maps", "part_of");

    // Thirteen talks name Orderbase; two are held.
    for (let i = 1; i <= 13; i += 1) talk(db, i, i > 11);
  });
  suggest(home, { source: `${conflict}#line=1`, change: { do: "fact", kind: "project", name: "Kiln diary", from: "2012", to: "2014" }, passage: "Kiln diary ran from 2012", place: "line 1" });
  holdPaper(home, Number(/document\/(\d+)/.exec(quiet)![1]));
  return Object.fromEntries(Object.entries(ids).map(([name, id]) => [name, `sosia:fact/${id}`]));
}

function takenIn(db: DatabaseSync, targets: string[]): void {
  const pass = Number(db.prepare(`INSERT INTO auto_passes (started_at, finished_at, level, rule_version, accepted_count, status, pid)
    VALUES ('2026-06-01T10:00:00.000Z', '2026-06-01T10:00:02.000Z', 'careful', '1', ?, 'done', 1)`).run(targets.length).lastInsertRowid);
  for (const target of targets) {
    db.prepare(`INSERT INTO auto_accepts (pass_id, line_kind, target, made, added, open_dates, sources_count, accepted_at, state)
      VALUES (?, ?, ?, 1, '[]', '[]', 2, '2026-06-01T10:00:01.000Z', 'active')`).run(pass, target.startsWith("node") ? "fact" : "tie", target);
  }
}

function waitingTie(db: DatabaseSync, source: string, passage: string, said: Tie): void {
  const change = TieSchema.parse(said);
  db.prepare("INSERT INTO suggestions (from_source, what, passage, sources, fingerprint, made_at) VALUES (?, ?, ?, '[]', ?, ?)")
    .run(source, JSON.stringify(change), passage, `${source} ${tieKey(change)}`, NOW);
}

function talk(db: DatabaseSync, i: number, held: boolean): void {
  const title = held ? `${HELD_WORD} talk ${i}` : `Workshop talk ${i}`, text = held ? `${HELD_WORD}: Orderbase, but keep it quiet.` : "We kept the orders in Orderbase.";
  const at = `2024-${String(((i - 1) % 12) + 1).padStart(2, "0")}-0${i > 12 ? 2 : 1}T09:00:00Z`;
  const id = Number(db.prepare("INSERT INTO episodes (source, external_id, occurred_at, title, participants, body, metadata, content_hash, ingested_at, updated_at) VALUES ('circleback', ?, ?, ?, '[]', ?, '{}', ?, ?, ?)")
    .run(`talk-${i}`, at, title, text, `hash-${i}`, NOW, NOW).lastInsertRowid);
  db.prepare("INSERT INTO passages (recording_id, seq, speaker, text, own) VALUES (?, 1, 'Marlo Quill', ?, 1)").run(id, text);
  if (held) db.prepare("INSERT INTO held_recordings (recording_id, reason) VALUES (?, 'others speak in it')").run(id);
}

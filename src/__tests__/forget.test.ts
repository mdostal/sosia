// Forget by link (story so-16): one command takes a source out of the record,
// the index, the kept files, the chats and the training set, and keeps it out.
// Made-up twins and made-up people only: every test makes its own folder.
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { BusyError } from "../lock.ts";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { saveChat, openChats, listChats } from "../app/chats.ts";
import { runAuto } from "../auto-accept.ts";
import { makeBackup } from "../backup.ts";
import { makeDemo } from "../demo.ts";
import { forget, ForgottenError, whatGoes } from "../forget.ts";
import { openTwin, twinDbPath } from "../home.ts";
import { importGigradar } from "../import-gigradar.ts";
import { addCareerEvidence, upsertCareerNode } from "../graph/index.ts";
import { joinFacts, undoJoin } from "../join.ts";
import { accept, addFile, addText, addTranscript, listSuggestions, sayYesToFact, suggest, suggestFromLines, write } from "../record.ts";
import { find, prove } from "../twin.ts";
import { addWriting, listWriting, openWriting, SOSIA_CHAT } from "../writing.ts";
import { gigradarDb, HELD_TURN, OWNER } from "./held-fixture.ts";

let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-forget-"));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const NOW = "2026-07-01T10:00:00.000Z";
/** A word no stemmer changes and nothing else in a demo twin says. */
const MARKER = "zq7731xq";
const NOTES = ["Studio notes", `I fire raku in the ${MARKER} pit every spring.`, `The ${MARKER} glaze uses copper carbonate.`].join("\n");

function twin(mode: "own" | "mirror" = "own"): string {
  const home = path.join(root, `twin-${mode}`);
  makeDemo({ home, mode });
  return home;
}
function read<T>(home: string, work: (db: ReturnType<typeof openTwin>) => T): T {
  const db = openTwin(home);
  try {
    return work(db);
  } finally {
    db.close();
  }
}
/** Every file under the folder, as bytes, by its path in the folder. */
function everyFile(dir: string, prefix = ""): Array<[string, Buffer]> {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return everyFile(full, rel);
    return entry.isFile() ? [[rel, fs.readFileSync(full)] as [string, Buffer]] : [];
  });
}
const holding = (home: string, word: string) => everyFile(home).filter(([, bytes]) => bytes.includes(word)).map(([rel]) => rel);

/** A document with the marker, its line accepted as a new skill. */
async function rakuNotes(home: string): Promise<{ id: number; link: string; fact: string }> {
  const added = await addFile(home, { name: "raku-notes.md", bytes: Buffer.from(NOTES) }, { now: NOW });
  expect(suggestFromLines(home, { document: added.id, from: 2, change: { do: "fact", kind: "skill", name: "Raku firing" } }, { now: NOW })).toBe("added");
  const waiting = read(home, (db) => listSuggestions(db, "waiting")).find((s) => s.change.name === "Raku firing")!;
  const [done] = accept(home, [waiting.id], { now: NOW });
  return { id: added.id, link: `sosia:document/${added.id}`, fact: done!.link };
}

describe("forgetting a document", () => {
  it("keeps what another paper says itself, with its yes, when a paper with the same sentence is forgotten", async () => {
    const home = twin();
    const kept = await rakuNotes(home);
    // An older version of the same notes: one line is the same, the other is its own.
    const old = await addFile(home, { name: "raku-notes-old.md", bytes: Buffer.from(NOTES.split("\n").slice(0, 2).concat("The old pit was lined with brick.").join("\n")) }, { now: NOW });
    const fact = Number(kept.fact.split("/")[1]);
    const rows = () => read(home, (db) => db.prepare("SELECT source, passage, owner_confirmed FROM career_evidence WHERE target = ? ORDER BY id").all(`node:${fact}`));
    const state = () => read(home, (db) => db.prepare("SELECT confirmation_state FROM career_nodes WHERE id = ?").get(fact));
    const before = { rows: rows(), state: state() };
    expect(before.rows.length).toBeGreaterThan(0);
    const goes = forget(home, `sosia:document/${old.id}`, { now: NOW });
    expect(goes.facts.gone).not.toContain("Raku firing");
    expect({ rows: rows(), state: state() }).toEqual(before);
    expect(holding(home, "lined with brick")).toEqual([]);
    // Once the paper that stayed is forgotten too, nothing says it any more.
    forget(home, kept.link, { now: NOW });
    expect(rows()).toEqual([]);
    expect(holding(home, MARKER)).toEqual([]);
  });

  it("takes the summary and the years only the forgotten paper gave off a fact that stays, in the twin, a snapshot and a backup", async () => {
    for (const order of ["first", "last"] as const) {
      const home = path.join(root, `given-${order}`);
      makeDemo({ home, mode: "own" });
      const line = "Glaze Maker at Quill Kilns, led the kiln rebuild.";
      const add = async (name: string, more = "") => (await addFile(home, { name, bytes: Buffer.from(`${line}\n${more}`) }, { now: NOW })).id;
      const a = await add("a.md", `The ${MARKER} pit was lined with brick.`), b = await add("b.md", "Something else."), c = await add("c.md", "A third page.");
      const yes = (doc: number, more: Record<string, string> = {}) => {
        expect(suggest(home, { source: `sosia:document/${doc}#line=1`, place: "line 1", passage: line, change: { do: "fact", kind: "employer", name: "Quill Kilns", ...more } }, { now: NOW })).toBe("added");
        const id = read(home, (db) => (db.prepare("SELECT max(id) AS id FROM suggestions").get() as { id: number }).id);
        if (read(home, (db) => db.prepare("SELECT state FROM suggestions WHERE id = ?").get(id) as { state: string }).state === "waiting") accept(home, [id], { now: NOW });
      };
      const own = { summary: `The ${MARKER} pit was lined with brick.`, from: "2011", to: "2013" };
      if (order === "first") yes(a, own);
      yes(b);
      yes(c, { to: "2013" });
      if (order === "last") yes(a, own);
      const row = () => read(home, (db) => db.prepare("SELECT summary, valid_from, valid_to FROM career_nodes WHERE name = 'Quill Kilns'").get());
      fs.copyFileSync(twinDbPath(home), path.join(home, "twin.db.before-format-3-2026-06-30T10-00-00Z"));
      await makeBackup({ home, now: new Date(NOW) });
      const goes = forget(home, `sosia:document/${a}`, { now: NOW });
      expect(goes.facts.weaker, order).toContain("Quill Kilns");
      expect(holding(home, MARKER), order).toEqual([]);
      expect(row(), order).toMatchObject({ summary: null, valid_from: null });
      expect(read(home, (db) => find(db, MARKER)), order).toEqual([]);
    }
  });

  it("takes only the forgotten paper's summary off a role a pass took in from two others, and off a fact joined to another", async () => {
    const home = twin();
    const line = "Glaze Maker at Quill Kilns, 2011 to 2013, led the kiln rebuild.", own = `The ${MARKER} pit was lined with brick.`;
    const role = { do: "fact" as const, kind: "role" as const, name: "Glaze Maker", employer: "Quill Kilns", from: "2011", to: "2013" };
    const docs: number[] = [];
    for (const more of [own, "Something else.", "A third page."]) docs.push((await addFile(home, { name: `n${docs.length}.md`, bytes: Buffer.from(`${line}\n${more}`) }, { now: NOW })).id);
    const say = (doc: number, change: Parameters<typeof suggest>[1]["change"]) => suggest(home, { source: `sosia:document/${doc}#line=1`, place: "line 1", passage: line, change }, { now: NOW });
    const last = () => read(home, (db) => (db.prepare("SELECT max(id) AS id FROM suggestions").get() as { id: number }).id);
    say(docs[1]!, role);
    say(docs[2]!, role);
    await runAuto(home, { level: "careful", now: NOW, open: true });
    expect(read(home, (db) => db.prepare("SELECT confirmation_state AS s FROM career_nodes WHERE name = 'Glaze Maker'").get())).toMatchObject({ s: "proposed" });
    say(docs[0]!, { ...role, summary: own });
    accept(home, [last()], { now: NOW });
    // Two names of one skill: the forgotten paper described one of them, and the owner said that they are one.
    say(docs[1]!, { do: "fact", kind: "skill", name: "Kiln rebuilding" });
    const [kept] = accept(home, [last()], { now: NOW });
    say(docs[0]!, { do: "fact", kind: "skill", name: "Rebuilding kilns", summary: own, from: "1987" });
    const [drop] = accept(home, [last()], { now: NOW });
    say(docs[2]!, { do: "fact", kind: "skill", name: "Rebuilding kilns" });
    accept(home, [last()], { now: NOW });
    const id = (one: { link: string } | undefined) => Number(one!.link.split("/")[1]);
    joinFacts(home, id(kept), id(drop), { now: new Date(NOW) });
    forget(home, `sosia:document/${docs[0]}`, { now: NOW });
    expect(holding(home, MARKER)).toEqual([]);
    expect(read(home, (db) => db.prepare("SELECT name, summary, valid_from FROM career_nodes WHERE name IN ('Kiln rebuilding', 'Rebuilding kilns') AND (summary IS NOT NULL OR valid_from IS NOT NULL)").all())).toEqual([]);
    expect(read(home, (db) => db.prepare("SELECT summary, valid_from AS f, valid_to AS t FROM career_nodes WHERE name = 'Glaze Maker'").get())).toMatchObject({ summary: null, f: "2011", t: "2013" });
  });

  it("takes out a quote of the forgotten paper that another source is named for but does not say", async () => {
    const home = twin();
    const notes = await rakuNotes(home);
    const other = await addFile(home, { name: "other.md", bytes: Buffer.from("A page about something else entirely.") }, { now: NOW });
    const quote = `I fire raku in the ${MARKER} pit every spring.`;
    const db = new DatabaseSync(twinDbPath(home));
    const node = upsertCareerNode({ kind: "skill", name: "Pit digging" }, { db, now: NOW });
    addCareerEvidence({ nodeId: node.id }, { sourceKind: "document", source: `sosia:document/${other.id}#line=1`, passage: quote }, { db, now: NOW });
    addCareerEvidence({ nodeId: node.id }, { sourceKind: "document", source: "elsewhere.txt", passage: quote }, { db, now: NOW });
    db.close();
    forget(home, notes.link, { now: NOW });
    expect(holding(home, MARKER)).toEqual([]);
  });

  it("leaves no trace of its words in any file of the folder, older snapshots and backups included", async () => {
    const home = twin();
    const notes = await rakuNotes(home);
    const evidence = read(home, (db) => db.prepare("SELECT id FROM career_evidence WHERE source LIKE ?").get(`${notes.link}#%`) as { id: number });
    // A chat that was sent the document's line, and its turn in the training set.
    const chatId = "00000000-0000-4000-8000-0000000000aa";
    const chats = openChats(home);
    saveChat(chats, { id: chatId, said: [{ by: "owner", text: "What do I fire?" }, { by: "model", text: `Raku, in the ${MARKER} pit (sosia:evidence/${evidence.id}).` }], sent: [`sosia:evidence/${evidence.id}`] }, 0);
    chats.close();
    const writing = openWriting(home);
    addWriting(writing, { source: SOSIA_CHAT, id: `${chatId}/0`, kind: "chat", writtenAt: "2026-07-01", text: `Tell me what I fire in the ${MARKER} pit and how long it takes`, thread: chatId });
    writing.close();
    // An older snapshot, as an upgrade leaves it, and a backup in the folder.
    fs.copyFileSync(twinDbPath(home), path.join(home, "twin.db.before-format-3-2026-06-30T10-00-00Z"));
    await makeBackup({ home, now: new Date(NOW) });

    expect(holding(home, MARKER).length).toBeGreaterThanOrEqual(5);
    forget(home, notes.link, { now: NOW });
    expect(holding(home, MARKER)).toEqual([]);
    expect(holding(home, "raku-notes")).toEqual([]);
    // The rest of the twin is still there.
    expect(read(home, (db) => find(db, "brazing").length)).toBeGreaterThan(0);
    const after = openChats(home);
    expect(listChats(after).items.map((chat) => chat.id)).not.toContain(chatId);
    after.close();
  });

  it("is refused when the same words are added again, as text or as a file", async () => {
    const home = twin();
    const notes = await rakuNotes(home);
    forget(home, notes.link, { now: NOW });
    expect(() => addText(home, { name: "again", text: NOTES })).toThrow(ForgottenError);
    await expect(addFile(home, { name: "copy.md", bytes: Buffer.from(NOTES) })).rejects.toThrow(ForgottenError);
    // Other documents still come in.
    expect(addText(home, { name: "other", text: "I throw porcelain on a kick wheel." }).added).toBe(true);
  });
});

describe("a skill whose only proof is forgotten", () => {
  it("is not proven any more", async () => {
    const home = twin();
    const notes = await rakuNotes(home);
    expect(read(home, (db) => prove(db, "Raku firing").answer)).toBe("proven");
    forget(home, notes.link, { now: NOW });
    expect(read(home, (db) => prove(db, "Raku firing").answer)).not.toBe("proven");
    expect(read(home, (db) => find(db, "raku"))).toEqual([]);
    // The owner's yes went with it: nothing is left that could prove it.
    expect(read(home, (db) => db.prepare("SELECT count(*) AS n FROM career_evidence WHERE source LIKE 'sosia:suggestion/%' OR passage LIKE '%raku%'").get())).toEqual({ n: 0 });
  });
});

describe("a yes said to a waiting fact itself (PANT-4410)", () => {
  /** A fact that waits, its evidence read from the given documents, then the owner's yes to the fact. */
  async function saidYes(home: string, sources: Array<[string, string]>): Promise<number> {
    const db = new DatabaseSync(twinDbPath(home));
    const id = (() => {
      const node = upsertCareerNode({ kind: "skill", name: "Lug brazing" }, { db, now: NOW });
      for (const [source, passage] of sources) addCareerEvidence({ nodeId: node.id }, { sourceKind: "document", source: `${source}#L2`, passage }, { db, now: NOW });
      return node.id;
    })();
    db.close();
    sayYesToFact(home, id, { now: NOW });
    return id;
  }
  const state = (home: string, id: number) =>
    read(home, (db) => ({
      node: db.prepare("SELECT confirmation_state AS state FROM career_nodes WHERE id = ?").get(id) as { state: string } | undefined,
      yes: db.prepare("SELECT 1 FROM owner_yes WHERE node_id = ?").get(id) !== undefined,
      owner: (db.prepare("SELECT count(*) AS n FROM career_evidence WHERE target = ? AND source_kind = 'owner'").get(`node:${id}`) as { n: number }).n,
    }));

  it("goes with the fact's only source", async () => {
    const home = twin();
    const doc = addText(home, { name: "frame notes", text: "Frame notes\nBrazed lugs for a touring frame." });
    const id = await saidYes(home, [[doc.link, "Brazed lugs for a touring frame."]]);
    expect(state(home, id)).toMatchObject({ node: { state: "owner_confirmed" }, yes: true, owner: 1 });
    forget(home, doc.link, { now: NOW });
    expect(state(home, id)).toEqual({ node: undefined, yes: false, owner: 0 });
  });

  it("goes when one of its sources goes; the fact stays, no longer confirmed", async () => {
    const home = twin();
    const one = addText(home, { name: "frame notes", text: "Frame notes\nBrazed lugs for a touring frame." });
    const two = addText(home, { name: "shop log", text: "Shop log\nBrazed lugs again, a randonneur this time." });
    const id = await saidYes(home, [[one.link, "Brazed lugs for a touring frame."], [two.link, "Brazed lugs again, a randonneur this time."]]);
    forget(home, one.link, { now: NOW });
    expect(state(home, id)).toEqual({ node: { state: "inferred" }, yes: false, owner: 0 });
  });
});

describe("forgetting a recording", () => {
  const KILN_TALK = [
    "[00:02] Speaker 1: Today I want to show how the downdraft kiln breathes.",
    "[00:15] Robin Vale: How long does a reduction firing take?",
    "[00:21] Speaker 1: About eleven hours with the salt glaze cone ten schedule.",
  ].join("\n");

  it("keeps an added transcript out when it is added again", () => {
    const home = twin();
    const added = addTranscript(home, { name: "kiln-walkthrough.txt", text: KILN_TALK, date: "2026-06-01" });
    forget(home, added.link, { now: NOW });
    expect(read(home, (db) => db.prepare("SELECT count(*) AS n FROM episodes WHERE source = 'transcript'").get())).toEqual({ n: 0 });
    expect(() => addTranscript(home, { name: "again.txt", text: KILN_TALK })).toThrow(ForgottenError);
  });

  it("stays out of a mirror when GigRadar is imported again, and the app says it is still in GigRadar", () => {
    const source = path.join(root, "gigradar.db");
    gigradarDb(source);
    const home = path.join(root, "mirror");
    importGigradar({ source, home, ownerNames: [OWNER], now: NOW });
    const id = read(home, (db) => (db.prepare("SELECT id FROM episodes WHERE external_id = 'markerexternal'").get() as { id: number }).id);
    const link = `sosia:recording/${id}`;
    expect(whatGoes(home, link)).toMatchObject({ link, stillIn: "GigRadar" });

    forget(home, link, { now: NOW });
    importGigradar({ source, home, ownerNames: [OWNER], now: NOW });
    read(home, (db) => {
      expect(db.prepare("SELECT count(*) AS n FROM episodes WHERE external_id = 'markerexternal'").get()).toEqual({ n: 0 });
      expect(db.prepare("SELECT count(*) AS n FROM career_evidence WHERE source = 'episode:circleback:markerexternal' OR instr(passage, ?) > 0").get(HELD_TURN)).toEqual({ n: 0 });
      // The other recordings stay.
      expect(db.prepare("SELECT count(*) AS n FROM episodes WHERE external_id = 'open-1'").get()).toEqual({ n: 1 });
    });
    expect(holding(home, "markerspoken")).toEqual([]);
    // GigRadar's own records are not touched.
    expect(fs.readFileSync(source).includes("markerspoken")).toBe(true);
  });
});

describe("the training set", () => {
  it("no longer lists a piece once it is forgotten, and does not take it back", () => {
    const home = twin();
    const db = openWriting(home);
    const piece = { source: "mail", id: "m-1", kind: "email" as const, writtenAt: "2019-03-02", text: `Dear Ada,\n\nThe ${MARKER} kiln is free on Thursday if you want to bring your bisque ware over.\n\nMarlo` };
    expect(addWriting(db, piece)).toBe("own");
    const listed = listWriting(db).find((p) => p.source === "mail")!;
    db.close();

    forget(home, listed.link, { now: NOW });
    const again = openWriting(home);
    try {
      expect(listWriting(again).map((p) => p.link)).not.toContain(listed.link);
      expect(addWriting(again, piece)).toBe("left out");
      expect(listWriting(again).filter((p) => p.state === "own")).toEqual([]);
    } finally {
      again.close();
    }
    expect(holding(home, MARKER)).toEqual([]);
  });
});

describe("what goes", () => {
  it("is said before anything is removed", async () => {
    const home = twin();
    const notes = await rakuNotes(home);
    const before = fs.readFileSync(twinDbPath(home));
    const goes = whatGoes(home, notes.link);
    expect(goes).toMatchObject({ link: notes.link, name: "raku-notes.md", kind: "document", stillIn: null });
    expect(goes.facts.gone).toEqual(["Raku firing"]);
    expect(goes.evidence).toBeGreaterThanOrEqual(1);
    expect(goes.files).toBe(1);
    expect(fs.readFileSync(twinDbPath(home)).equals(before)).toBe(true);
    expect(holding(home, MARKER).length).toBeGreaterThan(0);
  });

  it("refuses a link that is not a source", () => {
    const home = twin();
    expect(() => whatGoes(home, "sosia:fact/1")).toThrow(/document, a recording or a piece of writing/);
    expect(() => whatGoes(home, "sosia:document/999")).toThrow(/no document 999/i);
  });
});


it("refuses linked backups before changing the source or outside copies", async () => {
  const home = twin();
  const notes = await rakuNotes(home);
  const outside = path.join(root, "outside");
  fs.mkdirSync(outside);
  await makeBackup({ home, to: path.join(outside, "saved.sosia"), now: new Date(NOW) });
  fs.symlinkSync(outside, path.join(home, "backups"), "dir");
  const ownBefore = everyFile(home);
  const outsideBefore = everyFile(outside);
  expect(() => forget(home, notes.link, { now: NOW })).toThrow(/backup.*link/i);
  expect(everyFile(home)).toEqual(ownBefore);
  expect(everyFile(outside)).toEqual(outsideBefore);
});

it("allows a home beneath a linked parent when its backup folder is real", async () => {
  const home = twin();
  const notes = await rakuNotes(home);
  await makeBackup({ home, now: new Date(NOW) });
  const alias = path.join(root, "alias");
  fs.symlinkSync(root, alias, "dir");
  forget(path.join(alias, path.basename(home)), notes.link, { now: NOW });
  expect(holding(home, MARKER)).toEqual([]);
});


it.each([false, true])("refuses linked automatic backups before mutation (dangling=%s)", async dangling => {
  const home = twin();
  const notes = await rakuNotes(home);
  const outside = path.join(root, "outside");
  if (!dangling) fs.mkdirSync(outside);
  fs.mkdirSync(path.join(home, "backups"));
  fs.symlinkSync(outside, path.join(home, "backups", "automatic"), "dir");
  const before = everyFile(home);
  expect(() => forget(home, notes.link)).toThrow(/backup.*link/i);
  expect(everyFile(home)).toEqual(before);
});

function backupScratch(home: string, pid: number, suffix = "000000000001"): string {
  const scratch = path.join(home, `.backup-check.part-${pid}-00000000-0000-4000-8000-${suffix}`);
  fs.mkdirSync(path.join(scratch, "restored"), { recursive: true });
  fs.copyFileSync(twinDbPath(home), path.join(scratch, "restored", "twin.db"));
  fs.writeFileSync(path.join(scratch, "candidate.sosia"), NOTES);
  return scratch;
}

it("removes crashed plaintext backups before forget reports success", async () => {
  const home = twin();
  const notes = await rakuNotes(home);
  const gone = Number(spawnSync(process.execPath, ["-e", "process.stdout.write(String(process.pid))"], { encoding: "utf8" }).stdout);
  const scratch = backupScratch(home, gone);
  const reused = backupScratch(home, process.pid, "000000000002");
  const legacy = path.join(home, ".backup-check.part-00000000-0000-4000-8000-000000000004");
  fs.mkdirSync(legacy);
  fs.writeFileSync(path.join(legacy, "candidate.sosia"), NOTES);
  const old = new Date(Date.now() - 25 * 60 * 60 * 1000);
  fs.utimesSync(reused, old, old);
  fs.utimesSync(legacy, old, old);
  const uuid = "00000000-0000-4000-8000-000000000003";
  fs.mkdirSync(path.join(home, "backups", "automatic"), { recursive: true });
  const parts = [path.join(home, "backups", `sosia-2026-07-01T10-00-00.000Z-${uuid}.sosia.part-${gone}-${uuid}`), path.join(home, "backups", "automatic", `automatic-${uuid}.sosia.part-${gone}-${uuid}`)];
  for (const part of parts) fs.writeFileSync(part, NOTES);
  forget(home, notes.link, { now: NOW });
  for (const leftover of [scratch, reused, legacy, ...parts]) expect(fs.existsSync(leftover)).toBe(false);
  expect(holding(home, MARKER)).toEqual([]);
});

it.each(["scratch", "part", "legacy"])("refuses forget as busy over a live or unknown young %s without changing the source", async kind => {
  const home = twin();
  const notes = await rakuNotes(home);
  if (kind === "scratch") backupScratch(home, process.pid);
  else if (kind === "legacy") {
    const scratch = path.join(home, ".backup-check.part-00000000-0000-4000-8000-000000000001");
    fs.mkdirSync(scratch);
    fs.writeFileSync(path.join(scratch, "candidate.sosia"), NOTES);
  } else {
    fs.mkdirSync(path.join(home, "backups"));
    fs.writeFileSync(path.join(home, "backups", `automatic-00000000-0000-4000-8000-000000000001.sosia.part-${process.pid}-00000000-0000-4000-8000-000000000002`), NOTES);
  }
  const before = everyFile(home);
  expect(() => forget(home, notes.link, { now: NOW })).toThrow(BusyError);
  expect(everyFile(home)).toEqual(before);
});

it("scrubs joins rows and moved evidence across twin, snapshot, and backup while keeping undo working for the rest", async () => {
  const home = twin();
  const keepDoc = addText(home, { name: "keep.txt", text: "Built Press tools for the harbour mill." }, { now: NOW });
  const goneDoc = addText(home, { name: "gone.txt", text: `Maintained PressTools at ${MARKER} dock.` }, { now: NOW });
  const stayDoc = addText(home, { name: "stay.txt", text: "Documented PressTools rigging tables." }, { now: NOW });

  const { keepId, dropId, goneEvId, stayEvId } = write(home, (db) => {
    const at = { db, now: NOW };
    const keep = upsertCareerNode({ kind: "skill", name: "Press tools", confirmationState: "owner_confirmed" }, at);
    const drop = upsertCareerNode({ kind: "skill", name: "PressTools", confirmationState: "inferred" }, at);
    addCareerEvidence({ nodeId: keep.id }, { sourceKind: "document", source: keepDoc.link, passage: "Built Press tools for the harbour mill." }, at);
    const goneEv = addCareerEvidence({ nodeId: drop.id }, { sourceKind: "document", source: goneDoc.link, passage: `Maintained PressTools at ${MARKER} dock.` }, at);
    const stayEv = addCareerEvidence({ nodeId: drop.id }, { sourceKind: "document", source: stayDoc.link, passage: "Documented PressTools rigging tables." }, at);
    return { keepId: keep.id, dropId: drop.id, goneEvId: goneEv.id, stayEvId: stayEv.id };
  });

  const { join } = joinFacts(home, keepId, dropId, { now: new Date(NOW) });
  const snapshot = path.join(home, "twin.db.before-format-10-2026-07-01T10-00-00Z");
  fs.copyFileSync(twinDbPath(home), snapshot);
  await makeBackup({ home, now: new Date(NOW) });

  forget(home, goneDoc.link, { now: NOW });

  expect(holding(home, MARKER)).toEqual([]);
  for (const file of [twinDbPath(home), snapshot]) {
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      const row = db.prepare("SELECT moved FROM joins WHERE id = ?").get(join) as { moved: string };
      const moved = JSON.parse(row.moved) as Array<{ t: string; id?: number }>;
      expect(moved.some((e) => e.t === "ev_node" && e.id === goneEvId)).toBe(false);
      expect(moved.some((e) => e.t === "ev_node" && e.id === stayEvId)).toBe(true);
    } finally {
      db.close();
    }
  }

  // Undo still works cleanly for the surviving moved evidence!
  undoJoin(home, join, { now: new Date("2026-07-01T11:00:00.000Z") });
  read(home, (db) => {
    const target = db.prepare("SELECT target FROM career_evidence WHERE id = ?").get(stayEvId) as { target: string };
    expect(target.target).toBe(`node:${dropId}`);
  });
});

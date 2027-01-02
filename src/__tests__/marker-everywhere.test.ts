// One word through every held state. The word stands only in one made-up source, and in what was read from it. While
// that source waits, whichever way it is held and whichever of its two names the twin has for it, no reader gives the
// word out. A new reader is one line in PLACES, a new way to hold is one line in STATES; neither needs a test of its own.
// Every person, firm and recording here is made up; every test makes its own twin.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { listAdded } from "../added.ts";
import { goOn } from "../app/chats.ts";
import { readingView } from "../app/routes/reading.ts";
import { autoLog, judgeHand, keptLines, leftOutLines, lookAuto, readLessons } from "../auto-accept.ts";
import { makeBackup } from "../backup.ts";
import { careerCards } from "../career-cards.ts";
import { conflictsOf } from "../card-questions.ts";
import { doorAnswer } from "../check.ts";
import { openChoices } from "../choices.ts";
import { connections, themes } from "../connections.ts";
import { DEMO_OWNER, makeDemo } from "../demo.ts";
import { lookInTwin } from "../draft/claims.ts";
import { askForOthers, othersView, seenLimit } from "../for-others.ts";
import { forget, whatGoes } from "../forget.ts";
import { addCareerEvidence, getCareerNode, linkCareerNodes, saveCareerFacet, upsertCareerNode, upsertSkillVersion } from "../graph/index.ts";
import { hardlyShown, markableDocuments, markPublic, othersHardlyShown, readHardlyShown } from "../hardly-shown.ts";
import { holdEvidence, indexEvidence } from "../held.ts";
import { createTwin, openTwin, setMeta, twinDbPath } from "../home.ts";
import { readOwnTurns } from "../interview/own-turns.ts";
import { readAnswers } from "../interview/read.ts";
import { answerQuestion, questionsView, snapshotOf, startInterview, viewInterview } from "../interview/session.ts";
import { searchablePieces } from "../meaning.ts";
import { forModel } from "../model/for-model.ts";
import { addNeighbour, openNeighbours } from "../neighbours.ts";
import { opened } from "../opened.ts";
import { listEvidence, listFacts, listRecordings, listWaiting, openSource, readRecording, waitingLabel } from "../owner.ts";
import { holdPaper, releasePaper } from "../paper-hold.ts";
import { planCopy } from "../public-copy.ts";
import { accept, addDocument, addTranscript, holdRecording, nameSpeaker, noteProgram, releaseRecording, write } from "../record.ts";
import { sourceHeld } from "../recording-hold.ts";
import { nextTalk, readBack } from "../review.ts";
import { pieceSideView, SOURCES, sourcePieces, sidesView, type Source } from "../sides.ts";
import { skillsFor } from "../skills.ts";
import { spans, waitingSpans } from "../spans.ts";
import { trays } from "../untied.ts";
import { addWriting, openWriting } from "../writing.ts";
import { bears, find, named, open, prove, readDocument, resumeFacts } from "../twin.ts";
import { addEdges, EDGE_DOORS, letAllSee } from "./edge-doors.ts";
import { read, view, waiting, weaver } from "./interview-fixture.ts";
import { putTie } from "./tie-rows.ts";

export const MARKER = "quillfeather";
const NOW = "2026-07-01T10:00:00.000Z", at = { now: NOW };

// ---- the places ----

const all = (db: DatabaseSync, kind: "fact" | "evidence" | "recording" | "suggestion" | "document"): string[] => {
  const table = { fact: "career_nodes", evidence: "career_evidence", recording: "episodes", suggestion: "suggestions", document: "documents" }[kind];
  return (db.prepare(`SELECT id FROM ${table} ORDER BY id`).all() as Array<{ id: number }>).map((row) => `sosia:${kind}/${row.id}`);
};
/** Everything `open` takes a link to. */
const links = (db: DatabaseSync): string[] => [...all(db, "fact"), ...all(db, "evidence"), ...all(db, "recording"), ...all(db, "recording").map((link) => `${link}#turn=0`), ...all(db, "document"), ...all(db, "document").map((link) => `${link}#line=2`)];
const homeOf = (db: DatabaseSync): string => path.dirname(db.location()!);
const withChoices = (db: DatabaseSync, work: (choices: DatabaseSync) => unknown): unknown => {
  const choices = openChoices(homeOf(db));
  try { return work(choices); } finally { choices.close(); }
};
/** A kept chat in which a model said of every piece what that piece says, with its link. */
const said = (db: DatabaseSync) => {
  const words = (db.prepare("SELECT 'sosia:evidence/' || id AS link, passage AS text FROM career_evidence UNION ALL SELECT 'sosia:recording/' || recording_id || '#turn=' || seq, text FROM passages").all() as Array<{ link: string; text: string }>);
  return { id: "kept", said: words.map(({ link, text }) => ({ by: "model" as const, text: `${link} says ${text}` })), sent: words.map(({ link }) => link) };
};
/** What a model is sent to read of an interview's next answer. It never answers, so nothing is written. */
const sentToRead = (db: DatabaseSync, recording: number): string[] => {
  const sent: string[] = [];
  void readAnswers(homeOf(db), recording, { ask: (prompt: string) => { sent.push(prompt); return new Promise(() => {}); } } as unknown as Parameters<typeof readAnswers>[2]);
  return sent;
};
const sentToReadOwnTurns = (db: DatabaseSync, recording: number): string[] => {
  const sent: string[] = [];
  void readOwnTurns(homeOf(db), recording, { ask: (prompt: string) => { sent.push(prompt); return new Promise(() => {}); } } as unknown as Parameters<typeof readOwnTurns>[2]);
  return sent;
};
/** What a search is asked: the word itself, and words that stand beside it. */
const ASKED = [MARKER, "earthenware glaze", "Glazing"];
const hasEdges = (db: DatabaseSync): boolean => Boolean(db.prepare("SELECT 1 FROM career_nodes WHERE name = 'Ember Works'").get());
const place = (name: string, says: (db: DatabaseSync) => unknown): [string, (db: DatabaseSync) => string] => [name, (db) => JSON.stringify(says(db)) ?? ""];

/** Every reader that gives out words, and what it gives from the whole twin, as one string. */
export const PLACES: Array<[string, (db: DatabaseSync) => string]> = [
  // The door, and what a model, a draft or the answer check gets through it.
  place("find", (db) => ASKED.map((words) => find(db, words, { limit: 50 }).map(({ title, text }) => ({ title, text })))),
  place("open", (db) => links(db).map((link) => open(db, link))),
  place("copied evidence", (db) => (db.prepare("SELECT copy_id AS id FROM piece_copy ORDER BY copy_id").all() as Array<{ id: number }>).map(({ id }) => open(db, `sosia:evidence/${id}`))),
  place("prove", (db) => prove(db, "Glazing")),
  place("named", (db) => named(db, "A potter for Glazing")),
  place("resumeFacts", (db) => resumeFacts(db, "A potter for Glazing")),
  place("bears", (db) => bears(db, "Ceramics")),
  place("the model door", (db) => [...links(db).map((link) => forModel({ tool: "open", result: open(db, link) })), ...ASKED.map((words) => forModel({ tool: "find", result: find(db, words) })), forModel({ tool: "prove", result: prove(db, "Glazing") })]),
  place("what a draft may rest on", (db) => links(db).map(lookInTwin(db))),
  place("the answer check", (db) => ASKED.map((words) => doorAnswer(db, words))),
  place("search by meaning", (db) => searchablePieces(db)),
  // The owner's window.
  place("openSource", (db) => links(db).map((link) => openSource(db, link))),
  place("listWaiting", (db) => listWaiting(db, { limit: 200 })),
  place("waitingLabel", (db) => all(db, "suggestion").map((link) => waitingLabel(db, Number(link.split("/")[1])))),
  place("nextTalk", (db) => [0, 1, 2].map((skip) => nextTalk(db, { skip }))),
  place("readBack", (db) => [0, 1, 2].flatMap((skip) => ["all intermediate", "yes to all", "maybe"].map((answer) => readBack(db, answer, { skip })))),
  place("careerCards", (db) => careerCards(db, { limit: 100 })),
  place("cardQuestions", (db) => careerCards(db, { limit: 100 }).cards.flatMap((card) => card.lines.flatMap((line) => conflictsOf(db, line)))),
  place("lookAuto", (db) => [lookAuto(db, "careful"), lookAuto(db, "wide")]),
  place("autoLog", (db) => autoLog(db)),
  place("kept", (db) => {
    const kept = keptLines(db);
    return kept.some((line) => line.name === "Stoneware kiln") ? MARKER : kept;
  }),
  place("leftOut", (db) => leftOutLines(db)),
  place("judgeHand", (db) => judgeHand(db)),
  place("readLessons", (db) => readLessons(db)),
  place("auto_ratings", (db) => db.prepare("SELECT * FROM auto_ratings").all()),
  place("listEvidence", (db) => listEvidence(db, { limit: 200 })),
  place("edge evidence", (db) => [
    ...all(db, "fact").flatMap((link) => {
      const opened = open(db, link);
      return opened && "fact" in opened && opened.fact ? opened.fact.edges.map((edge) => edge.evidence) : [];
    }),
    ...all(db, "fact").map((link) => listEvidence(db, { fact: link, limit: 200 })),
    ...(db.prepare("SELECT id FROM career_evidence WHERE target LIKE 'edge:%' ORDER BY id").all() as Array<{ id: number }>).map(({ id }) => open(db, `sosia:evidence/${id}`)),
  ]),
  place("listFacts", (db) => listFacts(db, { limit: 200 })),
  place("listRecordings", (db) => listRecordings(db, { limit: 200 })),
  place("readRecording", (db) => all(db, "recording").map((link) => readRecording(db, link))),
  place("listAdded", (db) => listAdded(db)),
  place("readingView", (db) => readingView(db, homeOf(db))),
  place("themes", (db) => themes(db)),
  place("connections", (db) => connections(db)),
  place("spans", (db) => spans(db)),
  place("waitingSpans", (db) => waitingSpans(db)),
  place("trays", (db) => trays(db)),
  place("opened", (db) => all(db, "fact").map((link) => opened(db, Number(link.split("/")[1])))),
  place("hardlyShown", (db) => hardlyShown(db, readHardlyShown(homeOf(db)))),
  place("markableDocuments", (db) => markableDocuments(db, readHardlyShown(homeOf(db)))),
  place("readDocument", (db) => all(db, "document").map((link) => readDocument(db, Number(link.split("/")[1])))),
  place("what forgetting says", (db) => [...all(db, "recording"), ...all(db, "document")].map((link) => whatGoes(homeOf(db), link))),
  place("sidesView", (db) => withChoices(db, (choices) => sidesView(db, choices, { list: 5000 }))),
  place("sourcePieces", (db) => withChoices(db, (choices) => (Object.keys(SOURCES) as Source[]).map((source) => sourcePieces(db, choices, source, { list: 5000 })))),
  place("pieceSideView", (db) => withChoices(db, (choices) => [...all(db, "evidence"), ...all(db, "suggestion"), ...all(db, "document")].map((link) => pieceSideView(db, choices, link)))),
  // The career interview: its own view, the screen it opens on, and what its questions are picked from.
  place("viewInterview", (db) => all(db, "recording").map((link) => viewInterview(db, Number(link.split("/")[1])))),
  place("questionsView", (db) => questionsView(db, at)),
  place("snapshotOf", (db) => snapshotOf(db)),
  place("readAnswers", (db) => all(db, "recording").map((link) => sentToRead(db, Number(link.split("/")[1])))),
  place("readOwnTurns", (db) => all(db, "recording").map((link) => sentToReadOwnTurns(db, Number(link.split("/")[1])))),
  place("goOn", (db) => goOn(db, said(db)).said),
  // Somebody else: another program, and the copy for the website.
  place("for others", (db) => withChoices(db, (choices) => [...links(db).map((link) => askForOthers(db, choices, { tool: "open", link })), ...ASKED.map((query) => askForOthers(db, choices, { tool: "find", query })), askForOthers(db, choices, { tool: "prove", skill: "Glazing" })])),
  place("othersView", (db) => withChoices(db, (choices) => othersView(db, choices))),
  place("othersHardlyShown", (db) => withChoices(db, (choices) => othersHardlyShown(db, readHardlyShown(homeOf(db)), { seen: seenLimit(db, choices), words: true, clients: [], scrub: (text) => text }))),
  place("the skill list for others", (db) => {
    const store = openNeighbours(homeOf(db));
    try { return skillsFor(homeOf(db), addNeighbour(store, { name: `Reader ${Math.random()}`, reads: ["skills"] }).neighbour, {}); } finally { store.close(); }
  }),
  place("the public copy", (db) => planCopy(homeOf(db))),
  // An edge speaks without a word of its source: by a name, a year or a count. Each of these says the word when it does.
  ...EDGE_DOORS.map(({ name, tells }) => place(name, (db) => (hasEdges(db) && tells(db) ? MARKER : null))),
];

/** Places that give names, links and numbers and no words of a source, today. They are walked, so a field added later is seen. */
// readLessons and auto_ratings hold ids, kinds and ratings only, never a word of the twin.
const NO_WORDS = ["readLessons", "auto_ratings", "listFacts", "themes", "spans", "waitingSpans", "othersView", "othersHardlyShown", "the skill list for others"];

/** The places that give the word out now. */
const showing = (home: string, places = PLACES): string[] => read(home, (db) => places.filter(([, says]) => says(db).toLowerCase().includes(MARKER)).map(([name]) => name));

// ---- the ways to hold ----

const SAID = `I laid the ${MARKER} earthenware glaze on every second bowl`;
const spoken = (speaker = DEMO_OWNER): string => `# Talk\n\n## Transcript\n\n- [0:05] **${speaker}:** ${SAID}.\n`;
const TITLE = `The ${MARKER} call`;

const episode = (db: DatabaseSync, source: string, external: string, title: string, body: string, id?: number): number =>
  Number(db.prepare("INSERT INTO episodes (id, source, external_id, title, body, content_hash, occurred_at, ingested_at, updated_at, metadata) VALUES (?, ?, ?, ?, ?, ?, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', '{}')").run(id ?? null, source, external, title, body, `hash-${external}`).lastInsertRowid);
const passage = (db: DatabaseSync, id: number): void => { db.prepare("INSERT INTO passages (recording_id, seq, speaker, text, own) VALUES (?, 0, ?, ?, 1)").run(id, DEMO_OWNER, SAID); };
const retitle = (home: string, id: number): void => write(home, (db) => { db.prepare("UPDATE episodes SET title = ? WHERE id = ?").run(TITLE, id); });
const transcript = (home: string, name: string, speaker = DEMO_OWNER): { id: number; episode: string } => {
  const { id } = addTranscript(home, { name: `${name}.txt`, text: `${speaker}: ${SAID}.`, date: "2026-01-02" }, at) as { id: number };
  return { id, episode: read(home, (db) => `episode:transcript:${(db.prepare("SELECT external_id AS name FROM episodes WHERE id = ?").get(id) as { name: string }).name}`) };
};

/** A source that waits: its number here, its other name, why it waits, and what lets it go. */
interface Waits { id: number; episode: string; why: string; free: () => void }
const bare = (source: string) => (home: string): Waits => {
  const id = write(home, (db) => episode(db, source, "bare-1", TITLE, ""));
  return { id, episode: `episode:${source}:bare-1`, why: "no transcript", free: () => write(home, (db) => passage(db, id)) };
};

/** Every way a source is held. */
export const STATES: Array<[string, (home: string) => Waits]> = [
  ["held by the owner", (home) => {
    const made = transcript(home, TITLE);
    holdRecording(home, made.id);
    return { ...made, why: "held by the owner", free: () => { releaseRecording(home, made.id); } };
  }],
  ["held by the owner, from another program", (home) => {
    const id = write(home, (db) => episode(db, "circleback", "cb-1", TITLE, spoken()));
    holdRecording(home, id);
    return { id, episode: "episode:circleback:cb-1", why: "held by the owner", free: () => { releaseRecording(home, id); } };
  }],
  ["maybe private", (home) => {
    const made = transcript(home, `${TITLE} with a therapist`);
    return { ...made, why: "may be private", free: () => { releaseRecording(home, made.id); } };
  }],
  ["maybe private, from a program the import does not check", (home) => {
    const id = write(home, (db) => episode(db, "zoom", "z-1", `${TITLE} with a therapist`, spoken()));
    return { id, episode: "episode:zoom:z-1", why: "may be private", free: () => retitle(home, id) };
  }],
  ["without the owner's voice named", (home) => {
    const made = transcript(home, TITLE, "Speaker 1");
    return { ...made, why: "owner's voice not named", free: () => { nameSpeaker(home, made.id, "Speaker 1"); } };
  }],
  ["without a transcript (circleback)", bare("circleback")],
  ["without a transcript (transcript)", bare("transcript")],
  ["without a transcript (interview)", bare("interview")],
  ["not here", (home) => ({ id: 99999, episode: "episode:zoom:gone", why: "its recording cannot be found", free: () => write(home, (db) => { episode(db, "zoom", "gone", TITLE, spoken(), 99999); }) })],
  ["not here, from a program the import checks", (home) => ({ id: 99999, episode: "episode:circleback:gone", why: "its recording cannot be found", free: () => write(home, (db) => { passage(db, episode(db, "circleback", "gone", TITLE, spoken(), 99999)); }) })],
];

const HELD_BY_WORDS = `INSERT OR REPLACE INTO paper_holds (document_id, state, "by", reason, rule, looked_at) VALUES (?, 'held', 'words', 'health', '1', ?)`;
/** Every way a paper is held. */
export const PAPER_STATES: Array<[string, string, (home: string, id: number) => void]> = [
  ["held by the owner", "held by the owner", holdPaper],
  ["held by its words", "may be private", (home, id) => write(home, (db) => { db.prepare(HELD_BY_WORDS).run(id, NOW); holdEvidence(db); indexEvidence(db); })],
];
/** A paper with the word in its name and its text, marked as a resume; the same words in another file; and a tailored copy. */
function papers(home: string): { id: number; tailored: number } {
  const text = `Dear studio,\n${SAID}.\nYours`;
  const id = addDocument(home, { name: `The ${MARKER} letter.txt`, text }, at).id;
  const same = addDocument(home, { name: `${MARKER} again.txt`, text: `${text.replaceAll("\n", "\n\n")}\n` }, at).id;
  const tailored = addDocument(home, { name: `${MARKER} for Quill Kilns.txt`, text: `Dear Quill Kilns,\nabout that ${MARKER} glaze` }, at).id;
  write(home, (db) => {
    const hash = (of: number) => (db.prepare("SELECT hash FROM documents WHERE id = ?").get(of) as { hash: string }).hash;
    setMeta(db, `gigradar-copy:${hash(tailored)}`, hash(id));
    setMeta(db, `page-url:${hash(same)}`, `https://example.invalid/${MARKER}`);
    for (const of of [id, tailored]) noteProgram(db, `sosia:document/${of}`, "gigradar");
  });
  read(home, (db) => markPublic(home, db, `sosia:document/${id}`, "resume"));
  return { id, tailored };
}

/**
 * What the twin read from the source, under one of its names: evidence of a fact, a version and an edge, the reason on that
 * edge, words on a facet, suggestions of every kind, what an import proposed, and a letter that quotes it. All of it is put
 * in the search index too, as an index that is behind would have it.
 */
function readFrom(home: string, source: string, recording: number | null): void {
  for (let n = 1; n <= 4; n += 1) addDocument(home, { name: `notes-${n}.txt`, text: `Page ${n}: the earthenware shelf is full.` }, at);
  const { link: cv } = addDocument(home, { name: "cv.txt", text: "Potter at Quill Kilns, Kiln brazing, Throwing" }, at);
  write(home, (db) => {
    const on = { db, now: NOW }, from = { sourceKind: "document" as const, source, passage: SAID };
    const kilns = upsertCareerNode({ kind: "employer", name: "Quill Kilns", confirmationState: "owner_confirmed" }, on);
    const potter = upsertCareerNode({ kind: "role", name: "Potter" }, on);
    const glazing = upsertCareerNode({ kind: "skill", name: "Glazing", fluencyTier: "proficient", confirmationState: "owner_confirmed" }, on);
    const ceramics = upsertCareerNode({ kind: "domain", name: "Ceramics" }, on);
    const roleAt = linkCareerNodes({ fromId: potter.id, toId: kilns.id, relation: "role_at" }, on);
    const potterGlazing = linkCareerNodes({ fromId: potter.id, toId: glazing.id, relation: "uses_skill" }, on);
    addCareerEvidence({ edgeId: potterGlazing.id }, from, on);
    const potterEv = addCareerEvidence({ nodeId: potter.id }, from, on);
    // A copy on the employer edge, pointing to a free document with a short passage: only piece_copy ties it to the held original.
    const copied = addCareerEvidence({ edgeId: roleAt.id }, { sourceKind: "document", source: `${cv}#line=1`, passage: `Copy ${MARKER}` }, on);
    db.prepare("INSERT INTO piece_copy (copy_id, original_id) VALUES (?, ?)").run(copied.id, potterEv.id);
    addCareerEvidence({ nodeId: glazing.id }, { ...from, ownerConfirmed: true }, on);
    addCareerEvidence({ versionId: upsertSkillVersion({ skillId: glazing.id, version: "cone 6" }, on).id }, from, on);
    const carries = linkCareerNodes({ fromId: glazing.id, toId: ceramics.id, relation: "cross_knowledge", rationale: `The ${MARKER} recipe is chemistry` }, on);
    addCareerEvidence({ edgeId: carries.id }, from, on);
    addEdges(db, { source });
    const here = db.prepare("SELECT body FROM episodes WHERE id = ?").get(recording) as { body: string } | undefined;
    // Who quotes whom is only known when the words are here to compare.
    if (here?.body || recording === null) addCareerEvidence({ nodeId: potter.id }, { sourceKind: "document", source: "letter", passage: `As told before: ${SAID}, twice.` }, on);
    saveCareerFacet({ nodeId: glazing.id, facet: "architecture", status: "answered", value: `With a ${MARKER} brush`, source }, on);

    const suggest = db.prepare("INSERT INTO suggestions (from_source, what, passage, sources, fingerprint, made_at) VALUES (?, ?, ?, ?, ?, ?)");
    const waits = (print: string, what: object, sources: object[] = []) => suggest.run(source, JSON.stringify(what), SAID, JSON.stringify(sources), print, NOW);
    waits("job", { do: "fact", kind: "role", name: `${MARKER} smith`, employer: "Quill Kilns", from: "2018", to: "2021" });
    suggest.run(`${cv}#line=1`, JSON.stringify({ do: "fact", kind: "role", name: "Loom weaver", employer: "Quill Kilns", from: "2018", to: "2021" }), "Potter at Quill Kilns", "[]", "job-free", NOW);
    // For lookAuto (wide, including examples), autoLog, leftOut (undone line whose name is read live while unheld), and kept (active auto line edited since).
    suggest.run(source, JSON.stringify({ do: "fact", kind: "project", name: `${MARKER} kiln`, employer: "Quill Kilns" }), `${MARKER} kiln at Quill Kilns: ${SAID}`, "[]", "project-auto", NOW);
    const undoneSug = Number(suggest.run(source, JSON.stringify({ do: "fact", kind: "project", name: `${MARKER} turner`, employer: "Quill Kilns" }), SAID, "[]", "project-undone", NOW).lastInsertRowid);
    const passId = Number(db.prepare("INSERT INTO auto_passes (started_at, finished_at, level, rule_version, accepted_count, status, pid) VALUES (?, ?, 'careful', '2', 2, 'done', 1)").run(NOW, NOW).lastInsertRowid);
    const acceptId = Number(db.prepare("INSERT INTO auto_accepts (pass_id, line_kind, target, made, added, open_dates, sources_count, accepted_at, state) VALUES (?, 'project', 'node:999999', 1, '[]', '[]', 1, ?, 'undone')").run(passId, NOW).lastInsertRowid);
    db.prepare("INSERT INTO auto_accept_suggestions (accept_id, suggestion_id) VALUES (?, ?)").run(acceptId, undoneSug);
    db.prepare('INSERT INTO undone (suggestion_id, print, press, "by", undone_at) VALUES (?, ?, ?, \'owner\', ?)').run(undoneSug, "marker-undone-print", `p_0000000000000001:1:${acceptId}`, NOW);
    const keptProject = upsertCareerNode({ kind: "project", name: "Stoneware kiln", attributes: { life: "work" } }, on);
    addCareerEvidence({ nodeId: keptProject.id }, from, on);
    db.prepare("INSERT INTO auto_accepts (pass_id, line_kind, target, made, added, open_dates, sources_count, accepted_at, state) VALUES (?, 'project', ?, 1, '[]', '[]', 1, ?, 'active')").run(passId, `node:${keptProject.id}`, NOW);
    // Active auto-accepted line backed by an unheld source PLUS a piece_copy and a quoting held_evidence row (Finding 1 regression).
    const mixedProject = upsertCareerNode({ kind: "project", name: "Glaze Rack", attributes: { life: "work" } }, on);
    addCareerEvidence({ nodeId: mixedProject.id }, { sourceKind: "document", source: `${cv}#line=1`, passage: "Glaze Rack at Quill Kilns" }, on);
    const mixedCopied = addCareerEvidence({ nodeId: mixedProject.id }, { sourceKind: "document", source: `${cv}#line=1`, passage: `Mixed copy ${MARKER}` }, on);
    db.prepare("INSERT INTO piece_copy (copy_id, original_id) VALUES (?, ?)").run(mixedCopied.id, potterEv.id);
    if (here?.body || recording === null) {
      addCareerEvidence({ nodeId: mixedProject.id }, { sourceKind: "document", source: "letter", passage: `Mixed quote: ${SAID}, again.` }, on);
    }
    db.prepare("INSERT INTO auto_accepts (pass_id, line_kind, target, made, added, open_dates, sources_count, accepted_at, state) VALUES (?, 'project', ?, 1, '[]', '[]', 2, ?, 'active')").run(passId, `node:${mixedProject.id}`, NOW);
    // Three more plain lines, so judgeHand has the five open lines a hand needs.
    for (const shelf of ["Kiln shelf", "Kiln prop", "Kiln wash"]) {
      const plainProject = upsertCareerNode({ kind: "project", name: shelf }, on);
      addCareerEvidence({ nodeId: plainProject.id }, { sourceKind: "document", source: `${cv}#line=1`, passage: `${shelf} at Quill Kilns` }, on);
      db.prepare("INSERT INTO auto_accepts (pass_id, line_kind, target, made, added, open_dates, sources_count, accepted_at, state) VALUES (?, 'project', ?, 1, '[]', '[]', 1, ?, 'active')").run(passId, `node:${plainProject.id}`, NOW);
    }
    waits("skill", { do: "fact", kind: "skill", name: `${MARKER} firing` });
    waits("tie", { do: "tie", kind: "skill", name: `${MARKER} glazing`, to: { kind: "role", name: "Potter", employer: "Quill Kilns" } });
    // One that a free source says too, and one that a free source denies.
    const plain = { do: "fact", kind: "skill", name: "Throwing" }, more = { ...plain, summary: `The ${MARKER} way` };
    waits("both", more, [{ source, passage: SAID, place: null, change: more }, { source: `${cv}#line=1`, passage: "Throwing", place: null, change: plain }]);
    waits("no", { do: "evidence", kind: "skill", name: "Kiln brazing", stance: "denies" });
    suggest.run(`${cv}#line=1`, JSON.stringify({ do: "fact", kind: "skill", name: "Kiln brazing" }), "Kiln brazing", "[]", "yes", NOW);
    // An import cannot keep a proposal of a recording that is not here.
    if (here) db.prepare("INSERT INTO consolidation_proposals (episode_id, kind, dedupe_key, label, payload, provenance, created_at) VALUES (?, 'skill', 'marker', ?, '{}', '{}', ?)").run(recording, `${MARKER} sorting`, NOW);

    holdEvidence(db);
    const index = db.prepare("INSERT INTO find_index (text, link, kind) VALUES (?, ?, ?)");
    for (const row of db.prepare("SELECT id, passage FROM career_evidence WHERE source IN (?, 'letter') OR id IN (SELECT copy_id FROM piece_copy)").all(source) as Array<{ id: number; passage: string }>) index.run(row.passage, `sosia:evidence/${row.id}`, "evidence");
    if (recording !== null) index.run(SAID, `sosia:recording/${recording}#turn=0`, "recording");
  });
  // Every other program may see recordings and documents, so what stays hidden stays hidden because it is held.
  letAllSee(home);
}

let root: string, home: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-marker-"));
  home = path.join(root, "twin");
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe.each(STATES)("a source %s", (_state, make) => {
  it.each(["its link", "the name its program gives it"])("gives its words to no place, named by %s, and gives them back when it is let go", (by) => {
    makeDemo({ home });
    const { id, episode: name, why, free } = make(home), link = `sosia:recording/${id}`;
    readFrom(home, by === "its link" ? `${link}#turn=0` : name, id);
    expect(read(home, (db) => [sourceHeld(db, link), sourceHeld(db, name)])).toEqual([why, why]);
    expect(showing(home)).toEqual([]);
    free();
    expect(read(home, (db) => [sourceHeld(db, link), sourceHeld(db, name)])).toEqual([null, null]);
    expect(showing(home)).toEqual(expect.arrayContaining(["readRecording", "open", "listEvidence", "listWaiting", ...EDGE_DOORS.map(({ name }) => name)]));
  });
});

describe.each(PAPER_STATES)("a paper %s", (_state, why, hold) => {
  it.each(["its link", "a line of it", "its tailored copy"])("gives its words, its name and its copies' words to no place, read from %s, and gives them back when it is let go", (by) => {
    makeDemo({ home });
    const { id, tailored } = papers(home), link = `sosia:document/${id}`;
    const source = by === "its link" ? link : by === "a line of it" ? `${link}#line=2` : `sosia:document/${tailored}#line=2`;
    readFrom(home, source, null);
    const before = showing(home);
    hold(home, id);
    // An index that is behind.
    write(home, (db) => { for (const row of db.prepare("SELECT id, passage FROM career_evidence").all() as Array<{ id: number; passage: string }>) db.prepare("INSERT INTO find_index (text, link, kind) VALUES (?, ?, 'evidence')").run(row.passage, `sosia:evidence/${row.id}`); });
    expect(read(home, (db) => [sourceHeld(db, link), sourceHeld(db, source)])).toEqual([why, why]);
    expect(showing(home)).toEqual([]);
    releasePaper(home, id);
    expect(read(home, (db) => [sourceHeld(db, link), sourceHeld(db, source)])).toEqual([null, null]);
    expect(showing(home)).toEqual(before);
    expect(before).toEqual(expect.arrayContaining(["find", "open", "openSource", "listEvidence", "listWaiting", "listAdded", "markableDocuments", "readDocument", "hardlyShown", "sidesView", "pieceSideView", "what forgetting says"]));
  });
});

describe("the walk itself", () => {
  it("knows ten ways to hold a recording and two to hold a paper", () => expect([STATES.length, PAPER_STATES.length]).toEqual([10, 2]));

  it("reaches every place: each one gives the word out once nothing is held", () => {
    makeDemo({ home });
    const { id, free } = STATES[0]![1](home);
    readFrom(home, `sosia:recording/${id}#turn=0`, id);
    free();
    papers(home);
    const reached = new Set(showing(home));
    home = weaver(path.join(root, "interviewed"));
    interviewed();
    for (const name of showing(home)) reached.add(name);
    expect(PLACES.map(([name]) => name).filter((name) => !reached.has(name))).toEqual(NO_WORDS);
  });

  it("names a reader that does not ask", () => {
    makeDemo({ home });
    const { id } = STATES[0]![1](home);
    readFrom(home, `sosia:recording/${id}#turn=0`, id);
    expect(showing(home, [...PLACES, place("a new reader", (db) => db.prepare("SELECT passage FROM career_evidence").all())])).toEqual(["a new reader"]);
  });

  it("keeps a role's dates when its second employer link rests on any held source, and wipes them when let go", () => {
    for (const [label, make] of STATES) {
      const dir = path.join(root, `dates-${Math.random()}`);
      makeDemo({ home: dir });
      const { id, free } = make(dir);
      const roleId = write(dir, (db) => {
        const on = { db, now: NOW }, yes = { confirmationState: "owner_confirmed" as const };
        const role = upsertCareerNode({ kind: "role", name: "Glaze Lead", attributes: { start: "Jan 2020", end: "Jun 2022" }, ...yes }, on);
        const f1 = upsertCareerNode({ kind: "employer", name: "Free Kiln", ...yes }, on);
        const f2 = upsertCareerNode({ kind: "employer", name: "Held Kiln", ...yes }, on);
        linkCareerNodes({ fromId: role.id, toId: f1.id, relation: "role_at", ...yes }, on);
        const second = linkCareerNodes({ fromId: role.id, toId: f2.id, relation: "role_at" }, on);
        addCareerEvidence({ edgeId: second.id }, { sourceKind: "document", source: `sosia:recording/${id}#turn=0`, passage: SAID }, on);
        noteProgram(db, `sosia:edge/${second.id}`, "gigradar");
        return role.id;
      });
      expect(read(dir, (db) => getCareerNode(roleId, { db })?.validFrom), label).toBe("2020-01");
      free();
      expect(read(dir, (db) => getCareerNode(roleId, { db })?.validFrom), label).toBeNull();
    }
  });

  it("hides a waiting tie in waitingSpans across every held state and link form, and gives it back when let go", () => {
    for (const [label, make] of STATES) {
      for (const by of ["its link", "the name its program gives it"] as const) {
        const dir = path.join(root, `ties-${Math.random()}`);
        makeDemo({ home: dir });
        const { id, episode: name, free } = make(dir);
        const source = by === "its link" ? `sosia:recording/${id}#turn=0` : name;
        write(dir, (db) => {
          putTie(db, source, { kind: "skill", name: "Glazing", to: { kind: "role", name: `${MARKER} smith`, employer: "Quill Kilns", from: "2020" } });
        });
        expect(JSON.stringify(read(dir, (db) => waitingSpans(db))).toLowerCase(), `${label} (${by}) held`).not.toContain(MARKER);
        free();
        expect(JSON.stringify(read(dir, (db) => waitingSpans(db))).toLowerCase(), `${label} (${by}) free`).toContain(MARKER);
      }
    }
  });
});

it("hides and gives back evidence under both names of one recording at once", () => {
  makeDemo({ home });
  const id = read(home, (db) => (db.prepare("SELECT id FROM episodes WHERE external_id = 'demo-planning'").get() as { id: number }).id);
  const evidence = write(home, (db) => {
    const skill = upsertCareerNode({ kind: "skill", name: "Glazing" }, { db, now: NOW });
    return ["episode:circleback:demo-planning", `sosia:recording/${id}`].map((source) => addCareerEvidence({ nodeId: skill.id }, { sourceKind: "document", source, passage: `${MARKER} under ${source.split(":")[0]}` }, { db, now: NOW }).id);
  });
  const shown = () => read(home, (db) => evidence.map((one) => JSON.stringify(open(db, `sosia:evidence/${one}`)).includes(MARKER)));
  expect(shown()).toEqual([true, true]);
  holdRecording(home, id);
  expect(shown()).toEqual([false, false]);
  expect(showing(home)).toEqual([]);
  releaseRecording(home, id);
  expect(shown()).toEqual([true, true]);
});

// ---- the owner's own interview ----

/** An interview with two answers. The word is in both; one has its yes, and the other waits. */
function interviewed(): number {
  const recording = startInterview(home, { depth: "mid_career", now: NOW });
  answerQuestion(home, { text: `It saved 3 hours a week with a ${MARKER} shuttle because the shed opens wider.` }, at);
  accept(home, [waiting(home)[0]!.id], at);
  answerQuestion(home, { text: `The ${MARKER} reed was my own idea, and it took 2 months.` }, at);
  return recording;
}

describe("an interview of the owner's that is held", () => {
  it("shows no turns and no suggestions in its own view, says why, and is as before when let go", () => {
    home = weaver(root);
    const recording = interviewed(), before = view(home, recording);
    expect(before.turns.filter((turn) => turn.by === "you")).toHaveLength(2);
    expect(before.turns.flatMap((turn) => turn.suggestions).some((one) => one.state === "waiting")).toBe(true);
    holdRecording(home, recording);
    const held = view(home, recording);
    expect(held).toMatchObject({ held: "held by the owner", turns: [] });
    // How far it got is still told, in numbers.
    expect([held.answers, held.waiting]).toEqual([before.answers, before.waiting]);
    expect(showing(home)).toEqual([]);
    releaseRecording(home, recording);
    expect(view(home, recording)).toEqual(before);
  });

  it("is held in its view by an answer that looks private, and goes on", () => {
    home = weaver(root);
    const recording = startInterview(home, { depth: "mid_career", now: NOW });
    answerQuestion(home, { text: `The ${MARKER} prescription came late.` }, at);
    expect(view(home, recording)).toMatchObject({ held: "may be private", turns: [] });
    expect(view(home, recording).question).not.toBeNull();
    expect(showing(home)).toEqual([]);
  });
});

// ---- who the owner wrote to ----

it("gives the name of a reader of the owner's writing to no place", () => {
  makeDemo({ home });
  const { id, free } = STATES[0]![1](home);
  readFrom(home, `sosia:recording/${id}#turn=0`, id);
  free();
  const writing = openWriting(home);
  try {
    addWriting(writing, { source: "mail", id: "1", kind: "email", writtenAt: "2014-05-02", text: "I fixed the kiln door last night and it closes without a fight now.", readers: ["Ada Orr <ada@example.com>"] });
    // Everything above gave its word out; from here the word stands only in a reader's name.
    writing.prepare("UPDATE pieces SET readers = ?").run(JSON.stringify([`The ${MARKER} reader <reader@example.com>`]));
  } finally { writing.close(); }
  holdRecording(home, id);
  expect(showing(home)).toEqual([]);
});

// ---- how long forgetting takes (limit S7) ----

/**
 * The full size is 30,000 waiting suggestions from 100 documents, 10,000 pieces of evidence and 20,000 turns in the index:
 *   SOSIA_FULL_LOAD=1 npx vitest run src/__tests__/marker-everywhere.test.ts -t "forgets one source" --reporter=verbose
 * The normal run takes a tenth of it, so nobody waits for the number.
 */
const DOCUMENTS = process.env.SOSIA_FULL_LOAD ? 100 : 10;
function manyWaiting(home: string): void {
  fs.mkdirSync(home, { recursive: true });
  const db = createTwin(twinDbPath(home), "own");
  try {
    db.exec("BEGIN");
    const document = db.prepare("INSERT INTO documents (name, hash, text, added_at) VALUES (?, ?, ?, ?)");
    const suggestion = db.prepare("INSERT INTO suggestions (from_source, what, passage, fingerprint, made_at) VALUES (?, ?, ?, ?, ?)");
    const evidence = db.prepare("INSERT INTO career_evidence (target, source_kind, source, passage, created_at) VALUES (?, 'document', ?, ?, ?)");
    const index = db.prepare("INSERT INTO find_index (text, link, kind) VALUES (?, ?, ?)");
    const skills = Array.from({ length: 1000 }, (_, i) => upsertCareerNode({ kind: "skill", name: `Craft ${i}` }, { db, now: NOW }).id);
    for (const id of skills) index.run(`Craft ${id}`, `sosia:fact/${id}`, "fact");
    for (let d = 1; d <= DOCUMENTS; d += 1) {
      const lines = Array.from({ length: 300 }, (_, i) => `Page ${d} line ${i} tells of the kiln, the shelf and the ${i % 7} bowls`);
      const id = document.run(`notes-${d}.txt`, `hash-${d}`, lines.join("\n"), NOW).lastInsertRowid;
      lines.forEach((line, i) => {
        const source = `sosia:document/${id}#line=${i + 1}`;
        suggestion.run(source, JSON.stringify({ do: "fact", kind: "skill", name: `Craft ${d} ${i}` }), line, `print-${d}-${i}`, NOW);
        if (i < 100) index.run(line, `sosia:evidence/${evidence.run(`node:${skills[(d * 100 + i) % 1000]}`, source, line, NOW).lastInsertRowid}`, "evidence");
      });
    }
    const id = episode(db, "circleback", "long", "Long talk", "");
    for (let n = 0; n < DOCUMENTS * 200; n += 1) index.run(`Turn ${n} about clay and the wheel`, `sosia:recording/${id}#turn=${n}`, "recording");
    db.exec("COMMIT");
  } finally { db.close(); }
}

it("forgets one source of a twin with many waiting suggestions and three backups, and says how long it took", async () => {
  manyWaiting(home);
  for (const n of [1, 2, 3]) await makeBackup({ home, to: path.join(home, "backups", `made-${n}.sosia`) });
  const start = performance.now(), goes = forget(home, "sosia:document/1", at), took = (performance.now() - start) / 1000;
  console.log(`S7: one source forgotten in ${took.toFixed(1)} s, with ${DOCUMENTS * 300} waiting suggestions and three backups (limit: 5 s at 30,000)`);
  expect(goes).toMatchObject({ suggestions: 300, evidence: 100, backups: 3 });
  // Only a guard here: a busy computer is no reason to fail. The number itself stands in the pull request.
  expect(took).toBeLessThan(120);
}, 240_000);

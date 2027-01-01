// A made-up twin with many waiting suggestions about made-up jobs, for the tests that hold the lists' answers and their
// speed (rt-56). The same numbers give the same twin, so what it answers can be written down. Every person and firm is made up.
import { createHash } from "node:crypto";

import { makeDemo } from "../demo.ts";
import { addCareerEvidence, linkCareerNodes, upsertCareerNode } from "../graph/index.ts";
import { addTranscript, holdRecording, write } from "../record.ts";

const NOW = "2026-07-01T10:00:00.000Z";
const TRADES = ["Potter", "Glazier", "Weaver", "Smith", "Joiner", "Dyer", "Cooper", "Tiler"];
const WORKS = ["Kiln move", "Loom rebuild", "Glaze book", "Forge plan", "Tile wall", "Dye garden", "Barrel line"];
const firm = (at: number): string => `Quarry Firm ${at}`;

/** Fills a new twin at `home` with `waiting` suggestions, from papers, one free recording and one held one. */
export function makeLoad(home: string, waiting: number, { firms = 60, papers = 300 }: { firms?: number; papers?: number } = {}): void {
  makeDemo({ home });
  const talk = (name: string, words: string): string => (addTranscript(home, { name, text: `Marlo Quill: ${words}\nAda Orr: Good.`, date: "2026-01-02" }, { now: NOW }) as { link: string }).link;
  const free = talk("free.txt", "I was a Potter at Quarry Firm 1 for years, and it was good work."), held = talk("held.txt", "I was a Smith at Quarry Firm 2 for years, and nobody may know.");
  holdRecording(home, held);
  let seed = 7;
  const next = (below: number): number => (seed = (seed * 48271) % 2147483647) % below;
  write(home, (db) => {
    db.exec("DELETE FROM suggestions");
    const paper = db.prepare("INSERT INTO documents (name, hash, text, added_at) VALUES (?, ?, ?, ?)");
    const docs = Array.from({ length: papers }, (_, at) => {
      // Every tenth says what the one before it says, in other lines.
      const text = `Paper ${at % 10 === 9 ? at - 1 : at} of the made-up owner.${at % 10 === 9 ? "\n\n" : " "}${"Worked with clay, glass and wool. ".repeat(40)}`;
      return `sosia:document/${paper.run(`paper-${at}.txt`, createHash("sha256").update(text).digest("hex"), text, NOW).lastInsertRowid}`;
    });
    // On file: half of the firms, some with another spelling, and a job or two at each, some with the owner's yes.
    for (let at = 0; at < firms; at += 2) {
      const employer = upsertCareerNode({ kind: "employer", name: firm(at), ...(at % 8 === 0 ? { attributes: { aliases: [`${firm(at)} Holdings`] } } : {}), confirmationState: at % 4 ? "proposed" : "owner_confirmed" }, { db, now: NOW });
      for (let n = 0; n < 2; n += 1) {
        const role = upsertCareerNode({ kind: "role", name: TRADES[(at + n) % TRADES.length]!, identityKey: `made-up-${at}-${n}`, validFrom: `${2004 + n * 6}`, validTo: `${2006 + n * 6}`, confirmationState: (at + n) % 3 ? "proposed" : "owner_confirmed" }, { db, now: NOW });
        linkCareerNodes({ fromId: role.id, toId: employer.id, relation: "role_at" }, { db, now: NOW });
        addCareerEvidence({ nodeId: role.id }, { sourceKind: "document", source: `${docs[next(papers)]}#line=1`, passage: `Role ${n} at ${firm(at)}`, stance: at % 10 === 4 ? "denies" : null }, { db, now: NOW });
      }
    }
    for (let at = 0; at < 40; at += 1) upsertCareerNode({ kind: "skill", name: `Glaze ${at}`, confirmationState: at % 2 ? "proposed" : "owner_confirmed" }, { db, now: NOW });
    const add = db.prepare("INSERT INTO suggestions (from_source, what, passage, place, fingerprint, made_at, sources) VALUES (?, ?, ?, ?, ?, ?, ?)");
    for (let at = 0; at < waiting; at += 1) {
      const pick = next(100), at2 = next(firms), employer = at2 % 8 === 0 && next(3) === 0 ? `${firm(at2)} Holdings` : firm(at2);
      const start = 2000 + next(4) * 6, from = next(3) === 0 ? `${start}-0${1 + next(9)}` : `${start}`, to = `${start + 1 + next(3)}`;
      const dates = [{ from, to }, { from, to }, { from }, {}][next(4)]!;
      const change =
        pick < 45 ? { do: "fact", kind: "role", name: TRADES[next(TRADES.length)]!, employer, ...dates }
        : pick < 62 ? { do: "fact", kind: "project", name: `${WORKS[next(WORKS.length)]} ${next(12)}`, employer, ...(next(2) ? { summary: `Summary ${next(5)}` } : {}) }
        : pick < 72 ? { do: "fact", kind: "outcome", name: `Outcome ${next(20)}`, employer }
        : pick < 77 ? { do: "fact", kind: "employer", name: employer }
        : pick < 79 ? { do: "evidence", kind: "role", name: TRADES[next(TRADES.length)]!, stance: "denies" }
        : pick < 80 ? { do: "evidence", kind: "employer", name: employer, stance: next(2) ? "denies" : "affirms" }
        : pick < 88 ? { do: "fact", kind: "skill", name: `Glaze ${next(300)}` }
        : pick < 92 ? { do: "level", kind: "skill", name: `Glaze ${next(300)}`, level: next(2) ? "advanced" : "entry" }
        : pick < 94 ? { do: "evidence", kind: "skill", name: `glaze  ${next(300)}`, stance: next(3) ? "affirms" : "denies" }
        : pick < 96 ? { do: "test", kind: "skill", name: `Glaze ${next(300)}`, level: "intermediate", test: `Test ${next(9)}` }
        : pick < 97 ? { do: "evidence", kind: "certification", name: `Kiln Certificate ${next(40)}`, stance: "denies" }
        : { do: "fact", kind: "certification", name: `Kiln ${next(2) ? "Certificate" : "certification"} ${next(40)}`, issuer: `Guild ${next(3)}`, ...(next(2) ? { from: "2019" } : {}) };
      const where = next(60) === 0 ? held : next(60) === 0 ? free : `${docs[next(papers)]}#line=${1 + next(2)}`, source = where === held || where === free ? `${where}#turn=0` : where;
      const passage = `Words ${at} about ${change.name}`, place = source === where ? `line ${at % 9}` : null;
      const own = { source, passage, place, change };
      // Some are said by two sources, and of those some by the held recording, under words of its own.
      const both = next(12) === 0 ? [own, { source: next(4) ? docs[next(papers)]! : `${held}#turn=0`, passage: `Again ${at}`, place: null, change: { ...change, ...(next(3) === 0 ? { name: change.name.toUpperCase() } : {}) } }] : next(6) === 0 ? [own] : [];
      const swapped = both.length === 2 && next(3) === 0;
      add.run(swapped ? both[1]!.source : source, JSON.stringify(swapped ? both[1]!.change : change), swapped ? both[1]!.passage : passage, swapped ? null : place, `made-up-${at}`, NOW, JSON.stringify(both));
    }
  });
}

// One made-up twin whose papers disagree, for Home and the opened page (rt-83, PANT-4879).
// Every person, firm, paper and year here is made up.
import { addCareerEvidence, upsertCareerNode, type CareerNodeKind } from "../../src/graph/index.ts";
import { runAuto } from "../../src/auto-accept.ts";
import { answerQuestion, openQuestions } from "../../src/card-questions.ts";
import { createTwin, openTwin, setMeta, twinDbPath } from "../../src/home.ts";
import { checkPapers } from "../../src/paper-hold.ts";
import { addDocument, suggest, write } from "../../src/record.ts";

const NOW = "2026-06-01T09:00:00.000Z";

/** Fills an empty folder: five questions, one of each of the usual kinds, or fourteen for `many`; `again`: the end of
 * the printer job was typed, a pass took the job in with it, and then a paper came with another year. */
export async function makeQuestions(home: string, { many = false, copy = false, again = false } = {}): Promise<Record<string, string>> {
  const first = createTwin(twinDbPath(home), "own");
  setMeta(first, "owner_names", JSON.stringify(["Marlo Quill"]));
  first.close();

  const paper = (name: string, line: string): string => `${addDocument(home, { name, text: `Marlo Quill\n${line}` }).link}#line=2`;
  const links: Record<string, string> = {};
  const filed: Array<() => void> = [];
  const onFile = (kind: CareerNodeKind, name: string, from: string | null, to: string | null, said: Array<[string, string]>): void => {
    const sources = said.map(([file, passage]) => ({ source: paper(file, passage), passage }));
    filed.push(() =>
      write(home, (db) => {
        const { id } = upsertCareerNode({ kind, name, validFrom: from, validTo: to, confirmationState: "owner_confirmed" }, { db, now: NOW });
        for (const one of sources) addCareerEvidence({ nodeId: id }, { ...one, sourceKind: "document" }, { db, now: NOW });
        links[name] = `sosia:fact/${id}`;
      }),
    );
  };
  const waits: Array<() => void> = [];
  const says = (file: string, passage: string, change: Record<string, unknown>): void => {
    const source = paper(file, passage);
    waits.push(() => void suggest(home, { source, passage, place: "line 2", change: { do: "fact", ...change } as never }));
  };

  onFile("employer", "Larkspur Maps", "2018", "2022", [["resume-2022.txt", "Larkspur Maps, started in 2018 as senior map maker"], ["reference-letter.txt", "Marlo Quill kept the order tools at Larkspur Maps"]]);
  says("profile-page.txt", "Larkspur Maps, senior map maker, 2019 to 2022", { kind: "employer", name: "Larkspur Maps", from: "2019", to: "2022" });
  if (many) {
    for (let i = 1; i <= 13; i += 1) {
      onFile("employer", `Press number ${i}`, "2001", "2006", [[`old-list-${i}.txt`, `Press number ${i}, 2001 to 2006`]]);
      says(`new-list-${i}.txt`, `Press number ${i}, 2002 to 2006`, { kind: "employer", name: `Press number ${i}`, from: "2002", to: "2006" });
    }
  } else {
    says("first-letter.txt", "Lead printer at Corrigan & Vale Print, 2009 to 2012", { kind: "role", name: "Lead printer", employer: "Corrigan & Vale Print", from: "2009", to: "2012" });
    says("second-letter.txt", "Lead printer at Corrigan & Vale Print, 2009 to 2014", { kind: "role", name: "Lead printer", employer: "Corrigan & Vale Print", from: "2009", to: "2014" });
    says("ferry-notes.txt", "Worked for Gullwing Ferries", { kind: "employer", name: "Gullwing Ferries" });
    says("ferry-invoice.txt", "Invoice to Gullwing Ferry Co", { kind: "employer", name: "Gullwing Ferry Co" });
    says("forge-resume.txt", "Software engineer at Twin Forge, 2003 to 2005", { kind: "role", name: "Software engineer", employer: "Twin Forge", from: "2003", to: "2005" });
    says("forge-letter.txt", "Mechanical engineer at Twin Forge, 2003 to 2005", { kind: "role", name: "Mechanical engineer", employer: "Twin Forge", from: "2003", to: "2005" });
    onFile("certification", "Harbour safety 4", "2016", null, [["harbour-safety-4.txt", "Harbour safety 4, earned 2016"]]);
    says("course-list.txt", "On the list: Harbour safety 5", { kind: "certification", name: "Harbour safety 5" });
  }
  await checkPapers(home, { now: NOW });
  for (const one of filed) one();
  for (const one of waits) one();
  if (again) {
    const db = openTwin(home);
    const asked = openQuestions(db, { limit: 20 }).questions.find((one) => one.about.name === "Lead printer")!;
    db.close();
    answerQuestion(home, { print: asked.print, question: asked.question, dates: { to: "2013" } });
    await runAuto(home, { level: "careful", open: true });
    waits.length = 0;
    says("third-letter.txt", "Lead printer at Corrigan & Vale Print, 2009 to 2016", { kind: "role", name: "Lead printer", employer: "Corrigan & Vale Print", from: "2009", to: "2016" });
    await checkPapers(home, { now: NOW });
    for (const one of waits) one();
  }
  if (copy) write(home, (db) => setMeta(db, "mode", "mirror"));
  return links;
}

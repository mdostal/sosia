// A made-up career as GigRadar hands it over (PANT-5088): rows written by src/import-gigradar.ts, so nothing tells which
// paper gave which detail. Each fact has two or three open sources in ordinary sentences, about half have the owner's
// yes, and many recordings name an employer, a role and three other facts each, without a date. Some of those recordings
// look private, so Sosia holds them by itself. A few facts got a detail from such a recording alone: `onlyHeld`.
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { addCareerEvidence, linkCareerNodes, upsertCareerNode, type CareerNodeKind, type FluencyTier } from "../graph/index.ts";
import { importGigradar } from "../import-gigradar.ts";

export const CAREER_OWNER = "Marlo Quill";
const day = (n: number): string => new Date(Date.UTC(2025, 0, 1) + n * 86_400_000).toISOString();
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WORDS = ["amber", "birch", "cobalt", "dune", "ember", "fern", "garnet", "harbour", "iris", "juniper", "kelp", "larch", "maple", "nectar", "ochre", "pebble", "quartz", "reed", "slate", "thistle"];
/** The same as ordinary words, in what a summary says. */
const plain = (n: number): string => word(n).toLowerCase();
const word = (n: number): string => { const a = WORDS[n % 20]!, b = WORDS[Math.floor(n / 20) % 20]!; return `${a[0]!.toUpperCase()}${a.slice(1)} ${b}`; };
/** The ways people write when something was. */
const SPANS: Array<(from: string, to: string) => string> = [
  (a, b) => `from ${a} to ${b}`, (a, b) => `${a}-${b}`, (a, b) => `between ${a} and ${b}`, (a, b) => `${a} – ${b}`, (a, b) => `started ${a} and left in ${b}`,
];

export interface CareerFact { kind: CareerNodeKind; name: string; yes: boolean; /** Details that only a held recording gives. */ onlyHeld?: string[]; /** Last written together with a held recording, or with one that has the same sentence and waits with it: nothing tells what was there before. */ withHeld?: boolean }
export interface CareerTwin { facts: CareerFact[]; held: number }

/** `talks` recordings, of which `held` look private. `again`: GigRadar wrote every fact once more after all of them, as its pass over the whole career does. */
export function makeCareerTwin(home: string, talks: number, held: number, { again = false }: { again?: boolean } = {}): CareerTwin {
  fs.mkdirSync(path.dirname(home), { recursive: true });
  const source = `${home}-gigradar.db`, db = new DatabaseSync(source), facts: CareerFact[] = [], ids = new Map<string, number>();
  db.exec("PRAGMA synchronous = OFF; PRAGMA journal_mode = MEMORY");
  db.exec("CREATE TABLE episodes (id INTEGER PRIMARY KEY, source TEXT NOT NULL, external_id TEXT NOT NULL, title TEXT NOT NULL, occurred_at TEXT NOT NULL, body TEXT NOT NULL, metadata TEXT NOT NULL, UNIQUE (source, external_id))");
  let n = 0;
  interface Made { from?: string; to?: string; summary?: string; level?: FluencyTier; says: string[]; onlyHeld?: string[] }
  const fact = (kind: CareerNodeKind, name: string, { from, to, summary, level, says, onlyHeld }: Made): number => {
    const yes = (n += 1) % 2 === 0, made = upsertCareerNode({ kind, name, ...(summary ? { summary } : {}), ...(from ? { validFrom: from } : {}), ...(to ? { validTo: to } : {}), ...(level ? { fluencyTier: level } : {}), ...(yes ? { confirmationState: "owner_confirmed" as const } : {}) }, { db, now: day(n % 20) });
    says.forEach((passage, i) => addCareerEvidence({ nodeId: made.id }, { sourceKind: i === 0 ? "linkedin" : "document", source: ["profile", "resume.pdf", "letters.docx"][i]!, passage }, { db, now: day((n % 20) + i) }));
    facts.push({ kind, name, yes, ...(onlyHeld ? { onlyHeld } : {}) });
    ids.set(name, made.id);
    return made.id;
  };
  const tie = (fromId: number, toId: number, relation: Parameters<typeof linkCareerNodes>[0]["relation"]): void => {
    const edge = linkCareerNodes({ fromId, toId, relation }, { db, now: day(1) });
    addCareerEvidence({ edgeId: edge.id }, { sourceKind: "linkedin", source: "profile", passage: "On the profile page" }, { db, now: day(1) });
  };
  const of = (kind: CareerNodeKind): CareerFact[] => facts.filter((one) => one.kind === kind);
  db.exec("BEGIN");
  const employers = Array.from({ length: 12 }, (_, i) => {
    const name = `${word(i + 40)} Works`, a = 2000 + i * 2, b = a + 2;
    return { a, b, name, id: fact("employer", name, { from: `${a}-03`, to: `${b}-06`, summary: `Makes ${plain(i)} parts for boats and bridges`, says: [`${name}, ${SPANS[i % 5]!(`March ${a}`, `June ${b}`)}`, `Worked there with a small crew; ${name} makes ${plain(i)} parts for boats and bridges`] }) };
  });
  const roles = Array.from({ length: 16 }, (_, i) => {
    const at = employers[i % 12]!, name = `${word(i + 80)} planner`, a = i < 12 ? at.a : at.a + 1;
    const id = fact("role", name, { from: `${a}-03`, to: `${at.b}-06`, summary: `Planned the ${plain(i + 7)} line and its night shifts`, says: [`Was ${name} at ${at.name} ${SPANS[(i + 2) % 5]!(`March ${a}`, `June ${at.b}`)}, as the page says`, `As ${name} planned the ${plain(i + 7)} line and its night shifts`] });
    tie(id, at.id, "role_at");
    return id;
  });
  // A few projects got their summary or their years from a talk that is held, and of some no source repeats the summary.
  const projects = Array.from({ length: 130 }, (_, i) => {
    const name = `${word(i + 120)} ledger`, role = i % 16, at = employers[role % 12]!, a = at.a + (i % 2), secretWords = held > 0 && i % 21 === 0, secretYears = held > 0 && i % 40 === 20, years = i % 5 !== 0 || secretYears;
    const summary = `Counted ${plain(i + 31)} crates for ${3 + (i % 9)} yards`;
    const id = fact("project", name, { ...(years ? { from: `${a}-04`, to: `${a + 1}-05` } : {}), summary, says: [`${name} was mine${years && !secretYears ? `, ${SPANS[i % 5]!(`April ${a}`, `May ${a + 1}`)}` : ""}`, secretWords || i % 3 === 1 ? `${name} is on the list` : `For ${name} we counted ${plain(i + 31)} crates for ${3 + (i % 9)} yards every week`], ...(secretWords ? { onlyHeld: ["summary"] } : secretYears ? { onlyHeld: ["years"] } : {}) });
    tie(id, roles[role]!, "part_of");
    return id;
  });
  const skills = Array.from({ length: 56 }, (_, i) => fact("skill", `${word(i + 260)} joinery`, { summary: `Joins ${plain(i + 11)} boards without nails`, level: (["exposure", "working", "proficient", "architect"] as const)[i % 4]!, says: [`${word(i + 260)} joinery${i % 3 ? `, ${["basic", "intermediate", "advanced", "expert"][i % 4]}` : ""}`, `Uses ${word(i + 260)} joinery${i % 2 ? ` and joins ${plain(i + 11)} boards without nails` : " at work"}`] }));
  projects.forEach((id, i) => { for (let k = 0; k < 3; k += 1) tie(id, skills[(i * 3 + k) % 56]!, "uses_skill"); });
  for (const [kind, count, tail] of [["outcome", 45, "saved a day"], ["domain", 20, "trade"], ["education", 6, "school"], ["concept", 30, "method"], ["milestone", 34, "prize"]] as const)
    for (let i = 0; i < count; i += 1) { const name = `${word(i + 300)} ${tail}`; fact(kind, name, { ...(kind === "education" ? { from: `${1990 + i}`, to: `${1992 + i}` } : {}), says: [`${name}${kind === "education" ? `, ${1990 + i} to ${1992 + i}` : ""}`, `They spoke of ${name} at length`] }); }

  const names = { employer: of("employer"), role: of("role"), other: facts.filter((one) => one.kind !== "employer" && one.kind !== "role") }, secrets = facts.filter((one) => one.onlyHeld);
  const add = db.prepare("INSERT INTO episodes VALUES (?, 'circleback', ?, ?, ?, ?, '{}')");
  const inHeld = new Set<CareerFact>();
  for (let i = 0; i < talks; i += 1) {
    const isHeld = i < held, when = day(60 + i), secret = isHeld ? secrets[i] : undefined;
    const named = [names.employer[i % 12]!, names.role[i % 16]!, ...[0, 1, 2].map((k) => names.other[(i * 3 + k * 97) % names.other.length]!)].filter((one) => one !== secret);
    const lines = [...named.map((one) => `We spoke about ${one.name} for a while`), ...(secret ? [secret.onlyHeld![0] === "summary" ? `For ${secret.name} we ${(db.prepare("SELECT lower(substr(summary, 1, 1)) || substr(summary, 2) AS s FROM career_nodes WHERE id = ?").get(ids.get(secret.name)!) as { s: string }).s}` : `${secret.name} ran ${(({ a, b }) => `from ${a} to ${b}`)(db.prepare("SELECT valid_from AS a, valid_to AS b FROM career_nodes WHERE id = ?").get(ids.get(secret.name)!) as { a: string; b: string })}`] : [])];
    add.run(i + 1, `talk-${i}`, isHeld ? `Call with my therapist ${i}` : `Weekly talk ${i}`, when, `# Call\n\n## Transcript\n\n${lines.map((text, k) => `- [0:${String(k + 10)}] **${CAREER_OWNER}:** ${text}.`).join("\n")}\n`);
    const about = [...named, ...(secret ? [secret] : [])];
    about.forEach((one, k) => {
      addCareerEvidence({ nodeId: ids.get(one.name)! }, { sourceKind: "document", source: `episode:circleback:talk-${i}`, passage: `${lines[k]}.` }, { db, now: when });
      // Reading a talk can write the fact again with nothing new in it, and does so when it gives something.
      if (k % 2 === 0 || one === secret) { db.prepare("UPDATE career_nodes SET updated_at = ? WHERE id = ?").run(when, ids.get(one.name)!); one.withHeld = isHeld || inHeld.has(one); }
      if (isHeld) inHeld.add(one);
    });
  }
  if (again) { db.prepare("UPDATE career_nodes SET updated_at = ?").run(day(1900)); for (const one of facts) one.withHeld = false; }
  db.exec("COMMIT");
  db.close();
  fs.mkdirSync(home, { recursive: true });
  importGigradar({ source, home, ownerNames: [CAREER_OWNER], now: day(2000) });
  fs.rmSync(source);
  return { facts, held };
}

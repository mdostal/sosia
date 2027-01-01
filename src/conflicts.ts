// What is a conflict (rt-64a, D30): only what changes what is seen becomes a question to the owner.
// The rule for dates and titles, once, for the automatic passes and for the job card's questions.
// Pure functions: no database, and the order of what goes in never changes the answer.
// See "What is a conflict" in docs/ARCHITECTURE.md.
import { careerNodeKey } from "./graph/index.ts";
import { checkedDate } from "./graph/life.ts";

const known = (dates: readonly string[]): string[] => dates.map(checkedDate).filter((date) => date !== null);

/** Whether sources disagree on one end of one stay: two of them name different years. What is no date is ignored. */
export function datesDisagree(dates: readonly string[]): boolean {
  return new Set(known(dates).map((date) => date.slice(0, 4))).size > 1;
}

/** The finest date all of them allow; null when the years differ or there is no date. */
export function sharedDate(dates: readonly string[]): string | null {
  const valid = known(dates);
  let shared: string | null = null;
  for (const length of ["2019".length, "2019-03".length, "2019-03-12".length]) {
    const said = new Set(valid.filter((date) => date.length >= length).map((date) => date.slice(0, length)));
    if (said.size !== 1) break;
    shared = [...said][0]!;
  }
  return shared;
}

/** One source naming the owner's title for a stay. `source` tells sources apart by content, not by file. */
export interface TitleClaim { title: string; source: string; from?: string; to?: string }

/** Short forms with one meaning. "PM" has two, so it is not here. */
const SHORT = new Map(Object.entries({
  sr: "senior", jr: "junior", mgr: "manager", vp: "vice president", sre: "site reliability engineer", dba: "database administrator",
  qa: "quality assurance", ux: "user experience",
  ceo: "chief executive officer", cfo: "chief financial officer", cto: "chief technology officer",
}));
/** Short for a person, or for the field when somebody runs it: "Software eng.", "Eng. manager", "Head of dev". */
const PERSON_OR_FIELD = new Map([["dev", ["developer", "development"]], ["eng", ["engineer", "engineering"]]] as const);
const RUNS_A_FIELD = new Set(["manager", "director", "lead", "head", "team"]);
/** Words that only hold a title together. Single letters are not among them: "R&D", "A/B". */
const SMALL = new Set(["an", "and", "the", "of", "for", "to", "in", "at", "on", "by", "with"]);
/** Ranks that make it another job: an assistant manager is no manager. */
const OTHER_JOB = new Set(["intern", "trainee", "apprentice", "student", "assistant", "assistant-", "deputy", "vice"]);

/** "Engineers" is "engineer". Short words and "business" keep their s. */
function singular(word: string): string {
  if (!/^\p{L}{4,}$/u.test(word) || /(?:ss|us|is|ops)$/.test(word)) return word;
  if (/(?:ch|sh|ss|x)es$/.test(word)) return word.slice(0, -2);
  return word.endsWith("ies") ? `${word.slice(0, -3)}y` : word.replace(/s$/, "");
}

interface Title {
  /** Every word that counts, ranks and levels too. */
  words: string[];
  /** Whether it is held together by "of" and the like, so that it ends in a field ("Head of securities"), not in a person. */
  joined: boolean;
}

function readTitle(title: string): Title {
  const read: Title = { words: [], joined: false };
  if (!/[\p{L}\p{N}]/u.test(title)) return read;
  const opened = title
    .replace(/['\u2019]s(?![\p{L}\p{N}])/giu, "")
    // A co-pilot is no pilot.
    .replace(/(?<![\p{L}\p{N}])co-(?=\p{L})/giu, "co")
    // "C.T.O." is CTO, and "Sr.Developer" two words: inside a word a dot is otherwise kept, for node.js.
    .replace(/(?<![\p{L}\p{N}.])(?:\p{L}\.){2,}(?![\p{L}\p{N}])/gu, (letters) => letters.replaceAll(".", ""))
    .replace(/(?<![\p{L}\p{N}])(sr|jr|mgr|dev|eng)\./giu, "$1 ")
    // "Lead, engineering" is the lead of engineering.
    .replace(/[,;:()|\u2013\u2014]|\s-\s/g, " of ");
  const all = careerNodeKey("role", opened).split(" ").flatMap((word) => (SHORT.get(word) ?? word).split(" "));
  read.joined = all.some((word) => SMALL.has(word));
  all.forEach((said, i) => {
    if (SMALL.has(said)) return;
    const next = all[i + 1];
    const stands = next === undefined || SMALL.has(next);
    let word = said;
    const short = PERSON_OR_FIELD.get(said as "dev" | "eng");
    // "Dev Ops" is DevOps, not a developer.
    if (short && next !== "ops") word = short[(next && RUNS_A_FIELD.has(next)) || all[i - 1] === "of" ? 1 : 0];
    // The assistant of a director and an assistant director are two jobs with the same words.
    if (word === "assistant" && !stands) word = "assistant-";
    read.words.push(word);
  });
  return read;
}

const MAKES_SOFTWARE = new Set(["developer", "engineer", "programmer"]);
/** After these, and only these, a developer, an engineer and a programmer are the same. */
const SOFTWARE = new Set(["software", "web", "mobile", "fullstack", "full stack", "frontend", "front end", "backend", "back end"]);

/** A few true synonyms: "Web engineer" is a web developer, and a programmer alone makes software. Any other engineer stays one. */
function plainWords(words: string[]): string[] {
  if (words.length === 1 && words[0] === "programmer") return ["software", "developer"];
  return words.map((word, i) => {
    if (!SOFTWARE.has(words[i - 1] ?? "") && !SOFTWARE.has(words.slice(Math.max(0, i - 2), i).join(" "))) return word;
    const interns = words[i + 1] === "intern" && (word === "engineering" || word === "development");
    return MAKES_SOFTWARE.has(word) || interns ? "developer" : word;
  });
}

const within = (a: Iterable<string>, b: Iterable<string>): boolean => {
  const all = new Set(b);
  return [...a].every((word) => all.has(word));
};
const sameWords = (a: Iterable<string>, b: Iterable<string>): boolean => within(a, b) && within(b, a);
/** The same words, also "front-end" and "frontend". */
const same = (a: string[], b: string[]): boolean => sameWords(a, b) || a.join("") === b.join("");
/** Whether one is the other with less said. */
const oneInOther = (a: string[], b: string[]): boolean => a.length > 0 && b.length > 0 && (within(a, b) || within(b, a) || same(a, b));

const otherJob = (words: string[]): string[] => words.map(singular).filter((word) => OTHER_JOB.has(word));

/** Whether two titles of the same years are two wordings of one job (D84): only one of them says more, and what it says makes no other job. */
function oneJob(a: string[], b: string[]): boolean {
  return sameWords(otherJob(a), otherJob(b)) && (oneInOther(a, b) || oneInOther(plainWords(a), plainWords(b)));
}

/** The words of both, with a plural at the very end folded: in front it can be another word ("Securities analyst"). */
function wordsOf(a: Title, b: Title): [string[], string[]] {
  const [x, y] = [a.words.at(-1), b.words.at(-1)];
  if (a.joined || b.joined || !x || !y || singular(x) !== singular(y)) return [a.words, b.words];
  return [[...a.words.slice(0, -1), singular(x)], [...b.words.slice(0, -1), singular(y)]];
}

const year = (date: string | undefined): string | null => (date === undefined ? null : checkedDate(date)?.slice(0, 4) ?? null);
const differ = (a: string | null, b: string | null): boolean => a !== null && b !== null && a !== b;

/**
 * What two titles for one stay at one employer are: two wordings of one job, a promotion, or
 * something only the owner can say. The first rule that fits decides.
 */
export function titleRelation(a: TitleClaim, b: TitleClaim): "one_name" | "promotion" | "one_or_two" {
  const [one, other] = wordsOf(readTitle(a.title), readTitle(b.title));
  const from = [year(a.from), year(b.from)] as const, to = [year(a.to), year(b.to)] as const;
  // One ends before the other starts. Dates the wrong way round do not say which years are meant.
  const reversed = [0, 1].some((i) => from[i] && to[i] && to[i]! < from[i]!);
  const apart = !reversed && ((!!to[0] && !!from[1] && to[0] < from[1]) || (!!to[1] && !!from[0] && to[1] < from[0]));

  // A source that gives no title contradicts nobody.
  if (!one.length || !other.length || same(one, other)) return apart ? "one_or_two" : "one_name";
  if (a.source === b.source) return "promotion";
  if (differ(from[0], from[1]) || differ(to[0], to[1])) return "promotion";
  return !apart && oneJob(one, other) ? "one_name" : "one_or_two";
}

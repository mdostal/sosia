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

const SHORT = new Map([["sr", "senior"], ["jr", "junior"], ["mgr", "manager"]]);
/** Short forms with two readings: "Software eng." is an engineer, an "Eng. manager" is not. */
const EITHER = new Map([["dev", ["developer", "development"]], ["eng", ["engineer", "engineering"]]]);
/** Words that only hold a title together, and what is left of "children's" or "d'art". */
const SMALL = new Set("a an and the of for in at on by with s d l de du des la le les et und der die das von y e da do di del van".split(" "));
/** Words that say a rank, a number or a kind of contract, not what the work is. Sharing one says nothing. */
const NOT_THE_WORK = new Set(
  ("senior junior lead principal staff head chief manager director assistant associate deputy vice officer executive " +
    "intern trainee apprentice freelance interim acting temporary part full time to level grade i ii iii iv v").split(" "),
);
const namesWork = (word: string): boolean => !NOT_THE_WORK.has(word) && !/^\p{N}+$/u.test(word);

function wordsOf(title: string): string[] {
  if (!/[\p{L}\p{N}]/u.test(title)) return [];
  // "Sr.Developer": a dot inside a word is kept for names like node.js, so it is opened here.
  const spaced = title.replace(/(?<![\p{L}\p{N}])(sr|jr|mgr|dev|eng)\./giu, "$1 ");
  const words = careerNodeKey("role", spaced).split(" ").map((word) => SHORT.get(word) ?? word);
  const bearing = words.filter((word) => !SMALL.has(word));
  return bearing.length ? bearing : words;
}

const alike = (a: string, b: string): boolean => a === b || !!EITHER.get(a)?.includes(b) || !!EITHER.get(b)?.includes(a);
/** Whether every word of `a` stands in `b`. */
const within = (a: string[], b: string[]): boolean => a.every((word) => b.some((other) => alike(word, other)));
const yearsDiffer = (a: string | undefined, b: string | undefined): boolean => datesDisagree([a ?? "", b ?? ""]);

/**
 * What two titles for one stay at one employer are: two wordings of one job, a promotion, or
 * something only the owner can say. The first rule that fits decides.
 */
export function titleRelation(a: TitleClaim, b: TitleClaim): "one_name" | "promotion" | "one_or_two" {
  const one = wordsOf(a.title), other = wordsOf(b.title);
  // A source that gives no title contradicts nobody.
  if (!one.length || !other.length) return "one_name";
  const oneInOther = within(one, other), otherInOne = within(other, one);
  if ((oneInOther && otherInOne) || one.join("") === other.join("")) return "one_name";
  if (a.source === b.source) return "promotion";
  if (yearsDiffer(a.from, b.from) || yearsDiffer(a.to, b.to)) return "promotion";
  // One is the other with less said ("Manager", "Workshop manager"), or both name the same work.
  if (oneInOther || otherInOne || one.some((word) => namesWork(word) && within([word], other))) return "one_name";
  return "one_or_two";
}

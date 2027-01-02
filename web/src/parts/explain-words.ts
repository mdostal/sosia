// What is said about one piece: its name, when and from what, how sure, and what a press does
// (rt-49, .pHive/design/career-marks/brief.md, part 2). One function, explainWords, writes the words
// for the box, for the button's name and for the head of the opened page. No screen writes them itself.
// Pure: no DOM here.
import { expiryWords } from "./dates.ts";
import { SURE, waitCount, waitsWords, type SureState } from "./states.ts";

export type PieceKind = "job" | "role" | "project" | "client" | "result" | "technology" | "skill" | "certificate" | "school" | "talk";

/** The sources disagree: values with the number of sources for each, or how many say yes and no. The sentence is made here. */
export type Differ =
  | { what: "from" | "to" | "at" | "name"; values: Array<{ /** For "to" it may be "going". */ value: string; sources: number }> }
  | { what: "use"; yes: number; no: number };

export interface Piece {
  kind: PieceKind;
  name: string;
  /** A dispute needs none: it follows from `differ`. A talk has none. */
  state?: SureState | null;
  /** How many different ones. 0 is only the owner's own word. */
  sources?: number;
  /** Held sources beside the ones that are shown. */
  held?: number;
  /** In how many talks it came up as well. */
  talks?: number;
  differ?: Differ;
  /** "2017" or "2017-02". */
  from?: string | null;
  /** "2017", "2017-02", "going" (a source says so), or null: not on file. */
  to?: string | null;
  /** That side is on file but not shown: where it is missing, nothing is said of it. */
  fromUnsaid?: boolean;
  toUnsaid?: boolean;
  /** certificate, school, talk: "2017" or "2017-02". */
  at?: string | null;
  /** certificate: when it ran out. */
  past?: string | null;
  /** A source says it is still going, and an employer it names has ended by its own years. */
  endDisputed?: boolean;
  /** role (without it and without `freelance`: the employer is not on file), certificate, school. */
  who?: string | null;
  /** role: said in the place of an employer that cannot be named (missing.ts). Empty: nothing is said. */
  whoMissing?: string;
  /** project, client, result, technology. */
  job?: string | null;
  /** technology: then the dates are the project's. result. */
  project?: string | null;
  /** Only where a source says the work was freelance. */
  freelance?: boolean;
  /** Nothing is said of sources where there is none: the opened page says that itself (head-words.ts). */
  quiet?: boolean;
  forWhom?: string | null;
  /** talk: moment nth of `of`; tied to work or not. */
  nth?: number;
  of?: number;
  tied?: boolean;
  /** job: what it holds. */
  roles?: number;
  projects?: number;
  clients?: number;
  lines?: Part[];
  /** What a press opens, where it is not the piece itself. */
  opens?: string;
  /** skill: every use of it. */
  uses?: Part[];
}
/** A piece inside another one, where its kind and name may be plain already. */
export type Part = Partial<Piece>;

/** "chart": the box, where one source waits for the owner's yes. "page": lists, tables, opened pages. */
export type Place = "chart" | "page";
export interface WordsOptions {
  on?: Place;
  /** false where nobody can answer yet, or the twin is a copy: "not yet, you have not said yes". */
  canAnswer?: boolean;
}

interface SurePart {
  text: string;
  /** The part that says the state; its shape stands before it. */
  state?: SureState | null;
  heard?: string;
}
export interface Explained {
  name: string;
  when: string;
  /** The second line in whole parts, the years first. */
  whenParts: string[];
  sure: string;
  parts: SurePart[];
  press: string;
  /** The button's name, and its description: what the name does not say. */
  spoken: { name: string; more: string };
}

// ---- the state of a piece

/** Held, and the owner's own yes or no, come before any dispute that is left on a piece. */
const settled = (p: Part) => p.state === "held" || p.state === "yes" || p.state === "youno";

export function stateOf(p: Part): SureState | null {
  if (p.kind === "talk") return p.state === "held" ? "held" : null; // a moment in a talk claims nothing
  if (p.differ && !settled(p)) return p.differ.what === "use" ? "disagree" : "conflict";
  return p.state ?? null;
}

/** How it is drawn. One source so far has "?" on a chart, where no mark means the owner's yes. */
export function drawn(p: Part, on: Place = "chart"): SureState | null {
  const state = stateOf(p);
  return state === "one" && on === "chart" ? "waiting" : state;
}

/** Does it stand on a chart, in a list, in a sentence? What is held or denied by the owner does not: at most it is counted. */
export const shown = (p: Part): boolean => !["held", "youno"].includes(stateOf(p) ?? "");

/** A settled dispute is left out. A date that only the dispute knows is put in its place, so nothing says "not on file" while two sources give it. */
function filled<P extends Part>(p: P): P {
  if (!p.differ) return p;
  if (settled(p)) return { ...p, differ: undefined };
  if (p.differ.what === "use" || p.differ.what === "name" || p[p.differ.what]) return p;
  return { ...p, [p.differ.what]: p.differ.values[0]?.value };
}

const doubted = (p: Part) => p.differ?.what === "use";
const valuesOf = (p: Part, what: "from" | "to" | "at"): Array<string | null | undefined> => (p.differ?.what === what ? p.differ.values.map((v) => v.value) : [p[what]]);

/** Every end the sources give. "going" is one of them: still going is an answer, not a missing date. */
export const ends = (p: Part) => valuesOf(p, "to");

// ---- small words

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const isYear = (date: string) => date.length === 4;
const yearOf = (date: string) => date.slice(0, 4);
const say = (date: string) => (isYear(date) ? date : `${MONTHS[Number(date.slice(5, 7)) - 1]} ${yearOf(date)}`);
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const list = (all: string[], and = "and") => (all.length < 2 ? all.join("") : `${all.slice(0, -1).join(", ")} ${and} ${all.at(-1)}`);
const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const unique = <T>(all: T[]) => [...new Set(all)];
const some = <T>(all: Array<T | null | undefined | false | "" | 0>) => all.filter(Boolean) as T[];

/** A date as a number of years: where it begins, and where it ends. */
export const dateStart = (date: string) => Number(yearOf(date)) + (isYear(date) ? 0 : (Number(date.slice(5, 7)) - 1) / 12);
export const dateEnd = (date: string) => Number(yearOf(date)) + (isYear(date) ? 1 : Number(date.slice(5, 7)) / 12);

// ---- when

/** One date, or both sides of it: "2010 or 2011". */
const sides = (p: Part, what: "from" | "to" | "at", years: boolean) =>
  list(unique(some<string>(valuesOf(p, what)).filter((v) => v !== "going").map((v) => (years ? yearOf(v) : say(v)))), "or");

/** Dates as they are on file, never filled in. `years`: only the years, for what takes them from a job. */
export function dates(p: Part, years = false): string[] {
  const from = sides(p, "from", years);
  if (p.differ?.what === "to" && ends(p).includes("going")) return [`${from} to ${sides(p, "to", years)}, or still going`];
  // A side that nothing gives is named as missing, never left as a gap in a sentence.
  const noStart = p.fromUnsaid ? [] : ["start not on file"];
  if (!from) return p.to === "going" ? ["still going", ...noStart] : p.to ? [`until ${sides(p, "to", years)}`, ...noStart] : p.fromUnsaid || p.toUnsaid ? [] : [NO_YEARS];
  if (p.endDisputed && p.to === "going") return [`from ${from}`, "sources differ on whether it is still going"];
  if (p.to === "going") return [`since ${from}`];
  if (!p.to) return [`from ${from}`, ...(p.toUnsaid ? [] : ["end not on file"])];
  const to = sides(p, "to", years);
  // No range runs backwards: where what is on file would, each side is said by itself.
  if (!p.differ && dateStart(p.from!) >= dateEnd(p.to)) return [`start ${from}`, `end ${to}`];
  if (from === to) return [!years && isYear(p.from ?? "") ? `some time in ${from}` : from];
  return [`${from} to ${to}`];
}

interface Span extends Part {
  until: number;
  sure: boolean;
  known: boolean;
}
/** The uses of a skill, joined where they meet. Never over a gap: two times are two times. */
function spans(uses: Part[]): Span[] {
  const out: Span[] = [];
  const dated = uses.filter((u) => u.from).sort((a, b) => dateStart(a.from!) - dateStart(b.from!));
  for (const u of dated) {
    const last = out.at(-1);
    const begins = dateStart(u.from!);
    const until = u.to === "going" ? Infinity : u.to ? dateEnd(u.to) : begins;
    if (last?.sure && last.known && !u.differ && u.to && begins <= last.until + 0.001) {
      if (until > last.until) Object.assign(last, { until, to: u.to });
      continue;
    }
    out.push({ from: u.from, to: u.to, ...(u.toUnsaid ? { toUnsaid: true } : {}), differ: u.differ, until, sure: !u.differ, known: Boolean(u.to) });
  }
  return out;
}

/** A use with no job that is not freelance work: where it was is not on file. */
const NOWHERE = "?";
const jobsOf = (uses: Part[]) => unique(uses.map((u) => u.job || (u.freelance ? "" : NOWHERE)));

/** Where, with the jobs that a source denies as "perhaps". */
function whereWords(uses: Part[]): string {
  const sure = jobsOf(uses.filter((u) => !doubted(u)));
  const maybe = jobsOf(uses.filter(doubted)).filter((job) => !sure.includes(job));
  const name = (job: string) => (job === NOWHERE ? "work whose employer is not on file" : job || "your freelance work");
  const at = (sure[0] ?? maybe[0]) ? "at" : "in";
  const names = [...sure.map(name), ...maybe.map((job) => (sure.length ? `perhaps ${name(job)}` : name(job)))];
  return `${sure.length ? "" : "perhaps "}${at} ${list(names)}`;
}

/** Three times or more: how many jobs, the first year, the last. What a source denies gives no year unless there is nothing else. */
function longWords(uses: Part[]): string[] {
  const sure = uses.filter((u) => !doubted(u));
  const sureJobs = jobsOf(sure);
  const more = jobsOf(uses.filter(doubted)).filter((job) => !sureJobs.includes(job)).length;
  const dated = (sure.some((u) => u.from) ? sure : uses).filter((u) => u.from);
  const years = (all: string[]) => list(unique(all.map(yearOf)).sort(), "or");

  // Both sides of a dispute, but only those that can still be the first, or the last.
  const starts = dated.map((u) => some<string>(valuesOf(u, "from")));
  const latestFirst = Math.min(...starts.map((s) => Math.max(...s.map(dateStart))));
  const first = years(starts.flat().filter((v) => dateStart(v) <= latestFirst));
  const words = [...some<string>([sureJobs.length && `in ${count(sureJobs.length, "job")}`, more && `perhaps in ${sureJobs.length ? `${more} more` : count(more, "job")}`]), `first in ${first}`];
  if (dated.some((u) => ends(u).every((v) => v === "going"))) return [...words.slice(0, -1), `${words.at(-1)} and still in use`];

  const known = dated.map((u) => some<string>(ends(u)).filter((v) => v !== "going")).filter((e) => e.length);
  const earliestLast = Math.max(...known.map((e) => Math.min(...e.map(dateEnd))));
  const last = known.length ? `${dated.some((u) => !u.to) ? "last known" : "last"} in ${years(known.flat().filter((v) => dateEnd(v) >= earliestLast))}` : dated.some((u) => u.toUnsaid) ? "" : "end not on file";
  return some<string>([...words, last, dated.some((u) => ends(u).includes("going")) && "or still in use"]);
}

const NO_YEARS = "years not on file";

function skillWhen(p: Part): string[] {
  const all = p.uses ?? [];
  if (!all.length) return ["not tied to any work"];
  const uses = all.filter(shown);
  if (!uses.length) return [all.some((u) => stateOf(u) === "held") ? "where you used it is not shown" : "you said no to where it was used"];
  const times = spans(uses);
  if (!times.length) return [...(uses.some((u) => u.fromUnsaid || u.toUnsaid) ? [] : [NO_YEARS]), `used ${whereWords(uses)}`.replace("used perhaps", "perhaps used")];
  const gaps = uses.some((u) => !u.from && !u.fromUnsaid) ? ["some years not on file"] : [];
  if (times.length > 2) return [...longWords(uses), ...gaps];
  const said = times.map((t) => `${doubted(t) ? "perhaps " : ""}${dates(t, true).join(", ")}`);
  return [list(unique(said)), whereWords(uses), ...gaps];
}

function technologyWhen(p: Part): string[] {
  if (!p.job && !p.project && !p.freelance) return ["not tied to any work"];
  const maybe = doubted(p) ? "perhaps " : "";
  const at = p.job ? `at ${p.job}` : "in your freelance work";
  const where = p.project ? `on ${p.project}${p.job ? ` at ${p.job}` : ""}` : at;
  if (!p.from) return [...(p.fromUnsaid || p.toUnsaid ? [] : [NO_YEARS]), `${maybe}used ${where}`];
  if (maybe) return [`perhaps ${where}`, ...dates(p, !p.project)]; // a technology says its doubt at the work
  if (p.project) return [...dates(p), where];
  const time = ends(p).every((v) => v === "going") ? "job" : "time";
  return [...dates(p, true), `from your ${p.job ? `${time} at ${p.job}` : "freelance work"}`];
}

/**
 * The one wording of when an employer, a role or a project was. The top sentence, a row, a box, a page
 * and a list all take it from here.
 */
const timeParts = (p: Part): string[] => (p.from || p.to ? dates(p) : p.fromUnsaid || p.toUnsaid ? [] : [NO_YEARS]);
export const timeWords = (p: Part): string => timeParts(p).join(", ");
export const timeSaid = (p: Part): string => upper(timeWords(p));

function plainWhen(p: Piece): string[] {
  const time = timeParts(p);
  // Nothing is "at" itself.
  const at = p.job && p.job !== p.name ? `at ${p.job}` : "";
  const who = p.who && p.who !== p.name ? p.who : null;
  // A month says enough; a bare year does not.
  const on = () => `${some<string>(valuesOf(p, "at")).every(isYear) ? "some time in " : ""}${sides(p, "at", false)}`;
  switch (p.kind) {
    case "job":
      return some<string>([...time, list(some<string>([p.roles && count(p.roles, "role"), p.projects && count(p.projects, "project"), p.clients && count(p.clients, "client")]))]);
    case "role":
      return some<string>([...time, who ? `at ${who}` : p.who ? "" : p.freelance ? "freelance" : (p.whoMissing ?? "employer not on file")]);
    case "project":
      return [...time, some<string>(["a project", at, p.forWhom && `for ${p.forWhom}`]).join(" ")];
    case "client":
      return [...time, at ? `a client ${at}` : p.freelance ? "a client of your freelance work" : "a client"];
    case "result":
      return [p.project ? `from ${some<string>([p.project, at]).join(" ")}` : at || "not tied to any work"];
    case "technology":
      return technologyWhen(p);
    case "skill":
      return skillWhen(p);
    case "certificate":
      return some<string>([p.at ? `earned ${on()}` : "date not on file", p.at && p.past && expiryWords(p.past), p.who && `from ${p.who}`]);
    case "school":
      return some<string>([p.at ? on() : "date not on file", who && `at ${who}`]);
    case "talk":
      return [p.at ? say(p.at) : "date not on file", (p.of ?? 1) > 1 ? `moment ${p.nth} of ${p.of} in your recordings` : "in a recording"];
  }
}

/** The second line, in whole parts: the years first, then where. */
function whenParts(p: Piece): string[] {
  if (p.state === "held") return ["its name and dates are not shown"];
  const parts = plainWhen(p);
  if (!doubted(p) || p.kind === "technology") return parts;
  const doubt = / not on file$/.test(parts[0] ?? "") ? 1 : 0; // what is not on file is not in dispute
  return parts[doubt] ? parts.map((part, i) => (i === doubt ? `perhaps ${part}` : part)) : ["perhaps a job of yours", ...parts];
}

// ---- how sure

export interface Counted {
  /** Its shape stands before it. The owner's own no has none. */
  state?: SureState;
  text: string;
}
/** How many, by state: for a heading, a whole skill, a job. `yes`: say also how many have the owner's yes, and how many their no. */
export function counts(pieces: Part[], { on = "chart", canAnswer = true, yes = false }: WordsOptions & { yes?: boolean } = {}): Counted[] {
  const n = (...states: SureState[]) => pieces.filter((p) => states.includes(drawn(p, on)!)).length;
  const [auto, waits, one, held] = [n("auto"), n("waiting", "conflict", "disagree"), n("one"), n("held")];
  return some<Counted>([
    yes && n("yes") && { state: "yes", text: `you said yes to ${n("yes")}` },
    auto && { state: "auto", text: `${auto} taken in automatically` },
    waits && { state: "waiting", text: `${waits} ${waitCount(waits, canAnswer)}` },
    one && { state: "one", text: `${one} with one source so far` },
    held && { state: "held", text: `${held} held` },
    yes && n("youno") && { text: `you said no to ${n("youno")}` },
  ]);
}

/** The third line in parts. */
function sureParts(p: Part, on: Place, canAnswer: boolean): SurePart[] {
  const n = p.sources ?? 0;
  const state = drawn(p, on);
  if (state === "held") return [{ text: "held", state, heard: "held" }, { text: "kept out until you decide" }];

  const more: SurePart[] = some<SurePart>([p.talks && { text: `also came up in ${count(p.talks, "talk")}` }, p.held && { text: `${count(p.held, "held source")}, not shown` }]);
  if (p.kind === "talk") return [{ text: p.tied ? "you talked about it" : "you talked about it, not tied to any work" }, ...more];
  if (p.kind === "skill") {
    const uses = p.uses ?? [];
    return [...(uses.length === 1 ? sureParts({ ...uses[0], talks: 0 }, on, canAnswer) : counts(uses, { on, canAnswer, yes: true })), ...more];
  }
  if (p.kind === "job") {
    more.unshift(...counts(p.lines ?? [], { on, canAnswer, yes: true })); // after a dispute about the job itself
    if (!p.differ && state !== "conflict") return more;
  }

  const there = p.kind === "technology" && Boolean(p.job || p.project || p.freelance);
  const about = there ? `${count(n, "source")} ${n === 1 ? "says" : "say"} you used it there` : n > 1 ? `${n} sources agree` : "1 source";
  const says = (text: string, heard = text): SurePart => ({ text, state, heard });
  const none = p.quiet ? "" : "only your own word";
  const counted = n || !p.quiet ? about : "";
  const first = (text: string): SurePart[] => (text ? [{ text }] : []);
  switch (state) {
    case "yes":
      return [says("you said yes"), ...first(n ? about : none), ...more];
    case "auto":
      return [...first(counted), says("taken in automatically"), ...more];
    case "waiting":
      return [...first(n > 1 ? about : n ? "1 source so far" : none), says(waitsWords(canAnswer)), ...more];
    case "one":
      return [{ text: "one source so far" }, ...more];
    case "conflict": {
      const said = valuesSaid(p.differ);
      return [says("which one?"), ...(said ? [{ text: said }] : [{ text: "sources name different years" }]), ...more];
    }
    case "disagree": {
      const { yes, no } = p.differ as Extract<Differ, { what: "use" }>;
      return [says("sources disagree:", "sources disagree"), { text: `${yes} ${yes === 1 ? "says" : "say"} ${there ? "you used it there" : "it is so"}, ${no} ${no === 1 ? "says" : "say"} no` }, ...more];
    }
    case "youno":
      return [says("you said no"), ...first(n ? about : p.quiet ? "" : "no source"), ...more];
    default:
      return more; // "Says no" belongs to one source, not to a piece: that piece is in dispute
  }
}

/** "1 source says 2010, 1 says 2011". */
function valuesSaid(differ: Differ | undefined): string {
  if (!differ || differ.what === "use") return "";
  return differ.values
    .map(({ value, sources }, i) => {
      const what = value === "going" && differ.what === "to" ? "it is still going" : /^\d{4}(-\d\d)?$/.test(value) ? say(value) : `“${value}”`;
      return `${i ? sources : count(sources, "source")} ${sources === 1 ? "says" : "say"} ${what}`;
    })
    .join(", ");
}

/** After a question or a colon there is no dot. */
export const dotAfter = (part: SurePart) => !/[?:]$/.test(part.text);
const joined = (parts: SurePart[]) => upper(parts.map((part, i) => `${part.text}${i === parts.length - 1 ? "" : dotAfter(part) ? " · " : " "}`).join(""));

// ---- what a press does

function pressWords(p: Piece): string {
  const one = p.kind === "skill" && p.uses?.length === 1 ? p.uses[0]! : p;
  if (p.state === "held") return "why it is held";
  if (p.opens) return `open ${p.opens}`;
  if (one.differ) return "see what each one says";
  if (p.kind === "skill") return "where you used it";
  if (p.kind === "job") return "what you did there";
  if (p.kind === "talk") return "where you said it";
  return p.state === "yes" && !p.sources && !p.quiet ? "what you said" : "where it is written";
}

/**
 * The words of one piece.
 * open: its page is open, so a press closes it.
 * seen: the parts of text that stand in the button already. Its name begins with them, and says each thing once (WCAG 2.5.3).
 */
export function explainWords(given: Piece, { on = "page", canAnswer = true, open = false, seen = [] }: WordsOptions & { open?: boolean; seen?: string[] } = {}): Explained {
  const p = { ...filled(given) };
  if (p.uses) p.uses = p.uses.map((use) => filled({ kind: "technology" as const, ...use }));

  const name = p.state === "held" ? "A held piece" : p.differ?.what === "name" ? list(p.differ.values.map((v) => v.value), "or") : p.name;
  const when = whenParts(p);
  const parts = sureParts(p, on, canAnswer);
  const state = drawn(p, on);
  const word = state && SURE[state].shape ? SURE[state].word : "";
  const marked = on === "chart" && word !== "" && p.kind !== "skill" && p.kind !== "job";

  const has = (part: string) => seen.some((text) => text.toLowerCase().includes(part.replace(/^(earned some time in|some time in|earned|since|from|at|on) /, "").toLowerCase()));
  const said = [
    ...(seen.length ? seen : [name]),
    // Dates that are seen already are not said again; only the doubt about them is new.
    ...when.flatMap((part) => (has(part) ? [] : part.startsWith("perhaps ") && has(part.slice(8)) ? ["perhaps"] : [part])),
  ];
  if (seen.length && (p.kind === "certificate" || p.kind === "school")) said.push(p.kind);
  if (marked && !seen.some((text) => text.includes(word))) said.push(parts.find((part) => part.state)?.heard ?? word);
  const more = parts.filter((part) => {
    if (marked && part.state) return false;
    const its = part.state && SURE[part.state].shape ? SURE[part.state].word : null;
    return !seen.some((text) => text.toLowerCase().includes(part.text.toLowerCase()) || (its !== null && text.includes(its)));
  });

  return { name, when: upper(when.join(", ")), whenParts: when, sure: joined(parts), parts, press: `Press: ${open ? "close" : pressWords(p)}`, spoken: { name: said.join(", "), more: joined(more) } };
}

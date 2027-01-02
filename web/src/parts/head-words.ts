// What the head of an opened page says, and the line that stands in for an empty one (rt-82). Pure: no DOM here, so
// the generated careers test can ask the same code (web/src/__tests__/record-says.test.tsx). It says little: dates, how
// sure, where a thing was used, and the number that names it. What is listed below it is not said again. Whatever is
// said to be missing comes from missing.ts.
import type { PieceState, Question } from "../api.ts";
import type { CareerNodeKind, GroupKind, Opened, OpenedGroup, OpenedLine } from "./Page.tsx";
import { CARD_WORDS } from "./card-words.ts";
import { expiryWords, formatShortDate, spansSaid } from "./dates.ts";
import { dates, explainWords, type Differ, type Explained, type Part, type Piece, type PieceKind } from "./explain-words.ts";
import { either, missing, type Seen } from "./missing.ts";
import { anyPlace, countedWords, countedYears, isTechnology, projectYears, usedPlaces, usesOf } from "./places.ts";
import { takenInWhy, type SureState } from "./states.ts";

const MONTH_PREFIXES = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

function normalizeDateToken(raw: string, allowGoing = false): string | null {
  const t = raw.trim();
  if (!t) return null;
  if (/^(?:going|still\s+going|present|now|ongoing|current)$/i.test(t)) {
    return allowGoing ? "going" : null;
  }
  if (/^\d{4}$/.test(t)) return t;
  const iso = /^(\d{4})-(0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?$/.exec(t);
  if (iso) return `${iso[1]}-${iso[2]}`;
  const named = /^([A-Za-z]{3,9})\s+(\d{4})$/.exec(t);
  if (named) {
    const idx = MONTH_PREFIXES.indexOf(named[1]!.slice(0, 3).toLowerCase());
    if (idx >= 0) return `${named[2]}-${String(idx + 1).padStart(2, "0")}`;
  }
  return null;
}

type ParsedDateChoice =
  | { kind: "single"; token: string }
  | { kind: "range"; from: string | null; to: string | null };

const DATE_RANGE_CHOICE_RE =
  /^(\d{4}(?:-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?)?|[A-Za-z]{3,9}\s+\d{4}|\?)\s*(?:–|—|-|\bto\b)\s*(\d{4}(?:-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?)?|[A-Za-z]{3,9}\s+\d{4}|going|still\s+going|present|now|ongoing|current|\?)$/i;

function parseDateChoiceLabel(raw: string): ParsedDateChoice | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const single = normalizeDateToken(trimmed, true);
  if (single) return { kind: "single", token: single };

  const sinceMatch = /^since\s+(.+)$/i.exec(trimmed);
  if (sinceMatch) {
    const from = normalizeDateToken(sinceMatch[1]!, false);
    return from ? { kind: "range", from, to: "going" } : null;
  }
  const fromMatch = /^from\s+(.+)$/i.exec(trimmed);
  if (fromMatch) {
    const from = normalizeDateToken(fromMatch[1]!, false);
    return from ? { kind: "range", from, to: null } : null;
  }
  const untilMatch = /^(?:until|to)\s+(.+)$/i.exec(trimmed);
  if (untilMatch) {
    const to = normalizeDateToken(untilMatch[1]!, true);
    return to ? { kind: "range", from: null, to } : null;
  }

  const range = DATE_RANGE_CHOICE_RE.exec(trimmed);
  if (!range) return null;
  const leftRaw = range[1]!.trim();
  const rightRaw = range[2]!.trim();
  const from = leftRaw === "?" ? null : normalizeDateToken(leftRaw, false);
  const to = rightRaw === "?" ? null : normalizeDateToken(rightRaw, true);
  if ((leftRaw !== "?" && !from) || (rightRaw !== "?" && !to)) return null;
  if (!from && !to) return null;
  return { kind: "range", from, to };
}

function mapNodeKind(kind: CareerNodeKind): PieceKind {
  switch (kind) {
    case "employer":
      return "job";
    case "role":
      return "role";
    case "project":
      return "project";
    case "client":
      return "client";
    case "outcome":
      return "result";
    case "skill":
    case "concept":
    case "methodology":
      return "technology";
    case "certification":
      return "certificate";
    case "education":
    case "coursework":
      return "school";
    default:
      return "project";
  }
}

interface DifferContext {
  kind: PieceKind;
  from: string | null;
  to: string | null;
}

function questionToDiffer(q: Question | undefined, ctx: DifferContext): Differ | undefined {
  if (!q || q.choices.length === 0) return undefined;
  if (q.kind === "source_no") {
    const yesChoice = q.choices.find((c) => c.choice === "stays") ?? q.choices[0];
    const noChoice = q.choices.find((c) => c.choice === "goes") ?? q.choices[1];
    return {
      what: "use",
      yes: Math.max(1, yesChoice?.sources.length ?? 1),
      no: Math.max(1, noChoice?.sources.length ?? 1),
    };
  }
  if (q.kind === "employer_spelling" || q.kind === "version") {
    const real = q.choices.filter((c) => c.choice !== "other");
    if (real.length === 0) return undefined;
    return {
      what: "name",
      values: real.map((c) => ({ value: c.label, sources: Math.max(1, c.sources.length) })),
    };
  }
  if (q.kind === "dates") {
    const real = q.choices.filter((c) => c.choice !== "other");
    if (real.length < 2) return undefined;
    const parsed = real.map((c) => parseDateChoiceLabel(c.label));
    if (parsed.some((p) => p === null)) return undefined;
    const isAtKind = ctx.kind === "certificate" || ctx.kind === "school" || ctx.kind === "talk";

    if (parsed.every((p) => p!.kind === "single")) {
      const tokens = parsed.map((p) => (p as Extract<ParsedDateChoice, { kind: "single" }>).token);
      let what: "from" | "to" | "at";
      if (isAtKind) {
        if (tokens.includes("going")) return undefined;
        what = "at";
      } else if (tokens.includes("going")) {
        what = "to";
      } else {
        const normFrom = ctx.from ? normalizeDateToken(ctx.from, false) : null;
        const normTo = ctx.to ? normalizeDateToken(ctx.to, true) : null;
        const matchesFrom =
          normFrom !== null && tokens.some((t) => t === normFrom || t.slice(0, 4) === normFrom.slice(0, 4));
        const matchesTo =
          normTo !== null &&
          normTo !== "going" &&
          tokens.some((t) => t === normTo || t.slice(0, 4) === normTo.slice(0, 4));
        if (matchesTo && !matchesFrom) what = "to";
        else if (matchesFrom && !matchesTo) what = "from";
        else if (!normFrom && normTo) what = "to";
        else if (normFrom && !normTo) what = "from";
        else if (normFrom && normTo && normTo !== "going" && tokens.every((t) => t.slice(0, 4) > normFrom.slice(0, 4))) {
          what = "to";
        } else {
          what = "from";
        }
      }
      if (what !== "to" && tokens.includes("going")) return undefined;
      return {
        what,
        values: real.map((c, i) => ({ value: tokens[i]!, sources: Math.max(1, c.sources.length) })),
      };
    }

    if (parsed.every((p) => p!.kind === "range")) {
      const ranges = parsed as Array<Extract<ParsedDateChoice, { kind: "range" }>>;
      const froms = ranges.map((r) => r.from);
      const tos = ranges.map((r) => r.to);
      const allHaveFrom = froms.every((f): f is string => f !== null && f !== "going");
      const allHaveTo = tos.every((t): t is string => t !== null);
      const distinctFroms = new Set(froms.filter((f): f is string => f !== null));
      const distinctTos = new Set(tos.filter((t): t is string => t !== null));

      if (allHaveFrom && distinctFroms.size >= 2 && distinctTos.size <= 1) {
        return {
          what: isAtKind ? "at" : "from",
          values: real.map((c, i) => ({ value: froms[i]!, sources: Math.max(1, c.sources.length) })),
        };
      }
      if (!isAtKind && allHaveTo && distinctTos.size >= 2 && distinctFroms.size <= 1) {
        return {
          what: "to",
          values: real.map((c, i) => ({ value: tos[i]!, sources: Math.max(1, c.sources.length) })),
        };
      }
    }
    return undefined;
  }
  // which_stay, one_or_two, and any other conflict kind: do NOT overwrite page title via what:"name".
  return undefined;
}

export function conflictHeadDetail(q: Question): string {
  if (q.kind === "one_or_two") return "one job or two";
  if (q.kind === "which_stay") return "fits more than one stay";
  const backed = q.choices.filter((c) => c.choice !== "other" && c.sources.length > 0);
  if (backed.length > 0) {
    return backed
      .map((c, i) => {
        const n = c.sources.length;
        const prefix = i === 0 ? `${n} ${n === 1 ? "source" : "sources"}` : `${n}`;
        return `${prefix} ${n === 1 ? "says" : "say"} “${c.label}”`;
      })
      .join(", ");
  }
  return q.kind === "dates" ? "sources name different years" : "sources differ";
}

export function mapSureState(
  state: PieceState,
  takenIn: boolean,
  conflict: Question | undefined,
  sourceCount: number,
): SureState {
  // What only came from GigRadar has not had the owner's yes: it waits, or stands as taken in (as on the Timeline).
  // What is held shows nowhere here. A piece that does, and is still called held, is one whose words cannot be looked up: nothing is kept out, and it waits.
  if (state === "gigradar" || state === "held") return mapSureState(takenIn ? "taken_in" : "waits", takenIn, conflict, sourceCount);
  if (state === "denied") return "youno";
  if (conflict && state !== "yes") {
    return conflict.kind === "source_no" ? "disagree" : "conflict";
  }
  if (state === "taken_in" || (takenIn && state !== "yes")) return "auto";
  if (state === "yes") return "yes";
  if (state === "waits") return "waiting";
  return sourceCount === 1 ? "one" : "waiting";
}

export function flattenOpenedLines(groups: OpenedGroup[]): OpenedLine[] {
  const out: OpenedLine[] = [];
  for (const g of groups) {
    for (const line of g.lines) {
      out.push(line);
      if (line.under) out.push(...flattenOpenedLines(line.under));
    }
  }
  return out;
}

function openedLineToPart(line: OpenedLine, groupKind: GroupKind): Part {
  const kind: PieceKind =
    groupKind === "roles"
      ? "role"
      : groupKind === "projects"
        ? "project"
        : groupKind === "clients"
          ? "client"
          : groupKind === "certificates"
            ? "certificate"
            : groupKind === "results"
              ? "result"
              : groupKind === "employers"
                ? "job"
                : groupKind === "talks"
                  ? "talk"
                  : "technology";
  return {
    kind,
    name: line.name ?? CARD_WORDS.heldPieceTitle,
    from: line.from ? normalizeDateToken(line.from, false) : null,
    to: line.to ? normalizeDateToken(line.to, true) : null,
    sources: line.sources.length,
    state: mapSureState(line.state, line.takenIn, line.conflict, line.sources.length),
    differ: questionToDiffer(line.conflict, { kind, from: line.from, to: line.to }),
  };
}

function openedToPiece(opened: Opened): Piece {
  const { fact, groups, numbered } = opened;
  const kind = mapNodeKind(fact.kind);
  // A kind may stand twice: once for the role, once for what is tied only to its employer.
  const byKind = new Map<GroupKind, OpenedLine[]>();
  for (const g of groups) byKind.set(g.kind, [...(byKind.get(g.kind) ?? []), ...g.lines]);
  const firstEmployer = byKind.get("employers")?.[0]?.name ?? null;
  const firstClient = byKind.get("clients")?.[0]?.name ?? null;
  const firstProject = byKind.get("projects")?.[0]?.name ?? null;
  // How many sources name this thing itself: its row's number, never the number of papers on the page.
  const own = opened.head?.sources ?? numbered.length;
  const state = fact.differs || fact.endDisputed ? "conflict" : mapSureState(fact.state, fact.takenIn, fact.conflict, own);
  const normFrom = fact.from ? normalizeDateToken(fact.from, false) : null;
  const normTo = fact.to ? normalizeDateToken(fact.to, true) : null;
  const differ = questionToDiffer(fact.conflict, { kind, from: normFrom, to: normTo });
  const held = (opened.head ? opened.head.heldSources : opened.held) || undefined;
  const quiet = true;

  if (kind === "job") {
    // Every row the page lists, one under a project too: the head counts these and nothing else.
    const lineParts: Part[] = [];
    for (const g of groups) {
      for (const line of g.lines) {
        lineParts.push(openedLineToPart(line, g.kind));
        for (const sub of line.under ?? []) for (const subLine of sub.lines) lineParts.push(openedLineToPart(subLine, sub.kind));
      }
    }
    return {
      kind: "job",
      name: fact.name,
      from: normFrom,
      to: normTo,
      state,
      differ,
      sources: own,
      quiet,
      held,
      lines: lineParts,
    };
  }

  if (kind === "technology") {
    const lines = usesOf(usedPlaces(opened));
    if (lines.length > 1) {
      const uses: Part[] = lines.map((l) => ({
        kind: "technology",
        job: l.name,
        from: l.from ? normalizeDateToken(l.from, false) : null,
        to: l.to ? normalizeDateToken(l.to, true) : null,
        sources: l.sources.length,
        state: mapSureState(l.state, l.takenIn, l.conflict, l.sources.length),
        differ: questionToDiffer(l.conflict, { kind: "technology", from: l.from, to: l.to }),
      }));
      return {
        kind: "skill",
        name: fact.name,
        state,
        differ,
        sources: own,
      quiet,
        held,
        uses,
      };
    }
    return {
      kind: "technology",
      name: fact.name,
      from: normFrom,
      to: normTo,
      state,
      differ,
      sources: own,
      quiet,
      held,
    };
  }

  if (kind === "certificate") {
    return {
      kind: "certificate",
      name: fact.name,
      at: normFrom,
      past: normTo && normTo !== "going" ? normTo : null,
      // Its giver is what it says itself. A job it is tied to is another thing.
      who: opened.head?.certificate?.issuer ?? null,
      state,
      differ,
      sources: own,
      quiet,
      // Never how many: sureWords says that one is not shown.
    };
  }

  if (kind === "role") {
    return {
      kind: "role",
      name: fact.name,
      from: normFrom,
      to: normTo,
      endDisputed: fact.endDisputed,
      who: firstEmployer,
      state,
      differ,
      sources: own,
      quiet,
      held,
    };
  }

  if (kind === "project") {
    return {
      kind: "project",
      name: fact.name,
      from: normFrom,
      to: normTo,
      endDisputed: fact.endDisputed,
      job: firstEmployer,
      forWhom: firstClient,
      state,
      differ,
      sources: own,
      quiet,
      held,
    };
  }

  if (kind === "client") {
    return {
      kind: "client",
      name: fact.name,
      from: normFrom,
      to: normTo,
      job: firstEmployer,
      state,
      differ,
      sources: own,
      quiet,
      held,
    };
  }

  return {
    kind,
    name: fact.name,
    from: normFrom,
    to: normTo,
    at: normFrom,
    who: firstEmployer,
    job: firstEmployer,
    project: firstProject,
    state,
    differ,
    sources: own,
      quiet,
    held,
  };
}

/** One sentence of a tie: words, and the names in it that are links. */
export interface TieWords {
  words: Array<string | { name: string; link: string; waits?: boolean }>;
}

export interface Head {
  piece: Piece;
  when: string;
  parts: Explained["parts"];
  /** Where it was used, or whom it was a client of, with links. */
  ties: TieWords[];
  name: string;
}

type Named = { id: number; kind: string; name: string; at?: Named[]; waits?: boolean };

/** A place as words with links: a role at several employers is named with all of them. */
function placed(facts: readonly Named[], own: boolean): TieWords["words"] {
  return facts.flatMap((fact, i) => {
    const to = (f: Named) => ({ name: f.name, link: `sosia:fact/${f.id}` });
    const before = i ? [", "] : [];
    const named = { ...to(fact), ...(fact.waits ? { waits: true } : {}) };
    if (fact.kind !== "role") return [...before, named];
    const at = (fact.at ?? []).flatMap((a, j) => [j ? " and " : ", at ", to(a)]);
    return [...before, ...(own ? ["your role "] : []), named, ...at];
  });
}

function tieWordsOf(opened: Opened): TieWords[] {
  const { usedAt, clientOf } = opened.head ?? {};
  // What stands in the list below is not said twice.
  if (opened.groups.some((g) => (g.kind === "employers" || g.kind === "roles" || g.kind === "projects" || (usedAt && g.kind === "clients")) && g.lines.length)) return [];
  if (usedAt?.length) {
    const jobs = usedAt.every((place) => place.kind === "employer");
    const before = jobs ? `Used at ${usedAt.length} ${usedAt.length === 1 ? "job" : "jobs"}: ` : "Used in: ";
    return [{ words: [before, ...placed(usedAt, true)] }];
  }
  return (clientOf ?? []).map((tie) => {
    const role = tie.at.some((a) => a.kind === "role");
    if (!tie.project) return { words: ["A client ", role ? "of " : "at ", ...placed(tie.at, true)] };
    return { words: ["A client of ", { name: tie.project.name, link: `sosia:fact/${tie.project.id}` }, ...(tie.at.length ? [role ? ", " : " at ", ...placed(tie.at, true)] : [])] };
  });
}

const and = (list: readonly string[]): string => (list.length > 1 ? `${list.slice(0, -1).join(", ")} and ${list.at(-1)}` : (list[0] ?? ""));
const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** The first line of the head: the dates, as they are on file, and what is said of those that are not. */
function whenWords(opened: Opened, piece: Piece, tied: boolean): string {
  const seen = opened.head?.presence;
  const month = (date: string) => formatShortDate(date);
  // Of one span among several nobody knows whether a held piece has its end: then nothing is said of it.
  const unsaidEnd: Seen | undefined = seen?.end === "not_shown" || opened.head?.useDatesHeld?.to ? "not_shown" : opened.held ? undefined : "none";
  const places = isTechnology(opened.fact.kind) ? usedPlaces(opened) : [];
  const sure = countedWords(places), counted = sure ?? countedWords(places, anyPlace);
  if (counted) {
    // Only what counts has years here. What waits stands in the list with its question, and where nothing else does, it is a perhaps.
    const { spans, someWithout } = countedYears(places, sure ? undefined : anyPlace);
    const years = and(spansSaid(spans, missing(unsaidEnd, "end")));
    const unknown = years ? (someWithout && opened.head?.useDatesHeld ? missing("not_shown", "someYears") : someWithout && !opened.held ? missing("none", "someYears") : null) : missing(either(seen?.start, seen?.end), "years");
    return [`${sure ? "Used" : "Perhaps used"} in ${counted}`, years, unknown].filter(Boolean).join(", ");
  }
  // The page says it once, where its list would stand.
  if (isTechnology(opened.fact.kind) && !tied && !opened.fact.from && !opened.fact.to && !opened.head?.useSpans?.length) return "";
  if (opened.fact.kind === "client" && !opened.fact.from && !opened.fact.to) {
    const spans = projectYears(opened);
    if (spans.length) return upper(and(spansSaid(spans, missing(unsaidEnd, "end"))));
  }
  let said: Array<string | null | undefined | false>;
  const uses = piece.kind === "technology" || piece.kind === "skill";
  const unshown: Seen | undefined = seen && (opened.head?.useDatesHeld?.to || seen.used === "not_shown" ? "not_shown" : "none");
  const spans = uses ? spansSaid(opened.head?.useSpans ?? [], missing(unshown, "end")) : [];
  // With no dated use, a date of its own is said as any other: the list's cell says it too.
  if (uses && (spans.length || !(opened.fact.from || opened.fact.to))) {
    // Used in more than one place: each span is said with the place it is from.
    const places = opened.head?.usedAt ?? [];
    const each = places.length > 1 && places.some((place) => place.spans?.length) ? places.map((place) => `${place.name}: ${spansSaid(place.spans ?? [], missing(unshown, "end")).join("; ") || missing(unshown, "years")}`) : spans;
    said = spans.length ? [each.join("; ")] : tied ? [missing(either(seen?.start, seen?.end), "years")] : [missing(seen?.used, "used") ?? missing(either(seen?.start, seen?.end), "years")];
  } else if (piece.kind === "certificate") {
    said = [
      piece.at ? `earned ${month(piece.at)}` : missing(seen?.start, opened.fact.to ? "earned" : "date"),
      opened.fact.to && opened.fact.to !== "going" && expiryWords(opened.fact.to),
      piece.who ? `from ${piece.who}` : missing(opened.head?.certificate?.seen.issuer, "giver"),
      opened.head?.certificate?.credentialId && `number ${opened.head.certificate.credentialId}`,
    ];
  } else if (piece.kind === "school" || piece.kind === "result") {
    const until = opened.fact.to && opened.fact.to !== "going" ? `until ${month(opened.fact.to)}` : null;
    said = [piece.at ? month(piece.at) : (until ?? missing(seen?.start, "date"))];
  } else {
    const disputed = piece.differ && (piece.differ.what === "from" || piece.differ.what === "to");
    const from = (uses ? opened.fact.from : piece.from) ?? (piece.differ?.what === "from" ? piece.differ.values[0]?.value : null);
    const to = (uses ? opened.fact.to : piece.to) ?? (piece.differ?.what === "to" ? piece.differ.values[0]?.value : null);
    if (from && (to || disputed && piece.differ?.what === "to")) said = dates(piece);
    else if (from) said = [`from ${month(from)}`, missing(seen?.end, "end")];
    else if (to) said = [to === "going" ? "still going" : `until ${month(to)}`, missing(seen?.start, "start")];
    else said = [missing(either(seen?.start, seen?.end), "years")];
  }
  return upper(said.filter(Boolean).join(", "));
}

/**
 * How many sources name a thing itself, for the row of a list and for the head of its page alike. The owner's own word
 * is no source: with none to count it is said that there is only that, where they said yes. null: nothing is to be said.
 */
export function sourcesSaid(sources: number, seen: Seen | undefined, yes: boolean): string | null {
  return sources > 0 ? `${sources.toLocaleString("en")} ${sources === 1 ? "source" : "sources"}` : missing(seen, yes ? "ownWord" : "source");
}

/** The third line: how sure, and how many sources name this thing itself. */
function sureWords(opened: Opened, piece: Piece, canAnswer: boolean): Explained["parts"] {
  const seen = opened.head?.presence;
  const words = (p: Piece) => explainWords(p, { on: "page", canAnswer }).parts;
  const none = (yes: boolean): Explained["parts"] => {
    // A held source of its own is counted already.
    if (piece.sources || (seen?.sources === "not_shown" && piece.held)) return [];
    const text = sourcesSaid(0, seen?.sources, yes);
    return text ? [{ text }] : [];
  };
  // A job's own sources, then the states of the rows under it.
  let parts = words(piece);
  if (piece.kind === "job") {
    const sources = piece.sources ?? 0;
    const named = sources ? [{ text: `named by ${sourcesSaid(sources, seen?.sources, false)}` }] : none(piece.state === "yes");
    return parts.length ? [...named, ...parts] : [...words({ ...piece, kind: "project" }), ...none(piece.state === "yes")];
  }
  // "You said yes to 2" of a technology speaks of where it was used, not of the technology itself.
  const said = none(piece.kind === "skill" ? piece.state === "yes" : parts.some((part) => part.state === "yes"));
  if (piece.kind === "certificate" && piece.sources && opened.head?.heldSources) parts = [...parts, { text: missing("not_shown", "source")! }];
  return parts[0]?.state === "yes" ? [parts[0], ...said, ...parts.slice(1)] : [...said, ...parts];
}

/** "Harbour safety" of "Harbour safety 4", "Harbour safety (v4)" and "Harbour safety version 4 certificate". */
const withoutVersion = (name: string, version: string): string =>
  name.replace(new RegExp(`[\\s,(–—-]+(?:v\\.?|ver\\.?|version)?\\s*${version.replace(".", "\\.")}\\)?(?=\\s|$)`, "i"), "").trim();

export function headOf(opened: Opened, canAnswer: boolean): Head {
  const piece = openedToPiece(opened);
  const name = explainWords(piece, { on: "page", canAnswer }).name;
  const ties = tieWordsOf(opened);
  let parts = sureWords(opened, piece, canAnswer);
  const { fact } = opened;
  const onTop = fact.conflict && fact.state !== "yes" && fact.state !== "denied" ? fact.conflict : undefined;
  if (onTop && !piece.differ) {
    const detail = conflictHeadDetail(onTop);
    parts = parts[0]?.state === "conflict" ? [parts[0], { text: detail }, ...parts.slice(2)] : [{ text: "which one?", state: "conflict", heard: "which one?" }, { text: detail }, ...parts];
  }
  // After a yes the question under the head still asks: the head does not say above it that the sources agree.
  if (fact.conflict && fact.state === "yes") {
    const rest = parts.filter((part) => part.state !== "conflict" && !/\bagree\b/.test(part.text));
    parts = [...rest.slice(0, 1), { text: "which one?", state: "conflict", heard: "which one?" }, ...rest.slice(1)];
  }
  // They picked one of what the sources say: how many there are, and not that they agree.
  if (opened.head?.differed) parts = parts.map((part) => (/^\d+ sources agree$/.test(part.text) ? { ...part, text: part.text.replace(" agree", "") } : part));
  parts = parts.map((part) => (part.text === "taken in automatically" ? { ...part, text: `${part.text}, ${takenInWhy(opened.head?.withAnswer === true)}` } : part));
  // Which version is not clear: the name stands without one, and the question under the head says both, once.
  const unsure = onTop?.kind === "version" ? opened.head?.certificate?.version : undefined;
  if (unsure) parts = [{ text: "which one?", state: "conflict", heard: "which one?" }, ...(opened.head?.heldSources ? [{ text: missing("not_shown", "source")! }] : [])];
  let when = whenWords(opened, piece, ties.length > 0);
  // A role's employers stand in the list below; only that there is none to list is said here.
  const employer = fact.kind === "role" && !opened.groups.some((g) => g.kind === "employers" && g.lines.length) ? missing(opened.head?.presence.employer, "employer") : null;
  if (employer) when = upper([when, employer].filter(Boolean).join(", "));
  return { piece, name: unsure ? withoutVersion(fact.name, unsure) : name, when, parts, ties };
}

/** The sentence under an opened page that has nothing on it, or null. */
export function emptyWords(opened: Opened, hasConflict: boolean): string | null {
  const seen = opened.head?.presence;
  const lines = (...kinds: GroupKind[]) => opened.groups.some((g) => (!kinds.length || kinds.includes(g.kind)) && g.lines.length > 0);
  if (opened.fact.kind === "employer") {
    return lines("projects", "technologies", "clients") ? null : missing(either(seen?.project, seen?.technology, seen?.client), "jobEmpty");
  }
  if (isTechnology(opened.fact.kind) && !usedPlaces(opened).length && !tieWordsOf(opened).length) {
    const said = missing(seen?.used, "used");
    return said && `${upper(said)}.`;
  }
  // A certificate with a held source has something else on file: the last line and the head say it is not shown.
  if (lines() || hasConflict || tieWordsOf(opened).length || (opened.head?.certificate && opened.head.heldSources)) return null;
  return missing(seen?.under, "nothingElse");
}

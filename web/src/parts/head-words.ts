// Every sentence the head of an opened page makes, and the lines that stand in for an empty one
// (rt-82). Pure: no DOM here, so the generated careers test can ask the same code (src/__tests__/role-work.test.ts).
//
// What is said, and when it is true:
// - "N sources agree", "1 source", "one source so far": N is opened.head.sources, the number on the fact's row.
// - "only your own word": you said yes, no source names it and none of its sources is held.
// - "no source on file": you have not said yes, no source names it and none of its sources is held.
// - "N held sources, not shown" (head): sources of this fact itself that are held.
// - "employer not on file": a role with no visible employer. "freelance" only with the `freelance` mark.
// - "N roles, M projects, K clients" (a job): distinct lines of that kind on the page.
// - "you said yes to N", "N wait for your yes", "N with one source so far": distinct lines on a job's page.
// - "Used at N jobs: …": every place is an employer. "Used in: …": some place is a project, role or client.
// - "not tied to any work": no role, project, client or employer uses it, and no tie of it is held.
// - "where you used it is not shown": no place can be shown and a tie of it is held.
// - "A client of P at E", "A client at E", "A client of your role R": the tie on file, each name a link.
// - "No source names a project here, …": a job with no project, technology or client line and nothing held.
// - "Nothing else on file. …": no tie, shown or held, and no held source.
// - "Only your own word. No paper on file for this.": you said yes, no source names it, none on the page, nothing held.
import type { PieceState, Question } from "../api.ts";
import type { CareerNodeKind, GroupKind, Opened, OpenedGroup, OpenedLine } from "./Page.tsx";
import { CARD_WORDS } from "./card-words.ts";
import { spansSaid } from "./dates.ts";
import { explainWords, type Differ, type Explained, type Part, type Piece, type PieceKind } from "./explain-words.ts";
import type { SureState } from "./states.ts";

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
  if (state === "gigradar") return mapSureState(takenIn ? "taken_in" : "waits", takenIn, conflict, sourceCount);
  if (state === "held") return "held";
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
      if (line.under) {
        for (const sub of line.under) out.push(...sub.lines);
      }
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
  const talks = byKind.get("talks")?.length ?? 0;
  // How many sources name this thing itself: its row's number, never the number of papers on the page.
  const own = opened.head?.sources ?? numbered.length;
  const state = mapSureState(fact.state, fact.takenIn, fact.conflict, own);
  const normFrom = fact.from ? normalizeDateToken(fact.from, false) : null;
  const normTo = fact.to ? normalizeDateToken(fact.to, true) : null;
  const differ = questionToDiffer(fact.conflict, { kind, from: normFrom, to: normTo });
  const held = (opened.head ? opened.head.heldSources : opened.held) || undefined;
  const itself = true;

  /** Distinct lines of one kind anywhere on the page, under a project too. */
  const distinct = (want: GroupKind) =>
    new Set(groups.flatMap((g) => [...(g.kind === want ? g.lines : []), ...g.lines.flatMap((l) => l.under?.filter((u) => u.kind === want).flatMap((u) => u.lines) ?? [])]).map((l) => l.link)).size || undefined;

  if (kind === "job") {
    // A piece listed twice (under two projects) is counted once.
    const lineParts: Part[] = [];
    const links: string[] = [];
    for (const g of groups) {
      for (const line of g.lines) {
        lineParts.push(openedLineToPart(line, g.kind));
        links.push(line.link);
        if (line.under) {
          for (const sub of line.under) {
            for (const subLine of sub.lines) {
              lineParts.push(openedLineToPart(subLine, sub.kind));
              links.push(subLine.link);
            }
          }
        }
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
      itself,
      held,
      roles: distinct("roles"),
      projects: distinct("projects"),
      clients: distinct("clients"),
      lines: [...new Map(lineParts.map((part, i) => [links[i], part])).values()],
    };
  }

  if (kind === "technology") {
    const empLines = byKind.get("employers") ?? [];
    const projLines = byKind.get("projects") ?? [];
    if (empLines.length > 1 || projLines.length > 1) {
      const uses: Part[] = (empLines.length > 0 ? empLines : projLines).map((l) => ({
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
      itself,
        held,
        uses,
        talks: talks || undefined,
      };
    }
    return {
      kind: "technology",
      name: fact.name,
      from: normFrom,
      to: normTo,
      job: firstEmployer,
      project: firstProject,
      state,
      differ,
      sources: own,
      itself,
      held,
      talks: talks || undefined,
    };
  }

  if (kind === "certificate") {
    return {
      kind: "certificate",
      name: fact.name,
      at: normFrom,
      past: normTo && normTo !== "going" ? normTo : null,
      who: firstEmployer,
      state,
      differ,
      sources: own,
      itself,
      held,
    };
  }

  if (kind === "role") {
    return {
      kind: "role",
      name: fact.name,
      from: normFrom,
      to: normTo,
      who: firstEmployer,
      state,
      differ,
      sources: own,
      itself,
      held,
    };
  }

  if (kind === "project") {
    return {
      kind: "project",
      name: fact.name,
      from: normFrom,
      to: normTo,
      job: firstEmployer,
      forWhom: firstClient,
      state,
      differ,
      sources: own,
      itself,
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
      itself,
      held,
    };
  }

  return {
    kind,
    tied: opened.head ? !opened.head.alone : undefined,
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
      itself,
    held,
  };
}

export interface TieWords {
  before: string;
  links: Array<{ name: string; link: string }>;
}

export interface Head {
  piece: Piece;
  when: string;
  parts: Explained["parts"];
  /** Where it was used, or whom it was a client of, with links. */
  ties: TieWords[];
  name: string;
}

const linked = (facts: ReadonlyArray<{ id: number; name: string }>) => facts.map((f) => ({ name: f.name, link: `sosia:fact/${f.id}` }));

function tieWordsOf(opened: Opened): TieWords[] {
  const { usedAt, clientOf } = opened.head ?? {};
  if (usedAt?.length) {
    const jobs = usedAt.every((place) => place.kind === "employer");
    return [{ before: jobs ? `Used at ${usedAt.length} ${usedAt.length === 1 ? "job" : "jobs"}:` : "Used in:", links: linked(usedAt) }];
  }
  return (clientOf ?? []).map((tie) => {
    if (!tie.project) return { before: tie.at.every((a) => a.kind === "employer") ? "A client at" : "A client of your role", links: linked(tie.at) };
    return { before: "A client of", links: linked([tie.project, ...tie.at]) };
  });
}

export function headOf(opened: Opened, canAnswer: boolean): Head {
  const piece = openedToPiece(opened);
  const ex = explainWords(piece, { on: "page", canAnswer });
  const ties = tieWordsOf(opened);
  let when = ex.when;
  if (opened.head && piece.kind === "technology") {
    const years = spansSaid(opened.head.useSpans ?? []).join(", ");
    const untied = opened.head.heldTies ? "Where you used it is not shown" : "Not tied to any work";
    when = years || (ties.length ? "Years not on file" : untied);
  }
  let parts = ex.parts;
  if (piece.kind === "job") {
    // The job's own sources, then what stands under it.
    const itself = explainWords({ ...piece, kind: "project" }, { on: "page", canAnswer }).parts;
    const sources = piece.sources ?? 0;
    const own: Explained["parts"] = sources ? [{ text: `named by ${sources} ${sources === 1 ? "source" : "sources"}` }] : [];
    parts = parts.length ? [...own, ...parts] : itself;
  }
  const { fact } = opened;
  const onTop = fact.conflict && fact.state !== "yes" && fact.state !== "held" && fact.state !== "denied" ? fact.conflict : undefined;
  if (onTop && !piece.differ) {
    const detail = conflictHeadDetail(onTop);
    parts = parts[0]?.state === "conflict" ? [parts[0], { text: detail }, ...parts.slice(2)] : [{ text: "which one?", state: "conflict", heard: "which one?" }, { text: detail }, ...parts];
  }
  return { piece, name: ex.name, when, parts, ties };
}

/** The sentence under an opened page that has little or nothing on it, or null. */
export function emptyWords(opened: Opened, hasConflict: boolean): { none: string | null; ownWord: string | null } {
  const { fact, groups, head, numbered, held } = opened;
  const has = (...kinds: GroupKind[]) => groups.some((g) => kinds.includes(g.kind) && g.lines.length > 0);
  let none: string | null = null;
  if (fact.kind === "employer") {
    if (!has("projects", "technologies", "clients") && !held) none = CARD_WORDS.noProjectNamed;
  } else if (!groups.some((g) => g.lines.length > 0) && !hasConflict && !held && (!head || (head.alone && !head.heldSources))) {
    none = CARD_WORDS.nothingElseOnFile;
  }
  const onlyMine = numbered.length === 0 && !held && (!head || (fact.state === "yes" && !head.sources && !head.heldSources));
  return { none, ownWord: onlyMine ? CARD_WORDS.onlyYourOwnWordSentence : null };
}

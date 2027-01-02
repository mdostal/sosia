// Pure grouping, sorting, lane assignment, open-end geometry, and scale helpers
// for the drawn timeline (rt-80, PANT-4875). No DOM here so every rule is unit-tested directly.

export const OPEN_END_PX = 44;
export const BAR_MIN_PX = 24;
export const BAR_HEIGHT_PX = 24;
export const BAR_LANE_GAP_PX = 6;
export const BAR_HORIZ_GAP_PX = 8;

export type TimelineScale = "years" | "months" | "days";

export interface TimelineSpanInput {
  link: string;
  kind: string;
  name: string;
  validFrom: string | null;
  validTo: string | null;
  end?: "known" | "ongoing" | "unknown" | null;
  employers?: string[];
  employerLinks?: string[];
  withdrawn?: boolean;
  confirmed?: boolean;
  confirmation?: string;
  state?: string;
  saidByGigradar?: boolean;
  answer?: string;
  evidence?: number;
  held?: number;
  certificate?: { issuer?: string | null; credentialId?: string | null };
  free?: boolean;
  /** Of an employer: "none" is not on file, "not_shown" is held. Absent on a server before this field. */
  presence?: { employer: "there" | "waiting" | "not_shown" | "none" };
}

/**
 * Facts that never appear on the drawn timeline (rows, list, table, counts, or axis span): withdrawn, or denied by
 * the owner. What is hidden because it is held does not come here at all: `factHidden` (src/state.ts) says it for every
 * read. A fact that does come and is called held has a source that is only gone, or a speaker not named: it waits.
 */
export function isExcludedFact(item: Pick<TimelineSpanInput, "withdrawn" | "answer" | "confirmation" | "state">): boolean {
  return Boolean(item.withdrawn) || item.answer === "denied by the owner" || item.answer === "withdrawn" || item.confirmation === "denied" || item.state === "denied";
}

export interface ParsedWhen {
  t: number;
  /** 1: year only, 2: year-month, 3: year-month-day. */
  known: 1 | 2 | 3;
}

/** Parse ISO date ("2009", "2009-04", "2009-04-12") to UTC ms, never filling in missing parts. */
export function parseWhen(iso: string | null | undefined): ParsedWhen | null {
  const m = iso ? /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(iso) : null;
  if (!m) return null;
  const day = Date.UTC(Number(m[1]), m[2] ? Number(m[2]) - 1 : 0, m[3] ? Number(m[3]) : 1);
  const clock = m[3] && m[4] ? ((Number(m[4]) * 60 + Number(m[5])) * 60 + Number(m[6] ?? 0)) * 1000 : 0;
  return { t: day + Math.min(clock, 86_399_000), known: m[3] ? 3 : m[2] ? 2 : 1 };
}

/** First instant after an ISO period: end of "2012-08" is 1 Sep 2012; end of "2012" is 1 Jan 2013. */
export function parseEnd(iso: string | null | undefined): number | null {
  const w = parseWhen(iso);
  if (!w) return null;
  const d = new Date(w.t);
  const y = d.getUTCFullYear();
  if (w.known === 1) return Date.UTC(y + 1, 0, 1);
  if (w.known === 2) return Date.UTC(y, d.getUTCMonth() + 1, 1);
  return Date.UTC(y, d.getUTCMonth(), d.getUTCDate() + 1);
}

export const isYearOnly = (iso: string | null | undefined): boolean => Boolean(iso && /^\d{4}$/.test(iso));

export const isFreelanceName = (name: string): boolean => /^(freelance|self[- ]employed|independent)$/i.test(name.trim());

export interface EmployerRow<T extends TimelineSpanInput = TimelineSpanInput> {
  key: string;
  name: string;
  /** The sosia:fact/<id> link opened when pressing the employer's name. */
  openLink: string;
  employerFact: T | null;
  /** Freelance work stands in one row and is never counted as an employer. */
  free: boolean;
  /** Counted in the top summary sentence as an employer. */
  countsAsEmployer: boolean;
  ongoing: boolean;
  startMs: number | null;
  endMs: number | null;
  fromIso: string | null;
  /** "going", a date string, or null when open-ended / unknown. */
  toIso: string | null;
  /** A role lies outside the employer's own years: the sources disagree, and the own years are shown. */
  differs: boolean;
  /** `disputedEnds` of the whole result. */
  disputedEnds: ReadonlySet<string>;
  roles: T[];
  projects: T[];
  /** Items drawn as bars in this row (dated roles; else dated projects; else dated employer itself). */
  datedItems: T[];
  /** Every fact link belonging to this row (employer + roles + projects) for open-link & years-from matching. */
  allLinks: string[];
}

export interface EmployerRowsResult<T extends TimelineSpanInput = TimelineSpanInput> {
  rows: EmployerRow<T>[];
  learned: T[];
  undated: T[];
  employerCount: number;
  hasFreelance: boolean;
  /** What the chart shows: dated work and learning, and the employers of the rows it draws. Everything else is a tray's. */
  placed: ReadonlySet<string>;
  /** Work a source says is still going, though an employer it names has ended by its own years. */
  disputedEnds: ReadonlySet<string>;
}

const byNewestStart = <T extends TimelineSpanInput>(a: T, b: T): number => {
  const aStart = parseWhen(a.validFrom)?.t ?? null;
  const bStart = parseWhen(b.validFrom)?.t ?? null;
  if (aStart !== null && bStart !== null && bStart !== aStart) return bStart - aStart;
  if (aStart !== null && bStart === null) return -1;
  if (aStart === null && bStart !== null) return 1;
  return a.name.localeCompare(b.name, "en");
};

/** Has this employer ended by its own years? */
const hasEnded = (own: TimelineSpanInput, now: number): boolean => {
  const end = own.end === "ongoing" ? null : parseEnd(own.validTo);
  return end !== null && end <= now;
};

/**
 * The years of one employer: its own where it has them, otherwise from its roles (`basis`), side by side.
 * A side is not taken from the roles where that would end the years before they begin.
 * `differs`: something in `work` certainly lies outside the own years. Nothing is chosen silently then.
 */
export function employerYears(
  own: TimelineSpanInput | null,
  basis: readonly TimelineSpanInput[],
  work: readonly TimelineSpanInput[] = basis,
  now: number = Date.now(),
): { fromIso: string | null; toIso: string | null; differs: boolean } {
  let from: string | null = null;
  for (const item of basis) {
    const w = parseWhen(item.validFrom);
    if (w && (from === null || w.t < parseWhen(from)!.t)) from = item.validFrom;
  }
  let to: string | null = null;
  if (basis.some((x) => x.end === "ongoing")) to = "going";
  else if (!basis.some((x) => x.validFrom && !x.validTo)) {
    for (const item of basis) {
      const e = parseEnd(item.validTo);
      if (e !== null && (to === null || e > parseEnd(to)!)) to = item.validTo;
    }
  }
  const ownFrom = own?.validFrom ?? null;
  const ownTo = own?.end === "ongoing" ? "going" : own?.validTo ?? null;
  const starts = parseWhen(ownFrom)?.t ?? null;
  const ends = ownTo === "going" ? null : parseEnd(ownTo);
  if (!ownFrom && ends !== null && from && parseWhen(from)!.t >= ends) from = null;
  if (!ownTo && starts !== null && to && to !== "going" && parseEnd(to)! <= starts) to = null;
  const differs =
    (starts !== null && ends !== null && starts >= ends) ||
    work.some((x) => {
      const first = parseEnd(x.validFrom ?? x.validTo);
      if (starts !== null && first !== null && first <= starts) return true;
      if (ends === null) return false;
      if (x.end === "ongoing") return ends <= now;
      const last = parseWhen(x.validTo ?? x.validFrom);
      return last !== null && last.t >= ends;
    });
  return { fromIso: ownFrom ?? from, toIso: ownTo ?? to, differs };
}

/** Compare employer rows: still going first, then newest start first, unknown start last. */
export function compareEmployerRows<T extends TimelineSpanInput>(a: EmployerRow<T>, b: EmployerRow<T>): number {
  if (a.ongoing !== b.ongoing) return a.ongoing ? -1 : 1;
  if (a.startMs !== null && b.startMs !== null && b.startMs !== a.startMs) return b.startMs - a.startMs;
  if (a.startMs !== null && b.startMs === null) return -1;
  if (a.startMs === null && b.startMs !== null) return 1;
  return a.name.localeCompare(b.name, "en");
}

/**
 * Group roles, projects, and employers into one row per employer.
 * Sort order: still-going-on first, then newest start first, unknown start last.
 * Freelance work merges into one row and is not counted as an employer.
 * Two distinct employer nodes with the same name remain two separate rows.
 */
export function employerRows<T extends TimelineSpanInput>(
  spans: readonly T[],
  options: { excludeLinks?: ReadonlySet<string>; now?: number } = {},
): EmployerRowsResult<T> {
  const now = options.now ?? Date.now();
  const exclude = options.excludeLinks;
  const active = spans.filter((s) => !isExcludedFact(s) && !(exclude && exclude.has(s.link)));

  const linkNum = (link: string): number => {
    const m = /^sosia:fact\/(\d+)$/.exec(link);
    return m ? Number(m[1]) : Number.MAX_SAFE_INTEGER;
  };

  const employersByNorm = new Map<string, T[]>();
  for (const item of active) {
    if (item.kind === "employer") {
      const norm = item.name.trim().toLowerCase();
      const list = employersByNorm.get(norm);
      if (list) list.push(item);
      else employersByNorm.set(norm, [item]);
    }
  }
  for (const list of employersByNorm.values()) {
    list.sort((a, b) => {
      const aStart = parseWhen(a.validFrom)?.t ?? Number.MAX_SAFE_INTEGER;
      const bStart = parseWhen(b.validFrom)?.t ?? Number.MAX_SAFE_INTEGER;
      if (aStart !== bStart) return aStart - bStart;
      return linkNum(a.link) - linkNum(b.link) || a.link.localeCompare(b.link);
    });
  }

  interface Bucket {
    key: string;
    name: string;
    free: boolean;
    countsAsEmployer: boolean;
    employerFact: T | null;
    /** Further facts of the one freelance row. */
    more: T[];
    roles: T[];
    projects: T[];
  }

  const buckets = new Map<string, Bucket>();
  // `shownKey`: what the row is known by outside. It stands in the browser's history, so it is made of links and holds no name.
  const ensureBucket = (key: string, name: string, free: boolean, countsAsEmployer: boolean, employerFact: T | null, shownKey = key): Bucket => {
    const existing = buckets.get(key);
    if (existing) {
      if (!existing.employerFact && employerFact) existing.employerFact = employerFact;
      return existing;
    }
    const created: Bucket = { key: shownKey, name, free, countsAsEmployer, employerFact, more: [], roles: [], projects: [] };
    buckets.set(key, created);
    return created;
  };

  const learned: T[] = [];
  const undated: T[] = [];
  /** Names that two employers share, where something dated does not say which. */
  const unknownNames = new Set<string>();

  /**
   * The row of an employer a role or project names. Where two employers have that
   * name, only the id says which: never the dates. Unknown stands by itself.
   */
  const rowOfEmployer = (item: T, empName: string): Bucket => {
    const norm = empName.toLowerCase();
    if (Boolean(item.free) || isFreelanceName(empName)) {
      return ensureBucket("free", "Freelance", true, false, employersByNorm.get("freelance")?.[0] ?? null);
    }
    const named = employersByNorm.get(norm) ?? [];
    const fact = named.length === 1 ? named[0]! : named.find((e) => e.link === item.employerLinks?.[0]);
    if (fact) return ensureBucket(`emp:${fact.link}`, fact.name, false, true, fact);
    // Two of this name and no id: each stands by itself. No two are put together by a guess.
    if (named.length > 1) {
      if (parseWhen(item.validFrom)) unknownNames.add(norm);
      return ensureBucket(`emp-name:${norm}:${item.link}`, named[0]!.name, false, false, null, `named:${item.link}`);
    }
    return ensureBucket(`emp-name:${norm}`, empName, false, true, null, `named:${item.link}`);
  };

  for (const item of active) {
    if (item.kind === "employer") continue;

    if (item.kind === "education" || item.kind === "certification") {
      if (parseWhen(item.validFrom)) learned.push(item);
      else undated.push(item);
      continue;
    }

    // Work at two employers stands under the first; its words name both.
    const empList = (item.employers ?? []).map((e) => e.trim()).filter(Boolean);

    if (item.kind !== "role" && item.kind !== "project") continue;
    const target = item.kind === "role" ? "roles" : "projects";
    if (empList.length > 0) {
      rowOfEmployer(item, empList[0]!)[target].push(item);
    } else if (item.kind === "role" && (Boolean(item.free) || isFreelanceName(item.name))) {
      ensureBucket("free", "Freelance", true, false, employersByNorm.get("freelance")?.[0] ?? null).roles.push(item);
    } else if (parseWhen(item.validFrom)) {
      // A role without an employer stands in its own row and is not counted as an employer.
      ensureBucket(`solo:${item.link}`, item.name, false, false, null)[target].push(item);
    } else {
      undated.push(item);
    }
  }

  // Also include employer facts that carry dates directly even when no separate role rows exist.
  for (const empFacts of employersByNorm.values()) {
    for (const empFact of empFacts) {
      const free = isFreelanceName(empFact.name);
      const key = free ? "free" : `emp:${empFact.link}`;
      const held = buckets.get(key);
      if (held && free && held.employerFact !== empFact) held.more.push(empFact);
      if (!held && parseWhen(empFact.validFrom)) {
        ensureBucket(key, free ? "Freelance" : empFact.name, free, !free, empFact);
      }
    }
  }

  const byLink = new Map(active.filter((x) => x.kind === "employer").map((x) => [x.link, x]));
  const disputedEnds = new Set<string>();
  for (const item of active) {
    if (item.kind === "employer" || item.end !== "ongoing") continue;
    const named = item.employerLinks
      ? item.employerLinks.map((link) => byLink.get(link))
      : (item.employers ?? []).map((name) => employersByNorm.get(name.trim().toLowerCase())).map((list) => (list?.length === 1 ? list[0] : undefined));
    if (named.some((own) => own && !isFreelanceName(own.name) && hasEnded(own, now))) disputedEnds.add(item.link);
  }

  const placed = new Set<string>();
  const rows: EmployerRow<T>[] = [...buckets.values()].map((b) => {
    const roles = [...b.roles].sort(byNewestStart);
    const projects = [...b.projects].sort(byNewestStart);
    const datedRoles = roles.filter((r) => parseWhen(r.validFrom) !== null);
    const datedProjects = projects.filter((p) => parseWhen(p.validFrom) !== null);
    const datedItems: T[] =
      datedRoles.length > 0
        ? datedRoles
        : datedProjects.length > 0
          ? datedProjects
          : [b.employerFact, ...b.more].filter((x): x is T => x !== null && parseWhen(x.validFrom) !== null);

    const basis = datedItems.length > 0 ? datedItems : roles.length > 0 ? roles : projects;
    const years = employerYears(b.free ? null : b.employerFact, basis, b.free ? [] : [...roles, ...projects], now);
    if (datedItems.length > 0) {
      for (const x of [...datedRoles, ...datedProjects, ...datedItems, ...b.more]) placed.add(x.link);
      if (b.employerFact) placed.add(b.employerFact.link);
    }
    const ongoing = years.toIso === "going";
    const startMs = parseWhen(years.fromIso)?.t ?? null;
    const endMs = ongoing ? null : parseEnd(years.toIso);

    const openLink = b.employerFact?.link ?? roles[0]?.link ?? projects[0]?.link ?? "";
    const linkSet = new Set<string>();
    if (b.employerFact) linkSet.add(b.employerFact.link);
    for (const x of b.more) linkSet.add(x.link);
    for (const r of roles) linkSet.add(r.link);
    for (const p of projects) linkSet.add(p.link);

    return {
      key: b.key,
      name: b.name,
      openLink,
      employerFact: b.employerFact,
      free: b.free,
      countsAsEmployer: b.countsAsEmployer,
      ongoing,
      startMs,
      endMs,
      fromIso: years.fromIso,
      toIso: years.toIso,
      differs: years.differs,
      disputedEnds,
      roles,
      projects,
      datedItems,
      allLinks: [...linkSet],
    };
  });

  for (const x of learned) placed.add(x.link);
  rows.sort(compareEmployerRows);
  learned.sort(byNewestStart);

  return {
    rows,
    learned,
    undated,
    employerCount:
      rows.filter((r) => r.countsAsEmployer && !r.free && r.datedItems.length > 0).length +
      // Each of a shared name is an employer, also where no row can be given to it.
      [...unknownNames].reduce((more, norm) => {
        const named = employersByNorm.get(norm)!;
        return more + named.filter((e) => !buckets.has(`emp:${e.link}`) || rows.every((r) => r.key !== `emp:${e.link}` || r.datedItems.length === 0)).length;
      }, 0),
    hasFreelance: rows.some((r) => r.free && r.datedItems.length > 0),
    placed,
    disputedEnds,
  };
}

export interface RowWindow {
  start: number;
  end: number;
  needs: 1 | 2 | 3;
}

export interface LaidBar<T extends TimelineSpanInput = TimelineSpanInput> {
  item: T;
  startMs: number;
  endMs: number;
  aPx: number;
  bPx: number;
  firmPx: number;
  hardPx: number;
  left: number;
  right: number;
  width: number;
  lane: number;
  isPoint: boolean;
  isOpenEnd: boolean;
  isOngoing: boolean;
  isYearOnlySpan: boolean;
  cutLeft: boolean;
  cutRight: boolean;
}

export interface RowBarLayout<T extends TimelineSpanInput = TimelineSpanInput> {
  bars: LaidBar<T>[];
  lanes: number;
  offWindowOpen: T[];
}

/**
 * Pure bar layout & lane assignment inside one row.
 * - Overlapping roles get separate lanes (checked by both time interval and pixel footprint).
 * - Open-ended bars have a 44 px thick start and never draw an end.
 * - Ongoing bars run to `nowMs` (clamped to window).
 */
export function layoutRowBars<T extends TimelineSpanInput>(
  items: readonly T[],
  win: RowWindow,
  plotWidth: number,
  nowMs: number,
  options: { labelFootprint?: (item: T, geom: { aPx: number; bPx: number; isPoint: boolean; isOpenEnd: boolean; isOngoing: boolean; isYearOnlySpan: boolean; firmPx: number; hardPx: number }) => { left: number; right: number } } = {},
): RowBarLayout<T> {
  const spanMs = Math.max(1, win.end - win.start);
  const toPx = (ms: number) => ((Math.min(Math.max(ms, win.start), win.end) - win.start) / spanMs) * plotWidth;

  const offWindowOpen: T[] = [];
  interface Candidate {
    item: T;
    startMs: number;
    endMs: number;
    aPx: number;
    bPx: number;
    firmPx: number;
    hardPx: number;
    left: number;
    right: number;
    width: number;
    isPoint: boolean;
    isOpenEnd: boolean;
    isOngoing: boolean;
    isYearOnlySpan: boolean;
    cutLeft: boolean;
    cutRight: boolean;
  }

  const candidates: Candidate[] = [];

  for (const item of items) {
    const startW = parseWhen(item.validFrom);
    if (!startW) continue;
    const isCert = item.kind === "certification";
    const isSchoolPoint = item.kind === "education" && (!item.validTo || item.validTo === item.validFrom);
    const isPoint = isCert || isSchoolPoint;

    if (isPoint && startW.known < win.needs) continue;

    const isOngoing = !isPoint && item.end === "ongoing";
    const isOpenEnd = !isPoint && !isOngoing && !item.validTo;
    const startMs = startW.t;

    if (isOpenEnd) {
      if (startMs >= win.end) continue;
      if (startMs < win.start) {
        offWindowOpen.push(item);
        continue;
      }
    }

    const rawEndMs = isPoint
      ? parseEnd(item.validFrom)!
      : isOpenEnd
        ? startMs + 30 * 86_400_000
        : isOngoing
          ? Math.max(nowMs, startMs + 30 * 86_400_000)
          : parseEnd(item.validTo)!;

    if (!isOpenEnd && (rawEndMs <= win.start || startMs >= win.end)) continue;

    const cutLeft = !isPoint && startMs < win.start;
    const cutRight = !isPoint && !isOpenEnd && rawEndMs > win.end;
    const clampedStart = Math.max(startMs, win.start);
    const clampedEnd = Math.min(rawEndMs, win.end);

    const aPx = toPx(clampedStart);
    const isYearOnlySpan = !isOpenEnd && !isOngoing && isYearOnly(item.validFrom) && (!item.validTo || item.validTo === item.validFrom);

    let bPx: number;
    if (isOpenEnd) {
      bPx = aPx + OPEN_END_PX;
    } else if (isPoint && !isYearOnlySpan) {
      bPx = aPx + BAR_MIN_PX;
    } else {
      bPx = Math.max(toPx(clampedEnd), aPx + 6);
    }

    let firmPx = aPx;
    let hardPx = bPx;
    if (!isOpenEnd && !isPoint) {
      if (isYearOnlySpan) {
        firmPx = bPx;
        hardPx = bPx;
      } else {
        const fromYearEnd = !cutLeft && isYearOnly(item.validFrom) ? Math.min(bPx, toPx(parseEnd(item.validFrom)!)) : aPx;
        const toYearStart = !cutRight && !isOngoing && isYearOnly(item.validTo) ? Math.max(fromYearEnd, toPx(parseWhen(item.validTo)!.t)) : bPx;
        if (toYearStart <= fromYearEnd) {
          firmPx = bPx;
          hardPx = bPx;
        } else {
          firmPx = fromYearEnd;
          hardPx = toYearStart;
        }
      }
    }

    const width = Math.max(BAR_MIN_PX, bPx - aPx);
    const left = aPx;
    const right = left + width;

    candidates.push({
      item,
      startMs,
      endMs: rawEndMs,
      aPx,
      bPx,
      firmPx,
      hardPx,
      left,
      right,
      width,
      isPoint,
      isOpenEnd,
      isOngoing,
      isYearOnlySpan,
      cutLeft,
      cutRight,
    });
  }

  // Newest first: it takes the top lane, as the drawing and the list have it.
  candidates.sort((a, b) => b.startMs - a.startMs || b.width - a.width || a.item.name.localeCompare(b.item.name, "en"));

  const lanesState: Array<Array<{ startMs: number; endMs: number; left: number; right: number; footLeft: number; footRight: number }>> = [];
  const bars: LaidBar<T>[] = candidates.map((c) => {
    const foot = options.labelFootprint?.(c.item, {
      aPx: c.aPx,
      bPx: c.bPx,
      isPoint: c.isPoint,
      isOpenEnd: c.isOpenEnd,
      isOngoing: c.isOngoing,
      isYearOnlySpan: c.isYearOnlySpan,
      firmPx: c.firmPx,
      hardPx: c.hardPx,
    });
    const footLeft = foot ? Math.min(c.left, foot.left) : c.left;
    const footRight = foot ? Math.max(c.right, foot.right) : c.right;
    let lane = lanesState.findIndex((entries) =>
      entries.every((e) => {
        const timeDisjoint = c.startMs >= e.endMs || c.endMs <= e.startMs;
        const pxDisjoint = c.left >= e.right + BAR_HORIZ_GAP_PX || c.right + BAR_HORIZ_GAP_PX <= e.left;
        const footDisjoint = footLeft >= e.footRight + BAR_HORIZ_GAP_PX || footRight + BAR_HORIZ_GAP_PX <= e.footLeft;
        return timeDisjoint && pxDisjoint && footDisjoint;
      }),
    );
    if (lane < 0) {
      lane = lanesState.length;
      lanesState.push([]);
    }
    lanesState[lane]!.push({ startMs: c.startMs, endMs: c.endMs, left: c.left, right: c.right, footLeft, footRight });
    return { ...c, lane };
  });

  return {
    bars,
    lanes: Math.max(1, lanesState.length),
    offWindowOpen,
  };
}

/**
 * Finds which row (`row.key` or `"learned"`) should host an opened Page for `openLink`.
 * Matches employer links, role links, project links (e.g. "Print orders" -> Larkspur Maps),
 * and optionally falls back to `openedGroups` returned by GET /api/opened/:id.
 */
export function findRowForOpenLink<T extends TimelineSpanInput>(
  result: EmployerRowsResult<T>,
  openLink: string,
  openedGroups?: ReadonlyArray<{ kind: string; lines: ReadonlyArray<{ link: string; name?: string | null }> }>,
): string | null {
  for (const row of result.rows) {
    if (row.openLink === openLink || row.allLinks.includes(openLink)) return row.key;
  }
  if (result.learned.some((l) => l.link === openLink)) return "learned";

  if (openedGroups) {
    for (const g of openedGroups) {
      if (g.kind !== "employers" && g.kind !== "roles") continue;
      for (const line of g.lines) {
        for (const row of result.rows) {
          if (row.openLink === line.link || row.allLinks.includes(line.link)) return row.key;
        }
        if (line.name) {
          const norm = line.name.trim().toLowerCase();
          const nameMatches = result.rows.filter((row) => row.name.toLowerCase() === norm);
          if (nameMatches.length === 1) return nameMatches[0]!.key;
        }
      }
    }
  }
  return null;
}

/** Every employer a piece of work names, the one whose row it is first. */
export function employersNamed(item: TimelineSpanInput, first: string | null = null): string[] {
  const names = (item.employers ?? []).map((e) => e.trim()).filter(Boolean);
  return [...new Set([...(first ? [first] : []), ...names.filter((name) => name.toLowerCase() !== first?.toLowerCase())])];
}

/** A tray of what has no place in the years, without what the chart already shows. */
export const trayLeft = <R extends { link: string; kind: string }>(rows: readonly R[], placed: ReadonlySet<string>): R[] =>
  rows.filter((row) => row.kind === "moment" || !placed.has(row.link));

const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en")} ${n === 1 ? one : many}`;
const joinList = (items: string[]): string => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);
const lowerFirst = (text: string): string => (text ? text.charAt(0).toLowerCase() + text.slice(1) : text);

/**
 * Selects which period tick labels fit on the axis without overlapping each other or "today".
 * Returns the Set of `period.start` timestamps whose labels should be shown.
 */
export function visibleAxisLabels(
  periods: ReadonlyArray<{ start: number; end: number; label: string }>,
  startMs: number,
  endMs: number,
  plotWidth: number,
  minGapPx: number,
  todayMs: number | null = null,
): Set<number> {
  const shown = new Set<number>();
  if (periods.length === 0 || plotWidth <= 0) return shown;
  const spanMs = Math.max(1, endMs - startMs);
  const toPx = (ms: number) => ((ms - startMs) / spanMs) * plotWidth;
  const perPeriodPx = plotWidth / periods.length;
  const step = [1, 2, 5, 10].find((s) => perPeriodPx * s >= minGapPx) ?? Math.ceil(minGapPx / Math.max(1, perPeriodPx));

  const hasToday = todayMs !== null && todayMs >= startMs && todayMs <= endMs;
  const todayPx = hasToday ? toPx(todayMs) : -Infinity;
  const todayClearPx = Math.max(minGapPx, 48);

  let lastPx = -Infinity;
  for (let i = 0; i < periods.length; i++) {
    if (i % step !== 0) continue;
    const p = periods[i]!;
    const px = toPx(p.start);
    if (px - lastPx < minGapPx - 0.5) continue;
    if (hasToday && Math.abs(todayPx - px) < todayClearPx - 0.5) continue;
    shown.add(p.start);
    lastPx = px;
  }
  return shown;
}

/** What is counted among the things without a date, in the order it is said. */
const UNDATED: Array<[one: string, many: string, kinds: readonly string[]]> = [
  ["job", "jobs", ["employer", "role"]],
  ["project", "projects", ["project"]],
  ["school", "schools", ["education"]],
  ["certificate", "certificates", ["certification"]],
];
/** Label for the jump link to what has no date, each kind by its own name and number, or null when there is nothing. */
export function undatedJumpLabel(items: ReadonlyArray<{ kind: string }>): string | null {
  if (items.length === 0) return null;
  const named = UNDATED.map(([one, many, kinds]) => ({ one, many, n: items.filter((i) => kinds.includes(i.kind)).length }));
  named.push({ one: "other thing", many: "other things", n: items.length - named.reduce((sum, { n }) => sum + n, 0) });
  const parts = named.filter(({ n }) => n).map(({ one, many, n }) => `${n.toLocaleString("en")} ${n === 1 ? one : many}`);
  return `${parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0]} ${items.length === 1 ? "has" : "have"} no date`;
}

/** Top summary sentence counting employers (never counting freelance), earliest year, and ongoing roles. */
export function timelineSummary(
  result: EmployerRowsResult,
  span: { first: number; last: number } | null,
): string {
  if (!span) {
    return "Nothing on file has a date yet, so there are no years to show. That does not mean nothing happened.";
  }
  const yearsText = span.first === span.last ? String(span.first) : `${span.first} to ${span.last}`;
  const datedFreelance = result.rows.some((r) => r.free && r.datedItems.length > 0);

  const employerStarts = result.rows
    .filter((r) => r.datedItems.length > 0 && r.startMs !== null)
    .map((r) => new Date(r.startMs!).getUTCFullYear());
  const sinceYear = employerStarts.length > 0 ? Math.min(...employerStarts) : span.first;

  const going: string[] = [];
  const disputed: string[] = [];
  for (const row of result.rows) {
    for (const item of row.datedItems) {
      if (item.end !== "ongoing" || item.kind === "employer") continue;
      const roleText = lowerFirst(item.name);
      const at = row.free || row.key.startsWith("solo:") ? "" : joinList(employersNamed(item, row.name));
      const said = at && at !== item.name ? `${roleText} at ${at}` : roleText;
      (result.disputedEnds.has(item.link) ? disputed : going).push(said);
    }
  }
  const goingSentence =
    (going.length > 0 ? ` Still going: ${joinList(going)}.` : "") +
    (disputed.length > 0 ? ` Sources differ on whether ${joinList(disputed)} ${disputed.length === 1 ? "is" : "are"} still going.` : "");

  if (result.employerCount > 0) {
    const countText = result.employerCount === 1 ? "One employer" : `${result.employerCount.toLocaleString("en")} employers`;
    return `${countText} with dates since ${sinceYear}${datedFreelance ? ", and freelance" : ""}.${goingSentence}`;
  }
  if (datedFreelance) {
    return `Freelance work with dates since ${sinceYear}.${goingSentence}`;
  }
  const alone = result.rows.flatMap((r) => r.datedItems);
  if (alone.length > 0) {
    // Work with no employer to name. Why there is none is said only where that is known.
    const roles = alone.filter((item) => item.kind === "role").length;
    const what = roles === 0 ? "project" : roles === alone.length ? "job" : "piece of work", n = alone.length;
    const many = what === "piece of work" ? "pieces of work" : `${what}s`;
    const missing = alone.every((item) => (item.presence?.employer ?? "none") === "none") ? `, ${n === 1 ? "employer" : "employers"} not on file` : "";
    return `${n === 1 ? `One ${what}` : `${n.toLocaleString("en")} ${many}`} with dates since ${sinceYear}${missing}.${goingSentence}`;
  }
  if (result.learned.length > 0) {
    return `School and certificates with dates, ${yearsText}.`;
  }
  return `What came up with dates, ${yearsText}.`;
}

/** Middle year focus for a timeline span `[first, last]` (UTC July 1 of the middle year). */
export function centerFocusForYears(first: number, last: number): number {
  const mid = Math.floor((first + last) / 2);
  return Date.UTC(mid, 6, 1);
}

/**
 * Returns the next focus timestamp when switching between Years, Months, and Days
 * while keeping the center year unchanged. Returns null when `next === current` (no-op).
 */
export function focusForScale(
  current: TimelineScale,
  next: TimelineScale,
  currentFocus: number,
): number | null {
  if (current === next) return null;
  return currentFocus;
}

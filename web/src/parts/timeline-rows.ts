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
  withdrawn?: boolean;
  confirmed?: boolean;
  confirmation?: string;
  saidByGigradar?: boolean;
  answer?: string;
  evidence?: number;
  held?: number;
  certificate?: { issuer?: string | null; credentialId?: string | null };
  free?: boolean;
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
}

const byNewestStart = <T extends TimelineSpanInput>(a: T, b: T): number => {
  const aStart = parseWhen(a.validFrom)?.t ?? null;
  const bStart = parseWhen(b.validFrom)?.t ?? null;
  if (aStart !== null && bStart !== null && bStart !== aStart) return bStart - aStart;
  if (aStart !== null && bStart === null) return -1;
  if (aStart === null && bStart !== null) return 1;
  return a.name.localeCompare(b.name, "en");
};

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
 */
export function employerRows<T extends TimelineSpanInput>(
  spans: readonly T[],
  options: { excludeLinks?: ReadonlySet<string> } = {},
): EmployerRowsResult<T> {
  const exclude = options.excludeLinks;
  const active = spans.filter((s) => !s.withdrawn && !(exclude && exclude.has(s.link)));

  const employerByNorm = new Map<string, T>();
  for (const item of active) {
    if (item.kind === "employer") {
      const norm = item.name.trim().toLowerCase();
      if (!employerByNorm.has(norm)) employerByNorm.set(norm, item);
    }
  }

  interface Bucket {
    key: string;
    name: string;
    free: boolean;
    countsAsEmployer: boolean;
    employerFact: T | null;
    roles: T[];
    projects: T[];
  }

  const buckets = new Map<string, Bucket>();
  const ensureBucket = (key: string, name: string, free: boolean, countsAsEmployer: boolean, employerFact: T | null): Bucket => {
    const existing = buckets.get(key);
    if (existing) {
      if (!existing.employerFact && employerFact) existing.employerFact = employerFact;
      return existing;
    }
    const created: Bucket = { key, name, free, countsAsEmployer, employerFact, roles: [], projects: [] };
    buckets.set(key, created);
    return created;
  };

  const learned: T[] = [];
  const undated: T[] = [];

  for (const item of active) {
    if (item.kind === "employer") continue;

    if (item.kind === "education" || item.kind === "certification") {
      if (parseWhen(item.validFrom)) learned.push(item);
      else undated.push(item);
      continue;
    }

    const empList = (item.employers ?? []).map((e) => e.trim()).filter(Boolean);
    if (empList.length > 1) {
      // Belongs to two employers: dates may mix two jobs, stays in tray.
      undated.push(item);
      continue;
    }

    if (item.kind === "role") {
      if (empList.length === 1) {
        const empName = empList[0]!;
        const free = Boolean(item.free) || isFreelanceName(empName);
        const key = free ? "free" : `emp:${empName.toLowerCase()}`;
        const displayName = free ? "Freelance" : empName;
        const empFact = employerByNorm.get(empName.toLowerCase()) ?? null;
        ensureBucket(key, displayName, free, !free, empFact).roles.push(item);
      } else {
        const free = Boolean(item.free) || isFreelanceName(item.name);
        if (free) {
          ensureBucket("free", "Freelance", true, false, employerByNorm.get("freelance") ?? null).roles.push(item);
        } else if (parseWhen(item.validFrom)) {
          ensureBucket(`solo:${item.link}`, item.name, false, true, null).roles.push(item);
        } else {
          undated.push(item);
        }
      }
      continue;
    }

    if (item.kind === "project") {
      if (empList.length === 1) {
        const empName = empList[0]!;
        const free = Boolean(item.free) || isFreelanceName(empName);
        const key = free ? "free" : `emp:${empName.toLowerCase()}`;
        const displayName = free ? "Freelance" : empName;
        const empFact = employerByNorm.get(empName.toLowerCase()) ?? null;
        ensureBucket(key, displayName, free, !free, empFact).projects.push(item);
      } else if (parseWhen(item.validFrom)) {
        ensureBucket(`solo:${item.link}`, item.name, false, false, null).projects.push(item);
      } else {
        undated.push(item);
      }
    }
  }

  // Also include employer facts that carry dates directly even when no separate role rows exist.
  for (const [norm, empFact] of employerByNorm) {
    const free = isFreelanceName(empFact.name);
    const key = free ? "free" : `emp:${norm}`;
    if (!buckets.has(key) && parseWhen(empFact.validFrom)) {
      ensureBucket(key, free ? "Freelance" : empFact.name, free, !free, empFact);
    }
  }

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
          : b.employerFact && parseWhen(b.employerFact.validFrom) !== null
            ? [b.employerFact]
            : [];

    const basis = datedItems.length > 0 ? datedItems : roles.length > 0 ? roles : projects;
    const ongoing = basis.some((x) => x.end === "ongoing") || b.employerFact?.end === "ongoing";

    let earliestMs: number | null = null;
    let fromIso: string | null = null;
    for (const item of basis) {
      const w = parseWhen(item.validFrom);
      if (w && (earliestMs === null || w.t < earliestMs)) {
        earliestMs = w.t;
        fromIso = item.validFrom;
      }
    }
    if (earliestMs === null && b.employerFact) {
      const w = parseWhen(b.employerFact.validFrom);
      if (w) {
        earliestMs = w.t;
        fromIso = b.employerFact.validFrom;
      }
    }

    let endMs: number | null = null;
    let toIso: string | null = null;
    if (ongoing) {
      toIso = "going";
    } else {
      const hasOpenEnd = basis.some((x) => x.validFrom && !x.validTo && x.end !== "ongoing");
      if (!hasOpenEnd) {
        for (const item of basis) {
          const e = parseEnd(item.validTo);
          if (e !== null && (endMs === null || e > endMs)) {
            endMs = e;
            toIso = item.validTo;
          }
        }
      }
    }

    const openLink = b.employerFact?.link ?? roles[0]?.link ?? projects[0]?.link ?? "";
    const linkSet = new Set<string>();
    if (b.employerFact) linkSet.add(b.employerFact.link);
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
      startMs: earliestMs,
      endMs,
      fromIso,
      toIso,
      roles,
      projects,
      datedItems,
      allLinks: [...linkSet],
    };
  });

  rows.sort(compareEmployerRows);
  learned.sort(byNewestStart);

  return {
    rows,
    learned,
    undated,
    employerCount: rows.filter((r) => r.countsAsEmployer && !r.free).length,
    hasFreelance: rows.some((r) => r.free),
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

  candidates.sort((a, b) => a.startMs - b.startMs || b.width - a.width || a.item.name.localeCompare(b.item.name, "en"));

  const lanesState: Array<Array<{ startMs: number; endMs: number; left: number; right: number }>> = [];
  const bars: LaidBar<T>[] = candidates.map((c) => {
    let lane = lanesState.findIndex((entries) =>
      entries.every((e) => {
        const timeDisjoint = c.startMs >= e.endMs || c.endMs <= e.startMs;
        const pxDisjoint = c.left >= e.right + BAR_HORIZ_GAP_PX || c.right + BAR_HORIZ_GAP_PX <= e.left;
        return timeDisjoint && pxDisjoint;
      }),
    );
    if (lane < 0) {
      lane = lanesState.length;
      lanesState.push([]);
    }
    lanesState[lane]!.push({ startMs: c.startMs, endMs: c.endMs, left: c.left, right: c.right });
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
          if (
            row.openLink === line.link ||
            row.allLinks.includes(line.link) ||
            (line.name && row.name.toLowerCase() === line.name.trim().toLowerCase())
          ) {
            return row.key;
          }
        }
      }
    }
  }
  return null;
}

const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en")} ${n === 1 ? one : many}`;

/** Top summary sentence counting employers (never counting freelance as an employer) and years. */
export function timelineSummary(
  result: EmployerRowsResult,
  span: { first: number; last: number } | null,
): string {
  if (!span) {
    return "Nothing on file has a date yet, so there are no years to show. That does not mean nothing happened.";
  }
  const yearsText = span.first === span.last ? String(span.first) : `${span.first} to ${span.last}`;
  const datedEmployers = result.rows.filter((r) => r.countsAsEmployer && !r.free && r.datedItems.length > 0).length;
  const datedFreelance = result.rows.some((r) => r.free && r.datedItems.length > 0);

  if (datedEmployers > 0 && datedFreelance) {
    return `${plural(datedEmployers, "employer", "employers")} and freelance work with dates, ${yearsText}.`;
  }
  if (datedEmployers > 0) {
    return `${plural(datedEmployers, "employer", "employers")} with dates, ${yearsText}.`;
  }
  if (datedFreelance) {
    return `Freelance work with dates, ${yearsText}.`;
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

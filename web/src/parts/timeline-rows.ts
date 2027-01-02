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
}

/**
 * Facts that must never appear on the drawn timeline (rows, list, table, counts, or axis span):
 * withdrawn, denied by the owner, or held-only.
 */
export function isExcludedFact(
  item: Pick<TimelineSpanInput, "withdrawn" | "answer" | "confirmation" | "confirmed" | "evidence" | "held" | "state">,
): boolean {
  if (item.withdrawn) return true;
  if (item.answer === "denied by the owner" || item.answer === "withdrawn") return true;
  if (item.confirmation === "denied") return true;
  if (item.state === "held") return true;
  if (!item.confirmed && (item.evidence ?? 0) === 0 && (item.held ?? 0) > 0) return true;
  return false;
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
 * Two distinct employer nodes with the same name remain two separate rows.
 */
export function employerRows<T extends TimelineSpanInput>(
  spans: readonly T[],
  options: { excludeLinks?: ReadonlySet<string> } = {},
): EmployerRowsResult<T> {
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
  const pendingByNorm = new Map<string, Array<{ item: T; displayName: string; target: "roles" | "projects" }>>();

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
        const norm = empName.toLowerCase();
        const free = Boolean(item.free) || isFreelanceName(empName);
        if (free) {
          ensureBucket("free", "Freelance", true, false, employersByNorm.get("freelance")?.[0] ?? null).roles.push(item);
        } else {
          const empFacts = employersByNorm.get(norm) ?? [];
          if (empFacts.length <= 1) {
            const empFact = empFacts[0] ?? null;
            const key = empFact ? `emp:${empFact.link}` : `emp-name:${norm}`;
            ensureBucket(key, empFact?.name ?? empName, false, true, empFact).roles.push(item);
          } else {
            const list = pendingByNorm.get(norm) ?? [];
            list.push({ item, displayName: empName, target: "roles" });
            pendingByNorm.set(norm, list);
          }
        }
      } else {
        const free = Boolean(item.free) || isFreelanceName(item.name);
        if (free) {
          ensureBucket("free", "Freelance", true, false, employersByNorm.get("freelance")?.[0] ?? null).roles.push(item);
        } else if (parseWhen(item.validFrom)) {
          // A role without an employer stands in its own row and is not counted as an employer.
          ensureBucket(`solo:${item.link}`, item.name, false, false, null).roles.push(item);
        } else {
          undated.push(item);
        }
      }
      continue;
    }

    if (item.kind === "project") {
      if (empList.length === 1) {
        const empName = empList[0]!;
        const norm = empName.toLowerCase();
        const free = Boolean(item.free) || isFreelanceName(empName);
        if (free) {
          ensureBucket("free", "Freelance", true, false, employersByNorm.get("freelance")?.[0] ?? null).projects.push(item);
        } else {
          const empFacts = employersByNorm.get(norm) ?? [];
          if (empFacts.length <= 1) {
            const empFact = empFacts[0] ?? null;
            const key = empFact ? `emp:${empFact.link}` : `emp-name:${norm}`;
            ensureBucket(key, empFact?.name ?? empName, false, true, empFact).projects.push(item);
          } else {
            const list = pendingByNorm.get(norm) ?? [];
            list.push({ item, displayName: empName, target: "projects" });
            pendingByNorm.set(norm, list);
          }
        }
      } else if (parseWhen(item.validFrom)) {
        ensureBucket(`solo:${item.link}`, item.name, false, false, null).projects.push(item);
      } else {
        undated.push(item);
      }
    }
  }

  // Assign roles/projects when multiple distinct employer facts share the same name.
  for (const [norm, pending] of pendingByNorm) {
    const empFacts = employersByNorm.get(norm)!;
    const empByLink = new Map(empFacts.map((e) => [e.link, e]));
    const unassigned: typeof pending = [];

    for (const entry of pending) {
      const explicitLink = entry.item.employerLinks?.find((l) => empByLink.has(l));
      if (explicitLink) {
        const ef = empByLink.get(explicitLink)!;
        const b = ensureBucket(`emp:${ef.link}`, ef.name, false, true, ef);
        b[entry.target].push(entry.item);
        continue;
      }
      // If employer facts carry their own dates, match by overlapping or closest start date.
      const datedEmps = empFacts.filter((ef) => parseWhen(ef.validFrom) !== null);
      const itemStart = parseWhen(entry.item.validFrom)?.t ?? null;
      if (datedEmps.length === empFacts.length && itemStart !== null) {
        let best = empFacts[0]!;
        let bestDist = Infinity;
        for (const ef of empFacts) {
          const efStart = parseWhen(ef.validFrom)!.t;
          const efEnd = ef.end === "ongoing" ? Number.MAX_SAFE_INTEGER : parseEnd(ef.validTo) ?? efStart + 365 * 86_400_000;
          const dist = itemStart >= efStart && itemStart < efEnd ? 0 : Math.min(Math.abs(itemStart - efStart), Math.abs(itemStart - efEnd));
          if (dist < bestDist) {
            bestDist = dist;
            best = ef;
          }
        }
        const b = ensureBucket(`emp:${best.link}`, best.name, false, true, best);
        b[entry.target].push(entry.item);
        continue;
      }
      unassigned.push(entry);
    }

    if (unassigned.length > 0) {
      // Group remaining dated items into disjoint time stays (earliest first) and distribute across the same-name employer facts.
      const datedEntries = unassigned
        .filter((e) => parseWhen(e.item.validFrom) !== null)
        .sort((a, b) => (parseWhen(a.item.validFrom)!.t - parseWhen(b.item.validFrom)!.t) || linkNum(a.item.link) - linkNum(b.item.link));
      const undatedEntries = unassigned.filter((e) => parseWhen(e.item.validFrom) === null);

      const stays: Array<{ endMs: number; entries: typeof pending }> = [];
      for (const entry of datedEntries) {
        const s = parseWhen(entry.item.validFrom)!.t;
        const e = entry.item.end === "ongoing" ? Number.MAX_SAFE_INTEGER : parseEnd(entry.item.validTo) ?? s + 30 * 86_400_000;
        const prev = stays.at(-1);
        if (prev && s <= prev.endMs) {
          prev.entries.push(entry);
          prev.endMs = Math.max(prev.endMs, e);
        } else {
          stays.push({ endMs: e, entries: [entry] });
        }
      }

      stays.forEach((stay, stayIdx) => {
        const ef = empFacts[Math.min(stayIdx, empFacts.length - 1)]!;
        const b = ensureBucket(`emp:${ef.link}`, ef.name, false, true, ef);
        for (const entry of stay.entries) b[entry.target].push(entry.item);
      });

      for (const entry of undatedEntries) {
        const ef = empFacts[0]!;
        const b = ensureBucket(`emp:${ef.link}`, ef.name, false, true, ef);
        b[entry.target].push(entry.item);
      }
    }
  }

  // Also include employer facts that carry dates directly even when no separate role rows exist.
  for (const empFacts of employersByNorm.values()) {
    for (const empFact of empFacts) {
      const free = isFreelanceName(empFact.name);
      const key = free ? "free" : `emp:${empFact.link}`;
      if (!buckets.has(key) && parseWhen(empFact.validFrom)) {
        ensureBucket(key, free ? "Freelance" : empFact.name, free, !free, empFact);
      }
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
    employerCount: rows.filter((r) => r.countsAsEmployer && !r.free && r.datedItems.length > 0).length,
    hasFreelance: rows.some((r) => r.free && r.datedItems.length > 0),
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
  options: { labelFootprint?: (item: T, geom: { aPx: number; bPx: number; isPoint: boolean; isOpenEnd: boolean; isOngoing: boolean; isYearOnlySpan: boolean }) => { left: number; right: number } } = {},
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

  const lanesState: Array<Array<{ startMs: number; endMs: number; left: number; right: number; footLeft: number; footRight: number }>> = [];
  const bars: LaidBar<T>[] = candidates.map((c) => {
    const foot = options.labelFootprint?.(c.item, {
      aPx: c.aPx,
      bPx: c.bPx,
      isPoint: c.isPoint,
      isOpenEnd: c.isOpenEnd,
      isOngoing: c.isOngoing,
      isYearOnlySpan: c.isYearOnlySpan,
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

/** Label for the top jump link to undated jobs and certificates, or null when none exist. */
export function undatedJumpLabel(items: ReadonlyArray<{ kind: string }>): string | null {
  if (items.length === 0) return null;
  const certs = items.filter((i) => i.kind === "certification").length;
  const jobs = items.length - certs;
  const noun =
    certs > 0 && jobs > 0
      ? "jobs and certificates"
      : certs > 0
        ? certs === 1
          ? "certificate"
          : "certificates"
        : jobs === 1
          ? "job"
          : "jobs";
  const verb = items.length === 1 ? "has" : "have";
  return `${items.length.toLocaleString("en")} ${noun} ${verb} no date`;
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
  const datedEmployers = result.rows.filter((r) => r.countsAsEmployer && !r.free && r.datedItems.length > 0);
  const datedFreelance = result.rows.some((r) => r.free && r.datedItems.length > 0);

  const employerStarts = result.rows
    .filter((r) => r.datedItems.length > 0 && r.startMs !== null)
    .map((r) => new Date(r.startMs!).getUTCFullYear());
  const sinceYear = employerStarts.length > 0 ? Math.min(...employerStarts) : span.first;

  const ongoingPhrases: string[] = [];
  for (const row of result.rows) {
    for (const item of row.datedItems) {
      if (item.end !== "ongoing") continue;
      const roleText = lowerFirst(item.name);
      if (row.free || row.key.startsWith("solo:")) ongoingPhrases.push(roleText);
      else ongoingPhrases.push(`${roleText} at ${row.name}`);
    }
  }
  const goingSentence = ongoingPhrases.length > 0 ? ` Still going: ${joinList(ongoingPhrases)}.` : "";

  if (datedEmployers.length > 0) {
    const countText = datedEmployers.length === 1 ? "One employer" : `${datedEmployers.length.toLocaleString("en")} employers`;
    return `${countText} with dates since ${sinceYear}${datedFreelance ? ", and freelance" : ""}.${goingSentence}`;
  }
  if (datedFreelance) {
    return `Freelance work with dates since ${sinceYear}.${goingSentence}`;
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

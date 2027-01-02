// What has no place in the years (rt-05): undated work and ties, projects known only from a repository, undated
// moments, and facts not tied to any work. Plain reads of twin.db: nothing here writes, and held or denied pieces
// never appear. Every fact on file stands in the years, in one tray, or in both with `alsoInYears: true` (counted once).
import type { DatabaseSync } from "node:sqlite";

import { factsShown } from "./fact-shown.ts";
import { certificateNameKey, sameCertificate } from "./certificates.ts";
import { themes } from "./connections.ts";
import { evidenceHolds, evidenceSetAside } from "./evidence-held.ts";
import { careerNodeKey, datesOfRow, severalEmployers, type CareerNodeKind } from "./graph/index.ts";
import { joinedInto } from "./joined.ts";
import { allSpans, type AllSpans, type Span } from "./spans.ts";
import { careerStateSnapshot, counted, factHidden } from "./state.ts";
import { relationOf, TieSchema, type TieEnd } from "./ties.ts";

export interface TrayRow {
  link: string;
  kind: string;
  name: string;
  why: string;
  alsoInYears?: true;
  /** Employer(s) of an undated role or project, when known. */
  who?: string;
  /** Known years of a repository-only project, when on file. */
  dates?: string;
  /** Waiting tie that the owner has not said yes to yet. */
  waiting?: true;
}

export interface Trays {
  undated: TrayRow[];
  untied: TrayRow[];
  projectsFromRepositories: TrayRow[];
}

export interface AccountedPieces {
  visibleFacts: string[];
  drawn: Set<string>;
  inTrays: Set<string>;
  carried: Set<string>;
  alsoInYears: Set<string>;
  missing: string[];
  doubleCounted: string[];
  total: number;
}

interface NodeRow {
  id: number;
  kind: CareerNodeKind;
  name: string;
  attributes: string;
  valid_from: string | null;
  valid_to: string | null;
  invalidated_at: string | null;
}

interface EvidenceRow {
  id: number;
  target: string;
  source_kind: string;
  source: string;
  stance: string | null;
}

const SKILL_KINDS: ReadonlySet<CareerNodeKind> = new Set(["skill", "concept", "methodology"]);
const WORK_TARGET_KINDS: ReadonlySet<CareerNodeKind> = new Set(["role", "project", "client", "employer", "education"]);
const INTERNAL_SUGGESTION_EVIDENCE = /^sosia:suggestion\/\d+$/;

const hasTable = (db: DatabaseSync, table: string): boolean =>
  Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table));

const parseObject = (json: string): Record<string, unknown> | null => {
  try {
    const parsed = JSON.parse(json) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};

const factLink = (id: number): string => `sosia:fact/${id}`;

const formatYears = (from: string | null, to: string | null, end: "known" | "ongoing" | "unknown"): string | undefined => {
  if (!from) return undefined;
  const a = from.slice(0, 4);
  if (to) {
    const b = to.slice(0, 4);
    return a === b ? a : `${a}–${b}`;
  }
  return end === "ongoing" ? `${a}–present` : a;
};

const joinNames = (names: string[]): string | undefined => {
  const unique = [...new Set(names)].sort((a, b) => a.localeCompare(b, "en"));
  if (!unique.length) return undefined;
  if (unique.length === 1) return unique[0];
  if (unique.length === 2) return `${unique[0]} and ${unique[1]}`;
  return `${unique.slice(0, -1).join(", ")} and ${unique.at(-1)}`;
};

const compareRows = (a: TrayRow, b: TrayRow): number =>
  a.name.localeCompare(b.name, "en") || a.why.localeCompare(b.why, "en") || (a.link < b.link ? -1 : a.link > b.link ? 1 : 0);

const tieRelKey = (relation: string): string => (relation === "practiced_in" ? "uses_skill" : relation);

/** Visible fact IDs referenced by any schema-valid, non-held waiting tie suggestion (near or far end), excluding ties whose other end is denied/withdrawn on file or whose edge was denied. Held facts are invisible (non-interference). */
function waitingTiedNodeIds(
  db: DatabaseSync,
  holds: (source: string) => string | null,
  unheldNodes: readonly NodeRow[],
  visibleIds: ReadonlySet<number>,
  employerKeys: ReadonlyMap<string, number>,
  employersByNode: ReadonlyMap<number, ReadonlySet<number>>,
  deniedTieEdges: ReadonlySet<string>,
  datesByNode: ReadonlyMap<number, ReturnType<typeof datesOfRow>>,
  several: (id: number) => boolean,
): Set<number> {
  const found = new Set<number>();
  if (!hasTable(db, "suggestions")) return found;
  const rows = db
    .prepare("SELECT from_source, what, NULLIF(sources, '[]') AS sources FROM suggestions WHERE state = 'waiting' AND (instr(what, '\"tie\"') OR instr(what, '\\u'))")
    .all() as Array<{ from_source: string; what: string; sources: string | null }>;
  if (!rows.length) return found;

  const endKey = (kind: CareerNodeKind, name: string): string =>
    `${kind}|${kind === "certification" ? certificateNameKey(name) : careerNodeKey(kind, name)}`;

  const nodeById = new Map<number, NodeRow>(unheldNodes.map((n) => [n.id, n]));
  const resolvedEmployerKeys = new Map<string, number>(employerKeys);
  const nodesByKey = new Map<string, NodeRow[]>();
  const addByKey = (key: string, node: NodeRow): void => {
    const list = nodesByKey.get(key);
    if (list) list.push(node);
    else nodesByKey.set(key, [node]);
  };
  for (const node of unheldNodes) {
    if (node.invalidated_at !== null) {
      const keptId = joinedInto(db, node.id);
      if (keptId !== null) {
        const kept = nodeById.get(keptId);
        if (kept) {
          addByKey(endKey(node.kind, node.name), kept);
          if (node.kind === "employer" && visibleIds.has(kept.id)) {
            const aliasKey = careerNodeKey("employer", node.name);
            if (!resolvedEmployerKeys.has(aliasKey)) resolvedEmployerKeys.set(aliasKey, kept.id);
          }
        }
        continue;
      }
    }
    addByKey(endKey(node.kind, node.name), node);
    if (node.kind === "employer" && visibleIds.has(node.id) && node.attributes.includes("aliases")) {
      const attrs = parseObject(node.attributes);
      if (attrs && Array.isArray(attrs.aliases)) {
        for (const alias of attrs.aliases) {
          if (typeof alias === "string" && alias.trim()) {
            addByKey(`employer|${careerNodeKey("employer", alias)}`, node);
          }
        }
      }
    }
  }

  const attrCache = new Map<number, Record<string, unknown> | null>();
  const attrsOf = (node: NodeRow): Record<string, unknown> | null => {
    if (!attrCache.has(node.id)) attrCache.set(node.id, parseObject(node.attributes));
    return attrCache.get(node.id)!;
  };

  const matchEnd = (end: TieEnd): { visible: NodeRow[]; denied: boolean } => {
    const key = endKey(end.kind, end.name);
    const raw = nodesByKey.get(key) ?? [];
    const seen = new Set<number>();
    const candidates: NodeRow[] = [];
    for (const node of raw) {
      if (!seen.has(node.id)) {
        seen.add(node.id);
        candidates.push(node);
      }
    }
    if (end.kind === "employer") {
      const mapped = resolvedEmployerKeys.get(careerNodeKey("employer", end.name));
      if (mapped !== undefined && !seen.has(mapped)) {
        const emp = nodeById.get(mapped);
        if (emp) {
          seen.add(emp.id);
          candidates.push(emp);
        }
      }
    }
    if (!candidates.length) return { visible: [], denied: false };

    const filtered = candidates.filter((node) => {
      if (end.kind === "certification" && (end.issuer || end.credentialId || end.from)) {
        const attrs = attrsOf(node);
        const dates = datesByNode.get(node.id) ?? datesOfRow(node, several);
        const wanted = {
          name: end.name,
          ...(end.from ? { from: end.from } : {}),
          ...(end.issuer ? { issuer: end.issuer } : {}),
          ...(end.credentialId ? { credentialId: end.credentialId } : {}),
        };
        const onFile = {
          name: node.name,
          ...(typeof attrs?.issuer === "string" && attrs.issuer.trim() ? { issuer: attrs.issuer.trim() } : {}),
          ...(typeof attrs?.credentialId === "string" && attrs.credentialId.trim() ? { credentialId: attrs.credentialId.trim() } : {}),
          ...(dates.from ? { from: dates.from } : {}),
          ...(dates.to ? { to: dates.to } : {}),
        };
        return sameCertificate(wanted, onFile);
      }
      if (end.employer) {
        const wantedEmpKey = careerNodeKey("employer", end.employer);
        const wantedEmpId = resolvedEmployerKeys.get(wantedEmpKey);
        const emps = employersByNode.get(node.id);
        if (emps && emps.size > 0) {
          const matchesEmp = [...emps].some((empId) => {
            if (wantedEmpId !== undefined && empId === wantedEmpId) return true;
            const emp = nodeById.get(empId);
            return Boolean(emp && careerNodeKey("employer", emp.name) === wantedEmpKey);
          });
          if (!matchesEmp) return false;
        } else {
          const attrs = attrsOf(node);
          if (typeof attrs?.suggestionEmployer === "string" && attrs.suggestionEmployer.trim()) {
            const sugKey = careerNodeKey("employer", attrs.suggestionEmployer);
            const sugEmpId = resolvedEmployerKeys.get(sugKey);
            if (sugKey !== wantedEmpKey && (wantedEmpId === undefined || sugEmpId !== wantedEmpId)) return false;
          }
        }
      }
      if (end.from && end.kind !== "certification") {
        const dates = datesByNode.get(node.id) ?? datesOfRow(node, several);
        if (dates.from && !dates.from.startsWith(end.from) && !end.from.startsWith(dates.from)) return false;
      }
      return true;
    });

    if (!filtered.length) return { visible: [], denied: false };
    const visible = filtered.filter((n) => visibleIds.has(n.id));
    return { visible, denied: visible.length === 0 };
  };

  const record = (obj: Record<string, unknown> | null): void => {
    if (!obj || obj.do !== "tie") return;
    const parsed = TieSchema.safeParse(obj);
    if (!parsed.success) return;
    const tie = parsed.data;
    const rel = relationOf(tie.kind, tie.to.kind);
    if (!rel) return;
    const near = matchEnd({ kind: tie.kind, name: tie.name, ...(tie.employer ? { employer: tie.employer } : {}) });
    const far = matchEnd(tie.to);
    if (near.denied || far.denied) return;
    if (near.visible.length > 0 && far.visible.length > 0) {
      const relKey = tieRelKey(rel.relation);
      for (const n of near.visible) {
        for (const f of far.visible) {
          if (deniedTieEdges.has(`${relKey}|${n.id}|${f.id}`)) continue;
          found.add(n.id);
          found.add(f.id);
        }
      }
      return;
    }
    for (const node of near.visible) found.add(node.id);
    for (const node of far.visible) found.add(node.id);
  };

  for (const row of rows) {
    if (row.sources === null) {
      if (holds(row.from_source) !== null) continue;
      record(parseObject(row.what));
      continue;
    }
    let parsedSources: unknown;
    try {
      parsedSources = JSON.parse(row.sources);
    } catch {
      continue;
    }
    if (!Array.isArray(parsedSources) || !parsedSources.length) {
      if (holds(row.from_source) !== null) continue;
      record(parseObject(row.what));
      continue;
    }
    const items = parsedSources.filter((s): s is { source: string; change?: unknown } => Boolean(s && typeof s === "object" && typeof (s as { source?: unknown }).source === "string"));
    const free = items.filter((s) => holds(s.source) === null);
    if (!free.length) continue;
    if (free.length === items.length) {
      record(parseObject(row.what));
    } else {
      for (const one of free) {
        if (one.change && typeof one.change === "object" && !Array.isArray(one.change)) record(one.change as Record<string, unknown>);
      }
    }
  }
  return found;
}

function computeTrays(db: DatabaseSync, precomputed?: AllSpans): { trays: Trays; accounted: AccountedPieces } {
  const snapshot = careerStateSnapshot(db);
  const several = severalEmployers(db);
  const all = precomputed ?? allSpans(db);
  const themeList = themes(db);
  const aside = evidenceSetAside(db);
  const evHeld = evidenceHolds(db, snapshot.holds);

  const told = factsShown(db, { evHolds: evHeld, aside });
  const allNodes = (db
    .prepare("SELECT id, kind, name, attributes, valid_from, valid_to, invalidated_at FROM career_nodes ORDER BY id")
    .all() as unknown as NodeRow[]).map((node) => told.dates(node));

  const byId = new Map<number, NodeRow>();
  const visibleNodes: NodeRow[] = [];
  const visibleIds = new Set<number>();
  const unheldNodes: NodeRow[] = [];
  const heldIds = new Set<number>();

  for (const node of allNodes) {
    byId.set(node.id, node);
    const state = node.invalidated_at !== null ? "denied" : snapshot.nodeStates({ nodeId: node.id }).state;
    if (node.invalidated_at === null && factHidden(snapshot.nodeStates, node.id)) {
      heldIds.add(node.id);
    } else {
      unheldNodes.push(node);
      if (state !== "denied") {
        visibleNodes.push(node);
        visibleIds.add(node.id);
      }
    }
  }

  // Employer alias lookup among live visible employers (matching src/spans.ts).
  const employerKeys = new Map<string, number>();
  for (const node of visibleNodes) {
    if (node.kind !== "employer") continue;
    const key = careerNodeKey("employer", node.name);
    if (!employerKeys.has(key)) employerKeys.set(key, node.id);
    if (node.attributes.includes("aliases")) {
      const attrs = parseObject(node.attributes);
      if (attrs && Array.isArray(attrs.aliases)) {
        for (const alias of attrs.aliases) {
          if (typeof alias !== "string") continue;
          const aliasKey = careerNodeKey("employer", alias);
          if (!employerKeys.has(aliasKey)) employerKeys.set(aliasKey, node.id);
        }
      }
    }
  }

  // Standing node evidence for repository-only project detection.
  const projectEvidence = new Map<number, EvidenceRow[]>();
  const evRows = db
    .prepare("SELECT id, target, source_kind, source, stance FROM career_evidence WHERE target >= 'node:' AND target < 'node;'")
    .all() as unknown as EvidenceRow[];
  for (const row of evRows) {
    if (!row.target.startsWith("node:")) continue;
    const id = Number(row.target.slice(5));
    if (!visibleIds.has(id) || byId.get(id)?.kind !== "project") continue;
    if (aside.has(Number(row.id)) || evHeld({ id: Number(row.id), source: row.source }) !== null) continue;
    if (row.stance === "denies") continue;
    if (row.source_kind === "owner" && INTERNAL_SUGGESTION_EVIDENCE.test(row.source)) continue;
    const list = projectEvidence.get(id);
    if (list) list.push(row);
    else projectEvidence.set(id, [row]);
  }

  const repoProjectIds = new Set<number>();
  for (const [id, list] of projectEvidence) {
    if (list.length > 0 && list.every((ev) => ev.source_kind === "repo" || ev.source.startsWith("sosia:commit/"))) {
      repoProjectIds.add(id);
    }
  }

  // Visible edges between visible nodes.
  const showsEdge = (edgeId: number): boolean => {
    const stated = snapshot.edgeStates.get(edgeId);
    return Boolean(stated && (counted(stated) || stated.state === "waits"));
  };
  const deniedEdge = (edgeId: number): boolean => snapshot.edgeStates.get(edgeId)?.state === "denied";

  const employersByNode = new Map<number, Set<number>>();
  const allUnheldEmployersByNode = new Map<number, Set<number>>();
  const workEdgesByNode = new Set<number>();
  const deniedEmployerPairs = new Set<string>();
  const deniedTieEdges = new Set<string>();

  for (const edge of snapshot.edges) {
    const a = byId.get(edge.a);
    const b = byId.get(edge.b);
    if (!a || !b) continue;
    const edgeState = snapshot.edgeStates.get(edge.id)?.state;
    if (!heldIds.has(edge.a) && !heldIds.has(edge.b) && edgeState !== "held" && edgeState !== "denied") {
      if (b.kind === "employer" && a.kind !== "employer" && (edge.relation === "role_at" || edge.relation === "part_of")) {
        let set = allUnheldEmployersByNode.get(edge.a);
        if (!set) allUnheldEmployersByNode.set(edge.a, (set = new Set()));
        set.add(edge.b);
      } else if (a.kind === "employer" && b.kind !== "employer" && (edge.relation === "role_at" || edge.relation === "part_of")) {
        let set = allUnheldEmployersByNode.get(edge.b);
        if (!set) allUnheldEmployersByNode.set(edge.b, (set = new Set()));
        set.add(edge.a);
      }
    }
    if (deniedEdge(edge.id)) {
      const relKey = tieRelKey(edge.relation);
      deniedTieEdges.add(`${relKey}|${edge.a}|${edge.b}`);
      deniedTieEdges.add(`${relKey}|${edge.b}|${edge.a}`);
      if (b.kind === "employer") deniedEmployerPairs.add(`${edge.a}|${edge.b}`);
      if (a.kind === "employer") deniedEmployerPairs.add(`${edge.b}|${edge.a}`);
      continue;
    }
    if (!visibleIds.has(edge.a) || !visibleIds.has(edge.b) || !showsEdge(edge.id)) continue;

    if (b.kind === "employer" && a.kind !== "employer") {
      let set = employersByNode.get(edge.a);
      if (!set) employersByNode.set(edge.a, (set = new Set()));
      set.add(edge.b);
    } else if (a.kind === "employer" && b.kind !== "employer") {
      let set = employersByNode.get(edge.b);
      if (!set) employersByNode.set(edge.b, (set = new Set()));
      set.add(edge.a);
    }

    if (WORK_TARGET_KINDS.has(b.kind)) workEdgesByNode.add(edge.a);
    if (WORK_TARGET_KINDS.has(a.kind)) workEdgesByNode.add(edge.b);
    if (edge.relation === "evidenced_by" || edge.relation === "practiced_in" || edge.relation === "uses_skill") {
      workEdgesByNode.add(edge.a);
      workEdgesByNode.add(edge.b);
    }
  }

  // Fallback employer stored in suggestion attributes for roles and projects (matches src/spans.ts).
  for (const node of visibleNodes) {
    if ((node.kind !== "role" && node.kind !== "project") || employersByNode.has(node.id)) continue;
    if (!node.attributes.includes("suggestionEmployer")) continue;
    const attrs = parseObject(node.attributes);
    if (!attrs) continue;
    const empId =
      typeof attrs.suggestionEmployerId === "number"
        ? attrs.suggestionEmployerId
        : typeof attrs.suggestionEmployer === "string"
          ? employerKeys.get(careerNodeKey("employer", attrs.suggestionEmployer))
          : undefined;
    if (empId !== undefined && visibleIds.has(empId) && byId.get(empId)?.kind === "employer" && !deniedEmployerPairs.has(`${node.id}|${empId}`)) {
      employersByNode.set(node.id, new Set([empId]));
      workEdgesByNode.add(node.id);
    }
  }

  // Spans (drawn and undrawn, including waiting ties).
  const drawnSpanSkillIds = new Set<number>();
  const drawnSpanWorkIds = new Set<number>();
  const anySpanSkillIds = new Set<number>();
  const anySpanWorkIds = new Set<number>();
  const undrawnSpanSkillIds = new Set<number>();
  const undrawnSpanWorkIds = new Set<number>();
  const undrawnSpans: Span[] = [];

  for (const span of [...all.spans, ...all.undrawn, ...all.waiting]) {
    if (span.skill > 0) anySpanSkillIds.add(span.skill);
    if (span.work > 0) anySpanWorkIds.add(span.work);
    if (span.draw === "none") {
      undrawnSpans.push(span);
      if (span.skill > 0) undrawnSpanSkillIds.add(span.skill);
      if (span.work > 0) undrawnSpanWorkIds.add(span.work);
    } else {
      if (span.skill > 0) drawnSpanSkillIds.add(span.skill);
      if (span.work > 0) drawnSpanWorkIds.add(span.work);
    }
  }

  // Dated themes ("What came up").
  const drawnThemeIds = new Set<number>();
  for (const theme of themeList) {
    if (theme.first !== null && theme.link.startsWith("sosia:fact/")) {
      const id = Number(theme.link.slice(11));
      if (visibleIds.has(id)) drawnThemeIds.add(id);
    }
  }

  // Dates for every visible node.
  const datesByNode = new Map<number, ReturnType<typeof datesOfRow>>();
  for (const node of visibleNodes) datesByNode.set(node.id, datesOfRow(node, several));

  // Waiting tie suggestions for every schema-valid tie (near and far ends).
  const waitingTiedIds = waitingTiedNodeIds(
    db,
    snapshot.holds,
    unheldNodes,
    visibleIds,
    employerKeys,
    allUnheldEmployersByNode,
    deniedTieEdges,
    datesByNode,
    several,
  );

  // Drawn in "What you did".
  const drawnDidIds = new Set<number>();
  for (const node of visibleNodes) {
    if (node.kind === "role" || node.kind === "education" || node.kind === "certification" || (node.kind === "project" && !repoProjectIds.has(node.id))) {
      if (datesByNode.get(node.id)!.from !== null) drawnDidIds.add(node.id);
    }
  }

  // Employers represented by drawn works/spans vs carried by undated works/ties.
  const drawnEmployerIds = new Set<number>();
  const undatedEmployerCarrierIds = new Set<number>();
  for (const id of drawnSpanWorkIds) {
    if (byId.get(id)?.kind === "employer") drawnEmployerIds.add(id);
    for (const empId of employersByNode.get(id) ?? []) drawnEmployerIds.add(empId);
  }
  for (const id of drawnDidIds) {
    for (const empId of employersByNode.get(id) ?? []) drawnEmployerIds.add(empId);
  }
  for (const node of visibleNodes) {
    if (node.kind === "employer" || repoProjectIds.has(node.id)) continue;
    if (drawnDidIds.has(node.id) || drawnSpanWorkIds.has(node.id)) continue;
    for (const empId of employersByNode.get(node.id) ?? []) {
      if (!drawnEmployerIds.has(empId)) undatedEmployerCarrierIds.add(empId);
    }
  }
  for (const id of undrawnSpanWorkIds) {
    if (byId.get(id)?.kind === "employer" && !drawnEmployerIds.has(id)) undatedEmployerCarrierIds.add(id);
    for (const empId of employersByNode.get(id) ?? []) {
      if (!drawnEmployerIds.has(empId)) undatedEmployerCarrierIds.add(empId);
    }
  }

  const hasEmployerEdge = (id: number): boolean => (employersByNode.get(id)?.size ?? 0) > 0;
  const hasAnyTie = (node: NodeRow): boolean =>
    anySpanSkillIds.has(node.id) ||
    anySpanWorkIds.has(node.id) ||
    workEdgesByNode.has(node.id) ||
    waitingTiedIds.has(node.id);

  const whoOf = (id: number): string | undefined => {
    const empIds = employersByNode.get(id);
    if (!empIds || empIds.size === 0) return undefined;
    return joinNames([...empIds].map((empId) => byId.get(empId)!.name));
  };

  // ---- Build trays & accounting sets ----
  const undatedWork: TrayRow[] = [];
  const untied: TrayRow[] = [];
  const projectsFromRepositories: TrayRow[] = [];

  const drawnLinks = new Set<string>();
  const carriedLinks = new Set<string>();
  const trayDirectCounts = new Map<string, number>();
  const inTraysLinks = new Set<string>();
  const alsoInYearsLinks = new Set<string>();

  const recordDirectTray = (link: string, also?: true): void => {
    inTraysLinks.add(link);
    trayDirectCounts.set(link, (trayDirectCounts.get(link) ?? 0) + 1);
    if (also) alsoInYearsLinks.add(link);
  };

  for (const node of visibleNodes) {
    const link = factLink(node.id);
    const dates = datesByNode.get(node.id)!;

    if (node.kind === "role") {
      if (drawnDidIds.has(node.id)) {
        drawnLinks.add(link);
      } else {
        const empIds = employersByNode.get(node.id);
        const isMulti = several(node.id) || (empIds?.size ?? 0) > 1;
        const who = whoOf(node.id);
        undatedWork.push({
          link,
          kind: "role",
          name: node.name,
          why: isMulti ? "it belongs to two employers, so its dates may come from two jobs" : "no date in any source",
          ...(who ? { who } : {}),
        });
        recordDirectTray(link);
      }
      continue;
    }

    if (node.kind === "project") {
      const tied = hasEmployerEdge(node.id) || hasAnyTie(node);
      if (repoProjectIds.has(node.id)) {
        const formatted = formatYears(dates.from, dates.to, dates.end);
        projectsFromRepositories.push({
          link,
          kind: "project",
          name: node.name,
          why: "known only from a repository",
          ...(formatted ? { dates: formatted } : {}),
        });
        recordDirectTray(link);
      } else if (drawnDidIds.has(node.id)) {
        drawnLinks.add(link);
        if (!tied) {
          untied.push({
            link,
            kind: "project",
            name: node.name,
            why: "no source ties it to an employer; also in the years",
            alsoInYears: true,
          });
          recordDirectTray(link, true);
        }
      } else if (tied) {
        const who = whoOf(node.id);
        undatedWork.push({
          link,
          kind: "project",
          name: node.name,
          why: "no date in any source",
          ...(who ? { who } : {}),
        });
        recordDirectTray(link);
      } else {
        untied.push({
          link,
          kind: "project",
          name: node.name,
          why: "no source ties it to an employer",
        });
        recordDirectTray(link);
      }
      continue;
    }

    if (node.kind === "education") {
      if (drawnDidIds.has(node.id)) {
        drawnLinks.add(link);
      } else {
        undatedWork.push({
          link,
          kind: "education",
          name: node.name,
          why: "no date in any source",
        });
        recordDirectTray(link);
      }
      continue;
    }

    if (node.kind === "certification") {
      const tied = hasAnyTie(node) || hasEmployerEdge(node.id);
      if (drawnDidIds.has(node.id)) {
        drawnLinks.add(link);
        if (!tied) {
          untied.push({
            link,
            kind: "certification",
            name: node.name,
            why: "no source ties it to any work; also in the years",
            alsoInYears: true,
          });
          recordDirectTray(link, true);
        }
      } else if (tied) {
        const who = whoOf(node.id);
        undatedWork.push({
          link,
          kind: "certification",
          name: node.name,
          why: "no date in any source",
          ...(who ? { who } : {}),
        });
        recordDirectTray(link);
      } else {
        untied.push({
          link,
          kind: "certification",
          name: node.name,
          why: "no source ties it to any work",
        });
        recordDirectTray(link);
      }
      continue;
    }

    if (SKILL_KINDS.has(node.kind)) {
      const tied = hasAnyTie(node) || hasEmployerEdge(node.id);
      const inDrawnSpan = drawnSpanSkillIds.has(node.id);
      const inDrawnTheme = drawnThemeIds.has(node.id);
      if (inDrawnSpan) {
        drawnLinks.add(link);
      } else if (!tied) {
        if (inDrawnTheme) {
          drawnLinks.add(link);
          untied.push({
            link,
            kind: node.kind,
            name: node.name,
            why: "no source ties it to any work; also in the years",
            alsoInYears: true,
          });
          recordDirectTray(link, true);
        } else {
          untied.push({
            link,
            kind: node.kind,
            name: node.name,
            why: "no source ties it to any work",
          });
          recordDirectTray(link);
        }
      } else if (inDrawnTheme) {
        drawnLinks.add(link);
      } else if (undrawnSpanSkillIds.has(node.id)) {
        // Represented by its undrawn tie row(s) in `undated` below.
        inTraysLinks.add(link);
      } else {
        const who = whoOf(node.id);
        undatedWork.push({
          link,
          kind: node.kind,
          name: node.name,
          why: "no date in any source",
          ...(who ? { who } : {}),
        });
        recordDirectTray(link);
      }
      continue;
    }

    if (node.kind === "client") {
      if (drawnSpanWorkIds.has(node.id)) {
        drawnLinks.add(link);
      } else if (hasAnyTie(node) || hasEmployerEdge(node.id)) {
        const who = whoOf(node.id);
        undatedWork.push({
          link,
          kind: "client",
          name: node.name,
          why: "no date in any source",
          ...(who ? { who } : {}),
        });
        recordDirectTray(link);
      } else {
        untied.push({
          link,
          kind: "client",
          name: node.name,
          why: "no source ties it to any work",
        });
        recordDirectTray(link);
      }
      continue;
    }

    if (node.kind === "employer") {
      if (drawnEmployerIds.has(node.id)) {
        drawnLinks.add(link);
      } else if (undatedEmployerCarrierIds.has(node.id)) {
        carriedLinks.add(link);
      } else {
        undatedWork.push({
          link,
          kind: "employer",
          name: node.name,
          why: "no date in any source",
        });
        recordDirectTray(link);
      }
      continue;
    }

    // Remaining kinds: domain, coursework, deployment, outcome, milestone.
    if (drawnThemeIds.has(node.id)) {
      drawnLinks.add(link);
    } else if (hasAnyTie(node) || hasEmployerEdge(node.id)) {
      const who = whoOf(node.id);
      undatedWork.push({
        link,
        kind: node.kind,
        name: node.name,
        why: "no date in any source",
        ...(who ? { who } : {}),
      });
      recordDirectTray(link);
    } else {
      untied.push({
        link,
        kind: node.kind,
        name: node.name,
        why: "no source ties it to any work",
      });
      recordDirectTray(link);
    }
  }

  // Undrawn ties: work whose years are not on file.
  const undrawnTieRows: TrayRow[] = undrawnSpans.map((span) => {
    const skillName = all.names.get(span.skill) ?? "Unnamed skill";
    const rowLink = span.paper ?? (span.skill > 0 ? factLink(span.skill) : span.via);
    return {
      link: rowLink,
      kind: "tie",
      name: skillName,
      why: `used at ${span.viaName}, ${span.datesHeld ? "years not shown" : "years not on file"}`,
      ...(span.state === "waits" ? { waiting: true as const } : {}),
    };
  });

  // Undated moments from `themes(db)` (already filters held recordings/papers/evidence);
  // filter against `visibleIds` so held or denied themes never leak their names here.
  const undatedMomentMap = new Map<string, { source: string; themes: string[] }>();
  for (const theme of themeList) {
    if (!theme.link.startsWith("sosia:fact/") || !visibleIds.has(Number(theme.link.slice(11)))) continue;
    for (const moment of theme.moments) {
      if (moment.date !== null) continue;
      const entry = undatedMomentMap.get(moment.link) ?? { source: moment.source, themes: [] };
      if (!entry.themes.includes(theme.name)) entry.themes.push(theme.name);
      undatedMomentMap.set(moment.link, entry);
    }
  }

  const recordingTitles = new Map<number, string>();
  const documentNames = new Map<number, string>();
  if (undatedMomentMap.size > 0) {
    const recIds = new Set<number>();
    const docIds = new Set<number>();
    for (const { source } of undatedMomentMap.values()) {
      if (source.startsWith("sosia:recording/")) recIds.add(Number(source.slice(16)));
      else if (source.startsWith("sosia:document/")) docIds.add(Number(source.slice(15)));
    }
    if (recIds.size > 0 && hasTable(db, "episodes")) {
      const rows = db
        .prepare("SELECT id, title FROM episodes WHERE id IN (SELECT value FROM json_each(?))")
        .all(JSON.stringify([...recIds])) as Array<{ id: number; title: string | null }>;
      for (const r of rows) if (r.title?.trim()) recordingTitles.set(Number(r.id), r.title.trim());
    }
    if (docIds.size > 0 && hasTable(db, "documents")) {
      const rows = db
        .prepare("SELECT id, name FROM documents WHERE id IN (SELECT value FROM json_each(?))")
        .all(JSON.stringify([...docIds])) as Array<{ id: number; name: string | null }>;
      for (const r of rows) if (r.name?.trim()) documentNames.set(Number(r.id), r.name.trim());
    }
  }

  const momentRows: TrayRow[] = [];
  for (const [link, { source, themes: themeNames }] of undatedMomentMap) {
    let name: string;
    if (source.startsWith("sosia:recording/")) {
      name = recordingTitles.get(Number(source.slice(16))) ?? "A recording";
    } else if (source.startsWith("sosia:document/")) {
      name = documentNames.get(Number(source.slice(15))) ?? source;
    } else {
      name = source;
    }
    momentRows.push({
      link,
      kind: "moment",
      name,
      why: themeNames.length ? `${themeNames.join(", ")} — no date in any source` : "no date in any source",
    });
  }

  undatedWork.sort(compareRows);
  undrawnTieRows.sort(compareRows);
  momentRows.sort(compareRows);
  untied.sort(compareRows);
  projectsFromRepositories.sort(compareRows);

  const visibleFacts = visibleNodes.map((n) => factLink(n.id));
  const missing: string[] = [];
  const doubleCounted: string[] = [];
  const union = new Set<string>();

  for (const link of visibleFacts) {
    const inDrawn = drawnLinks.has(link);
    const inTray = inTraysLinks.has(link);
    const isCarried = carriedLinks.has(link);
    const directCount = trayDirectCounts.get(link) ?? 0;
    const isAlso = alsoInYearsLinks.has(link);

    if (!inDrawn && !inTray && !isCarried) {
      missing.push(link);
    } else {
      union.add(link);
    }
    if (directCount > 1 || (inDrawn && directCount > 0 && !isAlso) || (isCarried && (inDrawn || directCount > 0))) {
      doubleCounted.push(link);
    }
  }

  return {
    trays: {
      undated: [...undatedWork, ...undrawnTieRows, ...momentRows],
      untied,
      projectsFromRepositories,
    },
    accounted: {
      visibleFacts,
      drawn: drawnLinks,
      inTrays: inTraysLinks,
      carried: carriedLinks,
      alsoInYears: alsoInYearsLinks,
      missing,
      doubleCounted,
      total: union.size,
    },
  };
}

/**
 * Everything on file that does not have a single place in the years:
 * - `undated`: work without a usable date, ties to jobs whose years are not on file, and undated moments.
 * - `untied`: facts with no tie and no employer edge (certificates/projects drawn in years carry `alsoInYears: true`).
 * - `projectsFromRepositories`: projects whose only sources are repositories (not drawn in the chart).
 */
export function trays(db: DatabaseSync, spans?: AllSpans): Trays {
  return computeTrays(db, spans).trays;
}

/**
 * Accounting breakdown of every visible fact on file across drawn pieces and trays, so tests can prove
 * zero missing and zero double-counted across every CareerNodeKind.
 */
export function accountedPieces(db: DatabaseSync): AccountedPieces {
  return computeTrays(db).accounted;
}

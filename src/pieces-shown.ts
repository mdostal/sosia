// What the forms "Say where" and "These two are one" may show of a piece (rt-85): its name, its years, its employer and
// its ties. The one place that decides it for both: a piece only a held paper gives is not here, a tie only a held paper
// gives is not listed, and years are left out as long as any paper of that very piece is held, for they may be that
// paper's. Reads only.
import type { DatabaseSync } from "node:sqlite";

import { datesOfRow, severalEmployers } from "./graph/store.ts";
import type { CareerNodeKind } from "./graph/index.ts";
import { evidenceHolds } from "./held.ts";
import { listFacts } from "./owner.ts";
import { sourceHolds } from "./recording-hold.ts";
import { edgesShown, factHidden, statesFor, type PieceState } from "./state.ts";
import { relationOf } from "./ties.ts";

/** "going": still going on. Null: not on file, or not shown. */
export interface Years {
  from: string | null;
  to: string | null;
}
export interface ShownPiece extends Years {
  id: number;
  link: string;
  kind: CareerNodeKind;
  name: string;
}
export interface ShownTie extends ShownPiece {
  edge: number;
  relation: string;
  state: PieceState;
}
/** A place to choose: an employer with the titles held there, a job whose employer is not shown, a project or a client. */
export interface Place extends ShownPiece {
  titles?: string[];
  at?: string;
}

interface Row {
  id: number;
  kind: CareerNodeKind;
  name: string;
  attributes: string;
  valid_from: string | null;
  valid_to: string | null;
}

export const TECHNOLOGY: ReadonlySet<CareerNodeKind> = new Set(["skill", "concept", "methodology"]);
const WORK: ReadonlySet<CareerNodeKind> = new Set(["role", "project", "employer", "client"]);
const yearEnd = (date: string | null): string => (date === "going" ? "9999-99" : date ?? "");

/** From the first start to the last end. One that does not say its start or its end leaves that side open: unknown stays unknown. */
function over(all: readonly Years[]): Years {
  if (!all.length) return { from: null, to: null };
  const starts = all.map((y) => y.from), ends = all.map((y) => y.to);
  return {
    from: starts.includes(null) ? null : [...(starts as string[])].sort()[0]!,
    to: ends.includes("going") ? "going" : ends.includes(null) ? null : [...(ends as string[])].sort().at(-1)!,
  };
}

/** For one read or one write: never keep it longer. */
export function piecesShown(db: DatabaseSync) {
  const holds = sourceHolds(db);
  const states = statesFor(db, holds);
  const shows = edgesShown(db, "owner", undefined, states);
  const evHolds = evidenceHolds(db, holds);
  const several = severalEmployers(db);
  const one = db.prepare("SELECT id, kind, name, attributes, valid_from, valid_to FROM career_nodes WHERE id = ? AND invalidated_at IS NULL");
  const papers = db.prepare("SELECT id, source FROM career_evidence WHERE target = ?");
  const touching = db.prepare("SELECT id, from_id, to_id, relation FROM career_edges WHERE (from_id = ? OR to_id = ?) AND invalidated_at IS NULL ORDER BY id");

  const pieces = new Map<number, ShownPiece | null>();
  /** Null for one that is not on file, withdrawn, held, or that the owner said no to. */
  const piece = (id: number): ShownPiece | null => {
    let found = pieces.get(id);
    if (found === undefined) {
      const row = one.get(id) as unknown as Row | undefined;
      if (!row || factHidden(states, id) || states({ nodeId: id }).state === "denied") found = null;
      else {
        const held = (papers.all(`node:${id}`) as unknown as Array<{ id: number; source: string }>).some((ev) => evHolds(ev) !== null);
        const dates = held ? null : datesOfRow(row, several);
        found = { id: Number(row.id), link: `sosia:fact/${row.id}`, kind: row.kind, name: row.name, from: dates?.from ?? null, to: dates?.end === "ongoing" ? "going" : (dates?.to ?? null) };
      }
      pieces.set(id, found);
    }
    return found;
  };

  /** The live ties that are shown, each other end once: the one with the owner's yes before one without. */
  const tied = (id: number): Array<{ edge: number; relation: string; state: PieceState; other: ShownPiece }> => {
    const found = new Map<number, { edge: number; relation: string; state: PieceState; other: ShownPiece }>();
    for (const row of touching.all(id, id) as unknown as Array<{ id: number; from_id: number; to_id: number; relation: string }>) {
      const edge = Number(row.id);
      if (!shows(edge)) continue;
      const other = piece(Number(row.from_id) === id ? Number(row.to_id) : Number(row.from_id));
      if (!other || other.id === id) continue;
      const state = states({ edgeId: edge }).state;
      if (state === "denied" || found.get(other.id)?.state === "yes") continue;
      if (!found.has(other.id) || state === "yes") found.set(other.id, { edge, relation: row.relation, state, other });
    }
    return [...found.values()];
  };
  const rolesAt = (employer: number): ShownPiece[] => tied(employer).filter((t) => t.relation === "role_at" && t.other.kind === "role").map((t) => t.other);
  const employersOf = (id: number): ShownPiece[] => tied(id).filter((t) => (t.relation === "role_at" || t.relation === "part_of") && t.other.kind === "employer").map((t) => t.other);

  /** A piece's own years; an employer has those of the roles there, a technology or a client those of the work it is tied to. */
  const years = (at: ShownPiece): Years => {
    if (at.kind === "employer") return over(rolesAt(at.id));
    if (!TECHNOLOGY.has(at.kind) && at.kind !== "client") return { from: at.from, to: at.to };
    // Only the known ones: these years say when it was used, not that it was never used besides.
    const known = tied(at.id).filter((t) => WORK.has(t.other.kind) && t.other.kind !== "client").map((t) => years(t.other)).filter((y) => y.from !== null);
    return over(known);
  };
  const withYears = (at: ShownPiece): ShownPiece => ({ ...at, ...years(at) });

  const place = (at: ShownPiece): Place => {
    const roles = at.kind === "employer" ? rolesAt(at.id).sort(newestFirst) : [];
    const employers = at.kind === "project" ? employersOf(at.id) : [];
    return { ...withYears(at), ...(roles.length ? { titles: [...new Set(roles.map((r) => r.name))] } : {}), ...(employers.length === 1 ? { at: employers[0]!.name } : {}) };
  };

  return {
    piece,
    withYears,
    place,
    ties: (id: number): ShownTie[] => tied(id).map((t) => ({ ...withYears(t.other), edge: t.edge, relation: t.relation, state: t.state })),
    employersOf,
    /** The tie between two, when it is shown and has the owner's yes. */
    /** The page says "Not tied to any work": of a technology nothing ties to work, not even something held or waiting. */
    untied: (at: ShownPiece): boolean => TECHNOLOGY.has(at.kind) && listFacts(db, { one: at.id }).items[0]?.presence?.used === "none",

    /** Where the owner can say this piece belongs: jobs newest first, then projects; for a project, its clients. Those with their yes are left out. */
    places(near: ShownPiece): Place[] {
      const said = new Set(tied(near.id).filter((t) => t.state === "yes").map((t) => t.other.id));
      const ids = (db.prepare("SELECT id FROM career_nodes WHERE kind IN ('employer', 'role', 'project', 'client') AND invalidated_at IS NULL ORDER BY id").all() as Array<{ id: number }>).map((r) => Number(r.id));
      const open = ids.flatMap((id) => {
        const at = id === near.id || said.has(id) ? null : piece(id);
        if (!at || !canTie(near.kind, at.kind) || (at.kind === "client" && near.kind !== "project")) return [];
        // A role stands under its employer, which is what gets chosen.
        return at.kind === "role" && employersOf(id).length ? [] : [place(at)];
      });
      const of = (...kinds: CareerNodeKind[]) => open.filter((p) => kinds.includes(p.kind)).sort(newestFirst);
      return [...of("employer", "role"), ...of("project"), ...of("client")];
    },

    /** The other pieces of the same kind, by name. */
    others(near: ShownPiece): Array<ShownPiece & { ties: number; sources: number; at?: string }> {
      const found: Array<ShownPiece & { ties: number; sources: number; at?: string }> = [];
      for (let after: string | null = null; ; ) {
        const page = listFacts(db, { kind: near.kind, order: "name", limit: 200, ...(after === null ? {} : { after }) });
        for (const row of page.items) {
          const at = piece(Number(row.link.slice("sosia:fact/".length)));
          if (!at || at.id === near.id) continue;
          const employers = at.kind === "role" || at.kind === "project" ? employersOf(at.id) : [];
          found.push({ ...withYears(at), ties: tied(at.id).length, sources: row.sources, ...(employers.length === 1 ? { at: employers[0]!.name } : {}) });
        }
        if (page.next === null) return found;
        after = page.next;
      }
    },
  };
}

const newestFirst = (a: Years & { id: number; name: string }, b: Years & { id: number; name: string }): number =>
  yearEnd(b.to).localeCompare(yearEnd(a.to)) || (b.from ?? "").localeCompare(a.from ?? "") || a.name.localeCompare(b.name, "en") || a.id - b.id;

/** Whether two kinds have a tie, whichever of the two is the one that is open. */
export const canTie = (a: CareerNodeKind, b: CareerNodeKind): boolean => Boolean(relationOf(a, b) ?? relationOf(b, a));

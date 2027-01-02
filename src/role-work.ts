// What belongs to one role, and where each piece stands (rt-82). The Record list
// (src/owner.ts) and the opened page (src/opened.ts) both ask here, so that a
// role's row and its page cannot differ.
import type { CareerEdgeRelation, CareerNodeKind } from "./graph/index.ts";

export interface WorkTie {
  from: number;
  to: number;
  relation: CareerEdgeRelation;
}

export interface WorkGraph {
  /** Every shown tie touching one of these: not held or denied, and both ends standing. */
  ties(ids: readonly number[]): readonly WorkTie[];
  /** The kind of a piece that stands at the end of a shown tie. */
  kind(id: number): CareerNodeKind | undefined;
}

export interface Pieces {
  projects: Set<number>;
  technologies: Set<number>;
  clients: Set<number>;
}

export type ProjectPieces = Omit<Pieces, "projects">;

export interface RoleWork {
  /** The role's own projects, and what is tied to the role and to none of those projects. */
  own: Pieces;
  /** For every project on the page, own or an employer's: what stands under it. */
  under: Map<number, ProjectPieces>;
  /** By employer id: what is tied to that employer and to no role there. */
  employers: Array<Pieces & { id: number }>;
  /** A piece tied to more than one of the role's employers, and which: it stands under the first. */
  shared: Map<number, number[]>;
  /** Every piece on the page, once, by id. */
  all: Pieces;
}

export const TECH_KINDS: ReadonlySet<CareerNodeKind> = new Set<CareerNodeKind>(["skill", "concept", "methodology"]);
export const TECH_RELATIONS: ReadonlySet<CareerEdgeRelation> = new Set<CareerEdgeRelation>(["uses_skill", "practiced_in", "learned_in"]);
const CLIENT_RELATIONS: ReadonlySet<CareerEdgeRelation> = new Set<CareerEdgeRelation>(["client_of", "part_of"]);

const empty = (): Pieces => ({ projects: new Set(), technologies: new Set(), clients: new Set() });

/** The projects that are part of one piece. */
function projectsOf(graph: WorkGraph, id: number): number[] {
  return graph.ties([id]).filter((t) => t.to === id && t.relation === "part_of" && graph.kind(t.from) === "project").map((t) => t.from);
}

/** The technologies and clients tied to one piece itself. */
function directOf(graph: WorkGraph, id: number): ProjectPieces {
  const found: ProjectPieces = { technologies: new Set(), clients: new Set() };
  for (const tie of graph.ties([id])) {
    const other = tie.from === id ? tie.to : tie.from;
    const kind = graph.kind(other);
    if (kind === undefined) continue;
    if (TECH_KINDS.has(kind) && TECH_RELATIONS.has(tie.relation)) found.technologies.add(other);
    else if (kind === "client" && CLIENT_RELATIONS.has(tie.relation)) found.clients.add(other);
  }
  return found;
}

const employersOf = (graph: WorkGraph, role: number): number[] =>
  [...new Set(graph.ties([role]).filter((t) => t.from === role && t.relation === "role_at" && graph.kind(t.to) === "employer").map((t) => t.to))].sort((a, b) => a - b);

/**
 * A function that places the work of any role in this graph:
 * - a role's own is what is tied to it, and its own projects with their technologies and clients;
 * - an employer's part is what is tied to the employer and to no role there;
 * - every piece stands once, at its most exact place: own project, own role, employer.
 */
export function roleWorkIn(graph: WorkGraph): (role: number) => RoleWork {
  const directs = new Map<number, ProjectPieces>();
  const direct = (id: number): ProjectPieces => {
    let found = directs.get(id);
    if (!found) directs.set(id, (found = directOf(graph, id)));
    return found;
  };
  /** Everything that is a role's own, by id: asked of the opened role and of its colleagues. */
  const owns = new Map<number, Set<number>>();
  const idsOf = (role: number): Set<number> => {
    let found = owns.get(role);
    if (!found) {
      const projects = projectsOf(graph, role);
      found = new Set(projects);
      for (const id of [role, ...projects]) for (const piece of [...direct(id).technologies, ...direct(id).clients]) found.add(piece);
      owns.set(role, found);
    }
    return found;
  };

  return (role) => {
    const mine = idsOf(role);
    const own = empty();
    const under = new Map<number, ProjectPieces>();
    const all = empty();
    const shared = new Map<number, number[]>();

    for (const project of projectsOf(graph, role)) {
      own.projects.add(project);
      under.set(project, direct(project));
    }

    const employerIds = employersOf(graph, role);
    const employers = employerIds.map((id) => ({ id, ...empty() }));
    // What other roles at each employer have. It belongs to them.
    const theirs = new Map<number, Set<number>>();
    for (const id of employerIds) {
      const taken = new Set<number>();
      for (const tie of graph.ties([id])) {
        if (tie.to !== id || tie.from === role || tie.relation !== "role_at" || graph.kind(tie.from) !== "role") continue;
        for (const piece of idsOf(tie.from)) taken.add(piece);
      }
      theirs.set(id, taken);
    }

    const listed = new Map<number, { group: keyof Pieces; at: number[] }>();
    const list = (group: keyof Pieces, piece: number, employer: number) => {
      if (mine.has(piece) || theirs.get(employer)!.has(piece)) return;
      const found = listed.get(piece);
      if (!found) listed.set(piece, { group, at: [employer] });
      else if (!found.at.includes(employer)) found.at.push(employer);
    };
    for (const id of employerIds) {
      for (const piece of projectsOf(graph, id)) list("projects", piece, id);
      for (const piece of direct(id).technologies) list("technologies", piece, id);
      for (const piece of direct(id).clients) list("clients", piece, id);
    }

    const deeper: ProjectPieces = { technologies: new Set(), clients: new Set() };
    for (const [piece, { group, at }] of listed) {
      if (group !== "projects") continue;
      // Left out only where another role has it at every employer the project is listed for: a tie through one without names no role.
      const keep = (ids: Set<number>) => new Set([...ids].filter((id) => !mine.has(id) && !at.every((employer) => theirs.get(employer)!.has(id))));
      const pieces = { technologies: keep(direct(piece).technologies), clients: keep(direct(piece).clients) };
      under.set(piece, pieces);
      for (const id of pieces.technologies) deeper.technologies.add(id);
      for (const id of pieces.clients) deeper.clients.add(id);
    }
    for (const [piece, { group, at }] of listed) {
      if (group !== "projects" && deeper[group].has(piece)) continue;
      employers[employerIds.indexOf(at[0]!)]![group].add(piece);
      if (at.length > 1) shared.set(piece, at);
    }

    // The role's own ties, where none of its own projects says them already.
    for (const group of ["technologies", "clients"] as const) {
      const inProjects = new Set([...own.projects].flatMap((p) => [...direct(p)[group]]));
      for (const piece of direct(role)[group]) if (!inProjects.has(piece)) own[group].add(piece);
    }

    for (const part of [own, ...employers]) for (const group of ["projects", "technologies", "clients"] as const) for (const id of part[group]) all[group].add(id);
    for (const pieces of under.values()) for (const group of ["technologies", "clients"] as const) for (const id of pieces[group]) all[group].add(id);
    return { own, under, employers, shared, all };
  };
}

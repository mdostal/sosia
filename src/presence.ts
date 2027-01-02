// What a page or a row may say is missing (rt-82). Worked out in one place, from every row on file that is not
// withdrawn, so that "there is none" is never said of something that is only held. Names nothing.
import type { CareerNodeKind } from "./graph/index.ts";

/** "there": on file and shown. "waiting": waits for the owner's yes. "not_shown": on file, but held. "none": nothing on file. */
export type Seen = "there" | "waiting" | "not_shown" | "none";

export const RELATIONS = ["sources", "employer", "project", "client", "technology", "used", "under", "start", "end"] as const;
export type Relation = (typeof RELATIONS)[number];
export type Presence = Record<Relation, Seen>;

export interface Unfiltered {
  /** Every tie touching this piece that is not withdrawn, held and unconfirmed ones too. */
  touching(id: number): ReadonlyArray<{ id: number; a: number; b: number; relation: string }>;
  edgeState(id: number): string;
  /**
   * Null for a withdrawn or unknown piece. `datesHeld`: dates that are on file and left out, because only a held paper
   * gives them, or because a role's words may speak of a second employer, which is held.
   */
  node(id: number): { kind: CareerNodeKind; state: string; hidden: boolean; from: boolean; to: boolean; datesHeld?: { from: boolean; to: boolean } } | null;
  /** Whether there is any paper on this tie at all, held or not. */
  hasPaper(target: string): boolean;
  /** Whether a paper on this piece or one of its ties is held. */
  heldPaper(target: string): boolean;
}

export type Around = Record<Relation, { shown: boolean; held: boolean }>;

const TECH = new Set<CareerNodeKind>(["skill", "concept", "methodology"]);
const WORK = new Set<CareerNodeKind>(["role", "project", "employer", "client"]);

/** Which pieces are followed from which, by the kind of the piece asked about: down from an employer, to the employer for a client. */
const FOLLOW: Partial<Record<CareerNodeKind, Partial<Record<CareerNodeKind, CareerNodeKind[]>>>> = {
  employer: { employer: ["role", "project"], role: ["project"] },
  role: { role: ["project", "employer"], employer: ["project"] },
  project: { project: ["role"] },
  client: { client: ["project", "role"], project: ["role"] },
};

/** What is tied around one piece: for each relation, whether anything shown and anything held is on file. */
export function lookAround(graph: Unfiltered, root: number): Around {
  const around = Object.fromEntries(RELATIONS.map((r) => [r, { shown: false, held: false }])) as Around;
  const mark = (relation: Relation, hidden: boolean) => void (around[relation][hidden ? "held" : "shown"] = true);
  const rootNode = graph.node(root), rootKind = rootNode?.kind;
  if (!rootKind) return around;
  const markDates = (held: { from: boolean; to: boolean } | undefined): void => {
    if (held?.from) mark("start", true);
    if (held?.to) mark("end", true);
  };
  markDates(rootNode.datesHeld);
  const queue: Array<{ id: number; kind: CareerNodeKind; hidden: boolean }> = [{ id: root, kind: rootKind, hidden: false }];
  const visited = new Set<number>([root]);
  for (let at = 0; at < queue.length; at += 1) {
    const from = queue[at]!;
    const direct = from.id === root;
    for (const tie of graph.touching(from.id)) {
      const otherId = tie.a === from.id ? tie.b : tie.a;
      const state = graph.edgeState(tie.id);
      const other = graph.node(otherId);
      if (state === "denied" || !other || other.state === "denied") continue;
      // A colleague's things are not this role's, and not something this role's page is missing.
      if (rootKind === "role" && !direct && other.kind === "role") continue;
      // A tie that is held is not shown, and neither is a far end that is hidden (`factHidden`).
      const hidden = from.hidden || state === "held" || other.hidden;
      // Deeper than the piece itself, a project or a client only looks for its employer.
      const only = !direct && (rootKind === "project" || rootKind === "client");
      // A role's employer is the one it is tied to itself, not one that a project of it names.
      if (other.kind === "employer" && (rootKind !== "role" || direct)) mark("employer", hidden);
      if (!only) {
        mark("under", hidden);
        if (other.kind === "project") mark("project", hidden);
        if (other.kind === "client") mark("client", hidden);
        if (TECH.has(other.kind)) mark("technology", hidden);
        if (WORK.has(other.kind)) mark("used", hidden);
      }
      // A tie's paper is a source of both ends. A held far end without one hides no source.
      if (direct && (graph.heldPaper(`edge:${tie.id}`) || (hidden && graph.hasPaper(`edge:${tie.id}`)))) mark("sources", true);
      // A technology's years are those of its work: where work with a date is held, so is the date.
      if (direct && hidden && TECH.has(rootKind) && WORK.has(other.kind)) markDates(other);
      // So are those of a technology, and of an employer that has no date of its own, where a role's dates are.
      if (direct && ((TECH.has(rootKind) && WORK.has(other.kind)) || (rootKind === "employer" && other.kind === "role" && !rootNode.from && !rootNode.to))) markDates(other.datesHeld);
      if (!visited.has(otherId) && FOLLOW[rootKind]?.[from.kind]?.includes(other.kind)) {
        visited.add(otherId);
        queue.push({ id: otherId, kind: other.kind, hidden });
      }
    }
  }
  if (graph.heldPaper(`node:${root}`)) for (const relation of ["sources", "start", "end"] as const) mark(relation, true);
  return around;
}

/** `listed`: the relations the row or the page itself shows something for. */
export function presenceOf(around: Around, listed: Partial<Record<Relation, boolean>>, waiting: Partial<Record<Relation, boolean>> = {}): Presence {
  return Object.fromEntries(
    RELATIONS.map((r): [Relation, Seen] => [r, listed[r] || around[r].shown ? "there" : waiting[r] ? "waiting" : around[r].held ? "not_shown" : "none"]),
  ) as Presence;
}

/** Where nothing at all is to be said to be missing. */
export const silent = (): Presence => Object.fromEntries(RELATIONS.map((r): [Relation, Seen] => [r, "there"])) as Presence;

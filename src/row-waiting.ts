// What waits for the owner's yes around the rows of one page of Record (rt-82), so that no cell says "Not on file"
// where the opened page shows a waiting line. The ties are matched by the same function the opened page asks
// (src/ties.ts), in one scan for the whole page. Reads only.
import type { DatabaseSync } from "node:sqlite";

import { careerNodeKey, type CareerNodeKind } from "./graph/index.ts";
import { TECH_KINDS } from "./role-work.ts";
import { waitingTiesByFarEnd, type WaitingTieTarget } from "./ties.ts";

/**
 * How many different things wait, by what a row would call them. `used`: the places a technology or a client waits at.
 * A waiting tie is of a technology, of a client, or from a project to its client (src/ties.ts): none waits for a job
 * to be tied to a project or an employer.
 */
export interface Waiting {
  technology: number;
  client: number;
  used: number;
}

export interface RowWaiting {
  waiting: Waiting;
  /** The same, of waiting ties that are held: on file, and not to be named. */
  held: Waiting;
}

/** One page's row, with what it already names: a thing on file is not counted as waiting too. */
export interface AskedRow {
  id: number;
  kind: CareerNodeKind;
  name: string;
  /** Pieces the row counts or names, by id. */
  has: Iterable<number>;
}

interface Work {
  id: number;
  kind: CareerNodeKind;
  name: string;
  attributes: string;
  from: string | null;
}

export interface WaitingGraph {
  /** Every role, employer and project that stands. Asked for only when a tie waits. */
  work(): readonly Work[];
  /** The employers of a role or project that stand, its role's too: a tie that names one is matched by it. */
  employersOf(id: number): readonly number[];
  /** What a role's or an employer's row stands for: itself and the work under it. */
  scope(id: number, kind: CareerNodeKind): ReadonlySet<number>;
  node(id: number): { kind: CareerNodeKind; name: string } | undefined;
  /** Every piece a target is shown tied to. */
  tied(id: number): readonly number[];
  /** Every piece the owner said no to a tie with. */
  refused(id: number): readonly number[];
  visible(id: number): boolean;
  shows(edgeId: number): boolean;
}

const WORK = new Set<CareerNodeKind>(["role", "employer", "project"]);
const COUNTED = new Set<CareerNodeKind>([...TECH_KINDS, ...WORK, "client"]);

function aliasesOf(attributes: string): string[] {
  if (!attributes.includes("aliases")) return [];
  try {
    const { aliases } = JSON.parse(attributes) as { aliases?: unknown };
    return Array.isArray(aliases) ? aliases.filter((a): a is string => typeof a === "string" && a.trim().length > 0) : [];
  } catch {
    return [];
  }
}

const none = (): Waiting => ({ technology: 0, client: 0, used: 0 });

export function waitingForRows(
  db: DatabaseSync,
  graph: WaitingGraph,
  rows: readonly AskedRow[],
  holds: Parameters<typeof waitingTiesByFarEnd>[2],
): Map<number, RowWaiting> {
  const out = new Map<number, RowWaiting>();
  const asked = rows.filter((row) => COUNTED.has(row.kind));
  // With no tie waiting, nothing of this is worked out.
  const anyTie = () => db.prepare(`SELECT 1 FROM suggestions WHERE state = 'waiting' AND (instr(what, '"tie"') > 0 OR instr(what, '\\u') > 0) LIMIT 1`).get();
  if (!asked.length || !anyTie()) return out;

  const work = graph.work();
  const workById = new Map(work.map((w) => [w.id, w]));
  const targets: WaitingTieTarget[] = work.map((w) =>
    w.kind === "employer"
      ? { id: w.id, kind: w.kind, name: w.name, aliases: aliasesOf(w.attributes) }
      : {
          id: w.id,
          kind: w.kind,
          name: w.name,
          employerNames: graph.employersOf(w.id).flatMap((id) => [workById.get(id)!.name, ...aliasesOf(workById.get(id)!.attributes)]),
          from: w.from,
        },
  );
  const found = waitingTiesByFarEnd(db, targets, holds, { visible: graph.visible, shows: graph.shows });

  interface Line {
    target: number;
    kind: CareerNodeKind;
    key: string;
  }
  const byTarget = new Map<number, Line[]>();
  const byOther = new Map<string, Line[]>();
  const add = <K>(map: Map<K, Line[]>, at: K, line: Line) => {
    const list = map.get(at);
    if (list) list.push(line);
    else map.set(at, [line]);
  };
  const index = (line: Line, held: boolean) => {
    add(byTarget, held ? -line.target : line.target, line);
    add(byOther, `${held ? "held " : ""}${line.kind}|${line.key}`, line);
  };
  for (const hit of found.hits) index({ target: hit.targetId, kind: hit.otherKind, key: careerNodeKey(hit.otherKind, hit.otherName) }, false);
  for (const heldKey of found.heldKeys) {
    const [target, , kind, key] = heldKey.split("|") as [string, string, CareerNodeKind, string];
    index({ target: Number(target), kind, key }, true);
  }

  const keys = new Map<number, string | null>();
  const keyOf = (id: number): string | null => {
    let key = keys.get(id);
    if (key === undefined) {
      const node = graph.node(id);
      keys.set(id, (key = node ? `${node.kind}|${careerNodeKey(node.kind, node.name)}` : null));
    }
    return key;
  };
  const tiedKeys = new Map<number, Set<string | null>>();
  /** A waiting line for a pair that is already tied, or was said no to, is not one. */
  const open = (line: Line): boolean => {
    let tied = tiedKeys.get(line.target);
    if (!tied) tiedKeys.set(line.target, (tied = new Set([...graph.tied(line.target), ...graph.refused(line.target)].map(keyOf))));
    return !tied.has(`${line.kind}|${line.key}`);
  };

  for (const row of asked) {
    const count = (held: boolean): Waiting => {
      const seen = { technology: new Set<string>(), client: new Set<string>(), used: new Set<string>() };
      const has = new Set([...row.has].map(keyOf));
      if (WORK.has(row.kind)) {
        const scope = graph.scope(row.id, row.kind);
        // What is shown anywhere on the page is named there, not waiting: an employer's page shows its roles' work too.
        for (const target of scope) for (const id of graph.tied(target)) has.add(keyOf(id));
        for (const target of scope) {
          for (const line of byTarget.get(held ? -target : target) ?? []) {
            const what = TECH_KINDS.has(line.kind) ? "technology" : line.kind === "client" ? "client" : null;
            if (what && !has.has(`${line.kind}|${line.key}`) && open(line)) seen[what].add(`${line.kind}|${line.key}`);
          }
        }
      } else {
        const own = `${held ? "held " : ""}${row.kind}|${careerNodeKey(row.kind, row.name)}`;
        for (const line of byOther.get(own) ?? []) if (!has.has(keyOf(line.target)) && open(line)) seen.used.add(keyOf(line.target)!);
      }
      return { technology: seen.technology.size, client: seen.client.size, used: seen.used.size };
    };
    const waiting = count(false);
    out.set(row.id, { waiting, held: found.heldKeys.size ? count(true) : none() });
  }
  return out;
}

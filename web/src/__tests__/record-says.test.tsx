// @vitest-environment node
// Every sentence Record says, against a record of the test's own (rt-82). Made-up careers are written into real
// twins; every kind of page and every kind of row is drawn with the real words; and each sentence that comes out
// must be in the table below, with what must then be true. A sentence the table does not know fails the test.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { Window } from "happy-dom";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { Page, type Opened } from "../parts/Page.tsx";
import { formatForWhom, formatTechYears, formatWhere, jobPrimary, jobWork, SkillMeta, span, TechList, yearsOf } from "../screens/Record.tsx";
import { CertificateSources, earnedWords, RunsOutCell, VersionCell } from "../parts/CertificateRow.tsx";
import type { FactRow } from "../api.ts";
import { careers, type Career, type Fate, type Kind, type MadeNode, type MadeTie } from "./made-careers.ts";

let dir: string;
beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-says-"));
});
afterAll(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

// ---- What the record of the test itself says

const TECH = ["skill", "concept", "methodology"];
const WORK = ["role", "project", "employer", "client"];

interface Near {
  o: MadeNode;
  hidden: boolean;
  tie: MadeTie;
}
const dropped = (fate: Fate) => fate === "gone" || fate === "denied";

/** The other ends of every tie that is neither withdrawn nor denied; held ones are marked. */
function near(career: Career, id: number): Near[] {
  return career.ties.flatMap((tie) => {
    if (dropped(tie.fate) || (tie.from !== id && tie.to !== id)) return [];
    const o = career.nodes.get(tie.from === id ? tie.to : tie.from)!;
    return dropped(o.fate) ? [] : [{ o, tie, hidden: tie.fate === "held" || o.fate === "held" }];
  });
}

/** What another role at this job, or a project of theirs, is seen to be tied to. */
function colleagues(career: Career, role: number, employer: number): Set<number> {
  const out = new Set<number>();
  const seen = (id: number) => near(career, id).filter((x) => !x.hidden);
  for (const other of seen(employer).filter((x) => x.o.kind === "role" && x.o.id !== role)) {
    for (const x of seen(other.o.id)) {
      out.add(x.o.id);
      if (x.o.kind === "project") for (const y of seen(x.o.id)) out.add(y.o.id);
    }
  }
  return out;
}

/** What a page may speak of: its own ties, and down from a job (or up to it) through roles and projects. */
/** `wide`: a colleague's things too. Of what is held nobody can say whose it is, so "not shown" may speak of it. */
function related(career: Career, root: MadeNode, wide = false): Near[] {
  const out: Near[] = [];
  const add = (from: number, hidden: boolean, only?: Kind, through?: number) => {
    for (const n of near(career, from)) {
      if (n.o.id === root.id || (only && n.o.kind !== only)) continue;
      if (root.kind === "role" && from !== root.id && n.o.kind === "role") continue;
      // What a colleague at the same job has is not this role's.
      if (!wide && through !== undefined && colleagues(career, root.id, through).has(n.o.id)) continue;
      out.push({ ...n, hidden: hidden || n.hidden });
    }
  };
  add(root.id, false);
  const step = (list: Near[], kinds: string[]) => list.filter((n) => kinds.includes(n.o.kind));
  const direct = [...out];
  if (root.kind === "employer")
    for (const n of step(direct, ["role", "project"])) {
      add(n.o.id, n.hidden);
      if (n.o.kind === "role") for (const p of step(near(career, n.o.id), ["project"])) add(p.o.id, n.hidden || p.hidden);
    }
  if (root.kind === "role")
    for (const n of step(direct, ["project", "employer"])) {
      // What the role is tied to itself is its own, whoever else has it; what comes by the job is not a colleague's.
      const job = n.o.kind === "employer" ? n.o.id : undefined;
      add(n.o.id, n.hidden, undefined, job);
      if (job !== undefined) for (const p of step(near(career, job), ["project"])) if (wide || !colleagues(career, root.id, job).has(p.o.id)) add(p.o.id, n.hidden || p.hidden, undefined, job);
    }
  if (root.kind === "project") for (const n of step(direct, ["role"])) add(n.o.id, n.hidden, "employer");
  if (root.kind === "client")
    for (const n of step(direct, ["project", "role"])) {
      add(n.o.id, n.hidden, "employer");
      if (n.o.kind === "project") for (const r of step(near(career, n.o.id), ["role"])) add(r.o.id, n.hidden || r.hidden, "employer");
    }
  return out;
}

interface Ctx {
  career: Career;
  node: MadeNode;
  page: Opened | null;
  row: FactRow | undefined;
  /** The number the sentence says, and the sentence. */
  n: number;
  said?: string;
}
const of = (c: Ctx, ...kinds: string[]) => related(c.career, c.node).filter((x) => kinds.includes(x.o.kind));
const noneOnFile = (list: Near[]) => list.length === 0;
const onlyHeld = (list: Near[]) => list.length > 0 && list.every((x) => x.hidden);
const notShown = (c: Ctx, ...kinds: string[]) => of(c, ...kinds).every((x) => x.hidden) && related(c.career, c.node, true).some((x) => kinds.includes(x.o.kind) && x.hidden);
const EVERYTHING = [...WORK, ...TECH, "outcome", "certification", "education", "coursework", "domain", "deployment", "milestone"];

const sealed = (c: Ctx) => c.node.fate === "sealed" || Boolean(c.node.alsoSealed);
/** A paper of its own, or of a tie of it: held, or out of sight because the far end is. */
const heldPaper = (c: Ctx) => sealed(c) || near(c.career, c.node.id).some((x) => x.tie.fate === "sealed" || x.tie.fate === "held" || (x.tie.fate === "paper" && x.o.fate === "held"));
const openPaper = (c: Ctx) => c.node.fate === "paper" || near(c.career, c.node.id).some((x) => x.tie.fate === "paper" && !x.hidden);
const confirmed = (c: Ctx) => ["plain", "paper", "sealed"].includes(c.node.fate);

type Line = Opened["groups"][number]["lines"][number];
const lines = (page: Opened): Line[] => {
  const all = (groups: Opened["groups"]): Line[] => groups.flatMap((g) => g.lines.flatMap((l) => [l, ...all(l.under ?? [])]));
  return all(page.groups);
};
const uses = (c: Ctx) => near(c.career, c.node.id).filter((x) => WORK.includes(x.o.kind));
const dated = (x: Near) => Boolean(x.o.from || x.o.to);

/** Its paper is held and the yes says nothing of who gave its dates: none of them is shown (PANT-5088). */
const kept = (o: MadeNode) => o.fate === "sealed" || Boolean(o.alsoSealed);
/** The roles at an employer that has no years of its own: its years are theirs. */
const roleYears = (c: Ctx) => (c.node.kind === "employer" && !c.node.from && !c.node.to ? near(c.career, c.node.id).filter((x) => x.o.kind === "role") : []);
/** A date of the thing itself that is missing: "none" only with no paper of its own held, and with one nothing tells which date is on file. */
const noDate = (held: boolean, ...which: Array<"from" | "to">) => (c: Ctx) => (held ? sealed(c) || roleYears(c).some((x) => (x.hidden || kept(x.o)) && which.some((w) => x.o[w])) : which.every((w) => !c.node[w]) && !sealed(c));
/** A date of its own that may be shown. Of a certificate Sosia keeps what the owner saw when they said yes. */
const ownDate = (c: Ctx, ...which: Array<"from" | "to">) => (!kept(c.node) || c.node.kind === "certification") && which.some((w) => c.node[w]);
/** The dates a piece of work gives a technology: its own, and for an employer those of the roles there. */
const times = (c: Ctx, x: Near): Array<{ from: string | null; to: string | null; hidden: boolean }> => [
  { from: x.o.from, to: x.o.to && !unsure(c, x.o) ? x.o.to : null, hidden: x.hidden || kept(x.o) },
  ...(x.o.kind === "employer" ? near(c.career, x.o.id).filter((r) => r.o.kind === "role").map((r) => ({ from: r.o.from, to: unsure(c, r.o) ? null : r.o.to, hidden: x.hidden || r.hidden || kept(r.o) })) : []),
];
const YES: readonly Fate[] = ["plain", "paper", "sealed"];
/** The work a technology is seen to be tied to, each once, and whether the owner's yes stands on it. */
function seenUses(c: Ctx): Array<{ o: MadeNode; yes: boolean }> {
  const found = new Map<number, { o: MadeNode; yes: boolean }>();
  for (const x of uses(c)) if (!x.hidden) found.set(x.o.id, { o: x.o, yes: YES.includes(x.tie.fate) || Boolean(found.get(x.o.id)?.yes) });
  return [...found.values()];
}
/** The employers a role or a project is seen at, a project's through its role too. */
function jobsOf(career: Career, o: MadeNode): number[] {
  const up = near(career, o.id).filter((x) => !x.hidden && x.tie.from === o.id);
  return [...new Set(up.flatMap((x) => (x.o.kind === "employer" ? [x.o.id] : o.kind === "project" && x.o.kind === "role" && x.tie.relation === "part_of" ? jobsOf(career, x.o) : [])))];
}
/** "Used in N jobs and M projects": only what has a yes counts. Two stays at one employer are two jobs. */
function usedIn(c: Ctx, text: string): boolean {
  const said = (what: string) => Number(new RegExp(`(\\d+) ${what}`).exec(text)?.[1] ?? 0);
  const yes = seenUses(c).filter((x) => x.yes).map((x) => x.o);
  const at = (o: MadeNode) => (o.kind === "employer" ? [o.id] : jobsOf(c.career, o));
  const employers = new Set(yes.filter((o) => o.kind === "employer" || (o.kind === "role" ? at(o).length === 1 : o.kind === "project" && at(o).length > 0)).flatMap((o) => (o.kind === "project" ? at(o).slice(0, 1) : at(o))));
  const alone = (kind: Kind) => yes.filter((o) => o.kind === kind && (kind === "role" ? at(o).length !== 1 : kind === "project" ? !at(o).length : true)).length;
  const jobs = said("job");
  return jobs >= Math.min(1, employers.size) + alone("role") && jobs <= yes.filter((o) => o.kind !== "client").length && said("project") === alone("project") && said("client") === alone("client");
}
/** "Perhaps used in N jobs": only while no yes stands on any place, and never more places than are tied or wait. */
function perhapsIn(c: Ctx, text: string): boolean {
  const named = [...text.matchAll(/(\d+) /g)].reduce((sum, [, n]) => sum + Number(n), 0);
  const seen = seenUses(c);
  return !seen.some((x) => x.yes) && named >= 1 && named <= seen.length + waitingAt(c, "used");
}
/** The dates of the places that only wait, and only where no other place counts: the sentence then begins with "Perhaps". */
const perhapsTimes = (c: Ctx): Array<{ from: string | null; to: string | null; hidden: boolean }> =>
  !isTech(c.node.kind) || seenUses(c).some((x) => x.yes) ? [] : c.career.waiting.filter((w) => w.kind === c.node.kind && w.name === c.node.name && !tiedTo(c, w.at)).flatMap((w) => times(c, { o: c.career.nodes.get(w.at)!, hidden: false } as Near));
/** A technology's years come from where it was used. */
const heldUse = (c: Ctx, has: (o: MadeNode) => unknown) => uses(c).some((x) => ((x.hidden || kept(x.o)) && Boolean(has(x.o))) || (x.o.kind === "employer" && !x.o.from && !x.o.to && near(c.career, x.o.id).some((r) => r.o.kind === "role" && kept(r.o) && Boolean(has(r.o)))));
/** "years not on file" looks at every use, shown or held: a date on one side only is still a date. */
const noUseYears = (held: boolean) => (c: Ctx) => (held ? sealed(c) || heldUse(c, (o) => o.from || o.to) : !uses(c).some((x) => x.hidden ? dated(x) : YES.includes(x.tie.fate) && dated(x)) && !c.node.from && !c.node.to);
/** Every place a technology or a client is tied to, or was said not to be. */
const tiedTo = (c: Ctx, at: number) => c.career.ties.some((t) => t.fate !== "gone" && t.fate !== "held" && ((t.from === at && t.to === c.node.id) || (t.to === at && t.from === c.node.id)));
const isTech = (kind: string) => TECH.includes(kind);
/** How many wait, as the opened page shows them; a project has no lines on its page, so what was written says. */
function waitingAt(c: Ctx, what: "technology" | "client" | "used", named = ""): number {
  const node = c.node;
  if (what === "used") return new Set(c.career.waiting.filter((w) => w.kind === node.kind && w.name === node.name && !tiedTo(c, w.at) && !named.includes(c.career.nodes.get(w.at)!.name)).map((w) => w.at)).size;
  const ofClass = (kind: string) => (what === "technology" ? isTech(kind) : kind === "client");
  if (node.kind === "project") {
    // Tied already, or said no to: no waiting line is drawn for it.
    const tied = new Set(c.career.ties.filter((t) => t.fate !== "gone" && t.fate !== "held" && (t.from === node.id || t.to === node.id)).map((t) => c.career.nodes.get(t.from === node.id ? t.to : t.from)!.name));
    return new Set(c.career.waiting.filter((w) => w.at === node.id && ofClass(w.kind) && !tied.has(w.name)).map((w) => w.name)).size;
  }
  const all = lines(c.page!);
  const stored = new Set(all.filter((l) => !l.suggestion).map((l) => l.name));
  const kindOf = (l: (typeof all)[number]) => c.career.waiting.find((w) => w.name === l.name)?.kind ?? "";
  return new Set(all.filter((l) => l.suggestion && ofClass(kindOf(l)) && !stored.has(l.name)).map((l) => l.name)).size;
}
const noUseEnd = (held: boolean) => (c: Ctx) =>
  held ? sealed(c) || heldUse(c, (o) => o.to) : uses(c).some((x) => !x.hidden && times(c, x).some((t) => !t.hidden && t.from && !t.to)) || perhapsTimes(c).some((t) => t.from && !t.to) || Boolean(c.node.from && !c.node.to && !kept(c.node));
/** A written end of a role at two jobs may be either job's, so it is not taken (datesOf). */
const unsure = (c: Ctx, node: MadeNode) =>
  node.to === "going" && node.kind === "role" && c.career.ties.filter((t) => t.from === node.id && t.relation === "role_at" && t.fate !== "gone").length > 1;
const unsureEnd = (c: Ctx) => unsure(c, c.node);

const USED_IN = /^(?:perhaps )?used in (?:\d+ (?:jobs?|projects?|clients?)(?: and )?)+$/i;
type Rule = [RegExp, (c: Ctx) => boolean];
const going = (c: Ctx) => (c.node.to === "going" && !kept(c.node)) || uses(c).some((x) => times(c, x).some((t) => !t.hidden && t.to === "going"));
const DATE = String.raw`(?:[A-Z][a-z]{2} )?\d{4}`;
const dateSaid: Rule = [new RegExp(`^(?:some time in |since |from |until |earned |ran out |runs out |expiry )?${DATE}(?: to ${DATE})?(?:, rusty)?$`, "i"), (c) => ownDate(c, "from", "to") || uses(c).some((x) => times(c, x).some((t) => !t.hidden && Boolean(t.from || t.to))) || perhapsTimes(c).some((t) => !t.hidden && (t.from || t.to))];

const HEAD: Record<string, Rule[]> = {
  "pg-when": [
    dateSaid,
    [/^still going$/, going],
    // A role's employer is the one it is tied to itself.
    [/^employer not on file$/i, (c) => noneOnFile(near(c.career, c.node.id).filter((x) => x.o.kind === "employer"))],
    [/^employer is not shown$/i, (c) => onlyHeld(near(c.career, c.node.id).filter((x) => x.o.kind === "employer"))],
    [/^end not on file$/i, (c) => (TECH.includes(c.node.kind) ? noUseEnd(false)(c) : unsureEnd(c) || noDate(false, "to")(c))],
    [/^end is not shown$/i, (c) => (TECH.includes(c.node.kind) ? noUseEnd(true)(c) : (unsureEnd(c) && sealed(c)) || noDate(true, "to")(c))],
    [/^start not on file$/i, (c) => noDate(false, "from")(c) && (!TECH.includes(c.node.kind) || !heldUse(c, (o) => o.from))],
    [/^start is not shown$/i, (c) => (TECH.includes(c.node.kind) ? !c.node.from && (sealed(c) || heldUse(c, (o) => o.from)) : noDate(true, "from")(c))],
    [/^years not on file$/i, (c) => (TECH.includes(c.node.kind) ? noUseYears(false)(c) : noDate(false, "from", "to")(c))],
    [/^years are not shown$/i, (c) => (TECH.includes(c.node.kind) ? noUseYears(true)(c) : noDate(true, "from", "to")(c))],
    [/^date not on file$/i, noDate(false, "from")],
    [/^date is not shown$/i, noDate(true, "from")],
    [/^earned date not on file$/i, noDate(false, "from")],
    [/^earned date is not shown$/i, noDate(true, "from")],
    [USED_IN, (c) => (/^perhaps/i.test(c.said!) ? perhapsIn : usedIn)(c, c.said!)],
    [/^some years not on file$/i, (c) => seenUses(c).some((x) => x.yes && !(x.o.from || x.o.to)) && !uses(c).some((x) => x.hidden || kept(x.o))],
    [/^some years are not shown$/i, (c) => seenUses(c).some((x) => x.yes) && heldUse(c, (o) => o.from || o.to)],
    // The made-up certificates have no giver, and their paper may be held.
    [/^giver not on file$/i, (c) => c.node.kind === "certification" && !sealed(c)],
    [/^giver is not shown$/i, (c) => c.node.kind === "certification" && sealed(c)],
    [/^years wait for your yes$/i, (c) => waitingAt(c, "used") > 0 && !uses(c).some((x) => !x.hidden && dated(x))],
  ],
  "pg-sure": [
    [/^you said yes$/i, confirmed],
    [/^you said no$/i, (c) => c.node.fate === "denied"],
    [/^waits for your yes$/i, (c) => c.node.fate === "waits"],
    [/^you said yes to (\d+)$/i, (c) => c.n === (isTech(c.node.kind) ? seenUses(c).filter((x) => x.yes).length : lines(c.page!).filter((l) => l.state === "yes").length)],
    [/^(\d+) waits? for you$/i, (c) => c.n === (isTech(c.node.kind) ? seenUses(c).filter((x) => !x.yes).length + waitingAt(c, "used") : lines(c.page!).filter((l) => l.state === "waits" && !l.conflict).length)],
    [/^(\d+) held sources?, not shown$/i, (c) => heldPaper(c) && c.n === 1],
    [/^(?:named by )?(\d+) sources?(?: so far)?$/i, (c) => openPaper(c) && c.n === 1],
    [/^only your own word$/i, (c) => c.node.fate !== "paper" && !heldPaper(c) && confirmed(c)],
    [/^no source on file$/i, (c) => c.node.fate !== "paper" && !heldPaper(c)],
    [/^a source is not shown$/i, heldPaper],
  ],
  "pg-none": [
    [/^Not tied to any work\.$/, (c) => isTech(c.node.kind) && noneOnFile(uses(c)) && waitingAt(c, "used") === 0],
    [/^Where you used it is not shown\.$/, (c) => onlyHeld(uses(c))],
    [/^Where you used it waits for your yes\.$/, (c) => waitingAt(c, "used") > 0 && !uses(c).some((x) => !x.hidden)],
    [/^No source names a project here, or what you worked with\. That does not mean there was none\.$/, (c) => noneOnFile(of(c, "project", "client", ...TECH))],
    [/^What was done there is not shown\.$/, (c) => of(c, "project", "client", ...TECH).some((x) => x.hidden)],
    [/^Nothing else on file\. That does not mean there was none\.$/, (c) => noneOnFile(of(c, ...EVERYTHING).filter((x) => !(c.node.kind === "role" && x.o.kind === "employer")))],
    [/^What is tied to it is not shown\.$/, (c) => of(c, ...EVERYTHING).some((x) => x.hidden)],
    // A page with no lines, of a thing that a waiting line speaks of.
    [/^What is tied to it waits for your yes\.$/, (c) => (isTech(c.node.kind) || c.node.kind === "client" ? waitingAt(c, "used") > 0 : c.node.kind === "project" && waitingAt(c, "technology") + waitingAt(c, "client") > 0)],
  ],
  // Nothing tells who gave the words, so a held paper keeps them back; where there are none, nothing is said.
  "pg-built": [
    [/^Words about .+\.$/, (c) => c.node.built && !sealed(c) && c.said === `Words about ${c.node.name}.`],
    [/^What was built is not shown\.$/, (c) => c.node.built && sealed(c) && c.node.kind === "project"],
    [/^What it is about is not shown\.$/, (c) => c.node.built && sealed(c) && c.node.kind !== "project"],
  ],
  "pg-built-line": [[/^Words about .+\.$/, (c) => [...c.career.nodes.values()].some((o) => o.kind === "project" && o.built && o.fate !== "sealed" && !o.alsoSealed && c.said === `Words about ${o.name}.`)]],
  // rt-104: none of the made-up papers is the certificate itself, held or not.
  "pg-paper": [[/^The certificate itself is not on file\. ?Add it$/, (c) => c.node.kind === "certification"]],
  "pg-held": [[/^(\d+) held pieces?, not shown\.$/, (c) => related(c.career, c.node, true).some((x) => x.hidden)]],
};

/** What a cell of a row says where it says something is missing; and what else it may say. */
const cell = (kinds: string[]): Rule[] => [
  [/^Not on file$/, (c) => noneOnFile(of(c, ...kinds)) && !(kinds.includes("skill") && waitingAt(c, "technology")) && !(kinds.includes("client") && waitingAt(c, "client"))],
  [/^Not shown$/, (c) => notShown(c, ...kinds)],
];
const yearCells: Rule[] = [dateSaid, [/^still going$/, going], [/^Not on file$/, noDate(false, "from", "to")], [/^Not shown$/, noDate(true, "from", "to")], [/^end not on file$/, (c) => unsureEnd(c) || noDate(false, "to")(c)], [/^end is not shown$/, (c) => (unsureEnd(c) && sealed(c)) || noDate(true, "to")(c)]];
const ROWS: Record<string, Rule[]> = {
  "job years": yearCells,
  "project years": yearCells,
  "job work": [[/^(\d+) (?:projects?|clients?)$/, (c) => c.n > 0 && c.n <= of(c, "project", "client").filter((x) => !x.hidden).length], ...cell(["project", "client"])],
  "job tech": [[/^(\d+) technolog(?:y|ies)$/, (c) => c.n <= of(c, ...TECH).filter((x) => !x.hidden).length], [/^N(?: \(\w+\))?(?: \+#)?$/, (c) => of(c, ...TECH).some((x) => !x.hidden)], ...cell(TECH)],
  "project tech": [[/^(\d+) technolog(?:y|ies)$/, (c) => c.n <= of(c, ...TECH).filter((x) => !x.hidden).length], [/^N(?: \(\w+\))?(?: \+#)?$/, (c) => of(c, ...TECH).some((x) => !x.hidden)], ...cell(TECH)],
  "for whom": [[/^N$/, (c) => of(c, "client", "employer").some((x) => !x.hidden)], ...cell(["client", "employer"])],
  "tech where": [[/^N(?:(?: at|,| and) N)*(?: and # more)?$/, (c) => uses(c).some((x) => !x.hidden)], [/^Not on file$/, (c) => noneOnFile(uses(c)) && !waitingAt(c, "used")], [/^Not shown$/, (c) => onlyHeld(uses(c))]],
  "tech years": [dateSaid, [/^still going$/, going], [/^Not on file$/, (c) => noUseYears(false)(c) && !waitingAt(c, "used")], [/^Waits for your yes$/, (c) => waitingAt(c, "used") > 0 && !uses(c).some((x) => !x.hidden && dated(x))], [/^Not shown$/, noUseYears(true)], [/^end not on file$/, noUseEnd(false)], [/^end is not shown$/, noUseEnd(true)]],
  "tech meta": [
    [/^Proof: (?:On a profile or in a document|Only mentioned|You said it)$/, () => true],
    [/^Last used: (?:\w{3} )?\d{4}(?:, rusty)?$/, (c) => ownDate(c, "from", "to") || uses(c).some((x) => !x.hidden && !kept(x.o) && dated(x))],
  ],
  "cert version": [[/^\d+$/, (c) => c.node.name.endsWith(` ${c.n}`)], [/^Not on file$/, (c) => !sealed(c)], [/^Not shown$/, sealed]],
  "cert earned": [dateSaid, [/^Not on file$/, noDate(false, "from")], [/^Not shown$/, noDate(true, "from")]],
  "cert runs out": [[/^Ran out (?:\w{3} )?\d{4}$/, (c) => ownDate(c, "to")], dateSaid, [/^Not on file$/, (c) => c.node.to === "going" || noDate(false, "to")(c)], [/^Not shown$/, (c) => (c.node.to === "going" && heldPaper(c)) || noDate(true, "to")(c)]],
  "cert sources": [
    [/^1(?: The certificate itself is not on file\.)?$/, openPaper],
    [/^Your own word The certificate itself is not on file\.$/, (c) => !openPaper(c) && !heldPaper(c) && confirmed(c)],
    [/^Not on file The certificate itself is not on file\.$/, (c) => !openPaper(c) && !heldPaper(c) && !confirmed(c)],
    [/^Not shown The certificate itself is not on file\.$/, (c) => !openPaper(c) && heldPaper(c)],
  ],
  when: [
    dateSaid,
    [/^still going$/, going],
    [/^Not on file$/, noDate(false, "from", "to")],
    [/^Not shown$/, noDate(true, "from", "to")],
    [/^end not on file$/, noDate(false, "to")],
    [/^end is not shown$/, noDate(true, "to")],
    [/^Earned date not on file$/, noDate(false, "from")],
    [/^Earned date is not shown$/, noDate(true, "from")],
    [/^expiry not on file$/, noDate(false, "to")],
    [/^expiry is not shown$/, noDate(true, "to")],
  ],
};

/** Blocks of a page that say nothing of their own: names, headings, the lines of the list and of the papers. */
const PLAIN: Record<string, RegExp> = {
  "pg-title": /^N$/,
  "pg-do": /^(?:Answer on the card)?(?:Undo what was taken in)?$/,
  "pg-sec-h": /^(?:Where you used it (?:#|in (?:# (?:jobs?|projects?|clients?)(?: and )?)+)|What you (?:used|did for them)|What it (?:says|shows that you know)|Where(?: it belongs)?|Certificates that show it|Technologies|Projects tied to it|Also tied to|Certificates|For whom|Projects|Roles|The job|Used there|What came of it|Tied to N itself) ?#?$/,
  "pg-sub-group": /^(?:(?:Projects|Technologies|For whom|for|result|used|certificate|role) ?#? ?)+$/,
  "pg-margin-h": /^Where it is written #$/,
  "pg-src-head": /^#?N, line #(?:(?:(?: #)? lines? here)|Says no)?$/,
  "pg-src-text": /^N$/,
  "pg-ties": /^(?:A client (?:at|of) (?:your role )?N|Used at # jobs?: N|Used in: (?:your role )?N)(?: ?that you used it here waits for your yes)?(?:(?:,|,? at| and)(?: your role)? N(?: ?that you used it here waits for your yes)?)*$/,
  "job title": /^N(?:, N)*$/,
  "pg-body": /^(?:(?:Number|Given by) Not shown|(?:(?:Earned|Ran out|Runs out) D|(?:From your time there|(?:Number |Given by )?N)(?: ?\([\w ]+\))?(?: (?:(?:Your role|A project|A client|Field|Deployment|School|Course|Milestone)(?: · )?)?(?:At N(?: and N)*)?)?(?: (?:some time in |from |since |until )?D(?: to D|, still going)?)?)(?: ?(?:Yes|You said no|that (?:it belongs to this job|you used it here|they were a client here) waits for your yes))?(?: ?#)?)$/,
};

function normal(names: readonly string[], text: string): string {
  let t = text;
  for (const name of names) t = t.split(name).join("N");
  return t.replace(/(?:\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) )?(?<!\d)(?:19|20)\d\d/g, "D").replace(/\d+/g, "#");
}

/** Which rows of the table were used, and which kinds of page were drawn: a test that saw nothing proves nothing. */
const used = new Set<string>();
const drawn = new Set<string>();

function wrongs(window: Window, career: Career, names: readonly string[]): string[] {
  const out: string[] = [];
  const held = [...career.nodes.values()].filter((n) => n.fate === "held").map((n) => n.name);
  for (const piece of career.pieces) {
    const node = career.nodes.get(piece.id)!;
    if (piece.page) drawn.add(node.kind);
    // A row's title and "For whom" name only what may be named: an employer or client on a tie that shows.
    const shown = new Set(related(career, node).filter((x) => !x.hidden).map((x) => x.o.name));
    if (piece.row?.kind === "role") {
      const title = jobPrimary(piece.row);
      for (const name of title.sub ? title.main.split(", ") : []) if (!shown.has(name)) out.push(`title names ${name} | ${node.fate}`);
    }
    if (piece.row?.kind === "project") for (const name of piece.row.forWhom ?? []) if (!shown.has(name)) out.push(`"For whom" names ${name} | ${node.fate}`);
    for (const [where, text] of said(window, piece.page, piece.row)) {
      const label = `${node.kind} ${node.fate} | ${where}: ${text}`;
      for (const name of held) if (new RegExp(`${name}(?!\\d)`).test(text)) out.push(`names a held piece | ${label}`);
      if (where === "pg-src-head" && /Says no$/.test(text) !== /^\d*against\.txt/.test(text)) out.push(`untrue: who says no | ${label}`);
      if (PLAIN[where]) {
        if (!PLAIN[where].test(normal(names, text))) out.push(`not in the table | ${label} | ${normal(names, text)}`);
        continue;
      }
      const rules = HEAD[where] ?? ROWS[where];
      const split = where === "pg-sure" ? " · " : where === "tech meta" ? /\s*·\s*/ : where === "when" || where === "pg-when" || where === "tech years" ? /[;,] / : where === "pg-none" || where === "pg-held" || where === "pg-paper" ? "\n" : where.endsWith("tech") || where === "tech where" || where === "for whom" ? "\n" : ", ";
      const ctx = { career, node, page: piece.page, row: piece.row };
      let rest = text;
      // "N waiting" stands after the names, or alone: it is the number the opened page shows.
      const counted = /(?:^|, )(\d+) waiting$/.exec(rest);
      if (counted) {
        rest = rest.slice(0, counted.index);
        const what = where === "tech where" ? "used" : where === "job work" || where === "for whom" ? "client" : "technology";
        const expected = waitingAt({ ...ctx, n: 0 }, what, rest);
        if (Number(counted[1]) !== expected) out.push(`untrue: ${counted[1]} waiting, not ${expected} | ${label}`);
        used.add(`${where} waiting`);
      } else if (where === "job tech" || where === "project tech" || where === "tech where") {
        const what = where === "tech where" ? "used" : "technology";
        const expected = waitingAt({ ...ctx, n: 0 }, what, rest);
        if (expected) out.push(`does not say that ${expected} wait | ${label}`);
      }
      // Several spans of one technology are joined by "and", and so are the kinds of place it was used in.
      const claims = rest.split(split).flatMap((one) => (where === "pg-when" && !USED_IN.test(one) ? one.split(" and ") : [one]));
      for (let claim of claims) {
        claim = claim.trim();
        if (claim === "" || claim === "rusty") continue;
        // Used in several places: each span stands with its place, and is about that place's work.
        const placed = where === "pg-when" ? /^([^:]+): (.*)$/.exec(claim) : null;
        if (placed) {
          claim = placed[2]!;
          if (claim === "years not on file") {
            const here = uses({ ...ctx, n: 0 }).filter((x) => !x.hidden && (placed[1]!.startsWith(x.o.name) || near(career, x.o.id).some((y) => !y.hidden && placed[1]!.startsWith(y.o.name))));
            if (here.length && here.every(dated)) out.push(`untrue: ${placed[0]} | ${label}`);
            continue;
          }
        }
        const shaped = where === "tech where" ? normal(names, claim) : where.endsWith("tech") || where === "for whom" ? normal(names, claim).replace(/^N(?:, N)*/, "N").replace(/, # technolog/, ", # technolog") : claim;
        const parts = where.endsWith("tech") ? shaped.split(/, (?=#)/).map((p) => (/^#/.test(p) ? claim.slice(claim.lastIndexOf(", ") + 2) : p)) : [shaped];
        for (const part of parts) {
          const rule = rules?.find(([shape]) => shape.test(part));
          if (rule) used.add(`${where} ${String(rule[0])}`);
          if (!rule) out.push(`not in the table | ${label} | ${part}`);
          else if (!rule[1]({ ...ctx, n: Number(/\d+/.exec(part)?.[0] ?? 0), said: part })) out.push(`untrue: ${part} | ${label}`);
        }
      }
    }
  }
  return out;
}

// Four cases of thirty careers: each takes a few seconds, and half a minute on a busy computer. The limit is only there to end a case that hangs.
const BATCH = 30;

describe("every sentence of Record, against the record that was written (rt-82)", () => {
  for (const first of [0, 1, 2, 3].map((i) => i * BATCH)) {
    it(`says only what is so, on careers ${first} to ${first + BATCH - 1}`, { timeout: 180_000 }, async () => {
      const window = new Window();
      const found: string[] = [];
      for await (const career of careers(dir, first, BATCH)) {
        const names = [...career.names].sort((a, b) => b.length - a.length);
        found.push(...wrongs(window, career, names).map((w) => `career ${career.n}: ${w}`));
      }
      expect(found).toEqual([]);
    });
  }

  it("has drawn every kind of page and said every sentence for what is missing", () => {
    expect([...drawn].sort()).toEqual(["certification", "client", "concept", "coursework", "deployment", "domain", "education", "employer", "methodology", "milestone", "outcome", "project", "role", "skill"]);
    const table = [...Object.entries(HEAD), ...Object.entries(ROWS)].flatMap(([where, rules]) => rules.map(([shape]) => `${where} ${String(shape)}`));
    const missingSaid = table.filter((row) => /not on file|is not shown|are not shown|Not shown|no source|own word|Not on file|not tied/i.test(row));
    // A start that is shown beside an end that is not needs an open paper that gives only the start; these careers have
    // none such. src/__tests__/fact-shown.test.ts has one.
    const startOnly = ["job years", "project years", "when"].map((where) => `${where} /^end is not shown$/`);
    expect(missingSaid.filter((row) => !used.has(row) && !startOnly.includes(row))).toEqual([]);
    // And a number of waiting things in every kind of cell that can have one.
    expect(["job work", "job tech", "project tech", "for whom", "tech where"].filter((where) => !used.has(`${where} waiting`))).toEqual([]);
  });
});

export function said(window: Window, page: Opened | null, row: FactRow | undefined): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  const document = window.document;
  const take = (where: string, markup: string) => {
    document.body.innerHTML = markup;
    const inline = new Set(["SPAN", "A", "B", "EM", "STRONG", "BUTTON", "SVG", "PATH", "TIME", "ABBR", "SUP", "SMALL", "MARK", "BDI"]);
    const walk = (el: any) => {
      let line = "";
      const flush = () => {
        const t = line.replace(/\s+/g, " ").trim();
        if (t) out.push([where === "page" ? (el.getAttribute?.("class") ?? el.tagName).split(" ")[0] : where, t]);
        line = "";
      };
      for (const node of el.childNodes) {
        if (node.nodeType === 3) line += node.textContent;
        else if (node.nodeType === 1) {
          if (inline.has(node.tagName.toUpperCase()) && !node.querySelector("p,div,ul,li")) line += node.textContent;
          else {
            flush();
            walk(node);
          }
        }
      }
      flush();
    };
    walk(document.body);
  };
  if (page) take("page", renderToStaticMarkup(<Page opened={page} state="ready" />));
  if (row) {
    const cell = (where: string, node: React.ReactNode) => take(where, renderToStaticMarkup(<div>{node}</div>));
    if (row.kind === "role" || row.kind === "employer") {
      const title = jobPrimary(row);
      cell("job title", <><div>{title.main}</div><div>{title.sub}</div></>);
      cell("job years", yearsOf(row));
      cell("job work", jobWork(row));
      cell("job tech", <TechList fact={row} />);
    } else if (row.kind === "project") {
      cell("for whom", formatForWhom(row));
      cell("project years", yearsOf(row));
      cell("project tech", <TechList fact={row} />);
    } else if (row.kind === "skill" || row.kind === "concept" || row.kind === "methodology") {
      cell("tech years", formatTechYears(row));
      cell("tech where", formatWhere(row));
      cell("tech meta", <SkillMeta fact={row} />);
    } else cell("when", span(row));
    if (row.kind === "certification") {
      cell("cert version", <VersionCell fact={row} mirror={false} />);
      cell("cert earned", earnedWords(row));
      cell("cert runs out", <RunsOutCell fact={row} />);
      cell("cert sources", <CertificateSources fact={row} />);
    }
  }
  return out;
}

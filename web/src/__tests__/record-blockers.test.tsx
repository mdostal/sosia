// @vitest-environment node
// The seven untrue sentences of the fourth review of rt-82, each on the twin it was found with (made-up names).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { Page } from "../parts/Page.tsx";
import { certLine, formatForWhom, formatTechYears, formatWhere, jobPrimary, jobWork, SkillMeta, TechList } from "../screens/Record.tsx";

const core = (file: string): Promise<any> => import(/* @vite-ignore */ new URL(`../../../src/${file}`, import.meta.url).href);

let dir: string;
let store: any, home: any, openedMod: any, holds: any, record: any, owner: any, Database: any;
beforeAll(async () => {
  [store, home, openedMod, holds, record, owner] = await Promise.all(["graph/store.ts", "home.ts", "opened.ts", "paper-hold.ts", "record.ts", "owner.ts"].map(core));
  Database = (await import("node:sqlite")).DatabaseSync;
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sosia-blockers-"));
});
afterAll(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

const yes = { confirmationState: "owner_confirmed" };
let serial = 0;
function twin() {
  const at = path.join(dir, `t${(serial += 1)}`);
  home.createTwin(home.twinDbPath(at), "own").close();
  const db = new Database(home.twinDbPath(at));
  home.setMeta(db, "owner_names", JSON.stringify(["Marlo Quill"]));
  const node = (kind: string, name: string, more: object = {}): number => store.upsertCareerNode({ kind, name, identityKey: `${name}-${(serial += 1)}`, ...yes, ...more }, { db }).id;
  const tie = (fromId: number, toId: number, relation: string, more: object = yes): number => store.linkCareerNodes({ fromId, toId, relation, ...more }, { db }).id;
  const doc = (name: string) => record.addDocument(at, { name: `${name}.txt`, text: `${name} at work.` });
  const paper = (target: object, name: string) => {
    const added = doc(name);
    store.addCareerEvidence(target, { sourceKind: "document", source: `${added.link}#line=1`, passage: `${name} at work.`, ownerConfirmed: true }, { db });
    return added;
  };
  /** The words of one opened page, as the window draws it. */
  const read = (id: number): string => {
    const r = home.openTwin(at);
    try {
      return renderToStaticMarkup(<Page opened={openedMod.opened(r, id)} state="ready" />).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    } finally {
      r.close();
    }
  };
  /** One fact's row, as the list gives it. */
  const row = (id: number): any => {
    const r = home.openTwin(at);
    try {
      return owner.listFacts(r, { one: id }).items[0];
    } finally {
      r.close();
    }
  };
  /** One waiting line of a paper: something was used, or someone was a client, at a piece on file. */
  const waits = (kind: string, name: string, to: { kind: string; name: string }) => {
    const line = `Marlo Quill: ${name} at ${to.name}.`;
    const added = record.addDocument(at, { name: `${name}-${(serial += 1)}.txt`, text: line });
    expect(record.suggest(at, { source: `${added.link}#line=1`, passage: line, change: { do: "tie", kind, name, to } })).toBe("added");
  };
  return { at, node, tie, doc, paper, read, row, waits };
}

describe("the fourth review's sentences (rt-82)", () => {
  it("counts every waiting line read from one line of a paper", () => {
    const t = twin();
    const job = t.node("employer", "Loom Works");
    const line = "Marlo Quill used Ada, Elm and Nim at Loom Works.";
    const cv = record.addDocument(t.at, { name: "cv.txt", text: line });
    for (const name of ["Ada", "Elm", "Nim"])
      expect(record.suggest(t.at, { source: `${cv.link}#line=1`, passage: line, change: { do: "tie", kind: "skill", name, to: { kind: "employer", name: "Loom Works" } } })).toBe("added");
    expect(t.read(job)).toContain("3 wait for you");
  });

  it("does not say a job names no project where a role there has one", () => {
    const t = twin();
    const firm = t.node("employer", "Firm");
    const role = t.node("role", "Mate");
    const project = t.node("project", "Shuttle");
    t.tie(role, firm, "role_at");
    t.tie(project, role, "part_of");
    t.tie(project, t.node("skill", "Rust"), "uses_skill");
    expect(t.read(firm)).not.toContain("No source names a project here");
  });

  it("does not say there is no work or employer where the far end is held", () => {
    const t = twin();
    const rust = t.node("skill", "Rust");
    const project = t.node("project", "Sealed", { confirmationState: "proposed" });
    const sealed = t.doc("sealed");
    store.addCareerEvidence({ nodeId: project }, { sourceKind: "document", source: `${sealed.link}#line=1`, passage: "sealed at work." }, { db: new Database(home.twinDbPath(t.at)) });
    t.tie(project, rust, "uses_skill");
    const role = t.node("role", "Mate");
    const firm = t.node("employer", "Firm", { confirmationState: "proposed" });
    store.addCareerEvidence({ nodeId: firm }, { sourceKind: "document", source: `${sealed.link}#line=1`, passage: "sealed at work." }, { db: new Database(home.twinDbPath(t.at)) });
    t.tie(role, firm, "role_at");
    holds.holdPaper(t.at, sealed.id);
    expect(t.read(rust)).not.toMatch(/not tied to any work/i);
    expect(t.read(role)).not.toMatch(/employer not on file/i);
  });

  it("does not say there is no paper where one is held", () => {
    const t = twin();
    const rust = t.node("skill", "Rust");
    const edge = t.tie(t.node("role", "Mate"), rust, "uses_skill");
    const sealed = t.paper({ edgeId: edge }, "sealed");
    holds.holdPaper(t.at, sealed.id);
    expect(t.read(rust)).not.toMatch(/only your own word|no paper on file|no source on file/i);
  });

  it("does not say a line's thing has no source where it has two", () => {
    const t = twin();
    const role = t.node("role", "Mate");
    const zig = t.node("skill", "Zig");
    t.paper({ nodeId: zig }, "one");
    t.paper({ nodeId: zig }, "two");
    t.tie(role, zig, "uses_skill", { confirmationState: "proposed" });
    expect(t.read(role)).not.toContain("No source on file");
  });

  it("does not say a certificate has no date where its end is on file", () => {
    const t = twin();
    const cert = t.node("certification", "Knot badge", { validTo: "2019-06" });
    const said = t.read(cert);
    expect(said).not.toMatch(/(^| )Date not on file/);
    expect(said).toMatch(/earned date not on file, ran out Jun 2019/i);
  });

  it("names the role, not two jobs, where one tie is to a role at both", () => {
    const t = twin();
    const role = t.node("role", "Engineer");
    for (const name of ["Alder", "Birch"]) t.tie(role, t.node("employer", name), "role_at");
    const client = t.node("client", "Tansy");
    t.tie(role, client, "client_of");
    const zig = t.node("skill", "Zig");
    t.tie(role, zig, "uses_skill");
    expect(t.read(client)).toContain("Engineer At Alder and Birch");
    expect(t.read(zig)).not.toContain("Used at 2 jobs");
  });
});

const words = (node: React.ReactNode): string => renderToStaticMarkup(<div>{node}</div>).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").replace(/ ([,;:])/g, "$1").trim();
const proposed = { confirmationState: "proposed" };

describe("the fifth review's sentences (rt-82)", () => {
  /** "Quietfirm" is known from one paper only, which is then held; its tie to the role has the owner's yes. */
  function quiet() {
    const t = twin();
    const firm = t.node("employer", "Quietfirm", proposed);
    const sealed = t.doc("sealed");
    const db = new Database(home.twinDbPath(t.at));
    store.addCareerEvidence({ nodeId: firm }, { sourceKind: "document", source: `${sealed.link}#line=1`, passage: "sealed at work." }, { db });
    const role = t.node("role", "Mate");
    const project = t.node("project", "Shuttle");
    t.tie(role, firm, "role_at");
    t.tie(project, firm, "part_of");
    holds.holdPaper(t.at, sealed.id);
    return { t, role, project };
  }

  it("does not name a held employer on a row, and says it is not shown", () => {
    const { t, role, project } = quiet();
    expect(jobPrimary(t.row(role))).toEqual({ main: "Mate", sub: null });
    expect(t.row(project).employers).toEqual([]);
    expect(words(formatForWhom(t.row(project)))).toBe("Not shown");
    expect(t.read(role)).toContain("employer is not shown");
  });

  it("says until when a technology was used where only the end is on file", () => {
    const t = twin();
    const role = t.node("role", "Mate", { validTo: "2013" });
    const rust = t.node("skill", "Rust");
    t.tie(role, rust, "uses_skill");
    expect(formatTechYears(t.row(rust))).toBe("until 2013");
    expect(t.read(rust)).toContain("Used in 1 job, until 2013");
    expect(t.read(rust)).not.toMatch(/years not on file/i);
  });

  it("counts what waits, and never says it is not on file", () => {
    const t = twin();
    const role = t.node("role", "Mate");
    for (const name of ["Ada", "Elm", "Nim"]) t.waits("skill", name, { kind: "role", name: "Mate" });
    expect(words(<TechList fact={t.row(role)} />)).toBe("3 waiting");
    const go = t.node("skill", "Go");
    t.tie(role, go, "uses_skill");
    expect(words(<TechList fact={t.row(role)} />)).toContain("Go, 3 waiting");

    // A client waits at a job with no role under it, or at a project: the only ties a client can wait with.
    const birch = t.node("employer", "Birch");
    t.waits("client", "Tansy", { kind: "employer", name: "Birch" });
    expect(jobWork(t.row(birch))).toBe("1 waiting");

    const project = t.node("project", "Shuttle");
    t.waits("project", "Shuttle", { kind: "client", name: "Rook" });
    expect(words(formatForWhom(t.row(project)))).toBe("1 waiting");

    const hemp = t.node("skill", "Hemp");
    t.waits("skill", "Hemp", { kind: "role", name: "Mate" });
    expect(words(formatWhere(t.row(hemp)))).toBe("1 waiting");
    expect(t.read(hemp)).not.toMatch(/not tied to any work|not on file/i);
  });

  it("explains a '?' at a technology and a client, and marks a waiting place where it was used", () => {
    const t = twin();
    const job = t.node("employer", "Alder");
    const zig = t.node("skill", "Zig");
    const tansy = t.node("client", "Tansy");
    t.tie(job, zig, "uses_skill", proposed);
    t.tie(job, tansy, "client_of", proposed);
    const at = (id: number) => renderToStaticMarkup(<Page opened={(() => { const r = home.openTwin(t.at); try { return openedMod.opened(r, id); } finally { r.close(); } })()} state="ready" />);
    expect(at(job)).toContain('aria-label="that you used it here waits for your yes"');
    expect(at(job)).toContain('aria-label="that they were a client here waits for your yes"');
    expect(at(zig)).toContain('aria-label="that you used it here waits for your yes"');
    // A page with no lines is one column.
    expect(at(zig)).toContain("pg-cols is-single");
  });

  it("says the years of use in the head and each with its job in the list, and does not say the years twice", () => {
    const t = twin();
    const rust = t.node("skill", "Rust");
    for (const [name, validFrom, validTo] of [["Alder", "2011", "2012"], ["Birch", "2016", undefined]] as const) {
      const job = t.node("employer", name, { validFrom, ...(validTo ? { validTo } : {}) });
      t.tie(job, rust, "uses_skill");
    }
    const said = t.read(rust);
    expect(said).toContain("Used in 2 jobs, 2011 to 2012 and 2016, end not on file");
    expect(said).toMatch(/Alder\s+From your time there\s+2011 to 2012.*Birch\s+From your time there\s+from 2016/);
    expect(words(<SkillMeta fact={t.row(rust)} />)).not.toContain("Years used");
  });

  it("says a certificate's date is not shown where its paper is held", () => {
    const t = twin();
    const skill = t.node("skill", "Knots");
    const cert = t.node("certification", "Knot badge");
    t.tie(skill, cert, "evidenced_by");
    const sealed = t.paper({ nodeId: cert }, "sealed");
    holds.holdPaper(t.at, sealed.id);
    expect(certLine(t.row(skill).certificates[0])).toContain("Earned date is not shown · Expiry is not shown");
  });

  it("names the employer of a project tied only to a role, and dates a result by its end", () => {
    const t = twin();
    const job = t.node("employer", "Alder");
    const role = t.node("role", "Mate");
    const project = t.node("project", "Shuttle");
    const result = t.node("outcome", "Fewer knots", { validTo: "2013" });
    t.tie(role, job, "role_at");
    t.tie(project, role, "part_of");
    t.tie(role, result, "achieved");
    expect(words(formatForWhom(t.row(project)))).toBe("Alder");
    expect(t.read(result)).toContain("Until 2013");
  });
});

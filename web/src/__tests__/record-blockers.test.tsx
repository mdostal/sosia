// @vitest-environment node
// The seven untrue sentences of the fourth review of rt-82, each on the twin it was found with (made-up names).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { Page } from "../parts/Page.tsx";

const core = (file: string): Promise<any> => import(/* @vite-ignore */ new URL(`../../../src/${file}`, import.meta.url).href);

let dir: string;
let store: any, home: any, openedMod: any, holds: any, record: any, Database: any;
beforeAll(async () => {
  [store, home, openedMod, holds, record] = await Promise.all(["graph/store.ts", "home.ts", "opened.ts", "paper-hold.ts", "record.ts"].map(core));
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
  return { at, node, tie, doc, paper, read };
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
    expect(t.read(client)).toContain("your role Engineer, at Alder and Birch");
    expect(t.read(zig)).not.toContain("Used at 2 jobs");
  });
});

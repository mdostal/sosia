// The pure adaptive interviewer (PANT-2179): career depth, chapter plans,
// Dialogue-KT gap ranking and voice transcripts, on hand-built snapshots.
// Invented data.
import { describe, expect, it } from "vitest";

import {
  GAP_VALUE,
  type GraphSnapshot,
  type SnapshotNode,
  conflictProbe,
  detectCareerDepth,
  knowledgeState,
  parseVoiceTranscript,
  planChapters,
  probeKey,
  rankGapProbes,
} from "../graph/index.ts";

const NOW = "2026-06-01T00:00:00.000Z";
let nextId = 1;

function node(kind: SnapshotNode["kind"], name: string, extra: Partial<SnapshotNode> = {}): SnapshotNode {
  return {
    id: nextId++,
    kind,
    name,
    summary: null,
    attributes: {},
    validFrom: null,
    validTo: null,
    confirmationState: "inferred",
    fluencyTier: null,
    lastPracticedAt: null,
    ...extra,
  };
}

const empty = (): GraphSnapshot => ({ nodes: [], edges: [], evidence: [], facets: [] });
let edgeId = 1;
const edge = (from: SnapshotNode, to: SnapshotNode, relation: GraphSnapshot["edges"][number]["relation"]) => ({
  id: edgeId++,
  fromId: from.id,
  toId: to.id,
  relation,
  confirmationState: "inferred" as const,
});

function student(): GraphSnapshot {
  const school = node("education", "BSc Computer Science", { validFrom: "2022-09", validTo: "2026-05" });
  const course = node("coursework", "Distributed Systems");
  const capstone = node("project", "Campus Rideshare App", { summary: "A ride matching app for students" });
  const internship = node("role", "Software Engineering Intern", { validFrom: "2025-06", validTo: "2025-08" });
  const python = node("skill", "Python");
  const snap = empty();
  snap.nodes.push(school, course, capstone, internship, python);
  snap.edges.push(edge(course, school, "part_of"), edge(capstone, python, "uses_skill"));
  return snap;
}

function veteran(): GraphSnapshot {
  const snap = empty();
  const bank = node("employer", "Northwind Bank", { validFrom: "2016-01" });
  const director = node("role", "Director of Platform Engineering", { validFrom: "2019-03" });
  const startup = node("employer", "Quickship Logistics", { validFrom: "2009-02", validTo: "2015-12" });
  const eng = node("role", "Senior Engineer", { validFrom: "2006-05", validTo: "2009-01" });
  const ledger = node("project", "Real-time Ledger", { summary: "Core ledger rewrite" });
  const router = node("project", "Route Optimizer");
  const kafka = node("skill", "Kafka", { lastPracticedAt: "2024-10", fluencyTier: "architect" });
  const perl = node("skill", "Perl", { lastPracticedAt: "2010", fluencyTier: "working" });
  const fintech = node("domain", "Fintech");
  const logistics = node("domain", "Logistics");
  snap.nodes.push(bank, director, startup, eng, ledger, router, kafka, perl, fintech, logistics);
  snap.edges.push(
    edge(director, bank, "role_at"),
    edge(ledger, bank, "part_of"),
    edge(router, startup, "part_of"),
    edge(ledger, kafka, "uses_skill"),
    edge(router, perl, "uses_skill"),
    edge(ledger, fintech, "in_domain"),
    edge(router, logistics, "in_domain"),
  );
  return snap;
}

describe("detectCareerDepth", () => {
  it("places a student with one internship as early career", () => {
    const depth = detectCareerDepth(student(), NOW);
    expect(depth.profile).toBe("early_career");
    expect(depth.years).toBeNull();
    expect(depth.signals.join(" ")).toMatch(/internship or student role/);
  });

  it("places a 20-year director as staff_exec, counting overlapping roles once", () => {
    const depth = detectCareerDepth(veteran(), NOW);
    expect(depth.profile).toBe("staff_exec");
    expect(depth.years).toBeGreaterThan(19);
    expect(depth.years).toBeLessThan(21);
    expect(depth.signals.join(" ")).toMatch(/Director of Platform Engineering/);
  });

  it("defaults to mid_career and says so when nothing is dated", () => {
    const snap = empty();
    snap.nodes.push(node("project", "Something"));
    const depth = detectCareerDepth(snap, NOW);
    expect(depth.profile).toBe("mid_career");
    expect(depth.signals.join(" ")).toMatch(/default/);
  });

  it("calls six years of plain engineering mid career", () => {
    const snap = empty();
    snap.nodes.push(node("employer", "Acme", { validFrom: "2020-01" }));
    expect(detectCareerDepth(snap, NOW).profile).toBe("mid_career");
  });
});

describe("planChapters", () => {
  it("orders early career as coursework, capstone, internships, concepts, with small budgets", () => {
    const chapters = planChapters(student(), "early_career");
    expect(chapters.map((c) => c.key)).toEqual(["coursework", "capstone", "internships", "concepts"]);
    expect(chapters.every((c) => c.budget <= 3)).toBe(true);
    expect(chapters[1]!.nodeIds).toHaveLength(1);
  });

  it("sweeps a veteran by company, latest first, then the senior chapters", () => {
    const chapters = planChapters(veteran(), "staff_exec");
    const keys = chapters.map((c) => c.key);
    expect(keys[0]).toMatch(/^era:/);
    expect(chapters[0]!.title).toMatch(/^Northwind Bank/);
    expect(chapters[1]!.title).toMatch(/^Quickship Logistics \(2009-02 to 2015-12\)/);
    expect(keys.slice(2)).toEqual(["flagship", "tradeoffs", "leadership", "incidents", "transfers", "boundaries"]);
    expect(chapters.find((c) => c.key === "incidents")!.leadProbe).toBe("failure");
    expect(chapters[0]!.budget).toBeGreaterThan(planChapters(student(), "early_career")[0]!.budget);
  });

  it("asks open chapters when the graph is empty", () => {
    const chapters = planChapters(empty(), "staff_exec");
    expect(chapters[0]!.key).toBe("eras");
    expect(chapters.every((c) => c.nodeIds.length === 0 && c.openPrompt)).toBe(true);
  });
});

describe("rankGapProbes", () => {
  it("asks for a number before a summary, and drops what was asked", () => {
    const snap = veteran();
    const ledger = snap.nodes.find((n) => n.name === "Real-time Ledger")!;
    const probes = rankGapProbes(snap, { profile: "staff_exec", nodeIds: [ledger.id], facets: ["summary", "outcomes", "stack"], now: NOW });
    expect(probes[0]!.gap).toBe("missing_metric");
    expect(probes.map((p) => p.gap)).toContain("unlinked_transfer");
    const metric = probes.find((p) => p.gap === "missing_metric")!;
    expect(metric.value).toBeGreaterThan(probes.find((p) => p.facet === "stack")!.value);
    const asked = new Set(probes.map((p) => probeKey(p.nodeId, p.probe, p.facet)));
    expect(rankGapProbes(snap, { profile: "staff_exec", nodeIds: [ledger.id], facets: ["summary", "outcomes", "stack"], asked, now: NOW })).toEqual([]);
  });

  it("puts an ambiguous claim first and quotes both readings", () => {
    const snap = veteran();
    const router = snap.nodes.find((n) => n.name === "Route Optimizer")!;
    router.attributes.dateVariants = ["2010-2012", "2011-2014"];
    const probes = rankGapProbes(snap, { profile: "staff_exec", nodeIds: [router.id], facets: ["outcomes"], now: NOW });
    expect(probes[0]).toMatchObject({ gap: "ambiguous_claim", probe: "ambiguity", facet: "dates", choices: ["2010-2012", "2011-2014"] });
    expect(probes[0]!.text).toMatch(/2010-2012 or 2011-2014/);
  });

  it("asks a freshness confirmation for a stale skill, not for a current one", () => {
    const snap = veteran();
    const perl = snap.nodes.find((n) => n.name === "Perl")!;
    const kafka = snap.nodes.find((n) => n.name === "Kafka")!;
    const probes = rankGapProbes(snap, { profile: "staff_exec", nodeIds: [perl.id, kafka.id], facets: [], now: NOW });
    expect(probes.some((p) => p.nodeId === perl.id && p.gap === "stale_skill")).toBe(true);
    expect(probes.some((p) => p.nodeId === kafka.id && p.gap === "stale_skill")).toBe(false);
  });

  it("asks where an unapplied course was used", () => {
    const snap = student();
    const course = snap.nodes.find((n) => n.name === "Distributed Systems")!;
    const probes = rankGapProbes(snap, { profile: "early_career", nodeIds: [course.id], facets: [], now: NOW });
    expect(probes[0]).toMatchObject({ gap: "unlinked_transfer", probe: "transfer" });
  });

  it("ranks a node the owner already explained below an unknown one", () => {
    const snap = veteran();
    const ledger = snap.nodes.find((n) => n.name === "Real-time Ledger")!;
    const router = snap.nodes.find((n) => n.name === "Route Optimizer")!;
    for (const passage of ["a", "b", "c"]) snap.evidence.push({ target: `node:${ledger.id}`, sourceKind: "owner", passage, ownerConfirmed: true, stance: "affirms" });
    snap.facets.push({ nodeId: ledger.id, facet: "summary", status: "answered", value: "a ledger" });
    expect(knowledgeState(snap, ledger.id)).toBeGreaterThan(knowledgeState(snap, router.id));
    const probes = rankGapProbes(snap, { profile: "staff_exec", nodeIds: [ledger.id, router.id], facets: ["outcomes"], now: NOW });
    const metric = (id: number) => probes.find((p) => p.nodeId === id && p.gap === "missing_metric")!.value;
    expect(metric(router.id)).toBeGreaterThan(metric(ledger.id));
  });

  it("scores each gap as its value times what is unknown, and a lead probe 2 more", () => {
    const snap = empty();
    const [textiles, music] = [node("domain", "Textiles"), node("domain", "Music")];
    const dated = node("project", "Shed plan", { attributes: { dateVariants: ["2010-2012", "2011-2014"] } });
    const crossed = node("project", "Loom board", { summary: "Plans a warp." });
    const stale = node("skill", "Tablet weaving", { fluencyTier: "rusty", lastPracticedAt: "2009-01" });
    snap.nodes.push(textiles, music, dated, crossed, stale);
    snap.edges.push(edge(crossed, textiles, "in_domain"));
    const rank = (leadProbe?: "transfer") => rankGapProbes(snap, { profile: "mid_career", nodeIds: [dated.id, crossed.id, stale.id], facets: [], now: NOW, ...(leadProbe ? { leadProbe } : {}) });
    const probes = rank();
    for (const probe of probes) expect(probe.value).toBeCloseTo(GAP_VALUE[probe.gap] * (1 - knowledgeState(snap, probe.nodeId)), 2);
    const order = [...new Set(probes.map((probe) => probe.gap))];
    expect(order[0]).toBe("ambiguous_claim");
    expect(order[1]).toBe("missing_metric");
    expect(order.slice(2, 4).sort()).toEqual(["stale_skill", "unlinked_transfer"]);
    expect(order[4]).toBe("unconfirmed");
    expect(GAP_VALUE.missing_facet).toBeLessThan(GAP_VALUE.unconfirmed);
    const value = (all: typeof probes, id: number) => all.find((probe) => probe.nodeId === id && probe.probe === "transfer")!.value;
    expect(value(rank("transfer"), crossed.id)).toBeCloseTo(value(probes, crossed.id) + 2, 2);
  });

  it("wording follows the depth", () => {
    const snap = student();
    const capstone = snap.nodes.find((n) => n.name === "Campus Rideshare App")!;
    const early = rankGapProbes(snap, { profile: "early_career", nodeIds: [capstone.id], facets: ["outcomes"], now: NOW });
    const senior = rankGapProbes(snap, { profile: "staff_exec", nodeIds: [capstone.id], facets: ["outcomes"], now: NOW });
    expect(early.find((p) => p.facet === "outcomes")!.text).toMatch(/grade, a demo/);
    expect(senior.find((p) => p.facet === "outcomes")!.text).toMatch(/before and after/);
  });
});

describe("parseVoiceTranscript", () => {
  it("cleans a VTT memo: cues, timestamps, speakers, fillers, stutters", () => {
    const raw = "WEBVTT\n\n1\n00:00:01.000 --> 00:00:04.000\nSpeaker 1: Um, so we we cut, uh, latency from 900 to 120 ms.\n\n2\n00:00:04.500 --> 00:00:07.000\nSpeaker 1: You know, it was mostly caching.";
    const parsed = parseVoiceTranscript(raw);
    expect(parsed.text).toBe("so we cut, latency from 900 to 120 ms. it was mostly caching.");
    expect(parsed.control).toBeNull();
    expect(parsed.removed).toBeGreaterThanOrEqual(3);
  });

  it("reads a trailing control and keeps the answer before it", () => {
    expect(parseVoiceTranscript("We shipped it in March. Okay, skip this chapter.")).toEqual({ text: "We shipped it in March.", control: "skip_chapter", removed: 0 });
    expect(parseVoiceTranscript("That's all for today")).toMatchObject({ text: "", control: "wrap_up" });
    expect(parseVoiceTranscript("[00:12] keep going")).toMatchObject({ text: "", control: "keep_going" });
  });

  it("leaves a control word inside an answer alone", () => {
    expect(parseVoiceTranscript("I had to keep going after the outage for two days").control).toBeNull();
  });
});

describe("conflictProbe", () => {
  const evidence = (target: string, extra: Partial<GraphSnapshot["evidence"][number]>): GraphSnapshot["evidence"][number] => ({
    target,
    sourceKind: "document",
    passage: "",
    ownerConfirmed: false,
    stance: null,
    ...extra,
  });

  it("offers the distinct dated readings as choices on the dates facet", () => {
    const yard = node("project", "Harbour Crane Scheduler", { attributes: { dateVariants: ["2018-2019", "2018-2019", "2017-2020", "2016"] } });
    expect(conflictProbe(yard, [])).toEqual({
      text: "Your sources disagree on the dates for Harbour Crane Scheduler: 2018-2019 or 2017-2020 or 2016. Which is right?",
      choices: ["2018-2019", "2017-2020", "2016"],
      facet: "dates",
    });
  });

  it("does not ask about dates the owner already answered", () => {
    const yard = node("project", "Harbour Crane Scheduler", { attributes: { dateVariants: ["2018", "2019"] } });
    expect(conflictProbe(yard, [], [{ nodeId: yard.id, facet: "dates", status: "answered", value: "2018" }])).toBeNull();
    const snap = empty();
    snap.nodes.push(yard);
    snap.facets.push({ nodeId: yard.id, facet: "dates", status: "answered", value: "2018" });
    expect(rankGapProbes(snap, { profile: "mid_career", nodeIds: [yard.id], facets: [], now: NOW }).some((p) => p.gap === "ambiguous_claim")).toBe(false);
  });

  it("does not count the same reading twice as a conflict", () => {
    const yard = node("project", "Harbour Crane Scheduler", { attributes: { dateVariants: ["2018", "2018"] } });
    expect(conflictProbe(yard, [])).toBeNull();
  });

  it("offers a source and a doubting answer as the two choices, with no facet", () => {
    const tool = node("skill", "Fortran");
    const items = [
      evidence(`node:${tool.id}`, { sourceKind: "document", passage: "Fortran solvers for tidal models" }),
      evidence(`node:${tool.id}`, { sourceKind: "answer", passage: "I only read Fortran, never wrote it.", stance: "denies" }),
    ];
    expect(conflictProbe(tool, items)).toMatchObject({ choices: ["Fortran solvers for tidal models", "I only read Fortran, never wrote it."], facet: null });
  });

  it("does not count a staged interview proposal as the owner doubting a source", () => {
    const tool = node("skill", "Fortran");
    const items = [
      evidence(`node:${tool.id}`, { sourceKind: "document", passage: "Fortran solvers for tidal models" }),
      evidence(`node:${tool.id}`, { sourceKind: "answer", passage: "outcomes: tidal models", stance: "unclear", proposal: true }),
    ];
    expect(conflictProbe(tool, items)).toBeNull();
  });
});

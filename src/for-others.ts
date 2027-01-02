// What a neighbour sees (so-03). For anybody but the owner, each piece is
// private, may be described, or public. A piece takes its level from its own
// choice, or else from the narrowest source with one, or else from how it was
// first read: a website, a profile or a repository is public already, and
// everything else starts private. A skill's name and proof start described unless the owner makes it private; they may be
// told; its pieces each keep their own level.
//
// - public: the words come back, each with its link.
// - described: the link, where it came from and how much it proves; never its words.
// - private: nothing, not even that it is there.
//
// A client is never named until the owner says yes: every answer here is
// scrubbed of each client's name without one. Choices sit in choices.db by
// link with a print of the words; when the words behind a link change, the
// piece is private until the owner looks again (the stricter choice wins).
//
// A neighbour the owner gives one side (so-13) sees only that side's pieces:
// a piece from another side, or one waiting for a side, is private to it.
//
// This is about anybody but the owner. What the owner's own model sees is
// forModel() in model/for-model.ts, with its side (so-17).
import { certificateWords, certificateDetails } from "./linked-certificates.ts";
import type { DatabaseSync } from "node:sqlite";

import { clientNames, piecesSeen, setClientName, setPieceSeen, setSourceSeen, sourceSeen, ChoiceError, type Seen } from "./choices.ts";
import { evidenceSetAside, originalOf } from "./held.ts";
import { dropNames, keptByName, ownSeen } from "./kept-names.ts";
import { TAKEN_IN_NOTE, type Passage, type SideOf } from "./model/for-model.ts";
import { fromGigradar, heldBack, infoOf, pieceOf, pieces, SOURCES, type PieceInfo, type Source } from "./sides.ts";
import { edgesShown, factHidden, statesFor } from "./state.ts";
import { find, open, PROOF_MEANS, PROOF_OF, prove, skillsWithLevel, status, type Hit, type Proof } from "./twin.ts";

/** Sources that are out on the web already when Sosia first reads them: public until the owner says otherwise. */
export const PUBLIC_TODAY: ReadonlySet<Source> = new Set<Source>(["site", "linkedin", "repo"]);

/** The words for a skill the twin does not hold, said to somebody else. Never "no". */
export const NOT_KNOWN = "The twin has yet to learn this.";

/** What stands in for a client's name that the owner has not let out. */
export const A_CLIENT = "a client";

export interface SeenAnswer {
  link: string;
  seen: Seen;
  /** The piece's own choice, its source's, how it was first read, or a skill (name and proof only). */
  from: "piece" | "source" | "first read" | "skill";
  /** The words behind the link changed since the owner chose; private until the owner looks again. */
  again: boolean;
  skill: boolean;
  /** Only for a client's fact: whether the owner said it may be named. */
  client?: { named: boolean };
}

interface Resolved {
  seen: Seen;
  from: SeenAnswer["from"];
  again: boolean;
}

function resolve(info: PieceInfo, own: { seen: Seen; print: string } | null, bySource: Map<string, Seen>): Resolved {
  if (info.ownerOnly) return { seen: "private", from: "first read", again: false };
  if (own) return own.print === info.print ? { seen: own.seen, from: "piece", again: false } : { seen: "private", from: "piece", again: true };
  if (info.skill) return { seen: "described", from: "skill", again: false };
  for (const source of [...info.sources].reverse()) {
    const seen = bySource.get(source);
    if (seen) return { seen, from: "source", again: false };
  }
  return { seen: PUBLIC_TODAY.has(info.sources.at(-1)!) ? "public" : "private", from: "first read", again: false };
}

function pieceFor(db: DatabaseSync, link: string): { piece: string; info: PieceInfo } {
  const piece = pieceOf(link);
  const mirror = fromGigradar(db);
  const own = piece ? infoOf(db, piece, mirror) : null;
  if (!piece || !own) throw new ChoiceError("Nothing is stored under that link.");
  const original = originalOf(db, piece);
  const info = original === piece ? own : infoOf(db, original, mirror);
  if (!info) throw new ChoiceError("Nothing is stored under that link.");
  return { piece: original, info };
}

const clientFact = (db: DatabaseSync, piece: string): boolean => {
  const match = /^sosia:fact\/(\d+)$/.exec(piece);
  return Boolean(match && db.prepare("SELECT 1 FROM career_nodes WHERE id = ? AND kind = 'client'").get(Number(match[1])));
};

/** Who besides the owner may see one link, and why. Throws ChoiceError when nothing is stored under it. */
export function seenOf(db: DatabaseSync, choices: DatabaseSync, link: string): SeenAnswer {
  const { piece, info } = pieceFor(db, link);
  const answer: SeenAnswer = { link: piece, ...resolve(info, ownSeen(db, choices)(piece, info.print), sourceSeen(choices)), skill: info.skill };
  if (clientFact(db, piece)) answer.client = { named: clientNames(choices).get(piece) === info.print };
  return answer;
}

/** One link's level, read once per answer. */
export type SeenLimit = (link: string) => Seen;

export function seenLimit(db: DatabaseSync, choices: DatabaseSync, states?: ReturnType<typeof statesFor>): SeenLimit {
  const mirror = fromGigradar(db);
  const bySource = sourceSeen(choices), own = ownSeen(db, choices);
  const aside = evidenceSetAside(db);
  const known = new Map<string, Seen>();
  const targetOf = db.prepare("SELECT target FROM career_evidence WHERE id = ?");
  let resolvedStates = states;
  const statesOf = () => (resolvedStates ??= statesFor(db));
  let shows: ((edgeId: number) => boolean) | undefined;
  const limit: SeenLimit = (link) => {
    const piece = pieceOf(link);
    if (!piece) return "private";
    let seen = known.get(piece);
    if (!seen) {
      const orig = originalOf(db, piece);
      const ev = /^sosia:evidence\/(\d+)$/.exec(piece);
      if (ev) {
        const id = Number(ev[1]);
        const origEv = orig !== piece ? /^sosia:evidence\/(\d+)$/.exec(orig) : null;
        if (aside.has(id)) {
          seen = "private";
        } else {
          for (const evId of origEv ? [id, Number(origEv[1])] : [id]) {
            const row = targetOf.get(evId) as { target: string } | undefined;
            if (row?.target.startsWith("edge:")) {
              const edgeId = Number(row.target.slice(5));
              if (!Number.isInteger(edgeId) || !(shows ??= edgesShown(db, "neighbour", (factLink) => limit(factLink) !== "private", statesOf()))(edgeId)) {
                seen = "private";
                break;
              }
            }
          }
        }
      }
      if (!seen) {
        const fact = /^sosia:fact\/(\d+)$/.exec(piece);
        const origFact = orig !== piece ? /^sosia:fact\/(\d+)$/.exec(orig) : null;
        if ((fact && factHidden(statesOf(), Number(fact[1]))) || (origFact && factHidden(statesOf(), Number(origFact[1])))) {
          seen = "private";
        }
      }
      if (!seen) {
        const info = infoOf(db, orig, mirror);
        seen = info ? resolve(info, own(orig, info.print), bySource).seen : "private";
      }
      known.set(piece, seen);
    }
    return seen;
  };
  return limit;
}

/** Says who may see one piece, as its words are now; null lets it follow its source again. Skills start described and may be made private. */
export function chooseSeen(db: DatabaseSync, choices: DatabaseSync, link: string, seen: Seen | null): void {
  const { piece, info } = pieceFor(db, link);
  if (info.ownerOnly) throw new ChoiceError("Original documents and pending suggestions stay private.");
  if (info.skill && seen === "public") throw new ChoiceError("A skill may be private or described, not public: each of its pieces has its own choice.");
  if (seen !== "private") dropNames(db, choices, piece);
  setPieceSeen(choices, piece, seen, info.print);
}

/** Says who may see everything from one source; null lets it go back to how it was first read. */
export function chooseSourceSeen(choices: DatabaseSync, source: Source, seen: Seen | null): void {
  if (!Object.hasOwn(SOURCES, source)) throw new ChoiceError("There is no such source.");
  setSourceSeen(choices, source, seen);
}

/** The owner's yes, or no, to name one client. The yes holds for the client's fact as it is now. */
export function nameClient(db: DatabaseSync, choices: DatabaseSync, link: string, yes: boolean): void {
  const { piece, info } = pieceFor(db, link);
  if (!clientFact(db, piece)) throw new ChoiceError("Only a client is asked about by name.");
  setClientName(choices, piece, yes, info.print);
}

/** The names of every client without the owner's yes, withdrawn ones too: none of them may come out. */
export function unnamedClients(db: DatabaseSync, choices: DatabaseSync): string[] {
  const yes = clientNames(choices);
  const mirror = fromGigradar(db);
  const names = new Set<string>();
  for (const row of db.prepare("SELECT id, name FROM career_nodes WHERE kind = 'client' ORDER BY id").all() as Array<{ id: number; name: string }>) {
    const link = `sosia:fact/${row.id}`;
    const said = yes.get(link);
    if (said === undefined || said !== infoOf(db, link, mirror)?.print) names.add(row.name.trim().replace(/\s+/g, " "));
  }
  return [...names].filter(Boolean);
}

export interface OthersView {
  sources: { source: Source; label: string; seen: Seen; from: "you" | "first read"; count: number }[];
  /** Pieces with a level of their own. */
  pieces: { link: string; title: string; seen: Seen }[];
  /** Choices that stopped counting because the words changed behind the link. */
  again: { link: string; title: string; seen: Seen }[];
  clients: { link: string; name: string; named: boolean }[];
}

/** Everything the owner needs to see and change who may see what. */
export function othersView(db: DatabaseSync, choices: DatabaseSync): OthersView {
  const mirror = fromGigradar(db);
  const bySource = sourceSeen(choices);
  const counts = new Map<Source, number>();
  let gigradarCount = 0;
  for (const piece of pieces(db)) {
    const info = infoOf(db, piece, mirror);
    if (!info) continue;
    if (info.sources.includes("gigradar")) gigradarCount += 1;
    const narrow = info.sources.at(-1)!;
    counts.set(narrow, (counts.get(narrow) ?? 0) + 1);
  }
  if (gigradarCount > 0) counts.set("gigradar", gigradarCount);
  const sources = (Object.keys(SOURCES) as Source[])
    .filter((source) => source !== "gigradar" || mirror || gigradarCount > 0 || bySource.has("gigradar"))
    .map((source) => {
      const chosen = bySource.get(source);
      return { source, label: SOURCES[source], seen: chosen ?? (PUBLIC_TODAY.has(source) ? "public" : "private"), from: chosen ? ("you" as const) : ("first read" as const), count: counts.get(source) ?? 0 };
    });
  const own: OthersView["pieces"] = [];
  const again: OthersView["again"] = [];
  const back = heldBack(db);
  for (const choice of piecesSeen(choices)) {
    const info = infoOf(db, choice.link, mirror);
    if (!info) continue;
    (info.print === choice.print ? own : again).push({ link: choice.link, title: back(choice.link, info).title, seen: choice.seen });
  }
  for (const { link, seen } of keptByName(db, choices)) (seen === "private" ? own : again).push({ link, title: back(link, infoOf(db, link, mirror)!).title, seen });
  const yes = clientNames(choices);
  const states = statesFor(db);
  const clients = (db.prepare("SELECT id, name FROM career_nodes WHERE kind = 'client' AND invalidated_at IS NULL ORDER BY name COLLATE NOCASE").all() as Array<{ id: number; name: string }>)
    .filter((row) => !factHidden(states, Number(row.id)))
    .map((row) => {
      const link = `sosia:fact/${row.id}`;
      return { link, name: row.name, named: yes.get(link) === infoOf(db, link, mirror)?.print };
    });
  return { sources, pieces: own, again, clients };
}

// ---- Answers for somebody else ----

/** prove() for somebody else: the separate values, and for each piece of proof where it came from. Words only for public pieces. */
export interface OthersProve {
  skill: string;
  link?: string;
  answer: "proven" | "not proven yet" | "disputed" | "denied by the owner" | "withdrawn" | "unknown";
  level?: string | null;
  proof?: number;
  proofMeans?: string;
  fresh?: unknown;
  confirmed?: boolean;
  /** Public and described pieces only. `words` says whether its words are among the passages. */
  evidence?: { link: string; from: string; stance: string | null; counts: boolean; words: boolean }[];
  say?: string;
}

/** A piece that may be described: what it is and how much it proves, never its words. */
export interface Described {
  link: string;
  from: string;
  proof?: number;
  /** True only when this piece rests on an edge taken in automatically, not checked by the owner (rt-53). */
  takenIn?: true;
}

export interface OthersAnswer {
  answer?: OthersProve;
  status?: { skills: number; skillsWithLevel: number };
  passages: Passage[];
  described: Described[];
}

/** Which door was called and what it answered; find may carry the hits of meaning search too. */
export type OthersCall =
  | { tool: "find"; result: readonly Hit[] }
  | { tool: "open"; result: ReturnType<typeof open> }
  | { tool: "prove"; result: ReturnType<typeof prove>; requestedSkill?: string }
  | { tool: "status"; result: ReturnType<typeof status> };

const OWNER_KINDS = new Set(["answer", "owner"]);
const SKILL_KINDS = new Set(["skill", "methodology", "concept"]);

function describe(db: DatabaseSync, link: string, takenIn = false): Described {
  const piece = pieceOf(link) ?? link;
  const [, kind, id] = /^sosia:(fact|evidence|recording)\/(\d+)$/.exec(piece) ?? [];
  const mark = takenIn ? { takenIn: true as const } : {};
  if (kind === "evidence") {
    const row = db.prepare("SELECT source_kind FROM career_evidence WHERE id = ?").get(Number(id)) as { source_kind: keyof typeof PROOF_OF } | undefined;
    if (row) return { link: piece, from: row.source_kind, proof: PROOF_OF[row.source_kind] ?? 0, ...mark };
  }
  return { link: piece, from: kind === "recording" ? "recording" : "fact", ...mark };
}

function hitPassage(hit: Hit): Passage {
  const who = hit.kind === "recording" ? "owner" : hit.kind === "evidence" && OWNER_KINDS.has(hit.standing) ? "owner" : "document";
  if (hit.kind === "fact") {
    const skill = SKILL_KINDS.has(hit.title.split(":")[0]!);
    return { link: hit.link, text: `${hit.title} (${hit.standing})${hit.text && !skill ? `: ${hit.text}` : ""}`, date: hit.date, who, ...(hit.autoAccepted ? { autoAccepted: true as const } : {}) };
  }
  return { link: hit.link, text: hit.kind === "recording" ? `${hit.title}: ${hit.text}` : hit.text, date: hit.date, who };
}

/** Whether an evidence row targeting `edge:<id>` may be shown to this neighbour, and whether its edge was taken in. Non-edge evidence passes here. */
function edgeEvidenceCheck(
  db: DatabaseSync,
  limit: SeenLimit,
  states: ReturnType<typeof statesFor>,
): (evidenceId: number) => { allowed: boolean; takenIn: boolean } {
  let shows: ((edgeId: number) => boolean) | undefined;
  const targetOf = db.prepare("SELECT target FROM career_evidence WHERE id = ?");
  const asideOf = db.prepare("SELECT 1 FROM evidence_set_aside WHERE evidence_id = ?");
  return (id) => {
    const row = targetOf.get(id) as { target: string } | undefined;
    if (!row || !row.target.startsWith("edge:")) return { allowed: true, takenIn: false };
    if (asideOf.get(id)) return { allowed: false, takenIn: false };
    const edgeId = Number(row.target.slice(5));
    if (!(shows ??= edgesShown(db, "neighbour", (link) => limit(link) !== "private", states))(edgeId)) return { allowed: false, takenIn: false };
    return { allowed: true, takenIn: states({ edgeId }).state === "taken_in" };
  };
}

/** Sorts hits by their level: public ones give passages, described ones an entry, private ones nothing. */
function sortHits(db: DatabaseSync, hits: readonly Hit[], limit: SeenLimit, states: ReturnType<typeof statesFor>): Pick<OthersAnswer, "passages" | "described"> {
  const passages: Passage[] = [];
  const described: Described[] = [];
  let checkEdge: ((id: number) => { allowed: boolean; takenIn: boolean }) | undefined;
  for (const hit of hits) {
    let takenIn = false;
    if (hit.kind === "evidence") {
      const id = Number(pieceOf(hit.link)?.split("/")[1]);
      const checked = (checkEdge ??= edgeEvidenceCheck(db, limit, states))(id);
      if (!checked.allowed) continue;
      takenIn = checked.takenIn;
    }
    const allowed = limit(hit.link);
    const seen = allowed !== "private" && hit.kind === "fact" && SKILL_KINDS.has(hit.title.split(":")[0]!) ? "public" : allowed;
    if (seen === "public") {
      const passage = hitPassage(hit);
      if (takenIn) passage.text = `${passage.text} ${TAKEN_IN_NOTE}`;
      const details = hit.kind === "fact" ? certificateDetails(db, Number(pieceOf(hit.link)?.split("/")[1])) : null;
      if (details) { if (details.words) passage.text += `; ${details.words}`; passage.date = details.date; }
      passages.push(passage);
    }
    else if (seen === "described" && !described.some((item) => item.link === pieceOf(hit.link))) described.push(describe(db, hit.link, takenIn));
  }
  return { passages, described };
}

interface EvidenceLike {
  id: number;
  sourceKind: string;
  passage: string;
  createdAt: string;
}

function chainLinks(result: { link: string; joinedFrom?: string; joinedTrail?: readonly string[] }): string[] {
  const links: string[] = [];
  if (result.joinedTrail?.length) {
    for (const link of result.joinedTrail) if (!links.includes(link)) links.push(link);
  } else if (result.joinedFrom) {
    links.push(result.joinedFrom);
  }
  if (!links.includes(result.link)) links.push(result.link);
  return links;
}

function openFor(db: DatabaseSync, result: ReturnType<typeof open>, limit: SeenLimit, states: ReturnType<typeof statesFor>): Pick<OthersAnswer, "passages" | "described"> {
  const none = { passages: [], described: [] };
  if (!result) return none;
  const passages: Passage[] = [];
  const described: Described[] = [];
  if ("fact" in result && result.fact) {
    const { node, evidence, versions, edges } = result.fact;
    const skill = SKILL_KINDS.has(node.kind);
    const state = result.withdrawn ? "withdrawn" : node.confirmationState;
    const chain = chainLinks(result);
    if (chain.some((link) => limit(link) === "private")) return none;
    if (!skill && chain.some((link) => limit(link) === "described")) {
      const describeLink = "joinedFrom" in result && result.joinedFrom ? result.joinedFrom : result.link;
      return { passages: [], described: [describe(db, describeLink)] };
    }
    passages.push({ link: result.link, text: `${node.kind}: ${node.name} (${state})${node.summary && !skill ? `: ${node.summary}` : ""}`, date: node.validFrom, who: "document", ...("autoAccepted" in result && result.autoAccepted ? { autoAccepted: true as const } : {}) });
    const details = certificateDetails(db, node.id);
    if (details?.words) passages[0]!.text += `; ${details.words}`;
    for (const certificate of result.fact.certificates) {
      const seen = limit(certificate.link);
      if (seen === "public") passages.push({ link: certificate.link, text: certificateWords(certificate), date: certificate.validFrom, who: "document" });
      else if (seen === "described") described.push(describe(db, certificate.link));
    }
    const shows = edgesShown(db, "neighbour", (link) => limit(link) !== "private", states);
    const items: Array<{ item: EvidenceLike; takenIn: boolean }> = [
      ...evidence.map((item) => ({ item, takenIn: false })),
      ...versions.flatMap((version) => version.evidence.map((item) => ({ item, takenIn: false }))),
      ...edges.filter((edge) => shows(edge.id)).flatMap((edge) => {
        const takenIn = states({ edgeId: edge.id }).state === "taken_in";
        return edge.evidence.map((item) => ({ item, takenIn }));
      }),
    ];
    const done = new Set<number>();
    for (const { item, takenIn } of items) {
      if (done.has(item.id)) continue;
      done.add(item.id);
      const link = `sosia:evidence/${item.id}`;
      const seen = limit(link);
      if (seen === "public") passages.push({ link, text: takenIn ? `${item.passage} ${TAKEN_IN_NOTE}` : item.passage, date: item.createdAt, who: OWNER_KINDS.has(item.sourceKind) ? "owner" : "document" });
      else if (seen === "described") described.push(describe(db, link, takenIn));
    }
    return { passages, described };
  }
  if ("held" in result && result.held) return none;
  let edgeTakenIn = false;
  if ("evidence" in result && result.evidence) {
    const row = result.evidence as unknown as { id: number; target?: string };
    if (row.target?.startsWith("edge:")) {
      const checked = edgeEvidenceCheck(db, limit, states)(row.id);
      if (!checked.allowed) return none;
      edgeTakenIn = checked.takenIn;
    }
  }
  const seen = limit(result.link);
  if (seen === "private") return none;
  if (seen === "described") return { passages: [], described: [describe(db, result.link, edgeTakenIn)] };
  if ("evidence" in result && result.evidence) {
    const row = result.evidence as unknown as { id: number; source_kind: string; passage: string; created_at: string };
    return { passages: [{ link: `sosia:evidence/${row.id}`, text: edgeTakenIn ? `${row.passage} ${TAKEN_IN_NOTE}` : row.passage, date: row.created_at, who: OWNER_KINDS.has(row.source_kind) ? "owner" : "document" }], described: [] };
  }
  if ("turns" in result && result.turns) {
    // Only the owner's own words: the others in a recording did not choose to be public.
    for (const turn of result.turns) if (turn.owner) passages.push({ link: turn.link, text: `${result.title}${turn.at ? ` at ${turn.at}` : ""}, the owner: ${turn.text}`, date: result.date, who: "owner" });
    return { passages, described: [] };
  }
  return none;
}

/** What may be said about one skill under these limits, client names still in it: forOthers() takes them out. */
export function proveFor(db: DatabaseSync, result: ReturnType<typeof prove>, limit: SeenLimit, requestedSkill = "", states = statesFor(db)): OthersAnswer {
  // A lookup by an old name can resolve to a newly private name. Only echo
  // the caller's own text here, never the canonical name stored in the twin.
  if (result.answer !== "unknown" && chainLinks(result).some((link) => limit(link) === "private"))
    return { answer: { skill: requestedSkill, answer: "unknown", say: NOT_KNOWN }, passages: [], described: [] };
  const mentions = sortHits(db, result.mentions, limit, states);
  if (result.answer === "unknown") return { answer: { skill: result.skill, answer: "unknown", say: NOT_KNOWN }, ...mentions };
  if (result.answer === "withdrawn") return { answer: { skill: result.skill, link: result.link, answer: "withdrawn", level: null, proof: 0, proofMeans: PROOF_MEANS[0], confirmed: false, say: NOT_KNOWN }, ...mentions };
  const evidence: NonNullable<OthersProve["evidence"]> = [];
  const passages: Passage[] = [];
  let proof = 0;
  for (const item of result.evidence) {
    const seen = limit(item.link);
    if (seen === "private") continue;
    evidence.push({ link: item.link, from: item.from, stance: item.stance, counts: item.counts, words: seen === "public" });
    if (seen === "public") passages.push({ link: item.link, text: item.says, date: null, who: OWNER_KINDS.has(item.from) ? "owner" : "document" });
    if (item.counts && item.stance !== "denies") proof = Math.max(proof, PROOF_OF[item.from as keyof typeof PROOF_OF] ?? 0);
  }
  // Proof kept private does not count for somebody else. A dispute or a denial stands either way.
  const answer = result.answer === "proven" && proof < 2 ? "not proven yet" : result.answer;
  return {
    answer: { skill: result.skill, link: result.link, answer, level: result.level, proof, proofMeans: PROOF_MEANS[proof as Proof], fresh: result.fresh, confirmed: result.confirmed, evidence },
    passages: [...passages, ...mentions.passages],
    described: mentions.described,
  };
}

/** Narrows what may be seen to one side: anything that is not of it is private. Skills are of every side. */
export const withinSide = (limit: SeenLimit, side: SideOf): SeenLimit => (link) => (side(link) === "here" ? limit(link) : "private");

/** What somebody else may see of one door answer, with every unnamed client's name taken out; with a side, of that side only. */
export function forOthers(db: DatabaseSync, choices: DatabaseSync, call: OthersCall, side?: SideOf): OthersAnswer {
  const states = statesFor(db);
  const limit = side ? withinSide(seenLimit(db, choices, states), side) : seenLimit(db, choices, states);
  let answer: OthersAnswer;
  switch (call.tool) {
    case "find":
      answer = sortHits(db, call.result, limit, states);
      break;
    case "open":
      answer = openFor(db, call.result, limit, states);
      break;
    case "prove":
      answer = proveFor(db, call.result, limit, call.requestedSkill, states);
      break;
    case "status": {
      const skills = (db.prepare("SELECT id FROM career_nodes WHERE kind = 'skill' AND invalidated_at IS NULL").all() as Array<{ id: number }>).filter(row => limit(`sosia:fact/${row.id}`) !== "private"), levels = skillsWithLevel(db, states);
      answer = { status: { skills: skills.length, skillsWithLevel: skills.filter(row => levels.has(Number(row.id))).length }, passages: [], described: [] };
      break;
    }
  }
  return scrub(answer, unnamedClients(db, choices));
}

export type OthersAsk = { tool: "find"; query: string; limit?: number } | { tool: "open"; link: string } | { tool: "prove"; skill: string } | { tool: "status" };

/** True when the words name a client the owner has not let out: the question itself would tell. */
export function namesUnnamedClient(db: DatabaseSync, choices: DatabaseSync, words: string): boolean {
  const names = unnamedClients(db, choices);
  return names.length > 0 && scrubText(words, names) !== words;
}

/** Calls the door and answers as somebody else may see it. */
export function askForOthers(db: DatabaseSync, choices: DatabaseSync, ask: OthersAsk, side?: SideOf): OthersAnswer {
  switch (ask.tool) {
    case "find":
      if (namesUnnamedClient(db, choices, ask.query)) return { passages: [], described: [] };
      return forOthers(db, choices, { tool: "find", result: find(db, ask.query, ask.limit ? { limit: ask.limit } : {}) }, side);
    case "open": {
      let result: ReturnType<typeof open>;
      try {
        result = open(db, ask.link);
      } catch {
        result = null;
      }
      return forOthers(db, choices, { tool: "open", result }, side);
    }
    case "prove":
      if (namesUnnamedClient(db, choices, ask.skill)) return { answer: { skill: scrubText(ask.skill, unnamedClients(db, choices)), answer: "unknown", say: NOT_KNOWN }, passages: [], described: [] };
      return forOthers(db, choices, { tool: "prove", result: prove(db, ask.skill, side), requestedSkill: ask.skill }, side);
    case "status":
      return forOthers(db, choices, { tool: "status", result: status(db) }, side);
  }
}

// ---- Taking clients' names out ----

/** Folds one UTF-16 unit at a time, so the folded text lines up with the original. Case and accents do not count. */
function foldUnits(text: string): string {
  let out = "";
  for (const unit of text) {
    const plain = unit.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    const lower = unit.toLowerCase();
    out += plain.length === unit.length ? plain : lower.length === unit.length ? lower : unit;
  }
  return out;
}
const WORD = /[\p{L}\p{N}]/u;

/** Puts "a client" where any of the names stands as whole words, whatever its case or accents. */
export function scrubText(text: string, names: readonly string[]): string {
  if (!names.length || !text) return text;
  let out = text;
  for (const name of [...names].sort((a, b) => b.length - a.length)) {
    const needle = foldUnits(name);
    if (!needle) continue;
    let folded = foldUnits(out);
    let at = folded.indexOf(needle);
    while (at !== -1) {
      const end = at + needle.length;
      const whole = !(at > 0 && WORD.test(folded[at - 1]!)) && !(end < folded.length && WORD.test(folded[end]!));
      if (whole) {
        out = out.slice(0, at) + A_CLIENT + out.slice(end);
        folded = foldUnits(out);
        at = folded.indexOf(needle, at + A_CLIENT.length);
      } else at = folded.indexOf(needle, at + 1);
    }
  }
  return out;
}

function scrub<T>(value: T, names: readonly string[]): T {
  if (!names.length) return value;
  if (typeof value === "string") return scrubText(value, names) as T;
  if (Array.isArray(value)) return value.map((item) => scrub(item, names)) as T;
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, scrub(item, names)])) as T;
  return value;
}

/** The same answer for a caller that may not quote words (ap-07): each passage becomes a described piece. */
export function withoutWords(db: DatabaseSync, answer: OthersAnswer): OthersAnswer {
  const described = [...answer.described];
  for (const passage of answer.passages) {
    const item = describe(db, passage.link, passage.text.endsWith(TAKEN_IN_NOTE));
    if (!described.some((have) => have.link === item.link)) described.push(item);
  }
  return {
    ...answer,
    ...(answer.answer && { answer: { ...answer.answer, ...(answer.answer.evidence && { evidence: answer.answer.evidence.map((item) => ({ ...item, words: false })) }) } }),
    passages: [],
    described,
  };
}

/** The same answer with public pieces only (ap-07): for a caller without a name once the owner has turned names on. */
export function publicOnly(answer: OthersAnswer): OthersAnswer {
  return {
    ...answer,
    ...(answer.answer && { answer: { ...answer.answer, ...(answer.answer.evidence && { evidence: answer.answer.evidence.filter((item) => item.words) }) } }),
    described: [],
  };
}

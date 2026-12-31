// The one place that decides what a model sees (story ap-05). Every answer
// of the door goes through here before a model, the chat's or an agent's
// over MCP, gets it. Only named fields are copied out; anything else the door
// returns, now or later, stays behind. Held pieces give nothing: the door
// already leaves out their words, and here not even their reason goes on.
//
// What a model may quote comes as passages, each with its own link. A
// recording gives one passage per turn, so a claim can point at the turn it
// came from. The chat counts a claim only when its link is one of these.
import type { CareerEdgeRelation } from "../graph/index.ts";
import type { Hit, open, prove, status } from "../twin.ts";

export interface Passage {
  link: string;
  text: string;
  date: string | null;
  /** Who said it: the owner, another speaker in a recording, a document (a profile, a repository), or nobody: a fact, the twin's own entry. */
  who: "owner" | "other" | "document" | "entry";
  /** Where a fact or a piece of evidence came from, in words ("the twin's own entry", "LinkedIn", "a repository"). */
  from?: string;
  /** True when the fact was taken in automatically and has not been checked by the owner (rt-27). */
  autoAccepted?: true;
}

type ProveResult = ReturnType<typeof prove>;
type OpenResult = ReturnType<typeof open>;
type StatusResult = ReturnType<typeof status>;

/** Which door was called and what it answered. Tagged, so nothing is guessed from the answer's shape. */
export type DoorCall =
  | { tool: "find"; result: readonly Hit[] }
  | { tool: "open"; result: OpenResult }
  /** `requestedSkill`: the name as it was asked, given back when the skill itself may not be told. */
  | { tool: "prove"; result: ProveResult; requestedSkill?: string }
  | { tool: "status"; result: StatusResult };

/** prove() as a model sees it: the four separate values and the counts, never mixed. Its words come as passages. */
export interface ProveAnswer {
  skill: string;
  link?: string;
  answer: ProveResult["answer"];
  level?: string | null;
  proof?: number;
  proofMeans?: string;
  fresh?: unknown;
  confirmed?: boolean;
  evidence?: { link: string; from: string; stance: string | null; counts: boolean }[];
  /** How many pieces are held. Only the number. */
  held?: number;
  /** For "unknown" and "withdrawn": the app's own words. Never "no". Also the words for proof kept in another side. */
  say?: string;
  /** How many pieces of its proof are in another side of the owner's life. Only the number, never which. */
  elsewhere?: number;
}

export interface ForModel {
  answer?: ProveAnswer;
  status?: StatusResult;
  passages: Passage[];
  /** With a side: how many pieces stayed out, because they are in another side or wait for one. Only numbers. */
  left?: { elsewhere: number; waiting: number };
}

/**
 * Where a link stands for the side a chat is in (so-17): here, in another
 * side, waiting for a side, or hidden: the owner marked it as another part of
 * life (rt-21), so nothing says it is there, not even a count. Kept as a
 * plain function so this file stays free of any store; `sideLimit()` in sides.ts makes one.
 */
export type SideOf = (link: string) => "here" | "elsewhere" | "unsided" | "hidden";

/** The app's words for a skill whose proof is in another side. They never name the piece. */
export const IN_ANOTHER_SIDE = "Its proof is in another side of your life.";

/**
 * The app's own words for something the twin does not hold. They offer to add
 * it and never say no: unknown is never "no". The chat leaves this sentence
 * out of its link check.
 */
export const NOT_ON_FILE = "Your twin has yet to learn this. You can add it now.";

const OWNER_KINDS = new Set(["answer", "owner"]);

/** A fact in words: what it is, whether the owner said yes to it, and since when. */
const STANDS: Readonly<Record<string, string>> = { owner_confirmed: "confirmed by the owner", proposed: "not confirmed by the owner yet", inferred: "not confirmed by the owner yet" };
const factText = (title: string, standing: string, since: string | null, summary: string | null, denied = false, autoAccepted = false): string =>
  `${title} (${denied ? "denied by the owner" : autoAccepted && standing !== "owner_confirmed" ? "taken in automatically, you have not checked it" : (STANDS[standing] ?? standing)}${since ? `, since ${since}` : ""})${summary ? `: ${summary}` : ""}`;
/**
 * Only a recording was said on its date. A fact's date is when it began, which
 * its words say; a piece of evidence has only the date it was added to the
 * twin, which a model would take for the day it was said or written.
 */
const dateOf = (kind: Hit["kind"], date: string | null): string | null => (kind === "recording" ? date : null);
const FROM: Readonly<Record<string, string>> = { linkedin: "LinkedIn", document: "a document", answer: "the owner's own answer", owner: "the owner's own words", site: "a website", repo: "a repository", test: "a passed test" };
const fromOf = (sourceKind: string): { from: string } => ({ from: FROM[sourceKind] ?? sourceKind });
/** A fact is the twin's own entry, not a document that says so. */
const ENTRY = { who: "entry", from: "the twin's own entry" } as const;
/** At most this many facts linked to one that is opened. */
const LINKED_AT_MOST = 20;
/** How two facts are linked, as a sentence: from, these words, to. */
const LINK_WORDS: Readonly<Record<CareerEdgeRelation, string>> = {
  role_at: "is a role at",
  client_of: "is a client of",
  part_of: "is part of",
  uses_skill: "uses",
  in_domain: "is in",
  deployed_as: "is deployed as",
  achieved: "achieved",
  cross_knowledge: "carries over to",
  related_to: "is related to",
  prerequisite_of: "is needed before",
  transfers_to: "carries over to",
  practiced_in: "is practiced in",
  learned_in: "was learned in",
  evidenced_by: "is shown by",
};

function fromHit(hit: Hit): Passage {
  // Only the owner's own turns are in the word index, so a recording hit is the owner speaking.
  const who = hit.kind === "recording" ? "owner" : hit.kind === "fact" ? ENTRY.who : OWNER_KINDS.has(hit.standing) ? "owner" : "document";
  const text = hit.kind === "fact" ? factText(hit.title, hit.standing, hit.date, hit.text, hit.denied, hit.autoAccepted) : hit.kind === "recording" ? `${hit.title}: ${hit.text}` : hit.text;
  return { link: hit.link, text, date: dateOf(hit.kind, hit.date), who, ...(hit.kind === "evidence" ? fromOf(hit.standing) : hit.kind === "fact" ? { from: ENTRY.from } : {}), ...(hit.autoAccepted ? { autoAccepted: true as const } : {}) };
}

interface EvidenceLike {
  id: number;
  sourceKind: string;
  passage: string;
}
const fromEvidence = (item: EvidenceLike): Passage => ({ link: `sosia:evidence/${item.id}`, text: item.passage, date: null, who: OWNER_KINDS.has(item.sourceKind) ? "owner" : "document", ...fromOf(item.sourceKind) });

function openPassages(result: OpenResult): Passage[] {
  if (!result) return [];
  if ("fact" in result && result.fact) {
    // A withdrawn fact backs nothing, so there is nothing in it to quote.
    if (result.withdrawn) return [];
    const { node, evidence, versions, edges } = result.fact;
    const isAuto = "autoAccepted" in result && Boolean(result.autoAccepted);
    const passages: Passage[] = [{ link: result.link, text: factText(`${node.kind}: ${node.name}`, node.confirmationState, node.validFrom, node.summary, result.answer === "denied by the owner", isAuto), date: null, ...ENTRY, ...(isAuto ? { autoAccepted: true as const } : {}) }];
    const items = [...evidence, ...versions.flatMap((version) => version.evidence), ...edges.flatMap((edge) => edge.evidence)];
    const seen = new Set<number>();
    for (const item of items) if (!seen.has(item.id) && seen.add(item.id)) passages.push(fromEvidence(item));
    // The facts it is linked to, each under its own link, so a side leaves out what is not in it.
    const linked = new Map(edges.filter((edge) => !edge.other.withdrawn).map((edge) => [edge.other.id, edge]));
    for (const edge of [...linked.values()].slice(0, LINKED_AT_MOST)) {
      const [this_, other] = [`the ${node.kind} ${node.name}`, `the ${edge.other.kind} ${edge.other.name}`];
      const [from, to] = edge.fromId === node.id ? [this_, other] : [other, this_];
      passages.push({ link: `sosia:fact/${edge.other.id}`, text: `Linked: ${from} ${LINK_WORDS[edge.relation]} ${to}`, date: null, ...ENTRY });
    }
    return passages;
  }
  if (result.held) return [];
  // A document is not true until the owner says yes to something in it; only that evidence is given.
  if ("lines" in result) return [];
  if ("evidence" in result) {
    const row = result.evidence as { id: number; source_kind: string; passage: string } | null;
    return row ? [fromEvidence({ id: row.id, sourceKind: row.source_kind, passage: row.passage })] : [];
  }
  if ("turns" in result) {
    return result.turns.map((turn) => ({
      link: turn.link,
      text: `${result.title}${turn.at ? ` at ${turn.at}` : ""}, ${turn.owner ? "the owner" : turn.speaker}: ${turn.text}`,
      date: result.date,
      who: turn.owner ? "owner" : "other",
    }));
  }
  return [];
}

/** prove()'s separate values in words, so a sentence about a level or a proof has a passage to point at. */
function provenText(result: Exclude<ProveResult, { answer: "unknown" | "withdrawn" }>): string {
  const { rusty, daysSince } = result.fresh;
  const used = daysSince === null ? "when it was last used is not on file" : `last used ${daysSince} days ago`;
  return [
    `skill: ${result.skill} (${result.answer})`,
    result.level ? `Level: ${result.level}` : "No level on file",
    `Proof ${result.proof} of 3: ${result.proofMeans}`,
    `Freshness: ${used}${rusty === null ? "" : rusty ? ", rusty" : ", not rusty"}`,
    // The owner has answered a denied skill with a no; it does not wait for a yes.
    ...(result.answer === "denied by the owner" ? [] : [result.confirmed ? "Confirmed by the owner" : "Not confirmed by the owner yet"]),
  ].join(". ");
}

function provePart(result: ProveResult): ForModel {
  const mentions = result.mentions.map(fromHit);
  if (result.answer === "unknown") return { answer: { skill: result.skill, answer: "unknown", say: NOT_ON_FILE }, passages: mentions };
  if (result.answer === "withdrawn") return { answer: { skill: result.skill, answer: "withdrawn", level: null, proof: 0, proofMeans: result.proofMeans, confirmed: false, say: NOT_ON_FILE }, passages: mentions };
  const answer: ProveAnswer = {
    skill: result.skill,
    link: result.link,
    answer: result.answer,
    level: result.level,
    proof: result.proof,
    proofMeans: result.proofMeans,
    fresh: result.fresh,
    confirmed: result.confirmed,
    evidence: result.evidence.map((item) => ({ link: item.link, from: item.from, stance: item.stance, counts: item.counts })),
    held: result.held,
  };
  const evidence = result.evidence.map((item): Passage => ({ link: item.link, text: item.says, date: null, who: OWNER_KINDS.has(item.from) ? "owner" : "document", ...fromOf(item.from) }));
  const fact: Passage = { link: result.link, text: provenText(result), date: null, ...ENTRY };
  return { answer, passages: [fact, ...evidence, ...mentions] };
}

const STATUS_KEYS = ["skills", "skillsWithLevel", "facts", "factsConfirmed", "factsDenied", "evidence", "ownPassages", "heldEvidence", "held", "mode", "importedAt"] as const;

/** What a model may see of one door answer; with a side, only what belongs to it or the owner let cross. */
export function forModel(call: DoorCall, limit?: SideOf): ForModel {
  const all = everything(call);
  if (!limit || call.tool === "status") return all;
  const left = { elsewhere: 0, waiting: 0 };
  const keep = (link: string): boolean => {
    const where = limit(link);
    if (where === "elsewhere") left.elsewhere += 1;
    if (where === "unsided") left.waiting += 1;
    return where === "here";
  };
  // A recording gives a passage per turn; it counts once.
  const counted = new Map<string, boolean>();
  const once = (link: string): boolean => {
    const piece = link.replace(/#.*$/, "");
    if (!counted.has(piece)) counted.set(piece, keep(piece));
    return counted.get(piece)!;
  };
  const answer = all.answer;
  // The same answer as for a skill nobody ever told Sosia about, in the asker's own words. A withdrawn one has its link only in the result.
  if (call.tool === "prove" && call.result.answer !== "unknown" && limit(call.result.link) === "hidden") return { answer: { skill: call.requestedSkill ?? "", answer: "unknown", say: NOT_ON_FILE }, passages: [], left };
  if (answer?.evidence) {
    const before = left.elsewhere;
    answer.evidence = answer.evidence.filter((item) => once(item.link));
    const away = left.elsewhere - before;
    if (away > 0) Object.assign(answer, { elsewhere: away, say: IN_ANOTHER_SIDE });
  }
  if (answer?.link && !once(answer.link)) return { passages: [], left };
  // A linked fact's words name the fact that was opened, so they go only where that one may.
  const opened = call.tool === "open" && call.result && "fact" in call.result ? call.result.link : null;
  const named = opened === null || once(opened);
  return { ...all, passages: all.passages.filter((passage) => (named || !passage.link.startsWith("sosia:fact/")) && once(passage.link)), left };
}

function everything(call: DoorCall): ForModel {
  switch (call.tool) {
    case "find":
      return { passages: call.result.map(fromHit) };
    case "open":
      return { passages: openPassages(call.result) };
    case "prove":
      return provePart(call.result);
    case "status":
      return { status: Object.fromEntries(STATUS_KEYS.map((key) => [key, call.result[key]])) as StatusResult, passages: [] };
  }
}

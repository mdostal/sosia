// The one place that decides what a model sees (story ap-05). Every answer
// of the door goes through here before a model, the chat's or an agent's
// over MCP, gets it. Only named fields are copied out; anything else the door
// returns, now or later, stays behind. Held pieces give nothing: the door
// already leaves out their words, and here not even their reason goes on.
//
// What a model may quote comes as passages, each with its own link. A
// recording gives one passage per turn, so a claim can point at the turn it
// came from. The chat counts a claim only when its link is one of these.
import type { Hit, open, prove, status } from "../twin.ts";

export interface Passage {
  link: string;
  text: string;
  date: string | null;
  /** Who said it: the owner, another speaker in a recording, or a document (a fact, a profile, a repository). */
  who: "owner" | "other" | "document";
}

type ProveResult = ReturnType<typeof prove>;
type OpenResult = ReturnType<typeof open>;
type StatusResult = ReturnType<typeof status>;

/** Which door was called and what it answered. Tagged, so nothing is guessed from the answer's shape. */
export type DoorCall =
  | { tool: "find"; result: readonly Hit[] }
  | { tool: "open"; result: OpenResult }
  | { tool: "prove"; result: ProveResult }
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
  /** For "unknown" and "withdrawn": the app's own words. Never "no". */
  say?: string;
}

export interface ForModel {
  answer?: ProveAnswer;
  status?: StatusResult;
  passages: Passage[];
}

/**
 * The app's own words for something the twin does not hold. They offer to add
 * it and never say no: unknown is never "no". The chat leaves this sentence
 * out of its link check.
 */
export const NOT_ON_FILE = "Your twin has yet to learn this. You can add it now.";

const OWNER_KINDS = new Set(["answer", "owner"]);

function fromHit(hit: Hit): Passage {
  // Only the owner's own turns are in the word index, so a recording hit is the owner speaking.
  const who = hit.kind === "recording" ? "owner" : hit.kind === "evidence" && OWNER_KINDS.has(hit.standing) ? "owner" : "document";
  const text = hit.kind === "fact" ? `${hit.title} (${hit.standing})${hit.text ? `: ${hit.text}` : ""}` : hit.kind === "recording" ? `${hit.title}: ${hit.text}` : hit.text;
  return { link: hit.link, text, date: hit.date, who };
}

interface EvidenceLike {
  id: number;
  sourceKind: string;
  passage: string;
  createdAt: string;
}
const fromEvidence = (item: EvidenceLike): Passage => ({ link: `sosia:evidence/${item.id}`, text: item.passage, date: item.createdAt, who: OWNER_KINDS.has(item.sourceKind) ? "owner" : "document" });

function openPassages(result: OpenResult): Passage[] {
  if (!result) return [];
  if ("fact" in result && result.fact) {
    const { node, evidence, versions, edges } = result.fact;
    const state = result.withdrawn ? "withdrawn" : node.confirmationState;
    const passages: Passage[] = [{ link: result.link, text: `${node.kind}: ${node.name} (${state})${node.summary ? `: ${node.summary}` : ""}`, date: node.validFrom, who: "document" }];
    const items = [...evidence, ...versions.flatMap((version) => version.evidence), ...edges.flatMap((edge) => edge.evidence)];
    const seen = new Set<number>();
    for (const item of items) if (!seen.has(item.id) && seen.add(item.id)) passages.push(fromEvidence(item));
    return passages;
  }
  if (result.held) return [];
  if ("evidence" in result) {
    const row = result.evidence as { id: number; source_kind: string; passage: string; created_at: string } | null;
    return row ? [fromEvidence({ id: row.id, sourceKind: row.source_kind, passage: row.passage, createdAt: row.created_at })] : [];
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

function provePart(result: ProveResult): ForModel {
  const mentions = result.mentions.map(fromHit);
  if (result.answer === "unknown") return { answer: { skill: result.skill, answer: "unknown", say: NOT_ON_FILE }, passages: mentions };
  if (result.answer === "withdrawn") return { answer: { skill: result.skill, link: result.link, answer: "withdrawn", level: null, proof: 0, proofMeans: result.proofMeans, confirmed: false, say: NOT_ON_FILE }, passages: mentions };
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
  const evidence = result.evidence.map((item): Passage => ({ link: item.link, text: item.says, date: null, who: OWNER_KINDS.has(item.from) ? "owner" : "document" }));
  return { answer, passages: [...evidence, ...mentions] };
}

const STATUS_KEYS = ["skills", "skillsWithLevel", "facts", "factsConfirmed", "evidence", "ownPassages", "heldEvidence", "held", "mode", "importedAt"] as const;

/** What a model may see of one door answer. */
export function forModel(call: DoorCall): ForModel {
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

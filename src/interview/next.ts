// The next question of an interview (story so-24). Carried from GigRadar's
// src/lib/career-graph/live-interview.ts (nextAdaptiveQuestion, at e97d5e7a):
// the same loop, given what it needs in place of a database. It is pure.
// Until the switch, fix a bug in both. Two things are Sosia's own: the
// chapter's intro is beside the question, not in front of it, and the loop
// looks from the first chapter, as one can open again when the owner says yes
// to the thing an answer named.
import { rankGapProbes, type CareerDepthProfile, type GraphSnapshot } from "../graph/interviewer.ts";
import type { Asked, ChapterProgress } from "./kept.ts";

export type Question = Pick<Asked, "nodeId" | "nodeName" | "facet" | "probe" | "chapter" | "intro" | "text" | "choices" | "followUp">;

/** The key an open question is skipped under; a question about a thing has a probeKey. */
export const openKey = (chapter: string): string => `chapter:${chapter}`;

/** Talk about life outside work. From code, about doing, never about an employer. */
export const OUTSIDE_QUESTIONS = [
  "What do you do outside work?",
  "Since when have you done it?",
  "How often do you do it?",
  "What went wrong while you were doing it?",
  "What did you learn from doing it?",
] as const;

/**
 * The best-ranked gap of the chapter, or its open question when the twin
 * holds nothing for it yet. A chapter ends when its budget is spent or
 * nothing is left to ask in it; the next one opens with its intro.
 */
export function nextQuestion(input: {
  snapshot: GraphSnapshot;
  depth: CareerDepthProfile;
  chapters: readonly ChapterProgress[];
  /** Probe keys, and open questions by openKey(), that are not asked. */
  asked: ReadonlySet<string>;
  /** Chapters that had a question already. */
  opened: ReadonlySet<string>;
  now?: Date | string;
}): { question: Question | null; chapters: ChapterProgress[] } {
  const chapters = input.chapters.map((chapter) => ({ ...chapter, nodeIds: [...chapter.nodeIds] }));
  for (const chapter of chapters) {
    if (chapter.status !== "pending") continue;
    if (chapter.asked < chapter.budget) {
      const opened = input.opened.has(chapter.key);
      let question: Question | null = null;
      // One the owner skipped before is passed over, and the ones after it still come.
      if (chapter.key === "outside") while (input.asked.has(`${openKey(chapter.key)}:${chapter.asked}`)) chapter.asked++;
      if (chapter.key === "outside" && chapter.asked < OUTSIDE_QUESTIONS.length) {
        question = { nodeId: null, nodeName: null, facet: null, probe: "chapter", text: OUTSIDE_QUESTIONS[chapter.asked]!, chapter: chapter.key, intro: null };
      } else if (chapter.nodeIds.length) {
        const best = rankGapProbes(input.snapshot, { profile: input.depth, nodeIds: chapter.nodeIds, facets: chapter.facets, asked: input.asked, leadProbe: chapter.leadProbe, ...(input.now ? { now: input.now } : {}) })[0];
        if (best) question = { nodeId: best.nodeId, nodeName: best.nodeName, facet: best.facet, probe: best.probe, text: best.text, chapter: chapter.key, intro: null, ...(best.choices ? { choices: best.choices } : {}) };
      } else if (chapter.openPrompt && !opened && !input.asked.has(openKey(chapter.key))) {
        question = { nodeId: null, nodeName: null, facet: null, probe: "chapter", text: chapter.openPrompt, chapter: chapter.key, intro: null };
      }
      if (question) {
        chapter.asked++;
        return { question: { ...question, intro: opened ? null : chapter.intro }, chapters };
      }
    }
    chapter.status = "done";
  }
  return { question: null, chapters };
}

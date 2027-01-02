// Types for holding papers (story rt-55), shared by src/app/routes/papers.ts, src/added.ts and the window.

export type HoldState = "not_looked_at" | "free" | "held";
export type HoldBy = "owner" | "words";
export type HoldReason = "owner" | "health" | "legal" | "tax" | "someone_else" | "unsure";

/** Why a paper is held, free, or not looked at yet. Codes only: the words live in the window. */
export interface Hold {
  state: HoldState;
  by: HoldBy | null;
  reason: HoldReason | null;
}

/** GET /api/papers/hold?document=N */
export interface PaperHoldAnswer extends Hold {
  link: string;
  name: string;
}

/** First-look progress reported alongside the held papers list. */
export interface PaperLook {
  going: boolean;
  looked: number;
  all: number;
}

/** One row in GET /api/papers/held. */
export interface HeldPaperItem extends Hold {
  link: string;
  name: string;
  /** How many facts show nowhere while it is held. */
  hiddenFacts?: number;
  /** With `passages=1`: how many pieces of evidence it keeps back. */
  passages?: number;
}

/** GET /api/papers/held?after= */
export interface HeldPapersAnswer {
  look: PaperLook;
  held: number;
  items: HeldPaperItem[];
  next: string | null;
  /** With `passages=1`, on the first page: evidence held for another reason than its paper, by why. */
  others?: Array<{ why: string; passages: number }>;
}

/** POST /api/papers/hold and POST /api/papers/release */
export interface HoldChoiceAnswer {
  link: string;
  held: string | null;
}

export interface ShownPaperLine {
  link: string;
  line: number;
  slide?: number;
  here: boolean;
  text: string;
}

/** GET /api/papers/show?document=N (owner at this computer only). */
export interface ShownPaper {
  link: string;
  name: string;
  date: string;
  held: string | null;
  hold: Hold;
  note: "no text" | "pictures only" | null;
  lineCount: number;
  lines: ShownPaperLine[];
}

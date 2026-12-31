// The words for every shared state (ap-01, .pHive/design/app-look/11-states.html).
// Each one says what happened and what to do. Unknown is never "no".

export type StateKind =
  | "no_twin"
  | "empty"
  | "nothing_found"
  | "import_running"
  | "import_done"
  | "session_ended"
  | "code_needed"
  | "code_used"
  | "no_model"
  | "wrong_key"
  | "model_not_running"
  | "newer_format"
  | "offline"
  | "too_many"
  | "held"
  | "mirror";

/** How a state is marked: plain, fine, a question, stopped, or held. */
export type Tone = "plain" | "ok" | "ask" | "no" | "held";

export interface StateParams {
  /** What was looked for (nothing_found). */
  what?: string;
  /** Where an import stands (import_running, import_done). */
  done?: number;
  total?: number;
  held?: number;
  /** When a model will take questions again (too_many). */
  until?: string;
}

export interface StateWords {
  title: string;
  tone: Tone;
  says: (p: StateParams) => string;
  /** The next step in words, always shown, so it is there even without a button. */
  todo: string;
  /** The button, when the screen gives one. */
  action?: string;
}

const n = (value: number | undefined) => (value ?? 0).toLocaleString("en");

export const STATES: Record<StateKind, StateWords> = {
  no_twin: {
    title: "No twin yet",
    tone: "plain",
    says: () => "There is no twin in this folder.",
    todo: "Make yours from Home: your name is all it needs. Or look at a made-up one first.",
    action: "Make one",
  },
  empty: {
    title: "Empty",
    tone: "plain",
    says: () => "Your twin knows nothing yet. One document is enough to begin.",
    todo: "Choose who thinks with it, give it your own writing, or bring your record in from GigRadar.",
    action: "Add something",
  },
  nothing_found: {
    title: "Nothing found",
    tone: "ask",
    says: (p) => `Nothing on file about ${p.what ?? "that"}. That does not mean no.`,
    todo: "Tell your twin about it, or look for another word.",
    action: "Tell me about it",
  },
  import_running: {
    title: "Import running",
    tone: "plain",
    says: (p) => `Reading from GigRadar: ${n(p.done)} of ${n(p.total)}. You can go on reading.`,
    todo: "Nothing to do. The rest arrives by itself.",
  },
  import_done: {
    title: "Import done",
    tone: "ok",
    says: (p) => `${n(p.done)} pieces are in. ${n(p.held)} ${p.held === 1 ? "was" : "were"} held.`,
    todo: "Look at what was held, and say what may be used.",
    action: "See what was held",
  },
  session_ended: {
    title: "Session ended",
    tone: "plain",
    says: () => "This window was closed from another place. Nothing is lost.",
    todo: "Type the code the terminal shows, or start Sosia again with sosia app.",
    action: "Open it again",
  },
  code_needed: {
    title: "Code needed",
    tone: "ask",
    says: () => "This window opens with the code the terminal shows. Nothing is lost.",
    todo: "Type the code the terminal shows. Each code works once; for a new one, start Sosia again with sosia app.",
  },
  code_used: {
    title: "Code used already",
    tone: "no",
    says: () => "That code does not work, or was used already. Each code works once. Nothing is lost.",
    todo: "Start Sosia again with sosia app for a new code, then type the one the terminal shows.",
  },
  no_model: {
    title: "No model",
    tone: "ask",
    says: () => "Nobody is there to think with yet. Reading works without one.",
    todo: "Pick a model in Settings to talk with your twin.",
    action: "Pick one",
  },
  wrong_key: {
    title: "Wrong key",
    tone: "no",
    says: () => "Anthropic did not accept the key.",
    todo: "Check the key in Settings, or pick another model.",
    action: "Change the key",
  },
  model_not_running: {
    title: "Local model not running",
    tone: "no",
    says: () => "Ollama is on this computer but asleep.",
    todo: "Start Ollama, then try again.",
    action: "Try again",
  },
  newer_format: {
    title: "Newer format",
    tone: "plain",
    says: () => "A newer Sosia wrote this twin. Nothing was changed.",
    todo: "Update Sosia to open it. Your twin stays as it is until then.",
    action: "Look for an update",
  },
  offline: {
    title: "Offline",
    tone: "no",
    says: () => "No connection. Your twin is here; the online model is not.",
    todo: "Reading still works. Use a model on this computer, or wait for the connection.",
    action: "Use Ollama",
  },
  too_many: {
    title: "Too many requests",
    tone: "plain",
    says: (p) => `Claude wants a pause${p.until ? ` until ${p.until}` : ""}. Your question is kept.`,
    todo: "Wait, or ask another model.",
    action: "Ask someone else",
  },
  held: {
    title: "Held",
    tone: "held",
    says: () => "This recording is held. It stays out of every answer.",
    todo: "Look at it and say whether it may be used.",
    action: "Show it to me",
  },
  mirror: {
    title: "GigRadar owns this",
    tone: "plain",
    says: () => "This twin is a copy. Change it in GigRadar.",
    todo: "Read here; make changes in GigRadar, and they arrive at the next import.",
    action: "Where do I change it?",
  },
};

// ---- How sure a piece of the record is (rt-49, .pHive/design/career-marks/brief.md, part 1).
// The only table: pills, shapes, the key, the explanation box and an opened page all read it.

export type SureState = "yes" | "auto" | "waiting" | "conflict" | "disagree" | "saysno" | "youno" | "held" | "one";
export type MarkShape = "half" | "ask" | "cross" | "held";

export interface SureWords {
  /** In a pill. */
  word: string;
  /** What a screen reader says, when that is more. It begins with the word. */
  spoken?: string;
  /** null: a word only, no pill and nothing alone. */
  shape: MarkShape | null;
}

export const SURE: Record<SureState, SureWords> = {
  yes: { word: "Yes", shape: null },
  auto: { word: "Taken in", spoken: "Taken in automatically", shape: "half" },
  waiting: { word: "Not yet", shape: "ask" },
  /** Two values: years, names. */
  conflict: { word: "Which one?", shape: "ask" },
  /** Yes or no, where "Which one?" would not fit. */
  disagree: { word: "Sources disagree", shape: "ask" },
  /** One source. */
  saysno: { word: "Says no", shape: "cross" },
  youno: { word: "You said no", shape: "cross" },
  held: { word: "Held", shape: "held" },
  /** On a chart it is drawn as `waiting`, or it would look like the owner's yes: see drawn() in explain-words.ts. */
  one: { word: "One source so far", shape: null },
};

export const sureSpoken = (state: SureState): string => SURE[state].spoken ?? SURE[state].word;

/** What a waiting piece says in a sentence. Where nobody can answer (a version without answers, a copy), no word promises that it waits for one. */
export const waitsWords = (canAnswer: boolean): string => (canAnswer ? "waits for your yes" : "not yet, you have not said yes");
/** The same for a number of them, after the number. */
export const waitCount = (n: number, canAnswer: boolean): string => (!canAnswer ? "without your yes so far" : n === 1 ? "waits for you" : "wait for you");

/** The key: one line for each shape, not for each state. */
export const keyWords = (shape: MarkShape, canAnswer: boolean): string =>
  ({
    half: "Taken in automatically: your sources agree. You have not said yes yet.",
    ask: canAnswer ? "Waits for you: your yes, or a choice between sources." : "Not yet: you have not said yes, or your sources differ.",
    cross: "Says no: a source, or you.",
    held: "Held: kept out until you decide.",
  })[shape];

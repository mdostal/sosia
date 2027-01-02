import type { Hold, HoldReason } from "../api/papers.ts";
import type { AutoLevel, AutoRating, AutoReason } from "../api/passes.ts";
import type { ReadingSourceKind, ReadingStopCode, SourceKindId } from "../api/reading.ts";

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

// ---- Holding a paper (rt-55, .pHive/design/career-hold/brief.md).
// One words module for Add, the held list and the opened paper. Never quotes the paper.

const HOLD_LOOKS = "It looks like health, legal or tax.";
const HOLD_WHY: Record<HoldReason, string> = {
  owner: "You held it.",
  health: HOLD_LOOKS,
  legal: HOLD_LOOKS,
  tax: HOLD_LOOKS,
  someone_else: "It seems to be about someone else.",
  unsure: "Sosia is not sure, so it is held.",
};

export const holdWhy = (reason: HoldReason | null): string => HOLD_WHY[reason ?? "unsure"];
export const HOLD_DOES = "A held paper is not read and not searched, and nothing from it is shown or used. What was found in it goes, and comes back when you let it go.";
export const HOLD_DOES_PANEL = `${HOLD_DOES} What your Claude has read before cannot be called back.`;
export const HOLD_DOES_ADDED = "Hold a paper, and your twin leaves it alone until you let it go.";
export const HOLD_BACK = "Let go. Your twin may use it again.";
export const HOLD_NOT_LOOKED_AT = "Not looked at yet";
export const HOLD_NOT_LOOKED_AT_PANEL = "Sosia has not looked at this paper yet. It is not read before that.";
export const HOLD_FREE_PANEL = "Your twin uses this paper.";
export const HOLD_MIRROR_PANEL = "This twin is a copy of what GigRadar holds, so no paper can be held here. Make it your own first.";
export const HOLD_MIRROR_LIST = "This twin is a copy of what GigRadar holds, so no paper can be held here. Make it your own first, in ";
export const HOLD_NONE = "None is held. Hold one on its line under Added lately, or when you open it.";
export const HOLD_NONE_SO_FAR = "None is held so far.";
export const HOLD_LIST_FAILED_HEAD = "Sosia could not list the held papers.";
export const HOLD_LIST_FAILED_BODY = "They are still held, and nothing was changed.";
export const HOLD_LOOK_EXPLAIN = "It holds what looks private, on this computer, before anything more is read. No paper is read before Sosia has looked at it. You need not wait here.";
export const HOLD_HIDDEN_WORDS = "Its words are not shown here.";
export const HOLD_SHOWN_HEAD = "Shown to you only.";
export const HOLD_SHOWN_BODY = "It is still held: it stays out of every answer.";
export const HOLD_SHOW_REMOTE = "Showing a held paper's words is done at the computer Sosia runs on.";
export const HOLD_SHOW_FAILED = "Sosia could not show this paper.";

export const holdLookGoing = (looked: number, all: number): string =>
  `Sosia is still looking at your papers, ${looked.toLocaleString("en")} of ${all.toLocaleString("en")}.`;
export const holdLookStopped = (looked: number, all: number): string =>
  `Sosia looked at ${looked.toLocaleString("en")} of ${all.toLocaleString("en")} papers. It goes on when Sosia starts again.`;
export const holdAction = (hold: Hold): string => (hold.state === "held" ? "Let it go" : "Hold this paper");
export const holdBusyAction = (hold: Hold): string => (hold.state === "held" ? "Letting go…" : "Holding…");
export const holdKept = (hold: Hold): string => `${hold.state === "held" ? "It is still held" : "It is not held"}, and nothing was changed.`;
export const holdSaid = (name: string, hold: Hold, now: "held" | "free" | "failed" | null): string =>
  now === "failed"
    ? `Not saved: ${name}. ${holdKept(hold)}`
    : now === "held"
      ? `Held: ${name}. ${holdWhy(hold.reason)}`
      : now === "free"
        ? `Let go: ${name}. ${HOLD_BACK}`
        : "";

// ---- Taken in automatically: the log and undo in Waiting (rt-28a, .pHive/design/career-automatic/brief.md).
// Always says "pass" / "passes", never "round". No ratings here (rt-86).

export const AUTO_LOG_WORDS = {
  lead: "A quiet record of what Sosia took in because your sources agree. Nothing here asks for your yes, and nothing here counts as your yes.",
  settingsLink: "Settings",
  settingsFullLink: "Automatic acceptance in Settings",
  emptyHeading: "Nothing taken in yet",
  emptyBody: "Nothing taken in yet. It starts after your papers are read.",
  emptySub:
    "When your sources agree, lines taken in automatically appear here so you can inspect or undo them at any time. None of it counts as your yes.",
  offNote: "No new passes run while it is off. Everything already taken in stays here, and stays undoable.",
  turnOn: "Turn it back on",
  disputed: (n: number): string =>
    n === 1
      ? "1 line was left for you, because sources disagree."
      : `${n.toLocaleString("en")} lines were left for you, because sources disagree.`,
  lookInForYou: "Look in For you",
  undo: "Undo",
  takeInAgain: "Take it in again",
  undoJob: "Undo this job",
  takeJobAgain: "Take this job in again",
  undoPass: "Undo this pass",
  takePassAgain: "Take this pass in again",
  undoAll: "Undo all",
  takeAllAgain: "Take all in again",
  undoAllHeading: (n: number): string =>
    `Undo all ${n.toLocaleString("en")} ${n === 1 ? "line" : "lines"} taken in automatically?`,
  undoAllBody:
    "They go back to waiting for your yes, and later passes will not take them in again unless you say so. Lines you confirmed or changed stay as you left them.",
  undoAllConfirm: (n: number): string => `Yes, undo all ${n.toLocaleString("en")}`,
  cancel: "Cancel",
  stop: "Stop",
  goOn: (left: number): string => `Go on (${left.toLocaleString("en")} left)`,
  takeAgainCount: (n: number): string => `Take the ${n.toLocaleString("en")} in again`,
  undoRunningHeading: (done: number, total: number): string =>
    `Undoing: ${done.toLocaleString("en")} of ${total.toLocaleString("en")}`,
  undoRunningLead: "Running in steps of 50. You can stop at any time; what is already undone stays undone.",
  undoStoppedHeading: (done: number, total: number): string =>
    `Stopped at ${done.toLocaleString("en")} of ${total.toLocaleString("en")}`,
  undoStoppedLead: (done: number, left: number): string =>
    `${done.toLocaleString("en")} undone, ${left.toLocaleString("en")} as before.`,
  keptHeading: (undone: number, kept: number): string =>
    `${undone.toLocaleString("en")} undone. ${kept.toLocaleString("en")} stayed, because you worked on ${kept === 1 ? "it" : "them"}.`,
  keptBody: "What you confirmed or changed stays as you left it.",
  keptByYou: "Kept — you worked on it",
  againHeading: (taken: number, leftOut: number): string =>
    `${taken.toLocaleString("en")} taken in again. ${leftOut.toLocaleString("en")} left out.`,
  againBody: "These were left out because something changed since the pass:",
  undone: "Undone.",
  oneSourceNow: "rests on one source now",
  heldLine: "A line from a held source",
  heldUndoneNote: "Undone — from a held source",
  undoFailedTitle: "Could not undo that line.",
  undoFailedBody: "Nothing was changed. The line stays as it was.",
  againFailedTitle: "Could not take that line in again.",
  againFailedBody: "Nothing was changed. The line stays undone.",
  loadFailed: "Sosia could not read the automatic log just now.",
  tryAgain: "Try again",
  showMoreLines: "Show more",
  earlierPasses: (n: number): string => `Earlier passes (${n.toLocaleString("en")} more)`,
  jobSub: (count: number, minSources: number): string =>
    `${count.toLocaleString("en")} ${count === 1 ? "line" : "lines"} · ${minSources >= 2 ? `at least ${minSources} sources each` : "at least 1 source each"}`,
  jobClosedLabel: (name: string, count: number, minSources: number): string =>
    `${name}, ${count.toLocaleString("en")} ${count === 1 ? "line" : "lines"}, ${minSources >= 2 ? `at least ${minSources} sources each` : "at least 1 source each"}`,
};

// ---- Judging what was taken in (rt-86, .pHive/design/career-forms/judge.html). A hand of cards: right, wrong,
// not sure, later. The tally is of automatic acceptance, never of the owner. Never says "round" or "score".

/** What a line taken in automatically is, in words: the kind of line it is. */
export const AUTO_KIND_LABEL: Record<string, string> = {
  role: "Role",
  project: "Project",
  skill: "Skill",
  tie: "Tie",
  client: "Client",
  certification: "Certificate",
  outcome: "Outcome",
  employer: "Employer",
  education: "Education",
  domain: "Domain",
  concept: "Concept",
  methodology: "Methodology",
  deployment: "Deployment",
  coursework: "Coursework",
  milestone: "Milestone",
};
export const autoKindWord = (kind: string): string => AUTO_KIND_LABEL[kind] ?? kind;

export const JUDGE_REASON_LABEL: Record<AutoReason, string> = {
  wrong_date: "Wrong date",
  wrong_employer: "Wrong employer",
  not_me: "Not me",
  doubled: "Doubled",
  says_too_much: "Says too much",
  other: "Other",
};

const lines = (n: number): string => `${n.toLocaleString("en")} ${n === 1 ? "line" : "lines"}`;
const levelName = (level: AutoLevel): string => (level === "wide" ? "Wide" : "Careful");

export const JUDGE_WORDS = {
  open: "Judge what was taken in",
  openSub: "A hand of up to 20 lines: right, wrong, not sure or later.",
  heading: "Judge what was taken in",
  back: "Back to Taken in automatically",
  position: (at: number, of: number): string => `${at.toLocaleString("en")} of ${of.toLocaleString("en")}`,
  positionLabel: (at: number, of: number): string => `Card ${at.toLocaleString("en")} of ${of.toLocaleString("en")}`,
  takenIn: "Taken in automatically",
  detail: (level: AutoLevel, pass: number): string => `Taken in at ${level} in pass ${pass.toLocaleString("en")}`,
  sources: (n: number): string => `Sources (${n.toLocaleString("en")})`,
  noSources: "No unheld sources are shown for this line.",
  openPaper: (title: string): string => `Open the paper, ${title}`,
  cardNote: "Right counts as your yes from now on. Wrong takes the line off your timeline unless you changed it since.",
  answers: "Judge this line",
  right: "Right",
  wrong: "Wrong",
  notSure: "Not sure",
  later: "Later",
  undo: "Undo",
  next: "Next card",
  keys: "Keys when card has focus:",
  keyList: ["→ Right", "← Wrong", "↑ Not sure", "↓ Later", "Ctrl Z Undo"] as const,
  saidRight: "Right. It counts as your yes from now on.",
  saidNotSure: "Marked not sure. Nothing changed on your timeline.",
  saidLater: "Put aside for later. It stays unrated and comes back in the next hand.",
  saidUndone: "Undone. The line is back as before with no rating.",
  saidReason: (label: string): string => `Reason noted: ${label}.`,
  saidNoReason: "Reason cleared.",
  wrongHeading: "Taken out.",
  wrongBody: (claim: string): string => `“${claim}” is off your timeline and will not come back in the next pass.`,
  changedHeading: "Kept as you changed it.",
  changedBody: (claim: string, why: string): string =>
    `“${claim}” stayed on your timeline: ${why}. Your rating of the automatic pick was still noted.`,
  reasonsHint: "Say why, if you want — optional. Reasons keep no names or employers.",
  changedHint: "Say why the automatic pick was wrong, if you want:",
  reasonsLabel: "Why it was wrong (optional)",
  changedReasonsLabel: "Why the automatic pick was wrong (optional)",
  undoneBackNot: (name: string, why: string): string => `Undone. The rating is gone, but “${name}” could not be taken in again: ${why}.`,
  fewHeading: "Too few to judge yet",
  fewBody: (open: number): string =>
    `Only ${lines(open)} open ${open === 1 ? "has" : "have"} been taken in automatically so far. A hand opens once there are at least 5.`,
  fewSub: "You can still inspect each line on the Taken in automatically list.",
  noneHeading: "Nothing taken in automatically yet",
  noneBody: "When automatic acceptance takes lines in, a hand of up to 20 opens here so you can check how well it did.",
  noneLink: "Open Take in automatically",
  allHeading: "Every line taken in is judged",
  allBody: "Lines from the next pass open a new hand. Lines put aside for later come back here too.",
  tallyHeading: (right: number, rated: number): string => `${right.toLocaleString("en")} of ${rated.toLocaleString("en")} right`,
  tallyNone: "Nothing rated in this hand",
  tallyLead: (rated: number): string =>
    `That is how well automatic acceptance did on ${rated === 1 ? "this line" : `these ${rated.toLocaleString("en")} lines`} — not a score of you.`,
  tallyNoneLead: "Every line was put aside for later. They stay unrated and come back in the next hand.",
  tallyRight: (n: number): string => `${n.toLocaleString("en")} right`,
  tallyRightSub: (n: number): string => (n === 1 ? "— it now counts as your yes." : "— each now counts as your yes."),
  tallyWrong: (n: number): string => `${n.toLocaleString("en")} wrong`,
  tallyWrongSub: "— taken off your timeline, and will not come back in the next pass, unless you changed it since.",
  tallyNotSure: (n: number): string => `${n.toLocaleString("en")} not sure`,
  tallyNotSureSub: "— nothing changed on your timeline.",
  tallyLater: (n: number): string => `${lines(n)} put aside`,
  tallyLaterSub: "— not counted; back in the next hand.",
  levelSame: "Automatic level unchanged",
  levelStays: (level: AutoLevel): string => `— stays at ${levelName(level)}. Sosia never changes the level by itself.`,
  levelSuggest: (level: AutoLevel, suggest: AutoLevel): string =>
    `— stays at ${levelName(level)}. Your ratings so far suggest ${levelName(suggest)}; only you can change it.`,
  tallyKept: "Lessons keep only line kinds, source counts and your ratings — never a name, employer or word from a paper.",
  done: "Done",
  nextHand: "Judge another hand",
  changeLevel: "Change level in Settings",
  railHeading: "This hand",
  railCounts: (rated: number, right: number, wrong: number, later: number): string =>
    `${rated.toLocaleString("en")} rated · ${right.toLocaleString("en")} right · ${wrong.toLocaleString("en")} wrong${later ? ` · ${later.toLocaleString("en")} later` : ""}.`,
  railRecent: "Recently judged",
  railNothing: "Nothing judged in this hand yet.",
  railKeptHeading: "What is kept",
  railKept: "Only line kind, source count, level and your rating. Never a name, employer or word from a paper. Never used to train your voice.",
  verdict: { right: "Right", wrong: "Wrong", not_sure: "Not sure" } as Record<AutoRating, string>,
  verdictKept: "Wrong (kept yours)",
  copyHeading: "A copy of GigRadar — read only here.",
  copyBody: "You can read what was taken in, but ratings cannot be saved until your twin holds its own records.",
  loadFailed: "Sosia could not read the lines to judge just now. Nothing changed.",
  notSaved: "Not saved.",
  notSavedBody: "Sosia could not save that rating. Nothing changed on your twin.",
  notUndone: "Sosia could not undo that rating. Nothing changed on your twin.",
  reasonNotSaved: "Sosia could not save that reason. The rating stands; nothing else changed.",
  tryAgain: "Try again",
  saving: "Saving…",
};

// ---- Automatic acceptance switch in Settings (#automatic) and first-time Home notice (rt-28b, Brief D).
// Always says "pass" / "passes", never "round". None of it counts as the owner's yes.

export const AUTO_SWITCH_WORDS = {
  heading: "Take in automatically",
  lead: "On by default at careful. When your sources agree, Sosia takes a line in without asking. None of it counts as your yes.",
  onLabel: "Automatic acceptance is on",
  offLabel: "Automatic acceptance is off",
  onSub: "Runs a pass when turned on and after your papers are read.",
  offSub: "Turn on to resume automatic passes.",
  onWord: "On",
  offWord: "Off",
  offNote: "Off stops new ones. What was taken in stays; undo it in the list.",
  offSince: (date: string): string => `Off since ${date}.`,
  openList: "Open Taken in automatically",
  radioGroupLabel: "How careful automatic acceptance should be",
  inUse: "In use",
  previewing: "Previewing",
  defaultMark: " (default)",
  carefulName: "Careful",
  carefulSentence: "At least two sources agree, and none disagrees. Open dates stay open.",
  wideName: "Wide",
  wideSentence: "Also takes a line from one source when it names the employer, the role, and the years — still never anything disputed.",
  wouldTake: (n: number): string => `Would take ${n.toLocaleString("en")} ${n === 1 ? "line" : "lines"} now`,
  wideMore: (n: number): string => `${n.toLocaleString("en")} more ${n === 1 ? "line" : "lines"} than careful`,
  examplesHeading: "Three examples from your papers",
  examplesFewHeading: "Examples from your papers",
  noExamples: "No waiting lines would be taken in right now.",
  wideConfirmHeading: "Switch to wide?",
  wideConfirmBody: (more: number, wideTotal: number, carefulTotal: number): string =>
    `Wide would take ${more.toLocaleString("en")} more ${more === 1 ? "line" : "lines"} now (${wideTotal.toLocaleString("en")} total, up from ${carefulTotal.toLocaleString("en")} at careful). Nothing has been taken in at wide yet.`,
  stayCareful: "Stay on careful",
  useWideAndRun: "Use wide and run a pass",
  turnedOn: (level: string, taken?: number): string =>
    taken === undefined
      ? `Turned on at ${level}.`
      : taken === 0
        ? `Turned on at ${level}. Ran a pass; nothing new to take in.`
        : `Turned on at ${level}. Ran a pass: ${taken.toLocaleString("en")} ${taken === 1 ? "line" : "lines"} taken in.`,
  carefulSaved: "Saved: careful. New passes will only take lines where at least two sources agree.",
  stayedCareful: "Stayed on careful. Nothing new was taken in.",
  wideSaved: (taken: number): string =>
    taken === 0
      ? "Saved: wide. Ran a pass; nothing new to take in."
      : `Saved: wide. Ran a pass: ${taken.toLocaleString("en")} ${taken === 1 ? "line" : "lines"} taken in.`,
  copyBanner:
    "It is a copy of what GigRadar holds. Nothing is taken in automatically here; turning automatic acceptance on or off waits until your twin holds its own records.",
  copySub: "Below is what careful and wide cover.",
  saveFailedTitle: "Sosia could not save this setting just now.",
  saveFailedBody: "Nothing was changed. The switch stays as before.",
  wideRunFailedTitle: "Sosia could not run the wide pass just now.",
  wideRunFailedBody: "Switched to wide, but the pass did not run.",
  turnedOnRunFailedBody: "Automatic acceptance is on, but the pass did not run.",
  loadFailedTitle: "Sosia could not look at what a pass would take just now.",
  loadFailedBody: "Nothing was changed.",
  tryAgain: "Try again",
  loading: "Looking at what a pass would take…",
  footNote: "Examples skip held papers. Disputed lines are never taken in automatically.",
  seeTakenIn: "See what was taken in",
};

export const AUTO_NOTICE_WORDS = {
  lead: (n: number): string =>
    `${n.toLocaleString("en")} ${n === 1 ? "line was" : "lines were"} taken in automatically`,
  rest: ", because your sources agree. None of it counts as your yes.",
  look: "Look",
  undoAll: "Undo all",
  turnOff: "Turn off",
  close: "Close",
  closeLabel: "Close notice",
  undoAskHeading: (n: number): string => `Undo all ${n.toLocaleString("en")} ${n === 1 ? "line" : "lines"}?`,
  undoAskBody:
    "Lines you confirmed yourself since then stay on file. Everything else goes back to waiting, and you can take it in again in Waiting.",
  cancel: "Cancel",
  undoConfirm: (n: number): string => `Undo all ${n.toLocaleString("en")}`,
  undoingHeading: (done: number, total: number): string =>
    `Undoing ${done.toLocaleString("en")} of ${total.toLocaleString("en")}…`,
  undoingBody: "Running in steps of 50. Lines you worked on stay as you left them.",
  undoDoneHeading: (undone: number): string =>
    `${undone.toLocaleString("en")} ${undone === 1 ? "line" : "lines"} undone`,
  wentBack: (undone: number): string =>
    `${undone.toLocaleString("en")} ${undone === 1 ? "line" : "lines"} went back to waiting.`,
  stayedNone: "0 stayed.",
  stayedSome: (kept: number, why: string): string =>
    `${kept.toLocaleString("en")} stayed because ${why}.`,
  takeAgain: "Take it in again",
  openList: "Open list",
  takenAgainNote: (taken: number): string =>
    `${taken.toLocaleString("en")} ${taken === 1 ? "line" : "lines"} taken in again.`,
  turnedOffHeading: "Automatic acceptance is off",
  turnedOffBody: "Off stops new ones. What was taken in stays; undo it in the list.",
  openAuto: "Open Taken in automatically",
  settings: "Settings",
  failedTitle: "Sosia could not finish that just now.",
  failedBody: "Nothing was changed.",
  undoPartialBody: (undone: number): string =>
    `Undid ${undone.toLocaleString("en")} ${undone === 1 ? "line" : "lines"} before it stopped. The rest were not changed.`,
  tryAgain: "Try again",
};

// ---- Reading all papers (rt-74, .pHive/design/career-reading/brief.md).
// One words module for Add (Read my papers) and Home (the one line).

export const SOURCE_KIND_LABELS: Readonly<Record<SourceKindId, string>> = {
  resumes: "Resumes",
  linkedin: "LinkedIn export",
  site: "Your website",
  certificates: "Certificates",
  said: "What you said",
  notes: "Notes and other papers",
};

export const READ_SHUT_NOTE = "What was found waits with ?. One yes on the card of a job takes that job. There is no hurry.";
export const READ_TIME_AFTER_FIVE = "How long it takes can be said after five papers.";
export const READ_LEAVE_NOTE = "You can leave this page. Reading goes on in the background.";
export const READ_RESTARTED_NOTE = "Went on by itself after Sosia restarted.";
export const READ_CERT_NO_PAPER = "The certificate itself is not on file.";
export const READ_CERT_HELD = "held, not shown";
export const READ_SITE_ADD_NOTE = "Add another page by its address.";
export const READ_MIRROR_HEAD = "Your twin is a copy from GigRadar.";
export const READ_MIRROR_BODY = "Reading is done on your own twin; make this one your own in Settings first.";
export const READ_LOAD_FAILED = "Sosia could not look at your papers.";
export const READ_START_FAILED = "Sosia could not start reading.";
export const READ_STOP_FAILED = "Sosia could not stop reading.";
export const READ_CLOSE_OFFERED = (ofName: string): string => `Offered, not read. Close to ${ofName}, which is longer.`;

export function readPlural(count: number, one: string, many = `${one}s`): string {
  return `${count.toLocaleString("en")} ${count === 1 ? one : many}`;
}

export function readKindSummary(kind: ReadingSourceKind): string {
  if (kind.in === 0) return "not added yet";
  if (kind.byLine) {
    return `${readPlural(kind.in, "piece")} in, taken in line by line`;
  }
  const unit = kind.id === "site" ? (kind.in === 1 ? "page in" : "pages in") : "in";
  const parts: string[] = [];
  if (kind.read === 0) {
    parts.push(`${kind.in.toLocaleString("en")} ${unit}, none read`);
  } else if (kind.notRead === 0 && kind.held === 0 && kind.close === 0) {
    parts.push(`${kind.in.toLocaleString("en")} ${unit}, all read`);
  } else {
    parts.push(`${kind.in.toLocaleString("en")} ${unit}, ${kind.read.toLocaleString("en")} read`);
  }
  if (kind.held > 0) parts.push(`${kind.held.toLocaleString("en")} held`);
  if (kind.close > 0) parts.push(`${kind.close.toLocaleString("en")} close ${kind.close === 1 ? "version" : "versions"}`);
  return parts.join(", ");
}

export function readTimeLeft(ms: number): string {
  const mins = Math.round(ms / 60_000);
  if (mins <= 1) return "Less than a minute left";
  if (mins < 60) return `About ${mins} minutes left`;
  const hours = Math.floor(mins / 60);
  const rem = mins % 60;
  if (rem < 10) return hours === 1 ? "About an hour left" : `About ${hours} hours left`;
  return `About ${hours} h ${rem} min left`;
}

export function readClockTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "later";
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

export function readStopHeading(code: ReadingStopCode | null, who: string | null): string {
  const label = who ?? "your model";
  if (code === "not_signed_in") return `Sign in to ${label}`;
  if (code === "bad_key") return `Check the key for ${label}`;
  if (code === "offline") return `Cannot reach ${label}`;
  if (code === "model_not_running" || code === "unknown_model") return `${who ? label : "Your model"} is not running`;
  if (code === "no_model") return "Choose a model before reading";
  return "Reading stopped";
}

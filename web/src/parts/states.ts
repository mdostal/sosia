import type { OwnRefusal, OwnStep, WrittenKind } from "../api/own.ts";
import type { Hold, HoldReason } from "../api/papers.ts";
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
    says: () => "This recording is held. Its words stay out of every answer.",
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
/** On a job's page the mark at a line is about the tie to the job, not about the thing itself. */
const TIE_SAYS = { projects: "that it belongs to this job", technologies: "that you used it here", clients: "that they were a client here" } as const;
export const tieWords = (canAnswer: boolean, kind: keyof typeof TIE_SAYS = "projects"): string => `${TIE_SAYS[kind]}${canAnswer ? " " : ": "}${waitsWords(canAnswer)}`;
/** The same for a number of them, after the number. */
export const waitCount = (n: number, canAnswer: boolean): string => (!canAnswer ? "without your yes so far" : n === 1 ? "waits for you" : "wait for you");

/** Why a pass took something in, after "taken in automatically". It is never the owner's yes. */
const PAPERS_SAY_SO = "because your papers say so", YOUR_ANSWER = "with your answer";
export const takenInWhy = (withAnswer: boolean): string => (withAnswer ? YOUR_ANSWER : PAPERS_SAY_SO);
/** The same of `n` lines, `answered` of them with an answer. */
const takenInWhyOf = (n: number, answered: number): string => (answered <= 0 ? PAPERS_SAY_SO : answered >= n ? YOUR_ANSWER : `${PAPERS_SAY_SO}, some ${YOUR_ANSWER}`);

/** The key: one line for each shape, not for each state. */
export const keyWords = (shape: MarkShape, canAnswer: boolean): string =>
  ({
    half: `Taken in automatically, ${PAPERS_SAY_SO} or ${YOUR_ANSWER}. You have not said yes yet.`,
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
// Always says "pass" / "passes", never "round". Judging has its own words below (rt-86).

export const AUTO_LOG_WORDS = {
  lead: "A quiet record of what Sosia took in by itself. Nothing here asks for your yes. Only a line you judge right counts as your yes.",
  settingsLink: "Settings",
  judge: "Judge what was taken in",
  ratedRight: "You judged it right. It counts as your yes.",
  ratedRightWent: "You judged it right, but that yes is no longer on file.",
  ratedWrong: "You judged it wrong.",
  ratedNotSure: "You were not sure.",
  takeBackRating: "Take that back",
  ratingFailedTitle: "Could not take that back.",
  ratingFailedBody: "Nothing was changed.",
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

/** The kinds a pass can take in, as the owner reads them. */
export const AUTO_KIND_WORDS: Record<string, string> = {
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

// ---- Judging what was taken in (rt-86, .pHive/design/career-forms/). The pass is judged, never the owner.

const some = (count: number, one: string, many: string): string => `${count.toLocaleString("en")} ${count === 1 ? one : many}`;

/** Why a wrong line stays (workedOnSince and goesWith in src/), as the end of a sentence. */
const KEPT_WHY: Record<string, string> = {
  "edited by the owner": "because you changed it since",
  "confirmed by the owner": "because your yes rests on it",
  "you said no to it since": "because you said no to it already",
  "joined with another fact; undo the join first": "because it was joined with another fact. Undo that join first to take it out",
  "something under it is edited by the owner": "because you changed something that rests on it",
  "something under it is confirmed by the owner": "because something that rests on it has your yes",
  "you said no to something under it since": "because you said no to something that rests on it",
  "its employer is joined with another; undo the join first": "because its employer was joined with another. Undo that join first to take it out",
  "something under it is joined with another fact; undo the join first": "because something that rests on it was joined with another fact. Undo that join first to take it out",
  "something else on file rests on it": "because something else on file rests on it",
};
const keptWhy = (why: string): string => KEPT_WHY[why] ?? "because something was added to it since";

/** A line judged wrong that is still in use, in the log. */
export const ratedWrongKept = (why: string): string => `You judged it wrong. It stays, ${keptWhy(why)}.`;

export const JUDGE_REASONS = [
  ["wrong_date", "Wrong date"],
  ["wrong_employer", "Wrong employer"],
  ["not_me", "Not me"],
  ["doubled", "Doubled"],
  ["says_too_much", "Says too much"],
  ["other", "Other"],
] as const;

export const JUDGE_WORDS = {
  heading: "Judge what was taken in",
  back: "Back to Taken in automatically",
  opening: "Dealing a hand…",
  position: (at: number, of: number): string => `${at} of ${of}`,
  takenIn: (level: string, pass: number): string => `taken in at ${level} in pass ${pass}`,
  sources: (count: number): string => `Sources (${count})`,
  openPaper: "Open the paper",
  places: (count: number): string => `${count} places`,
  noteMade: "Right counts as your yes from now on.",
  noteAdded: "It was on file before; the pass added to it. Right counts as your yes to it from now on.",
  noteWrong: ({ made, under, keeps }: { made: boolean; under: number; keeps: string | null }): string =>
    keeps !== null
      ? `Wrong is noted, but ${made ? "it" : "what was added"} stays, ${keptWhy(keeps)}.`
      : !made
        ? "Wrong takes out only what was added."
        : under
          ? `Wrong takes it out, and takes out ${under.toLocaleString("en")} more that came in with it.`
          : "Wrong takes it out.",
  noteCopy: "You can read each line and its sources here. Later shows the next one.",
  answers: "Judge this line",
  right: "Right",
  wrong: "Wrong",
  notSure: "Not sure",
  later: "Later",
  said: {
    right: "Right. It counts as your yes from now on.",
    not_sure: "Marked not sure. Nothing else changed.",
    later: "Put aside for later. It stays unrated and comes back in the next hand.",
  },
  undo: "Undo",
  undone: (left: number): string =>
    left
      ? `Undone. The line is back with no rating, but ${some(left, "line that rested on it is", "lines that rested on it are")} still out.`
      : "Undone. The line is back as before with no rating.",
  undoneLater: "Undone. The card is back.",
  keysLead: "Keys when the card has focus:",
  keys: ["→ Right", "← Wrong", "↑ Not sure", "↓ Later", "Ctrl Z Undo"],
  takenOut: "Taken out.",
  lineOut: (claim: string, more: number): string =>
    more ? `“${claim}” is out, and so ${more === 1 ? "is" : "are"} ${more.toLocaleString("en")} more that came in with it. They will not come back in the next pass.` : `“${claim}” is out, and will not come back in the next pass.`,
  cardGone: "That line can no longer be judged, so its card is gone. Nothing was changed.",
  othersGone: (count: number): string => `${some(count, "other card", "other cards")} can no longer be judged and left the hand.`,
  addedOut: (claim: string): string => `What the pass added to “${claim}” is out. The line was on file before, so it stays.`,
  keptChanged: "Kept as you changed it.",
  keptOther: "Kept.",
  keptWhy: (claim: string, why: string): string => `“${claim}” stays, ${keptWhy(why)}. Your “wrong” is noted.`,
  next: "Next card",
  close: "Close",
  sayWhy: "Say why, if you want. Reasons keep no names or employers.",
  reasonsLabel: "Why it was wrong (optional)",
  reasonSaved: "Reason saved.",
  reasonGone: "Reason taken away.",
  reasonNotSaved: "Could not save the reason. Your “wrong” stays as it was.",
  tally: (right: number, of: number): string => `${right} of ${of} right`,
  tallyNone: "Nothing judged this time",
  tallyLead: (of: number): string => `That is how well automatic acceptance did on ${of === 1 ? "this line" : `these ${of} lines`}, not a score of you.`,
  nRight: (count: number): string => `${count} right`,
  nRightMeans: (count: number): string => (count === 1 ? "it now counts as your yes." : "each now counts as your yes."),
  nWrong: (count: number): string => `${count} wrong`,
  nWrongMeans: "taken out, and will not come back in the next pass.",
  nKeptMeans: (count: number, why: string): string => `${count === 1 ? "kept" : "each kept"}, ${keptWhy(why)}.`,
  nMore: (count: number): string => `${count.toLocaleString("en")} more`,
  nMoreMeans: "went out with what was wrong, and not counted.",
  nNotSure: (count: number): string => `${count} not sure`,
  nNotSureMeans: "not counted. Nothing changed.",
  nLater: (count: number): string => `${count} for later`,
  nLaterMeans: "not counted. Back in the next hand.",
  levelSame: (level: string): string => `The level stays at ${level}.`,
  levelYours: "Sosia never changes it by itself.",
  tryCareful: "At careful, two sources must agree. You can choose it in Settings; Sosia never changes the level by itself.",
  done: "Done",
  another: "Another hand",
  changeLevel: "Change level in Settings",
  fewHeading: "Too few to judge yet",
  fewLead: (open: number): string => `Only ${some(open, "line", "lines")} can be judged now. A hand opens once there are at least 5.`,
  fewMore: "You can still look at each line in the list.",
  allHeading: "Nothing left to judge now",
  allLead: (rated: number, right: number): string => `So far you judged ${some(rated, "line", "lines")}, and ${right.toLocaleString("en")} ${right === 1 ? "was" : "were"} right.`,
  nothingHeading: "Nothing to judge now",
  nothingLead: "No line that was taken in is open to judge.",
  noneHeading: "Nothing taken in automatically yet",
  noneLead: "When automatic acceptance takes lines in, a hand of up to 20 opens here, so you can check how well it did.",
  openSettings: "Automatic acceptance in Settings",
  hand: "This hand",
  handSoFar: (right: number, wrong: number, notSure: number, later: number): string =>
    [`${right} right`, `${wrong} wrong`, ...(notSure ? [`${notSure} not sure`] : []), ...(later ? [`${later} for later`] : [])].join(" · "),
  recent: "Recently judged",
  wrongKept: "Wrong (kept)",
  whatIsKept: "What is kept",
  kept: "Of each rating: the kind of line, how many sources, the level, what you said and why. Never a name, an employer or a word of a paper. It never trains your voice.",
  notSaved: "Not saved.",
  notSavedBody: "Could not save that rating. Nothing changed on your twin.",
  notUndone: "Not undone.",
  notUndoneBody: "Could not take that back. Nothing changed on your twin.",
  nothingChanged: "Nothing was changed.",
  loadFailed: "Sosia could not deal a hand just now.",
  tryAgain: "Try again",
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

/** The five groups of Settings (rt-87): the name, and what stands in it. */
export type SettingsGroup = "who" | "you" | "see" | "records" | "app";
export const SETTINGS_GROUP_WORDS: Record<SettingsGroup, { name: string; about: string }> = {
  who: { name: "Who thinks", about: "The model that answers, where your data goes" },
  you: { name: "You", about: "Your sides, how cards are shown" },
  see: { name: "Who may see it", about: "Visibility, public copy, neighbours, devices" },
  records: { name: "Your records", about: "Automatic acceptance, backups, who holds them" },
  app: { name: "This app", about: "Light and dark, updates, this computer" },
};

/** The own button (rt-87): a copy of GigRadar becomes the owner's own twin, and the way back for 14 days. */
const ownThings = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString("en")} ${n === 1 ? one : many}`;
const OWN_KINDS: Record<WrittenKind["kind"], [string, string?]> = {
  fact: ["fact"],
  document: ["paper"],
  recording: ["recording"],
  suggestion: ["thing that waits for your yes", "things that wait for your yes"],
  other: ["smaller change"],
  removed: ["thing you removed would be back", "things you removed would be back"],
};
export const OWN_WORDS = {
  copyTitle: "Make your twin hold its own records",
  ownTitle: "Your twin holds its own records",
  copyNow: "Today it is a copy of what GigRadar holds, so nothing you change here would last.",
  changes: "What changes",
  changed: [
    ["ok", "You can add documents, give dates and put things right here."],
    ["ok", "GigRadar keeps collecting for you. It no longer decides what is true about you."],
    ["less", "Some lists get shorter at first. What only GigRadar marked as confirmed waits for your own yes."],
    ["back", "You can go back for 14 days."],
  ] as ReadonlyArray<["ok" | "less" | "back", string]>,
  file: "GigRadar’s database file",
  folder: "GigRadar’s program folder",
  paths: "Give the full path of each, for example ~/gigradar/gigradar.db and ~/gigradar. Sosia changes nothing there; it reads the file and asks the program one question.",
  never: "This GigRadar has never asked Sosia",
  neverMore: "For an older GigRadar, without its folder. Sosia checks that it is so.",
  go: "Make it my own",
  first: "First Sosia makes a backup and checks every link. If a check fails, nothing changes.",
  checking: "Sosia is checking. Nothing is changed yet.",
  passed: "The checks passed. Your twin is being made your own.",
  noStop: "This cannot be stopped half way. Keep Sosia open.",
  elsewhere: "The switch runs in another program on this computer. This page shows how it ended.",
  steps: {
    backup: { done: "A fresh backup, made and read back", now: "asking GigRadar, and making a backup." },
    import: { done: "One last import from GigRadar", now: "reading GigRadar one last time." },
    links: { done: "Every link was checked", now: "checking every link." },
    copy: { done: "A copy for the way back is kept", now: "keeping a copy for the way back." },
    yours: { done: "The twin is yours", now: "putting your own twin in place." },
  } satisfies Record<OwnStep, { done: string; now: string }>,
  passedList: "Checks that passed",
  now: "Now:",
  stopped: "Sosia stopped before changing anything.",
  todo: "What to do:",
  asItWas: "Your twin is as it was.",
  found: "What Sosia found:",
  again: "Try again",
  noAnswer: "Sosia does not answer, so this window cannot say how it ended. Start Sosia again to see.",
  since: (day: string): string => `Your twin owns its records since ${day}.`,
  linksWhole: "Every link was checked, and none is broken.",
  linksBefore: (n: number): string => `Every link was checked. ${ownThings(n, "link")} led nowhere in GigRadar already, and ${n === 1 ? "stays" : "stay"} as ${n === 1 ? "it was" : "they were"}.`,
  shorter: "Some lists are shorter now. They grow again with each yes you give in",
  shorterLink: "Waiting",
  back: "Going back",
  until: (day: string): string => `You can go back until ${day}. What you changed here since then would be lost; Sosia shows you the list first.`,
  untilShort: (day: string): string => `You can go back until ${day}.`,
  closed: (day: string): string => `You could go back until ${day}. That time is over; your twin keeps its records.`,
  goBack: "Go back to the copy",
  looking: "Looking up what you changed since. Nothing is changed.",
  asks: "Go back to the copy?",
  lost: "You would lose what came since:",
  nothingLost: "Nothing was written here since, so nothing would be lost.",
  aside: "Today’s twin is not deleted. It is kept aside on this computer. Once it has begun it cannot be stopped.",
  keep: "Keep my own",
  going: "Going back. This cannot be stopped now. Keep Sosia open.",
  notBack: "Sosia did not go back.",
  asItIs: "Your twin is as it is now, and nothing was changed.",
  onlyThere: "This works at the computer Sosia runs on.",
  kind: (one: WrittenKind): string => {
    const more = one.n - one.names.length;
    const names = one.names.length ? `: ${one.names.join(", ")}${more > 0 ? ` and ${more.toLocaleString("en")} more` : ""}` : "";
    return `${ownThings(one.n, ...OWN_KINDS[one.kind])}${names}`;
  },
  bannerCopy: "This twin is a copy of what GigRadar holds. You can look at everything here; changes that write to your twin wait until your twin holds its own records.",
  bannerPaired: "Opened from a paired device.",
  bannerPairedMore: "You can look at the settings here. Changes that touch files on the computer Sosia runs on, such as backups or who holds the records, work at that computer only.",
};

/** What stopped it, and the one next step. `words` is true where Sosia's own words say more than these do. */
export const OWN_REFUSALS: Record<OwnRefusal, { what: string; todo: string; words?: true }> = {
  no_file: { what: "There is no file Sosia can open at that place", todo: "check the path of GigRadar’s database file, then try again." },
  not_file: { what: "That is not a file", todo: "give GigRadar’s database file itself, not the folder it is in, then try again." },
  not_gigradar: { what: "That file is not a GigRadar database", todo: "choose the file GigRadar keeps its data in, then try again." },
  newer_gigradar: { what: "This GigRadar is newer than this Sosia knows", todo: "update Sosia, then try again.", words: true },
  own_twin: { what: "That file is in your twin’s own folder", todo: "give the file of GigRadar itself, then try again." },
  asked_before: { what: "GigRadar has asked Sosia before", todo: "take the tick away and give GigRadar’s program folder, then try again." },
  no_sign: { what: "GigRadar has not said that it keeps collecting", todo: "check its program folder, or update GigRadar on this computer, then try again." },
  proposals: { what: "An interview in GigRadar still has open proposals", todo: "finish them in GigRadar, then try again." },
  links: { what: "Some links would no longer open", todo: "let GigRadar finish what it is doing, then try again.", words: true },
  import: { what: "The last import did not come over whole", todo: "close GigRadar, then try again.", words: true },
  backup: { what: "The backup could not be made or read back", todo: "make one under Back up and move to see why, then try again.", words: true },
  no_room: { what: "There is not enough free room on the disk", todo: "make room for a few copies of your twin, then try again." },
  busy: { what: "Something else is using your twin right now", todo: "wait until it is done, then try again." },
  already: { what: "This twin holds its own records already", todo: "open this page again to see it." },
  no_names: { what: "Your twin does not know how your name is written in the recordings", todo: "import from GigRadar once more with your name, then try again." },
  closed: { what: "The 14 days are over", todo: "nothing. Your twin keeps its records." },
  copy_gone: { what: "The copy from before is no longer there", todo: "restore a backup from before, under Back up and move, if you need it." },
  died: { what: "Sosia was stopped in the middle", todo: "try again." },
  cut_off: { what: "The last try was cut off, because Sosia was closed or the computer stopped", todo: "try again, and keep Sosia open until it is done." },
  unknown: { what: "Something stopped it that Sosia has no better words for", todo: "try again. If it comes back, keep these words for whoever helps you.", words: true },
};

export const AUTO_NOTICE_WORDS = {
  lead: (n: number): string =>
    `${n.toLocaleString("en")} ${n === 1 ? "line was" : "lines were"} taken in automatically`,
  rest: (n: number, answered: number): string => `, ${takenInWhyOf(n, answered)}. None of it counts as your yes.`,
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

// ---- The website's pages, ticked and taken (rt-70). One words module.

/** Two sentences of the server's, which the window puts into its own words. Pinned by app-pages.test.ts. */
export const SERVER_OTHER_HOST = "That address is on another host.";
export const SERVER_SCRIPT_ONLY = "This page shows nothing without scripts. Save it and add the file.";
export const SERVER_FORGOTTEN = "This document was forgotten, so it is not taken back";
export const SERVER_NOT_REACHED = ["Sosia could not reach that address.", "That address could not be found."];

/** A copy in the twin's folder that is damaged, met by a forget. */
export const DAMAGED_COPY = {
  notYet: "Nothing was forgotten yet.",
  names: (files: readonly string[]) => (files.length === 1 ? "This copy in your twin’s folder is damaged and cannot be read:" : "These copies in your twin’s folder are damaged and cannot be read:"),
  may: (files: readonly string[]) => `${files.length === 1 ? "It" : "They"} may still hold words of what you forget.`,
  ways: (files: readonly string[]) => `Delete ${files.length === 1 ? "that file" : "those files"} yourself and forget again, or go on without ${files.length === 1 ? "it" : "them"}.`,
  leave: (files: readonly string[]) => `Forget it everywhere else, leave ${files.length === 1 ? "that copy" : "those copies"}`,
  left: (files: readonly string[]) => `Not forgotten in ${files.join(", ")}: ${files.length === 1 ? "that copy is damaged and may still hold its words. Delete the file" : "those copies are damaged and may still hold its words. Delete the files"} in your twin’s folder to be rid of them. Each forget will name ${files.length === 1 ? "it" : "them"} until then.`,
};

/** At a field or a button that writes into the twin, while the twin is a copy (rt-87). */
export const SWITCHED_OFF_HERE = "This twin is a copy of what GigRadar holds, so this is switched off.";
export const SWITCHED_OFF = `${SWITCHED_OFF_HERE} What you typed stays here.`;

export const SITE_WORDS = {
  findItsPages: "Find its pages",
  findMorePages: "Find more pages",
  open: "Open",
  yourWebsite: "Your website",
  close: "Close",
  addressLabel: "The address of your website",
  addressHelp: "Sosia looks one step further on the same site, never on another, and lists 60 pages at most.",
  notAnAddress: "That is no address of a website.",
  notAnAddressMore: "It looks like this: https://marlo.example",
  looking: (host: string) => `Looking for the pages of ${host}.`,
  lookingMore: "This may take some minutes. You may leave this page and come back. Keep this window open.",
  stop: "Stop looking",
  listHeading: (n: number, host: string) => `${n.toLocaleString("en")} pages on ${host}. Tick the ones about your work.`,
  oneHeading: (host: string) => `One page on ${host}`,
  oneMore: "Sosia found no other pages from there.",
  over60: "There are more than 60.",
  over60More: "These are the first 60; add others by their address.",
  maybeMore: "There may be more pages: Sosia did not look at all of them. Add others by their address.",
  noTitle: "No title",
  onFile: "On file already. Tick it to look for a newer version.",
  take: (n: number) => (n ? `Take ${readPlural(n, "page")}` : "Take no page"),
  all: "All",
  none: "None",
  tickSome: "Tick the pages you want.",
  ticked: (n: number) => `${n.toLocaleString("en")} ticked.`,
  taking: (n: number) => `Taking ${readPlural(n, "page")}.`,
  takingMore: "You may leave this page and come back. It goes on while this window is open.",
  taken: (n: number) => `${n.toLocaleString("en")} taken.`,
  nothingTaken: "Nothing was taken.",
  onFileNow: (n: number) => `${n === 1 ? "It is on file now, but not read" : "They are on file now, but not read"} for where things belong.`,
  unchanged: (n: number) => `${n === 1 ? "1 page was" : `${n.toLocaleString("en")} pages were`} on file already, with the same words.`,
  goRead: "Go to Read my papers",
  missedHeading: (n: number, left: boolean) =>
    `${n.toLocaleString("en")} ${left ? (n === 1 ? "was not taken" : "were not taken") : "could not be read"}:`,
  leftTheSite: "Not taken: it leads to another site.",
  forgotten: "You forgot this page, so it is not taken again.",
  needsHttps: "Only an address that starts with https:// can be opened.",
  needsHttpsMore: "It looks like this: https://marlo.example",
  tryAgain: "Try again",
  trying: "Trying…",
  addFile: "Add the file",
  otherAddress: "Another address",
  notOpened: "Not opened.",
  awayMore: (host: string) => `${host} leads to another site. Give that address if it is yours.`,
  unreached: (host: string) => `Sosia could not open ${host}.`,
  unreachedMore: "Nothing was taken. Look at the address, and try again.",
  lookFailed: "Sosia could not look for the pages.",
  lookFailedMore: "Nothing was taken. Try again.",
  nothingChanged: "Nothing was changed.",
  takeUnknown: "Sosia could not say what was taken.",
  takeUnknownMore: "Some pages may be on file. Look under Added lately before you try again.",
  mirrorBefore: "This twin is a copy of what GigRadar holds, so it cannot take pages. Make it your own first, in ",
  mirrorLink: "Settings, Your records",
  // On the line "Your website" while the part is closed.
  lineList: (n: number) => (n === 1 ? "One page found." : `${n.toLocaleString("en")} pages found. Tick the ones you want.`),
  lineName: "Your website:",
  lineDone: (taken: number, not: number) => `${taken.toLocaleString("en")} taken${not ? `, ${not.toLocaleString("en")} not` : ""}.`,
  saidFound: (n: number, host: string) => `${readPlural(n, "page")} found on ${host}.`,
  saidMissed: (n: number) => `${n.toLocaleString("en")} not taken.`,
};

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

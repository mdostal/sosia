// Shared plain words for job cards, opened pages, and card questions (rt-18, Briefs E & F).
// Pure: no DOM, no API calls. Every screen reads these words from here.
import type { DateCount, LineKind, QuestionKind } from "../api.ts";

export const CARD_WORDS = {
  oneSourceSoFar: "one source so far",
  noEmployer: "No employer named",
  noEmployerNote: "These lines came from papers that did not name an employer.",
  giverNote: "Certificate giver — every certificate from this giver stands together here.",
  whichOne: "Which one is right?",
  openThePaper: "Open the paper",
  somethingElse: "Something else",
  iDontKnow: "I don't know",
  later: "Later",
  undo: "Undo",
  tryAgain: "Try again",
  cancel: "Cancel",
  saveValue: "Save",
  undoUntilLeave: "Undo is here until you leave this page.",
  leftOutWithUnder: "Left out, with what stands under it.",
  lineIsNew: "This line is new, look again",
  couldNotSave: "Sosia could not save this just now. Nothing was changed.",
  undone: "Undone. Everything is back as it was.",
  alreadyAnswered: "This was already answered. Here are the cards still waiting.",
  nothingAsks: "Nothing asks for you.",
  enoughForNow: "That is enough for now",
  nextThree: "Next three",
  backToTimeline: "Back to timeline",
  openedFromTimeline: "Opened from your timeline",
  ticksRestored: "Your ticks from earlier are still here.",
  mirrorNotice: "This twin is a copy of GigRadar. You can read every card and open its sources, but you cannot answer here.",
  notedUnknown: "Noted: you don't know yet.",
  notedLater: "Saved for later.",
  disputedNote: "Your sources differ.",
  unplacedNote: "Which stay was this?",
  sourcesHeading: "Sources",
  showFewer: "Show fewer",
} as const;

export const QUESTION_LEAD: Record<QuestionKind, string> = {
  dates: "Your sources give different dates for this line.",
  one_or_two: "Your sources give different titles for the same time. Was this one job or two?",
  employer_spelling: "Your sources spell this employer in more than one way. Are they the same firm?",
  source_no: "One source says so, and another source says no.",
  version: "Your sources name more than one version of this certificate.",
  which_stay: "This fits more than one stay at this employer. Which stay was it?",
};

export const SECTION_LABEL: Record<LineKind, string> = {
  employer: "Employer",
  role: "Roles",
  project: "Projects",
  outcome: "Outcomes",
  client: "Clients",
  certification: "Certificates",
  tie: "Used here",
};

export function sourceCount(n: number): string {
  return n === 1 ? "1 source" : `${n} sources`;
}

export function sourceSays(n: number): string {
  return n === 1 ? "1 source says so" : `${n} sources say so`;
}

export function yesButtonLabel(ticked: number): string {
  if (ticked <= 0) return "Nothing ticked";
  return ticked === 1 ? "Yes to 1 line" : `Yes to ${ticked} lines`;
}

export function tickSummaryWords(ticked: number, total: number): string {
  const unticked = Math.max(0, total - ticked);
  if (total === 0) return "No lines are waiting to be ticked on this card.";
  if (unticked === 0) return `${ticked} of ${total} ticked.`;
  const rest = unticked === 1 ? "1 unticked line stays waiting, not a no." : `${unticked} unticked lines stay waiting, not a no.`;
  return `${ticked} of ${total} ticked. ${rest}`;
}

export function savedReceiptHeading(count: number, employer: string): string {
  return `Saved ${count} ${count === 1 ? "line" : "lines"} for ${employer}.`;
}

export function untickedWaitingWords(unticked: number): string {
  if (unticked <= 0) return "";
  return unticked === 1
    ? "1 unticked line still waits — leaving a line unticked is not a no."
    : `${unticked} unticked lines still wait — leaving a line unticked is not a no.`;
}

export function batchProgressWords(saved: number, total: number): string {
  return `Saving in parts, ends first: ${saved} of ${total} lines saved`;
}

export function batchStoppedWords(saved: number, remaining: number, total: number): string {
  return `${saved} of ${total} lines were saved. ${remaining} could not be saved just now.`;
}

export function goOnLabel(remaining: number): string {
  return `Go on with the remaining ${remaining}`;
}

export function oneSourceLinkWords(count: number): string {
  return count === 1 ? "1 line has one source so far" : `${count} lines have one source so far`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function formatDate(iso: string): string {
  if (iso.length === 4) return iso;
  const m = /^(\d{4})-(\d{2})/.exec(iso);
  if (!m) return iso;
  const month = MONTHS[Number(m[2]) - 1];
  return month ? `${month} ${m[1]}` : iso;
}

function formatDateList(list: DateCount[]): string {
  return list.map((d) => `${formatDate(d.at)} (${sourceCount(d.sources)})`).join(", ");
}

export function formatLineDates(from: DateCount[], to: DateCount[]): string | null {
  const f = from.length > 1 ? formatDateList(from) : from[0] ? formatDate(from[0].at) : null;
  const t = to.length > 1 ? formatDateList(to) : to[0] ? formatDate(to[0].at) : null;
  if (f && t) return f === t ? f : `${f} to ${t}`;
  if (f) return `from ${f}`;
  if (t) return `until ${t}`;
  return null;
}

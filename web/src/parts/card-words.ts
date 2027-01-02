// Shared plain words for job cards, opened pages, and card questions (rt-18, Briefs E & F).
// Pure: no DOM, no API calls. Every screen reads these words from here.
import type { CertificateChoice, DateCount, LineKind, Question, QuestionKind } from "../api.ts";

export const CARD_WORDS = {
  oneSourceSoFar: "one source so far",
  noEmployer: "No employer named",
  noEmployerNote: "These lines came from papers that did not name an employer.",
  giverNote: "Certificate giver — every certificate from this giver stands together here.",
  whichOne: "Which one is right?",
  openThePaper: "Open the paper",
  addIt: "Add it",
  answerOnCard: "Answer on the card",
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
  sourcesDisagree: "Your sources disagree",
  threeAtATime: "Up to three at a time. Answer here or on the job card.",
  tenMatterMost: "10 that matter most. The other differences stand at their jobs.",
  moreIfYouGoOn: "More are waiting if you want to go on.",
  couldNotReadQuestions: "Sosia could not read where your sources disagree just now. Nothing was changed.",
  datesLike: "Use a year or month, or a range like 2019–2021 or 2019–present.",
  otherDates: "Other dates (for example 2019, 2019-03, or 2019–2021)",
  onlyTheStart: "Only the start is asked here. Write when it began, like 2019 or 2019-03.",
  onlyTheEnd: "Only the end is asked here. Write when it ended, like 2019 or 2019-03.",
  yourAnswer: "Your answer",
  noneNamesTheYear: "On your record. None of these papers names the year.",
  datesBothEnds: "Your sources differ on both start and end. Enter a range like 2019–2021 or 2019–present.",
  backToTimeline: "Back to timeline",
  openedFromTimeline: "Opened from your timeline",
  ticksRestored: "Your ticks from earlier are still here.",
  mirrorNotice: "This twin is a copy of GigRadar. You can read every card and open its sources, but you cannot answer here.",
  notedUnknown: "Noted: you don't know yet.",
  notedLater: "Saved for later.",
  disputedNote: "Your sources differ.",
  unplacedNote: "Which stay was this?",
  whichCertificate: "Which certificate is this?",
  whichCertificateWhy: "More than one on file could be it.",
  oneCertificateWhy: "One on file could be it.",
  anotherCertificate: "Another one, not on file yet",
  leaveWaiting: "Leave it waiting",
  lookAtIt: "Look at it",
  sourcesHeading: "Sources",
  whereItIsWritten: "Where it is written",
  toTheLine: "To the line",
  back: "Back",
  close: "Close",
  readingWhereWritten: "Reading where it is written",
  couldNotOpenPage: "Sosia could not read this just now. Nothing was changed.",
  mirrorPageNotice: "This twin is a copy of what GigRadar holds, so you can open everything here and change nothing.",
  heldPieceTitle: "A held piece",
  showFewer: "Show fewer",
  withoutDates: "Without dates",
  fromYourTimeThere: "From your time there",
  yourRole: "Your role",
  aProject: "A project",
  aClient: "A client",
  whatItSays: "What it says",
  earned: "Earned",
  ranOut: "Ran out",
  runsOut: "Runs out",
  certificateNumber: "Number",
  givenBy: "Given by",
  talkingIsNotUsing: "Talking about it is not using it, so these give no years.",
  undoTakenIn: "Undo what was taken in",
} as const;

/** What an opened page keeps back: lines and ties, not papers. */
export const versionWords = (version: string): string => `Version ${version}`;
/** "Version 4 or 5: which one?" */
export const whichVersionWords = (versions: readonly string[]): string => `Version ${[versions.slice(0, -1).join(", "), versions.at(-1)].filter(Boolean).join(" or ")}: which one?`;
/** On Add, when it was opened for one certificate. */
export const addForWords = (name: string): string => `For the certificate “${name}”: choose its file here. Nothing about it changes until you say yes.`;

export const heldPiecesCount = (n: number): string => (n === 1 ? "1 held piece, not shown." : `${n} held pieces, not shown.`);

export function heldSourcesCount(n: number): string {
  return n === 1 ? "1 held source, not shown." : `${n} held sources, not shown.`;
}

/** A page lists the newest 50 talks at most, so at 50 there may be more. */
export const talksWords = (n: number): string => `Also came up in ${n >= 50 ? "50 or more talks" : n === 1 ? "1 talk" : `${n} talks`}`;

/** What a piece is, where a list holds several kinds. */
const OTHER_KIND: Record<string, string> = {
  domain: "Field",
  deployment: "Deployment",
  education: "School",
  coursework: "Course",
  milestone: "Milestone",
};
export const otherKindWords = (kind: string): string => OTHER_KIND[kind] ?? kind;

export function linesHereWords(n: number): string {
  return n === 1 ? "1 line here" : `${n} lines here`;
}

export function closeVersionsWords(n: number): string {
  return n === 1 ? "1 close version" : `${n} close versions`;
}

/** What tells one certificate on file from another: giver, number and dates, and its name where it is not the line's. Two that say the same get a place in the row. */
export function certificateChoiceWords(choices: readonly CertificateChoice[], lineName: string): string[] {
  const said = choices.map((one) => {
    const on = (at: string | null): DateCount[] => (at ? [{ at, sources: 1 }] : []);
    return [...(one.name === lineName ? [] : [one.name]), one.issuer ?? "no giver on file", ...(one.credentialId ? [`number ${one.credentialId}`] : []), formatLineDates(on(one.from), on(one.to)) ?? "no dates"].join(", ");
  });
  return said.map((words, at) => {
    const alike = said.filter((other) => other === words).length;
    return alike > 1 ? `${words} (${said.slice(0, at + 1).filter((other) => other === words).length} of ${alike} that look the same)` : words;
  });
}

export const QUESTION_LEAD: Record<QuestionKind, string> = {
  dates: "Your sources give different dates for this line.",
  one_or_two: "Your sources give different titles for the same time. Was this one job or two?",
  employer_spelling: "Your sources spell this employer in more than one way. Are they the same firm? If so, which name should it have?",
  source_no: "One source says so, and another source says no.",
  version: "Your sources name more than one version of this certificate.",
  which_stay: "This fits more than one stay at this employer. Which stay was it?",
};

/** Under the first three papers of one side. */
export const showAllSources = (n: number): string => `Show all ${n} sources`;
/** On the button of one side. Of two names of a firm, picking one says that they are one firm. */
export const pickWords = (kind: QuestionKind, choice: string, label: string): string =>
  choice === "other" ? label : kind === "employer_spelling" ? `They are the same: “${label}”` : `Choose ${label}`;
/** In the receipt, where nothing else says what the pick meant. */
export const pickedWords = (kind: QuestionKind, choice: string, label: string): string => (kind === "employer_spelling" && choice !== "other" ? `they are the same, “${label}”` : label);
/** An answer that came too late, said once, also when the question is gone by then. */
export const tooLateWords = (name: string): string => `Your answer about ${name} was not saved: something about it changed meanwhile.`;
/** What a failed save leaves as it was picked. */
export const youChoseWords = (label: string): string => `You chose “${label}”.`;
/** Before the name a question is about: "Start at Larkspur Maps", "End of Map developer at Larkspur Maps". */
export function questionAboutWords(ends: Question["ends"], itself: boolean): string {
  if (!ends) return "";
  return `${{ start: "Start", end: "End", both: "Start and end" }[ends]} ${itself ? "at" : "of"}`;
}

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

export function partialSavedWords(saved: number): string {
  return `Saved ${saved} ${saved === 1 ? "line" : "lines"}. Look again at what changed above.`;
}

export function undoFailedWords(undone: number, total: number, remaining: number): string {
  if (undone <= 0) return "Sosia could not undo that just now. Nothing was changed.";
  return `Sosia undid ${undone} of ${total} ${total === 1 ? "line" : "lines"} before something went wrong. Try again for the remaining ${remaining}.`;
}

export type ParsedCustomDate =
  | { kind: "single"; at: string }
  | { kind: "range"; from: string; to: string | null }
  | { kind: "from"; from: string }
  | { kind: "to"; to: string };

const DATE_TOKEN = "(?:\\d{4}(?:-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\\d|3[01]))?)?)";
const SINGLE_DATE_RE = new RegExp(`^${DATE_TOKEN}$`);
const RANGE_DATE_RE = new RegExp(`^(${DATE_TOKEN})\\s*(?:–|—|\\bto\\b|-)\\s*(${DATE_TOKEN}|present|now|ongoing)$`, "i");
const FROM_DATE_RE = new RegExp(`^from\\s+(${DATE_TOKEN})$`, "i");
const TO_DATE_RE = new RegExp(`^(?:until|to)\\s+(${DATE_TOKEN})$`, "i");

function dateStartDay(iso: string): string {
  if (iso.length === 4) return `${iso}-01-01`;
  if (iso.length === 7) return `${iso}-01`;
  return iso;
}

function dateEndDay(iso: string): string {
  if (iso.length === 4) return `${iso}-12-31`;
  if (iso.length === 7) return `${iso}-31`;
  return iso;
}

function isValidCalendarDate(iso: string): boolean {
  const year = Number(iso.slice(0, 4));
  if (year < 1000 || year > 9999) return false;
  if (iso.length <= 7) return true;
  const month = Number(iso.slice(5, 7));
  const day = Number(iso.slice(8, 10));
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

/** Parses a custom date or date range typed in "Something else" (e.g. 2019, 2019-03, 2019–2021, 2019–present). */
export function parseCustomDateInput(raw: string): ParsedCustomDate | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (SINGLE_DATE_RE.test(trimmed)) {
    return isValidCalendarDate(trimmed) ? { kind: "single", at: trimmed } : null;
  }
  const range = RANGE_DATE_RE.exec(trimmed);
  if (range) {
    const from = range[1]!;
    const endRaw = range[2]!;
    if (!isValidCalendarDate(from)) return null;
    if (/^(?:present|now|ongoing)$/i.test(endRaw)) {
      return { kind: "range", from, to: null };
    }
    if (!isValidCalendarDate(endRaw)) return null;
    if (dateStartDay(from) > dateEndDay(endRaw)) return null;
    return { kind: "range", from, to: endRaw };
  }
  const fromOnly = FROM_DATE_RE.exec(trimmed);
  if (fromOnly && isValidCalendarDate(fromOnly[1]!)) {
    return { kind: "from", from: fromOnly[1]! };
  }
  const toOnly = TO_DATE_RE.exec(trimmed);
  if (toOnly && isValidCalendarDate(toOnly[1]!)) {
    return { kind: "to", to: toOnly[1]! };
  }
  return null;
}

/** What typed dates answer: only the ends the sources differ on, and the words of the receipt say what was taken. */
export function ownDates(ends: Question["ends"], typed: ParsedCustomDate): { dates: { from?: string; to?: string | null }; label: string } | { missing: string } {
  const from = typed.kind === "to" ? undefined : typed.kind === "single" ? typed.at : typed.from;
  const to = typed.kind === "from" ? undefined : typed.kind === "single" ? typed.at : typed.to;
  if (ends === "both") {
    if (typed.kind !== "range") return { missing: CARD_WORDS.datesBothEnds };
    return { dates: { from: typed.from, to: typed.to }, label: `${typed.from}–${typed.to ?? "present"}` };
  }
  if (ends === "end") return to === undefined ? { missing: CARD_WORDS.onlyTheEnd } : { dates: { to }, label: to === null ? "it has not ended" : `${to} as the end` };
  return from === undefined ? { missing: CARD_WORDS.onlyTheStart } : { dates: { from }, label: `${from} as the start` };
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

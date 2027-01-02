// Every sentence Record has for what is not there (rt-82), and the one function that says one. The value comes from
// the twin (src/presence.ts): "none" may say it is not on file, "not_shown" says it is not shown, "waiting" that it
// waits for the owner's yes, "there" says nothing.
// No other file of Record, its head or its lines writes such a sentence (missing.test.ts looks).
import { READ_CERT_NO_PAPER } from "./states.ts";

export type Seen = "there" | "waiting" | "not_shown" | "none";

/** For each: the words where nothing is on file, where something is but is held, and where it waits for a yes. */
const SENTENCES = {
  // The same sentence as in Read my papers.
  paper: [READ_CERT_NO_PAPER, "The certificate itself is held, not shown.", "The certificate itself waits for your yes."],
  // In a row: the sentence above the list says it in full.
  paperShort: ["no paper", "paper held, not shown", "paper waits for your yes"],
  version: ["version not on file", "version is not shown", "version waits for your yes"],
  ownWordCell: ["Your own word", "Not shown", "Waits for your yes"],
  cell: ["Not on file", "Not shown", "Waits for your yes"],
  technologies: ["Technologies not on file", "Technologies not shown", "Technologies wait for your yes"],
  employer: ["employer not on file", "employer is not shown", "employer waits for your yes"],
  used: ["not tied to any work", "where you used it is not shown", "where you used it waits for your yes"],
  years: ["years not on file", "years are not shown", "years wait for your yes"],
  someYears: ["some years not on file", "some years are not shown", "some years wait for your yes"],
  start: ["start not on file", "start is not shown", "start waits for your yes"],
  end: ["end not on file", "end is not shown", "end waits for your yes"],
  date: ["date not on file", "date is not shown", "date waits for your yes"],
  earned: ["earned date not on file", "earned date is not shown", "earned date waits for your yes"],
  expiry: ["expiry not on file", "expiry is not shown", "expiry waits for your yes"],
  source: ["no source on file", "a source is not shown", "a source waits for your yes"],
  number: ["Number not on file", "Number is not shown", "Number waits for your yes"],
  giver: ["giver not on file", "giver is not shown", "giver waits for your yes"],
  ownWord: ["only your own word", "a source is not shown", "a source waits for your yes"],
  built: ["What was built is not on file.", "What was built is not shown.", "What was built waits for your yes."],
  about: ["What it is about is not on file.", "What it is about is not shown.", "What it is about waits for your yes."],
  jobEmpty: ["No source names a project here, or what you worked with. That does not mean there was none.", "What was done there is not shown.", "What was done there waits for your yes."],
  nothingElse: ["Nothing else on file. That does not mean there was none.", "What is tied to it is not shown.", "What is tied to it waits for your yes."],
} as const;

/** Once above a list of certificates, where a row says "no paper". */
export const NO_PAPER_MEANS = "“No paper” means: the certificate itself is not on file.";

const SAID = { none: 0, not_shown: 1, waiting: 2 } as const;

/** Null where nothing is to be said: it is there, or the twin did not say. */
export function missing(seen: Seen | undefined, what: keyof typeof SENTENCES): string | null {
  if (seen === undefined || seen === "there") return null;
  return SENTENCES[what][SAID[seen]];
}

/** Of several things said with one sentence: there if any is, else waiting, else not shown if any is held. */
export function either(...seen: Array<Seen | undefined>): Seen | undefined {
  return (["there", "waiting", "not_shown", "none"] as const).find((value) => seen.includes(value));
}

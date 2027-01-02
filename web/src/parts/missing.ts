// Every sentence Record has for what is not there (rt-82), and the one function that says one. The value comes from
// the twin (src/presence.ts): "none" may say it is not on file, "not_shown" says it is not shown, "there" says nothing.
// No other file of Record, its head or its lines writes such a sentence (missing.test.ts looks).
export type Seen = "there" | "not_shown" | "none";

/** For each: the words where nothing is on file, and where something is but is held. */
const SENTENCES = {
  cell: ["Not on file", "Not shown"],
  technologies: ["Technologies not on file", "Technologies not shown"],
  employer: ["employer not on file", "employer is not shown"],
  used: ["not tied to any work", "where you used it is not shown"],
  years: ["years not on file", "years are not shown"],
  start: ["start not on file", "start is not shown"],
  end: ["end not on file", "end is not shown"],
  date: ["date not on file", "date is not shown"],
  earned: ["earned date not on file", "earned date is not shown"],
  expiry: ["expiry not on file", "expiry is not shown"],
  source: ["no source on file", "a source is not shown"],
  ownWord: ["only your own word", "a source is not shown"],
  jobEmpty: ["No source names a project here, or what you worked with. That does not mean there was none.", "What was done there is not shown."],
  nothingElse: ["Nothing else on file. That does not mean there was none.", "What is tied to it is not shown."],
} as const;

/** Null where nothing is to be said: it is there, or the twin did not say. */
export function missing(seen: Seen | undefined, what: keyof typeof SENTENCES): string | null {
  if (seen !== "none" && seen !== "not_shown") return null;
  return SENTENCES[what][seen === "none" ? 0 : 1];
}

/** Of several things said with one sentence: there if any is, else not shown if any is held. */
export function either(...seen: Array<Seen | undefined>): Seen | undefined {
  return (["there", "not_shown", "none"] as const).find((value) => seen.includes(value));
}

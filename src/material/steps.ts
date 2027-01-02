// Reading text that a stranger wrote, without standing still (story rt-69).
// A reader is a generator that stops for a moment after every small piece. `runSteps` runs it
// in one go; a `Pace` runs it with breaks, so that timers, a cancel and other requests get
// their turn, and ends it when its time is up.
import type { Parser } from "htmlparser2";

export type Steps<T> = Generator<void, T, void>;

/** Characters of HTML handed to the parser between two stops. */
const HTML_PIECE = 8 * 1024;
/** How long a reader may keep the program before it gives way. */
const TURN_MS = 10;
/** The longest name a host can have. */
const MAX_HOST_CHARS = 253;

export function runSteps<T>(steps: Steps<T>): T {
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

export class Pace {
  private turn = performance.now();
  private readonly stopped: () => Error | null;

  /** `stopped` gives the error to end with, or null to go on. It is asked at every stop. */
  constructor(stopped: () => Error | null = () => null) {
    this.stopped = stopped;
  }

  /** Gives way when this turn is over. */
  async give(): Promise<void> {
    if (performance.now() - this.turn < TURN_MS) return;
    await new Promise<void>((resolve) => setImmediate(resolve));
    this.turn = performance.now();
  }

  /**
   * Runs a reader to its end. When it must stop, the reader is told by an error where it stands, and
   * may still answer with what it has. It always gets its first step, or it could not catch that error.
   */
  async run<T>(steps: Steps<T>): Promise<T> {
    this.turn = performance.now();
    let step = steps.next();
    while (!step.done) {
      await this.give();
      const stop = this.stopped();
      step = stop ? steps.throw(stop) : steps.next();
    }
    return step.value;
  }
}

/**
 * Hands `text` to an HTML parser piece by piece, until it ends or `enough` says so. A piece ends
 * after a tag, or else before a character that is no space, so no run of spaces is split and the
 * words come out as if the text was given whole. A tag that is still open where the text ends is dropped.
 */
export function* feedHtml(parser: Parser, text: string, enough: () => boolean = () => false): Steps<void> {
  for (let at = 0; at < text.length && !enough(); ) {
    let end = Math.min(text.length, at + HTML_PIECE);
    const tag = end < text.length ? text.slice(at, end).lastIndexOf(">") : -1;
    if (tag >= 0) end = at + tag + 1;
    else while (end < text.length && /\s/.test(text[end - 1]!)) end += 1;
    parser.write(text.slice(at, end));
    at = end;
    yield;
  }
  if (enough()) return;
  // All whole text is out by now. What the parser still gives at its end is what was left open: a
  // half entity, which is text, or a tag that never closes, which is not. It finds the start of some
  // of those at -1, and would hand out its last piece from there, with markup, scripts and hidden words.
  const give = parser.ontext.bind(parser);
  parser.ontext = (start, end) => {
    const unfinishedTag = start < 0 || text[start - 1] === "<" || text.slice(start, end) === "</";
    if (!unfinishedTag) give(start, end);
  };
  parser.end();
}

/** A host name as it is compared: lower case, without brackets and dots at the end. Empty when it is too long to be one. */
export function plainHost(raw: string): string {
  if (raw.length > MAX_HOST_CHARS + 3) return "";
  let host = raw.trim().toLowerCase();
  if (host.startsWith("[")) host = host.slice(1);
  if (host.endsWith("]")) host = host.slice(0, -1);
  let end = host.length;
  while (end > 0 && host[end - 1] === ".") end -= 1;
  return end > MAX_HOST_CHARS ? "" : host.slice(0, end);
}

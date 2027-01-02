// The certificate the owner is typing in (rt-103): what is typed, a save on its way and what came of it. It stands beside
// the screens and not in them, so that nothing typed is lost when Record is drawn anew or left and opened again in this
// visit. It is kept in the window only and written nowhere.
import { ApiError } from "../api.ts";
import { addCertificate, type TypedCertificateInput, undoCertificate } from "../api/certificate.ts";
import { CERT_FORM_WORDS as WORDS, WHERE_WORDS } from "./card-words.ts";

export const FIELDS = ["name", "issuer", "version", "fromY", "fromM", "fromD", "toY", "toM", "toD", "number"] as const;
export type Field = (typeof FIELDS)[number];
export type Draft = Record<Field, string>;
const EMPTY: Draft = { name: "", issuer: "", version: "", fromY: "", fromM: "", fromD: "", toY: "", toM: "", toD: "", number: "" };

/** What a saved one was typed as, without its number: the receipt never says that. */
export interface Saved {
  link: string;
  suggestion: number;
  /** Taken back with Undo: the receipt says that it is gone. */
  undone: boolean;
  name: string;
  issuer: string | null;
  version: string | null;
  from: string | null;
  to: string | null;
}
export interface CertificateForm {
  open: boolean;
  draft: Draft;
  saving: boolean;
  /** The field that cannot be read, and what it takes. */
  wrong: { field: Field; words: string; summary: string } | null;
  /** Why a save did not come through. */
  failed: string | null;
  exists: { link: string; name: string } | null;
  saved: Saved | null;
  undoing: boolean;
  /** Why Undo did not go through. */
  refused: { head: string; words: string } | null;
  /** One more for each certificate written or taken back: the list reads again. */
  written: number;
}
const NONE: CertificateForm = { open: false, draft: EMPTY, saving: false, wrong: null, failed: null, exists: null, saved: null, undoing: false, refused: null, written: 0 };

type Read = { iso: string | null } | { field: Field; words: string };
const PARTS = { from: ["fromY", "fromM", "fromD"], to: ["toY", "toM", "toD"] } as const;
const partOf = (field: Field): string => (field.endsWith("Y") ? WORDS.year : field.endsWith("M") ? WORDS.month : WORDS.day);

/** A year, a month or a day, as far as it is typed. Nothing is filled in. */
function readDate(draft: Draft, side: keyof typeof PARTS): Read {
  const [y, m, d] = PARTS[side];
  const year = draft[y].trim(), month = draft[m].trim(), day = draft[d].trim();
  if (!year && !month && !day) return { iso: null };
  if (!year) return { field: y, words: WORDS.needYear };
  if (!/^[1-9]\d{3}$/.test(year)) return { field: y, words: WORDS.badYear };
  if (!month) return day ? { field: m, words: WORDS.needMonth } : { iso: year };
  if (!/^\d{1,2}$/.test(month) || Number(month) < 1 || Number(month) > 12) return { field: m, words: WORDS.badMonth };
  const inMonth = `${year}-${month.padStart(2, "0")}`;
  if (!day) return { iso: inMonth };
  if (!/^\d{1,2}$/.test(day) || Number(day) < 1 || Number(day) > new Date(Date.UTC(Number(year), Number(month), 0)).getUTCDate()) return { field: d, words: WORDS.badDay };
  return { iso: `${inMonth}-${day.padStart(2, "0")}` };
}

type Checked = { input: TypedCertificateInput } | { wrong: NonNullable<CertificateForm["wrong"]> };
function check(draft: Draft): Checked {
  const name = draft.name.trim();
  if (!name) return { wrong: { field: "name", words: WORDS.needName, summary: WORDS.needName } };
  const from = readDate(draft, "from"), to = readDate(draft, "to");
  for (const [read, legend] of [[from, WORDS.fromShort], [to, WORDS.untilShort]] as const)
    if ("field" in read) return { wrong: { field: read.field, words: read.words, summary: WORDS.under(partOf(read.field), legend, read.words) } };
  const a = (from as { iso: string | null }).iso, b = (to as { iso: string | null }).iso;
  if (a && b && a.slice(0, Math.min(a.length, b.length)) > b.slice(0, Math.min(a.length, b.length))) return { wrong: { field: "toY", words: WORDS.backwards, summary: WORDS.backwards } };
  const issuer = draft.issuer.trim(), version = draft.version.trim(), credentialId = draft.number.trim();
  return { input: { name, ...(issuer && { issuer }), ...(version && { version }), ...(a && { from: a }), ...(b && { to: b }), ...(credentialId && { credentialId }) } };
}

export class CertificateKeep {
  private now: CertificateForm = NONE;
  private readonly hears = new Set<() => void>();
  /** Where the focus goes with the next drawing, by `data-cf` (`title` is the heading of the box). */
  private next: string | null = null;

  get = (): CertificateForm => this.now;
  hear = (tell: () => void): (() => void) => {
    this.hears.add(tell);
    return () => void this.hears.delete(tell);
  };
  private set(now: Partial<CertificateForm>): void {
    this.now = { ...this.now, ...now };
    for (const tell of this.hears) tell();
  }

  /** "Type one in". What was typed before is still there. */
  open(): void {
    this.next = "title";
    this.set({ open: true, saved: null, refused: null });
  }
  /** Closes one layer: the open form, or the receipt. What is typed stays. */
  close(): void {
    this.next = "opener";
    this.set({ open: false, saved: null, refused: null });
  }
  cancel(): void {
    this.set({ draft: EMPTY, wrong: null, failed: null, exists: null });
    this.close();
  }
  /** The answer "on file already" was about what stood there: once that changes it is put away. */
  type(field: Field, value: string): void {
    this.set({ draft: { ...this.now.draft, [field]: value }, exists: null });
  }
  /** "Change date or number": the answer is put away and the year has the focus. */
  change(): void {
    this.next = "fromY";
    this.set({ exists: null });
  }
  /** What was saved may be forgotten since: the receipt does not say it any more. */
  drop(): void {
    if (this.now.saved || this.now.exists) this.set({ saved: null, exists: null });
  }

  /** `another`: "This is another one", said of the answer that one is on file already. */
  async save(onSessionEnded: () => void, another = false): Promise<void> {
    if (this.now.saving) return;
    const checked = check(this.now.draft);
    if ("wrong" in checked) {
      this.next = checked.wrong.field;
      return this.set({ wrong: checked.wrong, failed: null, exists: null });
    }
    const { input } = checked;
    const name = input.version && !input.name.toLowerCase().endsWith(input.version.toLowerCase()) ? `${input.name} ${input.version}` : input.name;
    this.set({ saving: true, wrong: null, failed: null, exists: null });
    try {
      const { link, suggestion } = await addCertificate(another ? { ...input, another: true } : input);
      // Only a form that is on the screen gets the focus: one the owner comes back to must not pull it away.
      if (this.hears.size) this.next = "title";
      const saved: Saved = { link, suggestion, undone: false, name, issuer: input.issuer ?? null, version: input.version ?? null, from: input.from ?? null, to: input.to ?? null };
      this.set({ saving: false, draft: EMPTY, open: false, saved, refused: null, written: this.now.written + 1 });
    } catch (problem) {
      if (problem instanceof ApiError && problem.code === "session_ended") {
        this.set({ saving: false });
        return onSessionEnded();
      }
      const link = problem instanceof ApiError && problem.code === "exists" ? (problem.body as { link?: unknown } | undefined)?.link : undefined;
      if (this.hears.size) this.next = typeof link === "string" ? "open-it" : "save";
      // Only words of the window's own: a message from elsewhere could carry the number.
      this.set(typeof link === "string" ? { saving: false, exists: { link, name } } : { saving: false, failed: problem instanceof ApiError ? WORDS.failed : WORDS.noAnswer });
    }
  }

  /** Takes the certificate of the receipt back, all of it or nothing. `name`: as the receipt says it, while its row is still there. */
  async undo(onSessionEnded: () => void, name: string): Promise<void> {
    const { saved, undoing } = this.now;
    if (!saved || saved.undone || undoing) return;
    this.set({ undoing: true, refused: null });
    // A form opened meanwhile has put the receipt away.
    const still = () => this.now.saved === saved;
    try {
      await undoCertificate(saved);
      if (still() && this.hears.size) this.next = "title";
      this.set({ written: this.now.written + 1, ...(still() && { saved: { ...saved, name, undone: true } }) });
    } catch (problem) {
      if (problem instanceof ApiError && problem.code === "session_ended") return onSessionEnded();
      if (!still()) return;
      const code = problem instanceof ApiError ? problem.code : null;
      this.set({ refused: code === "decided" ? { head: WORDS.undoRefused, words: WORDS.undoRests } : { head: WORDS.notUndone, words: code === "not_found" ? WORDS.undoGone : code ? WHERE_WORDS.undoAgain : WHERE_WORDS.undoNoAnswer } });
    } finally {
      this.set({ undoing: false });
    }
  }

  /** After each drawing: the focus goes where the last press asked for. */
  settle(root: HTMLElement): void {
    if (!this.next) return;
    const target = root.querySelector<HTMLElement>(`[data-cf="${this.next}"]`) ?? (this.next === "title" ? root.querySelector<HTMLElement>('[data-pf="title"]') : null);
    if (!target) return;
    this.next = null;
    target.focus({ preventScroll: true });
    target.scrollIntoView?.({ block: "nearest" });
  }

  /** For the tests: as a window just loaded. */
  reset(): void {
    this.next = null;
    this.set(NONE);
  }
}

/** One for the window, as long as it is loaded. */
export const certificateKeep = new CertificateKeep();

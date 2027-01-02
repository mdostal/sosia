// What the two forms of an opened page hold (rt-85): the open form with what was read, chosen and typed in it, the answer of
// a save that is on its way, and the receipt with its Undo. It stands beside the pages and not in them, for a page is drawn
// anew in another place whenever the list around it changes, and no choice and no Undo may be lost by that.
import { ApiError } from "../api.ts";
import { getOthers, join, lookAtBoth, undoJoin, type JoinLook, type JoinSide, type OtherPiece } from "../api/join.ts";
import { getPlaces, sayWhere, undoSayWhere, type Place, type SaidWhere } from "../api/say-where.ts";
import { WHERE_WORDS } from "./card-words.ts";

export interface Ends {
  keep: { link: string; name: string };
  drop: { link: string; name: string };
}
export type Receipt =
  | { kind: "said"; said: SaidWhere }
  | { kind: "unsaid"; said: SaidWhere }
  | ({ kind: "joined"; join: number; staysAt?: string } & Ends)
  | ({ kind: "apart" } & Ends);
export type Got<T> = { state: "asking" } | { state: "failed" } | { state: "ready"; value: T };
export interface WhereForm {
  form: "where";
  got: Got<Place[]>;
  typed: string;
  picked: Place | null;
  saving: boolean;
  error: string | null;
}
export interface JoinForm {
  form: "join";
  others: Got<OtherPiece[]>;
  typed: string;
  /** The other name, once it was picked, and both lists side by side. */
  other: OtherPiece | null;
  look: Got<JoinLook>;
  stays: number | null;
  saving: boolean;
  error: string | null;
}
export interface Forms {
  open: WhereForm | JoinForm | null;
  receipt: Receipt | null;
  undoing: boolean;
  /** `head`: null where it is not known what became of it. */
  error: { head: string | null; words: string } | null;
}
/** What the screen around the page does then. Of the page that was drawn last: a reply may come when it stands elsewhere, or nowhere. */
export interface FormsTell {
  onChanged?: (() => void) | undefined;
  onReplaced?: ((from: string, to: string) => void) | undefined;
  onSessionEnded?: (() => void) | undefined;
}

const NONE: Forms = { open: null, receipt: null, undoing: false, error: null };
const ASKING = { state: "asking" } as const;

/** Why it was not written, in the twin's words, and that nothing changed: only said where the twin did answer. */
function whyNot(problem: unknown, undo = false): string {
  if (!(problem instanceof ApiError)) return undo ? WHERE_WORDS.undoNoAnswer : WHERE_WORDS.noAnswer;
  const said = problem.message.replace(/\s*Nothing (?:was|is) changed\.?$/, "");
  return `${said} ${undo && problem.code !== "decided" ? WHERE_WORDS.undoAgain : WHERE_WORDS.unchanged}`;
}

/**
 * The forms of every page a screen has open, by the link of the page. The screen keeps one of these and empties it when the
 * pages close or a paper is held: what a form or a receipt names may be only that paper's.
 */
export class FormsKeep {
  private readonly all = new Map<string, Forms>();
  private readonly hears = new Map<string, Set<() => void>>();
  private readonly tells = new Map<string, FormsTell>();
  /** Where the focus is in a form, by the name of the control (`data-pf`): given back when the form is drawn in another place. */
  private at: { link: string; on: string } | null = null;
  /** Where it goes next. */
  private next: { link: string; on: string } | null = null;
  /** What was asked before the forms were emptied has no place to come back to. */
  private emptied = 0;

  of = (link: string): Forms => this.all.get(link) ?? NONE;

  hear(link: string, tell: () => void): () => void {
    const mine = this.hears.get(link) ?? new Set();
    this.hears.set(link, mine.add(tell));
    return () => {
      mine.delete(tell);
      // Drawn in another place it is heard again at once. Else the page is gone, and its focus with it.
      setTimeout(() => void (this.drawn(link) || this.left(link)));
    };
  }

  tell(link: string, tells: FormsTell): void {
    this.tells.set(link, tells);
  }

  clear(): void {
    this.emptied += 1;
    const links = [...this.all.keys()];
    this.all.clear();
    this.next = null;
    for (const link of links) this.say(link);
  }

  /**
   * The records changed hands. What is typed and chosen stays; what the open form lists is read again behind it, and a choice
   * stays only where the same number still has the same name. A receipt goes: its Undo names something of the other twin.
   */
  moved(): void {
    for (const [link, { open }] of [...this.all]) {
      this.set(link, { receipt: null, error: null, undoing: false });
      if (!open || open.saving) continue;
      const id = factId(link), quiet = <T>(ask: () => Promise<T>, came: (value: T) => void) => this.ask(link, ask, (got) => void (got.state === "ready" && came(got.value)));
      if (open.form === "where") {
        // One that never came says so, and can be asked for again.
        if (open.got.state !== "ready") this.read(link);
        else quiet(() => getPlaces(id), ({ places }) => {
          const now = this.of(link).open, picked = now?.form === "where" ? now.picked : null;
          this.change<WhereForm>(link, "where", { got: { state: "ready", value: places }, picked: places.find((one) => one.id === picked?.id && one.name === picked.name) ?? null });
        });
      } else if (open.other) {
        const { other } = open;
        if (open.look.state !== "ready") this.read(link);
        else quiet(() => lookAtBoth(id, other.id), (look) => {
          const now = this.ofJoin(link);
          if (now?.other !== other || now.look.state !== "ready") return;
          const names = (one: JoinLook) => [one.keep, one.drop].map((side) => `${side.link} ${side.name}`).sort().join();
          const same = names(look) === names(now.look.value);
          // Another thing under that number: back to the list of names, with what was typed there.
          if (same) this.change<JoinForm>(link, "join", { look: { state: "ready", value: look } });
          else this.compare(link, null);
        });
      } else if (open.others.state !== "ready") this.read(link);
      else quiet(() => getOthers(id), ({ others }) => this.change<JoinForm>(link, "join", { others: { state: "ready", value: others } }));
    }
  }

  /** Stands a receipt on a page. */
  leave(link: string, receipt: Receipt): void {
    this.set(link, { receipt, error: null, undoing: false });
  }

  private say(link: string): void {
    for (const tell of this.hears.get(link) ?? []) tell();
  }
  private set(link: string, now: Partial<Forms>): void {
    this.all.set(link, { ...this.of(link), ...now });
    this.say(link);
  }
  private change<F extends WhereForm | JoinForm>(link: string, form: F["form"], now: Partial<F>): void {
    const { open } = this.of(link);
    if (open?.form === form) this.set(link, { open: { ...open, ...now } as F });
  }
  private drawn = (link: string): boolean => Boolean(this.hears.get(link)?.size);
  /** Only a page on the screen gets the focus: one the owner comes back to later must not pull it away. */
  private focusOn(link: string, on: string, from = link): void {
    if (this.drawn(from)) this.next = { link, on };
  }

  press(link: string, form: "where" | "join"): void {
    if (this.of(link).open?.form === form) return this.close(link);
    const open: WhereForm | JoinForm =
      form === "where"
        ? { form, got: ASKING, typed: "", picked: null, saving: false, error: null }
        : { form, others: ASKING, typed: "", other: null, look: ASKING, stays: null, saving: false, error: null };
    this.focusOn(link, "title");
    this.set(link, { open, receipt: null, error: null });
    this.read(link);
  }
  close(link: string): void {
    const { open } = this.of(link);
    if (!open) return;
    this.focusOn(link, `open-${open.form}`);
    this.set(link, { open: null });
  }

  /** What the open form lists, asked for; also once more after it failed. */
  read(link: string): void {
    const { open } = this.of(link), id = factId(link);
    if (open?.form === "where") this.ask(link, () => getPlaces(id).then(({ places }) => places), (got) => this.change<WhereForm>(link, "where", { got }));
    else if (open?.form === "join" && open.other) {
      const other = open.other;
      this.ask(link, () => lookAtBoth(id, other.id), (look) => this.ofJoin(link)?.other === other && this.change<JoinForm>(link, "join", { look }));
    } else if (open?.form === "join") this.ask(link, () => getOthers(id).then(({ others }) => others), (others) => this.change<JoinForm>(link, "join", { others }));
  }
  /** The newest question of each page; an older answer is not taken. */
  private readonly asked = new Map<string, number>();
  private ask<T>(link: string, ask: () => Promise<T>, got: (got: Got<T>) => void): void {
    const mine = (this.asked.get(link) ?? 0) + 1, emptied = this.emptied;
    this.asked.set(link, mine);
    const still = () => this.asked.get(link) === mine && this.emptied === emptied;
    got(ASKING);
    ask().then(
      (value) => void (still() && got({ state: "ready", value })),
      (problem: unknown) => {
        if (!still()) return;
        if (ended(problem)) this.tells.get(link)?.onSessionEnded?.();
        else got({ state: "failed" });
      },
    );
  }

  type(link: string, typed: string): void {
    const { open } = this.of(link);
    if (open) this.set(link, { open: { ...open, typed } });
  }
  pick(link: string, picked: Place): void {
    this.change<WhereForm>(link, "where", { picked });
  }
  private ofJoin(link: string): JoinForm | null {
    const { open } = this.of(link);
    return open?.form === "join" ? open : null;
  }
  /** Looks at the two side by side; null: back to the list of names, with what was typed there. */
  compare(link: string, other: OtherPiece | null): void {
    const was = this.ofJoin(link)?.other;
    this.focusOn(link, "title");
    this.change<JoinForm>(link, "join", { other, look: ASKING, stays: null, error: null });
    if (other || was) this.read(link);
  }
  stay(link: string, stays: number): void {
    this.change<JoinForm>(link, "join", { stays });
  }

  /** Writes what the open form says. The receipt comes wherever the page stands by then, also when the form was closed meanwhile. */
  async save(link: string): Promise<void> {
    const { open } = this.of(link);
    if (!open || open.saving) return;
    const todo = open.form === "where" ? this.whereToSave(link, open) : this.joinToSave(link, open);
    if (!todo) return;
    const emptied = this.emptied, form = open.form;
    this.change(link, form, { saving: true, error: null });
    try {
      const { to, receipt } = await todo();
      const tells = this.tells.get(link) ?? {}, moves = to !== link && Boolean(tells.onReplaced), on = moves ? to : link;
      if (this.emptied === emptied) {
        const other = this.of(link).open;
        // Another form the owner opened meanwhile stays; the receipt stands there when that one closes.
        if (!other || other.saving || moves) {
          this.focusOn(on, "title", link);
          this.set(link, { open: null });
        }
        if (moves) this.all.delete(link);
        this.leave(on, receipt);
      }
      if (moves) tells.onReplaced!(link, to);
      else tells.onChanged?.();
    } catch (problem) {
      if (ended(problem)) return void this.tells.get(link)?.onSessionEnded?.();
      if (this.emptied === emptied && this.of(link).open?.saving) this.change(link, form, { saving: false, error: whyNot(problem) });
    }
  }
  private whereToSave(link: string, { picked }: WhereForm) {
    return picked && (async () => ({ to: link, receipt: { kind: "said", said: await sayWhere(factId(link), picked.id) } as Receipt }));
  }
  private joinToSave(link: string, { look, stays }: JoinForm) {
    if (look.state !== "ready" || look.value.refused || stays === null) return null;
    const sides: JoinSide[] = [look.value.keep, look.value.drop];
    const keep = sides.find((side) => factId(side.link) === stays), drop = sides.find((side) => factId(side.link) !== stays);
    if (!keep || !drop) return null;
    // Two projects of two employers: a piece has one employer, so the kept one keeps its own.
    const staysAt = keep.employer && drop.employer && keep.employer !== drop.employer ? keep.employer : undefined;
    return async () => {
      const done = await join(factId(keep.link), factId(drop.link));
      return { to: keep.link, receipt: { kind: "joined", join: done.join, keep: { link: keep.link, name: keep.name }, drop: { link: drop.link, name: drop.name }, ...(staysAt && { staysAt }) } as Receipt };
    };
  }

  async undo(link: string): Promise<void> {
    const { receipt, undoing } = this.of(link);
    if (undoing || (receipt?.kind !== "said" && receipt?.kind !== "joined")) return;
    const emptied = this.emptied;
    this.set(link, { undoing: true, error: null });
    // A form opened meanwhile has put the receipt away.
    const still = () => this.emptied === emptied && this.of(link).receipt === receipt;
    try {
      if (receipt.kind === "said") await undoSayWhere(receipt.said.suggestions);
      else await undoJoin(receipt.join);
      if (still()) {
        this.focusOn(link, "title");
        this.leave(link, receipt.kind === "said" ? { kind: "unsaid", said: receipt.said } : { kind: "apart", keep: receipt.keep, drop: receipt.drop });
      }
      this.tells.get(link)?.onChanged?.();
    } catch (problem) {
      if (ended(problem)) return void this.tells.get(link)?.onSessionEnded?.();
      if (still()) this.set(link, { error: { head: !(problem instanceof ApiError) ? null : problem.code === "decided" ? WHERE_WORDS.undoRefused : WHERE_WORDS.undoFailed, words: whyNot(problem, true) } });
    } finally {
      if (this.emptied === emptied && this.of(link).undoing) this.set(link, { undoing: false });
    }
  }

  focused(link: string, on: string): void {
    this.at = { link, on };
  }
  /** The owner went elsewhere, or pressed beside it: it is not given back. */
  left(link: string): void {
    if (this.at?.link === link) this.at = null;
  }
  /**
   * After each drawing: the focus goes where the last press asked for, or back to the control it was on before the page was
   * drawn in another place. Never away from something else the owner is on.
   */
  settle(link: string, root: HTMLElement): void {
    const wanted = this.next?.link === link ? this.next.on : null;
    if (wanted) this.next = null;
    const now = document.activeElement, lost = !now || now === document.body;
    // A page that has just opened puts the focus on its own title: that is no place the owner went to.
    if (!lost && !(wanted && (root.contains(now) || now.matches(".pg-title")))) return;
    const on = wanted ?? (this.at?.link === link ? this.at.on : null);
    if (on === null) return;
    const find = (name: string) => root.querySelector<HTMLElement>(`[data-pf="${CSS.escape(name)}"]`);
    const target = find(on) ?? find("title") ?? find("open-where") ?? find("open-join");
    target?.focus({ preventScroll: true });
    target?.scrollIntoView?.({ block: "nearest" });
  }
}
const ended = (problem: unknown): boolean => problem instanceof ApiError && problem.code === "session_ended";

export const factId = (link: string): number => Number(link.slice("sosia:fact/".length));
/** Two names that differ in nothing but how they are written come first: that is what the owner looks for. */
const squashed = (name: string): string => name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
export function found<T extends { name: string }>(all: readonly T[], typed: string, also: (one: T) => string, like?: string): T[] {
  const wanted = typed.trim().toLowerCase();
  const hits = wanted ? all.filter((one) => `${one.name} ${also(one)}`.toLowerCase().includes(wanted)) : [...all];
  if (like === undefined) return hits;
  const near = (one: T): number => (squashed(one.name) === squashed(like) ? 0 : 1);
  return hits.sort((a, b) => near(a) - near(b));
}

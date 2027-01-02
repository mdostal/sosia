// One thing, one page: the drawn page of a fact with the way back through what was followed from it. Record's lists and the
// panel beside other screens all open a fact through here.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { ApiError } from "../api.ts";
import { getOpened, type Opened } from "../api/opened.ts";
import type { AskedKeep } from "./asked.ts";
import { CARD_WORDS } from "./card-words.ts";
import { Page, type PageLoadState, type PageProps } from "./Page.tsx";
import { FormsKeep } from "./piece-forms.ts";
import { useFollow } from "../follow.ts";

export type OpenedEntry = { id: number; link: string; name: string };

export const factIdOf = (link: string): number | null => {
  const match = /^sosia:fact\/(\d+)$/.exec(link);
  return match ? Number(match[1]) : null;
};

type Shown = Pick<PageProps, "narrow" | "mirror" | "canAnswer" | "onOpenSource"> & { subtitle?: (entry: OpenedEntry) => ReactNode };

/** `wait`: there is no place for the page yet, so it is not read either. It then takes the focus once it is there. */
export function useOpenedStack({ first = null, wait = false, onChanged, onGone, onReplaced, onClosed, onSessionEnded }: { /** What is open from the first drawing on. */ first?: OpenedEntry | null; wait?: boolean; onChanged?: () => void; /** The open piece shows nowhere any more: a row of it goes too. */ onGone?: (link: string) => void; onReplaced?: (from: string, to: string) => void; onClosed?: () => void; onSessionEnded: () => void }) {
  const [stack, setStack] = useState<OpenedEntry[]>(() => (first ? [first] : []));
  const [data, setData] = useState<Opened | null>(null);
  const [state, setState] = useState<PageLoadState | "missing">("opening");
  /** One more for each press that opens, follows, goes back or tries again. */
  const [presses, setPresses] = useState(0);
  const [focusLink, setFocusLink] = useState<string | null>(null);
  const askedKeep = useRef<AskedKeep>(new Map());
  const [formsKeep] = useState(() => new FormsKeep());
  const current = stack.at(-1) ?? null, root = stack[0] ?? null, id = current?.id ?? null;
  const openId = useRef<number | null>(null);
  openId.current = id;
  const trail = useRef(stack);
  trail.current = stack;
  const tellGone = useRef(onGone);
  tellGone.current = onGone;
  const seq = useRef(0);
  const notThere = (error: unknown): boolean => error instanceof ApiError && error.code === "not_found";

  /** There is nothing to show of the open piece: every word of it goes, and the way back with its names. */
  const gone = useCallback(() => {
    const was = trail.current.at(-1);
    if (!was) return;
    seq.current += 1; // What is still being read was asked before.
    askedKeep.current.clear();
    formsKeep.clear();
    setFocusLink(null);
    setData(null);
    setStack([{ id: was.id, link: was.link, name: "" }]);
    setState("missing");
    tellGone.current?.(was.link);
  }, [formsKeep]);

  const failed = useCallback(
    (error: unknown, fallback: () => void) => {
      if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
      fallback();
    },
    [onSessionEnded],
  );

  /**
   * After an answer on the page, its Undo, or a time away: it says what is true now and stays where it is. What does not
   * show any more goes, from the way back too. A read that fails says nothing about the page, so that stays.
   */
  const reread = useCallback(() => {
    const entries = trail.current, now = openId.current;
    if (now === null) return;
    const mine = ++seq.current;
    void Promise.all(entries.map((entry) => getOpened(entry.id).then((found) => ({ found, error: null }), (error: unknown) => ({ found: null, error })))).then((answers) => {
      if (mine !== seq.current || openId.current !== now) return;
      const ended = answers.find(({ error }) => error instanceof ApiError && error.code === "session_ended");
      if (ended) return failed(ended.error, () => undefined);
      const { found, error } = answers.at(-1)!;
      if (notThere(error)) return gone();
      if (found) {
        setData(found);
        setState("ready");
      }
      const said = new Map(entries.map((entry, i) => [entry.id, answers[i]!]));
      setStack((prev) =>
        prev.flatMap((entry) => {
          const answer = said.get(entry.id);
          if (entry.id !== now && answer && notThere(answer.error)) return [];
          if (!answer?.found) return [entry];
          if (entry.id !== now) return [{ ...entry, name: answer.found.fact.name }];
          // It could not be read before, so it has no name yet.
          return [entry.name ? entry : { ...entry, link: answer.found.fact.link, name: answer.found.fact.name }];
        }),
      );
    });
  }, [failed, gone]);
  // A paper may have been held in another window meanwhile.
  useEffect(() => {
    window.addEventListener("focus", reread);
    return () => window.removeEventListener("focus", reread);
  }, [reread]);

  // The records changed hands (rt-87): the page that is open stays, with its forms and what is typed in them.
  useFollow(() => formsKeep.moved());
  useFollow(reread, state === "failed");

  /** A paper was held, let go or forgotten: nothing that was read before stands until it is read again. */
  const startOver = useCallback(() => {
    if (openId.current === null) return;
    askedKeep.current.clear();
    formsKeep.clear();
    setFocusLink(null);
    setData(null);
    setStack((prev) => prev.map((entry) => ({ ...entry, name: "" })));
    setPresses((n) => n + 1);
  }, [formsKeep]);

  useEffect(() => {
    if (id === null) return setData(null);
    setState("opening");
    if (wait) return;
    let live = true;
    seq.current += 1;
    getOpened(id)
      .then((found) => {
        if (!live) return;
        setData(found);
        setState("ready");
        // It may have been joined into another since the link was made: the page is that one's.
        setStack((prev) => prev.map((entry, i) => (i === prev.length - 1 && entry.id === id ? { id, link: found.fact.link, name: found.fact.name } : entry)));
        // After a change of papers the way back has no names until they are read again.
        if (trail.current.slice(0, -1).some((entry) => !entry.name)) reread();
      })
      .catch((error: unknown) => {
        if (!live) return;
        failed(error, () => {
          if (notThere(error)) return gone();
          // Else the error would stand under the title of the piece that was open before.
          setData(null);
          setState("failed");
        });
      });
    return () => {
      live = false;
    };
  }, [id, presses, wait, failed, gone, reread]);

  const answered = useCallback(() => {
    reread();
    onChanged?.();
  }, [reread, onChanged]);

  /** The open piece was joined into another: that one stands in its place, also on the way back. */
  const replaced = useCallback(
    (from: string, to: string) => {
      const next = factIdOf(to);
      if (next === null) return;
      onReplaced?.(from, to);
      const { receipt } = formsKeep.of(to), name = receipt?.kind === "joined" ? receipt.keep.name : "";
      // Another page may be open by now: that one stays, and only the way back leads to the kept one.
      if (factIdOf(from) === openId.current) {
        setFocusLink(null);
        setPresses((n) => n + 1);
      } else reread();
      setStack((prev) => prev.map((entry) => (entry.link === from ? { id: next, link: to, name } : entry)).filter((entry, i, all) => i === 0 || entry.link !== all[i - 1]!.link));
      onChanged?.();
    },
    [formsKeep, onChanged, onReplaced, reread],
  );

  const openAt = useCallback((entries: OpenedEntry[]) => {
    setFocusLink(null);
    setPresses((n) => n + 1);
    setStack(entries);
  }, []);
  const back = useCallback(() => {
    setPresses((n) => n + 1);
    setStack((prev) => {
      if (prev.length <= 1) return prev;
      setFocusLink(prev.at(-1)!.link);
      return prev.slice(0, -1);
    });
  }, []);
  const clear = useCallback(() => {
    setStack([]);
    setData(null);
    setFocusLink(null);
  }, []);
  const close = useCallback(() => {
    askedKeep.current.clear();
    formsKeep.clear();
    clear();
    onClosed?.();
  }, [clear, formsKeep, onClosed]);

  const page = ({ subtitle, ...shown }: Shown): ReactNode => {
    if (!current) return null;
    const before = stack.at(-2);
    return (
      <Page
        {...shown}
        opened={data}
        state={state === "missing" ? "failed" : state}
        {...(state === "missing" ? { errorMessage: CARD_WORDS.notShown } : { onRetry: () => setPresses((n) => n + 1) })}
        headTitle={state === "missing" ? CARD_WORDS.notShownTitle : current.name}
        subtitle={state === "missing" ? undefined : subtitle?.(current)}
        onOpen={(link) => {
          const next = factIdOf(link);
          if (next === null) return;
          setFocusLink(null);
          setPresses((n) => n + 1);
          setStack((prev) => [...prev, { id: next, link, name: "" }]);
        }}
        onBack={before ? back : null}
        {...(before ? { backLabel: `Back to ${before.name || "previous"}` } : {})}
        onClose={close}
        onAnswered={answered}
        askedKeep={askedKeep.current}
        formsKeep={formsKeep}
        onReplaced={replaced}
        onSessionEnded={onSessionEnded}
        focusLink={focusLink}
        opening={presses}
      />
    );
  };

  return { stack, current, root, page, missing: current !== null && state === "missing", openAt, back, close, clear, startOver };
}

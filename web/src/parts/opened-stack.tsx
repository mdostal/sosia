// One thing, one page: the drawn page of a fact with the way back through what was followed from it. Record's lists and the
// panel beside other screens all open a fact through here.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { ApiError } from "../api.ts";
import { getOpened, type Opened } from "../api/opened.ts";
import type { AskedKeep } from "./asked.ts";
import { CARD_WORDS } from "./card-words.ts";
import { Page, type PageLoadState, type PageProps } from "./Page.tsx";
import { FormsKeep } from "./piece-forms.ts";

export type OpenedEntry = { id: number; link: string; name: string };

export const factIdOf = (link: string): number | null => {
  const match = /^sosia:fact\/(\d+)$/.exec(link);
  return match ? Number(match[1]) : null;
};

type Shown = Pick<PageProps, "narrow" | "mirror" | "canAnswer" | "onOpenSource"> & { subtitle?: (entry: OpenedEntry) => ReactNode };

/** `wait`: there is no place for the page yet, so it is not read either. It then takes the focus once it is there. */
export function useOpenedStack({ wait = false, onChanged, onReplaced, onClosed, onSessionEnded }: { wait?: boolean; onChanged?: () => void; onReplaced?: (from: string, to: string) => void; onClosed?: () => void; onSessionEnded: () => void }) {
  const [stack, setStack] = useState<OpenedEntry[]>([]);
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

  const failed = useCallback(
    (error: unknown, fallback: () => void) => {
      if (error instanceof ApiError && error.code === "session_ended") return onSessionEnded();
      fallback();
    },
    [onSessionEnded],
  );

  useEffect(() => {
    if (id === null) return setData(null);
    setState("opening");
    if (wait) return;
    let live = true;
    getOpened(id)
      .then((found) => {
        if (!live) return;
        setData(found);
        setState("ready");
        // It may have been joined into another since the link was made: the page is that one's.
        setStack((prev) => prev.map((entry, i) => (i === prev.length - 1 && entry.id === id ? { id, link: found.fact.link, name: found.fact.name } : entry)));
      })
      .catch((error: unknown) => {
        if (!live) return;
        failed(error, () => {
          // Else the error would stand under the title of the piece that was open before.
          setData(null);
          setState(error instanceof ApiError && error.code === "not_found" ? "missing" : "failed");
        });
      });
    return () => {
      live = false;
    };
  }, [id, presses, wait, failed]);

  /** After an answer on the page, or its Undo: it says what is true now and stays where it is. */
  const seq = useRef(0);
  const reread = useCallback(() => {
    const now = openId.current;
    if (now === null) return;
    const mine = ++seq.current;
    getOpened(now).then(
      (found) => {
        if (mine === seq.current && openId.current === now) setData(found);
      },
      (error: unknown) => failed(error, () => undefined),
    );
  }, [failed]);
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
        {...(state === "missing" ? { errorMessage: CARD_WORDS.notOnFile } : { onRetry: () => setPresses((n) => n + 1) })}
        headTitle={current.name}
        subtitle={subtitle?.(current)}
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

  return { stack, current, root, page, openAt, back, close, clear, reread };
}

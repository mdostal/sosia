// Test-only harness page for rt-79 (web/e2e/page.spec.ts).
// Wires Page + SourcePanel + timeline hash route (#/timeline?open=<link>) + history Back / scroll / focus restoration.
import { StrictMode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";

import "../../src/tokens.css";
import "../../src/motion.css";
import "../../src/app.css";
import "./page.css";

import { Page, type Opened, type PageLoadState } from "../../src/parts/Page.tsx";
import { SourcePanel } from "../../src/parts/SourcePanel.tsx";
import { openOnTimelineHref, readRoute } from "../../src/route.ts";
import { applyTheme } from "../../src/theme.ts";

interface NavFrame {
  link: string;
  title: string;
  scrollY: number;
  clickedLink: string;
}

interface HistoryPayload {
  stack: NavFrame[];
  restore?: { scrollY: number; focusLink: string } | null;
}

const ask = new URLSearchParams(location.search);
const isNarrowHost = ask.get("narrow") === "1";
const isMirror = ask.get("mirror") === "1";
const showSpacer = ask.get("spacer") === "1";

function currentOpenLink(): string | null {
  const r = readRoute(location.hash);
  if (r.screen === "timeline" && r.open) return r.open;
  return ask.get("open");
}

function Harness() {
  const [link, setLink] = useState<string | null>(() => currentOpenLink());
  const [stack, setStack] = useState<NavFrame[]>(() => {
    const st = history.state as HistoryPayload | null;
    return Array.isArray(st?.stack) ? st.stack : [];
  });
  const [focusLink, setFocusLink] = useState<string | null>(null);
  const [pendingScrollY, setPendingScrollY] = useState<number | null>(null);

  const [opened, setOpened] = useState<Opened | null>(null);
  const [loadState, setLoadState] = useState<PageLoadState>("opening");
  const [retryTick, setRetryTick] = useState(0);

  const [sourceLink, setSourceLink] = useState<string | null>(null);
  const sourceOpener = useRef<HTMLElement | null>(null);

  // Listen to browser Back/Forward (popstate & hashchange) and restore scroll + clicked link focus.
  useEffect(() => {
    const onPop = () => {
      const nextLink = currentOpenLink();
      const st = history.state as HistoryPayload | null;
      const nextStack = Array.isArray(st?.stack) ? st.stack : [];
      const leaving = stack.at(-1);
      setStack(nextStack);
      setLoadState("opening");
      setLink(nextLink);
      setSourceLink(null);
      if (leaving && leaving.link === nextLink) {
        setFocusLink(leaving.clickedLink);
        setPendingScrollY(leaving.scrollY);
      } else if (st?.restore) {
        setFocusLink(st.restore.focusLink);
        setPendingScrollY(st.restore.scrollY);
      } else {
        setFocusLink(null);
        setPendingScrollY(null);
      }
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [stack]);

  // Fetch /api/opened/<link> whenever link or retryTick changes.
  useEffect(() => {
    if (!link) {
      setOpened(null);
      setLoadState("ready");
      return;
    }
    let live = true;
    setLoadState("opening");
    fetch(`/api/opened/${encodeURIComponent(link)}`)
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return (await res.json()) as Opened;
      })
      .then((data) => {
        if (!live) return;
        setOpened(data);
        setLoadState("ready");
      })
      .catch(() => {
        if (!live) return;
        setOpened(null);
        setLoadState("failed");
      });
    return () => {
      live = false;
    };
  }, [link, retryTick]);

  // Restore scroll position once the returned page finishes rendering.
  useLayoutEffect(() => {
    if (loadState !== "ready" || !opened || opened.fact.link !== link || pendingScrollY === null) return;
    window.scrollTo(0, pendingScrollY);
    setPendingScrollY(null);
  }, [link, loadState, opened, pendingScrollY]);

  const handleOpen = useCallback(
    (nextLink: string) => {
      if (!link) return;
      const frame: NavFrame = {
        link,
        title: opened?.fact.name ?? "previous page",
        scrollY: window.scrollY,
        clickedLink: nextLink,
      };
      // Save restore metadata on the current history entry so browser Back restores it too.
      const prevPayload: HistoryPayload = {
        stack,
        restore: { scrollY: frame.scrollY, focusLink: nextLink },
      };
      history.replaceState(prevPayload, "", location.href);

      const nextStack = [...stack, frame];
      const nextHash = openOnTimelineHref(nextLink);
      history.pushState({ stack: nextStack, restore: null } satisfies HistoryPayload, "", `${location.pathname}${location.search}${nextHash}`);
      setStack(nextStack);
      setLoadState("opening");
      setFocusLink(null);
      setPendingScrollY(null);
      setSourceLink(null);
      setLink(nextLink);
    },
    [link, opened?.fact.name, stack],
  );

  const handleBack = useCallback(() => {
    if (stack.length === 0) return;
    history.back();
  }, [stack.length]);

  const handleClose = useCallback(() => {
    setSourceLink(null);
    setLink(null);
    setStack([]);
  }, []);

  const handleOpenSource = useCallback((docLink: string, opener: HTMLElement) => {
    sourceOpener.current = opener;
    setSourceLink(docLink);
  }, []);

  const handleCloseSource = useCallback(() => {
    setSourceLink(null);
    queueMicrotask(() => {
      sourceOpener.current?.focus();
    });
  }, []);

  const prevFrame = stack.at(-1);

  return (
    <main className={`tp-main${isNarrowHost ? " is-narrow-host" : ""}`}>
      <h1 className="visually-hidden">Opened page test harness</h1>
      {showSpacer && (
        <div className="tp-spacer">
          <p>Timeline above the opened page.</p>
        </div>
      )}
      {link ? (
        <Page
          opened={opened}
          state={loadState}
          narrow={isNarrowHost}
          mirror={isMirror}
          headTitle={opened?.fact.name ?? "Opened page"}
          focusLink={focusLink}
          onOpen={handleOpen}
          onBack={prevFrame ? handleBack : null}
          backLabel={prevFrame ? `Back to ${prevFrame.title}` : undefined}
          onClose={handleClose}
          onRetry={() => setRetryTick((n) => n + 1)}
          onOpenSource={handleOpenSource}
        />
      ) : (
        <div className="tp-closed" role="status">
          Page closed.
        </div>
      )}
      {sourceLink && (
        <SourcePanel
          link={sourceLink}
          mirror={isMirror}
          onClose={handleCloseSource}
          onSessionEnded={() => {}}
        />
      )}
    </main>
  );
}

const theme = ask.get("theme");
applyTheme(theme === "dark" || theme === "light" ? theme : "system");
if (ask.has("text")) document.documentElement.style.fontSize = `${ask.get("text")}%`;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Harness />
  </StrictMode>,
);

// Settings in five groups (rt-87, .pHive/design/career-forms): on a wide window the groups stand at the left and one is
// open beside them; on a phone they are the first page and each opens its own, with a way back. What stands in a group is
// in screens/settings/, which part stands where in parts/settings-groups.ts, and every old address still lands on its part.
import { useEffect, useLayoutEffect, useRef } from "react";

import { usePhone } from "../parts/Frame.tsx";
import { GROUPS, groupAt, headingOf } from "../parts/settings-groups.ts";
import { SETTINGS_GROUP_WORDS, type SettingsGroup } from "../parts/states.ts";
import { settingsGroupHref } from "../route.ts";
import { ThisApp } from "./settings/ThisApp.tsx";
import { WhoMaySeeIt } from "./settings/WhoMaySeeIt.tsx";
import { WhoThinks } from "./settings/WhoThinks.tsx";
import { You } from "./settings/You.tsx";
import { YourRecords } from "./settings/YourRecords.tsx";

const put = (element: HTMLElement | null | undefined, quiet = false) => {
  if (!element) return;
  if (!element.matches("a, button")) element.tabIndex = -1;
  element.focus({ preventScroll: true, ...(quiet ? { focusVisible: false } : {}) } as FocusOptions);
};

/** How long the page is watched: some parts are read first, and some never come on this computer. */
const WATCH_MS = 10_000;
const NOT_HERE_MS = 1_500;

/**
 * The focus goes to the heading an address names, as soon as that part has come, and it stays in sight while the parts
 * above it still grow. Whoever has pressed or moved on by then is left alone. A part that is not here (no cards, no
 * desktop app) leaves the focus on the title.
 */
function useLanding(heading: string | null) {
  useEffect(() => {
    if (!heading) return;
    const from = document.activeElement;
    let landed: HTMLElement | null = null, marked: Element | null = null, moved = false;
    const free = () => {
      const now = document.activeElement;
      return !now || now === document.body || now === from || now.id === "main" || now.tagName === "H1";
    };
    const look = () => {
      if (moved) return;
      const here = document.getElementById(heading);
      if (!here) return;
      if (!marked) {
        marked = here.closest("section");
        marked?.setAttribute("data-landed", "");
      }
      if (here !== landed) {
        if (!free() && document.activeElement !== here && document.activeElement !== landed) return;
        landed = here;
        if (document.activeElement !== here) put(here);
      }
      if (document.activeElement === here) here.closest("section")?.scrollIntoView?.({ block: "start" });
    };
    const leave = () => void (moved = true);
    const acts = ["pointerdown", "keydown", "wheel", "touchstart"] as const;
    const seen = new MutationObserver(look);
    seen.observe(document.body, { childList: true, subtree: true });
    look();
    // The press that opened this page has still to end.
    const listen = setTimeout(() => acts.forEach((act) => window.addEventListener(act, leave, { passive: true })), 0);
    const missing = setTimeout(() => {
      if (!landed && !moved && free()) put(document.querySelector<HTMLElement>("#main h1, .settings h1"), true);
    }, NOT_HERE_MS);
    const stop = setTimeout(() => seen.disconnect(), WATCH_MS);
    return () => {
      seen.disconnect();
      [listen, missing, stop].forEach(clearTimeout);
      acts.forEach((act) => window.removeEventListener(act, leave));
      marked?.removeAttribute("data-landed");
    };
  }, [heading]);
}

interface SettingsProps {
  section?: string | null;
  group?: string | null;
  onSessionEnded: () => void;
  onGoneBack?: () => void;
}

export function Settings({ section = null, group = null, onSessionEnded, onGoneBack = () => {} }: SettingsProps) {
  const phone = usePhone();
  const asked = groupAt(section, group);
  const open: SettingsGroup | null = asked ?? (phone ? null : "who");
  const page = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const was = useRef({ open, phone });

  // Another group, or back to the groups: on a phone that is another page, so the focus goes with it.
  useLayoutEffect(() => {
    const before = was.current;
    was.current = { open, phone };
    if (before.open === open || before.phone !== phone || headingOf(section)) return;
    const link = (of: SettingsGroup | null) => page.current?.querySelector<HTMLElement>(`[data-group="${of}"]`);
    if (phone && open) {
      window.scrollTo?.(0, 0);
      put(title.current);
    } else if (phone) put(link(before.open));
    else if (!document.activeElement || document.activeElement === document.body) put(link(open));
    document.activeElement?.scrollIntoView?.({ block: "nearest" });
  }, [open, phone, section]);
  useLanding(headingOf(section));

  const inGroup = phone && open !== null;
  return (
    <div
      className="settings"
      ref={page}
      onKeyDown={(event) => {
        // What is open inside the group closes first, and says so by taking the key.
        if (event.key !== "Escape" || !inGroup || event.defaultPrevented) return;
        event.preventDefault();
        location.hash = "#/settings";
      }}
    >
      {inGroup && (
        <a className="set-back back" href="#/settings">
          Settings
        </a>
      )}
      <h1 ref={title}>{inGroup ? SETTINGS_GROUP_WORDS[open].name : "Settings"}</h1>
      <div className="set">
        {!inGroup && (
          <nav className="set-groups" aria-label="Settings">
            {GROUPS.map((id) => (
              <a key={id} href={settingsGroupHref(id)} data-group={id} aria-current={id === open ? "page" : undefined}>
                <b>{SETTINGS_GROUP_WORDS[id].name}</b>
                <small>{SETTINGS_GROUP_WORDS[id].about}</small>
              </a>
            ))}
          </nav>
        )}
        {open && (
          <div className="set-open" key={open}>
            {open === "who" && <WhoThinks onSessionEnded={onSessionEnded} />}
            {open === "you" && <You />}
            {open === "see" && <WhoMaySeeIt />}
            {open === "records" && <YourRecords section={section} onSessionEnded={onSessionEnded} onGoneBack={onGoneBack} />}
            {open === "app" && <ThisApp onSessionEnded={onSessionEnded} />}
          </div>
        )}
      </div>
    </div>
  );
}

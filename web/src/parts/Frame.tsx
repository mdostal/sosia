// The frame: a way past the navigation, the navigation, and one main part.
// A screen that is not built yet is left out of the navigation. How you sound shows only when there are cards.
// On a phone (760 px or less, voice-cards v3) the logo and name take the top line and the navigation is one bar
// at the bottom: Talk, Timeline, Map, Add and More; More opens the rest and carries the count of what waits.
import { useEffect, useRef, useState } from "react";

import logoDark from "./logo-color-dark.svg";
import logoLight from "./logo-color.svg";

export const NAV = [
  { id: "home", label: "Home", href: "#/" },
  { id: "talk", label: "Talk", href: "#/talk" },
  { id: "timeline", label: "Timeline", href: "#/timeline" },
  { id: "record", label: "Record", href: "#/record" },
  { id: "map", label: "Map", href: "#/map" },
  { id: "add", label: "Add", href: "#/add" },
  { id: "waiting", label: "Waiting", href: "#/waiting" },
  { id: "voice", label: "How you sound", href: "#/voice" },
  { id: "settings", label: "Settings", href: "#/settings" },
] as const;
export type NavId = (typeof NAV)[number]["id"];
type Item = (typeof NAV)[number];

/** The navigation as shown: How you sound only when there are cards to answer or answered. */
export const navFor = (voice: boolean) => NAV.filter((item) => item.id !== "voice" || voice);

/** What the phone's bar shows itself; everything else is under More. */
export const BAR: readonly NavId[] = ["talk", "timeline", "map", "add"];

export const PHONE = "(max-width: 760px)";

/** True while the window is phone-wide; follows the window as it changes. */
export function usePhone(): boolean {
  const query = () => (typeof matchMedia === "function" ? matchMedia(PHONE) : null);
  const [phone, setPhone] = useState(() => query()?.matches ?? false);
  useEffect(() => {
    const list = query();
    if (!list) return;
    const changed = () => setPhone(list.matches);
    changed();
    list.addEventListener?.("change", changed);
    return () => list.removeEventListener?.("change", changed);
  }, []);
  return phone;
}

/** Moves focus to the page without putting #main in the address, where a code would be looked for. */
function skip(event: React.MouseEvent<HTMLAnchorElement>) {
  event.preventDefault();
  document.getElementById("main")?.focus();
}

export function Brand() {
  return (
    <div className="brand">
      <img className="logo logo-light" src={logoLight} alt="" width="56" height="56" />
      <img className="logo logo-dark" src={logoDark} alt="" width="56" height="56" />
      <span className="name">Sosia</span>
    </div>
  );
}

function Count({ n, more = false }: { n: number; more?: boolean }) {
  if (n <= 0) return null;
  const said = more ? `${n}+` : `${n}`;
  return (
    <span className="count">
      <span aria-hidden="true">{said}</span>
      <span className="visually-hidden">, {more ? `${n} or more` : n} waiting for your yes</span>
    </span>
  );
}

export function Frame({ current, voice = false, waiting = 0, waitingMore = false, children }: { current: NavId | null; voice?: boolean; waiting?: number; waitingMore?: boolean; children: React.ReactNode }) {
  const phone = usePhone();
  const items = navFor(voice);
  return (
    <div className={phone ? "frame frame-phone" : "frame"}>
      <a className="skip" href="#main" onClick={skip}>
        Skip to the page
      </a>
      {phone ? (
        <header className="side top">
          <Brand />
        </header>
      ) : (
        <nav className="side" aria-label="Sosia">
          <Brand />
          <ul className="nav">
            {items.map((item) => (
              <li key={item.id}>
                <a className="mo-link" href={item.href} aria-current={item.id === current ? "page" : undefined}>
                  {item.id === current && (
                    <span className="pilcrow" aria-hidden="true">
                      ¶
                    </span>
                  )}
                  {item.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      )}
      <main id="main" tabIndex={-1}>
        {children}
      </main>
      {phone && <Bar items={items} current={current} waiting={waiting} waitingMore={waitingMore} />}
    </div>
  );
}

/** The phone's bar at the bottom. More is a disclosure: it opens with a tap, Enter or Space and closes with Escape.
 *  A choice in it closes it and leaves focus on More, as a link in the bar keeps it. */
function Bar({ items, current, waiting, waitingMore }: { items: Item[]; current: NavId | null; waiting: number; waitingMore: boolean }) {
  const more = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false);
  const shown = items.filter((item) => BAR.includes(item.id));
  const rest = items.filter((item) => !BAR.includes(item.id));
  const inMore = rest.find((item) => item.id === current);

  const close = (focus = false) => {
    if (!more.current) return;
    more.current.open = false;
    if (focus) more.current.querySelector("summary")?.focus();
  };
  // Another screen: More closes.
  useEffect(() => close(), [current]);
  // A tap or click outside closes it too.
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => {
      if (more.current && !more.current.contains(event.target as Node)) close();
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  return (
    <nav className="bar" aria-label="Sosia">
      {shown.map((item) => (
        <a key={item.id} href={item.href} aria-current={item.id === current ? "page" : undefined}>
          {item.label}
        </a>
      ))}
      <details
        ref={more}
        className={inMore ? "here" : undefined}
        onToggle={(event) => setOpen(event.currentTarget.open)}
        onKeyDown={(event) => {
          if (event.key === "Escape" && more.current?.open) {
            event.preventDefault();
            close(true);
          }
        }}
      >
        <summary>
          More
          {inMore && <span className="visually-hidden">, now on {inMore.label}</span>}
          <Count n={waiting} more={waitingMore} />
        </summary>
        <ul>
          {rest.map((item) => (
            <li key={item.id}>
              <a href={item.href} aria-current={item.id === current ? "page" : undefined} onClick={() => close(true)}>
                <span>
                  {item.id === current && (
                    <span className="pilcrow" aria-hidden="true">
                      ¶
                    </span>
                  )}
                  {item.label}
                </span>
                {item.id === "waiting" && <Count n={waiting} more={waitingMore} />}
              </a>
            </li>
          ))}
        </ul>
      </details>
    </nav>
  );
}

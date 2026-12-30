// The frame: a way past the navigation, the navigation, and one main part.
// A screen that is not built yet is left out of the navigation. How you sound shows only when there are cards.
import { useEffect, useRef } from "react";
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

/** The navigation as shown: How you sound only when there are cards to answer or answered. */
export const navFor = (voice: boolean) => NAV.filter((item) => item.id !== "voice" || voice);

/** Moves focus to the page without putting #main in the address, where a code would be looked for. */
function skip(event: React.MouseEvent<HTMLAnchorElement>) {
  event.preventDefault();
  document.getElementById("main")?.focus();
}

export function Frame({ current, voice = false, children }: { current: NavId | null; voice?: boolean; children: React.ReactNode }) {
  const nav = useRef<HTMLUListElement>(null);
  // On a narrow window the navigation is one row that scrolls sideways: keep the current page in sight.
  useEffect(() => {
    const list = nav.current;
    const here = list?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!list || !here || list.scrollWidth <= list.clientWidth) return;
    const left = here.offsetLeft - list.offsetLeft;
    if (left < list.scrollLeft || left + here.offsetWidth > list.scrollLeft + list.clientWidth) list.scrollLeft = Math.max(0, left - 16);
  }, [current]);
  return (
    <div className="frame">
      <a className="skip" href="#main" onClick={skip}>
        Skip to the page
      </a>
      <nav className="side" aria-label="Sosia">
        <div className="brand">
          <img className="logo logo-light" src={logoLight} alt="" width="56" height="56" />
          <img className="logo logo-dark" src={logoDark} alt="" width="56" height="56" />
          <span className="name">Sosia</span>
        </div>
        <ul className="nav" ref={nav}>
          {navFor(voice).map((item) => (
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
      <main id="main" tabIndex={-1}>
        {children}
      </main>
    </div>
  );
}

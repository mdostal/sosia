// The frame: a way past the navigation, the navigation, and one main part.
// A screen that is not built yet is left out of the navigation.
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
  { id: "settings", label: "Settings", href: "#/settings" },
] as const;
export type NavId = (typeof NAV)[number]["id"];

/** Moves focus to the page without putting #main in the address, where a code would be looked for. */
function skip(event: React.MouseEvent<HTMLAnchorElement>) {
  event.preventDefault();
  document.getElementById("main")?.focus();
}

export function Frame({ current, children }: { current: NavId | null; children: React.ReactNode }) {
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
        <ul className="nav">
          {NAV.map((item) => (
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

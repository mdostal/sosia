import { useEffect, useState } from "react";
import { ApiError, get, send, storeSessionKey } from "../api.ts";

type Setting = "login" | "background" | "menu";
type View = { home: string; override: boolean } & Partial<Record<Setting, boolean>>;

export function Desktop({ first = false }: { first?: boolean }) {
  const [view, setView] = useState<View | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    get<View>("/api/desktop").then(setView, () => undefined);
  }, []);
  if (!view) return null;

  const act = async (name: Setting | "pick") => {
    setBusy(true);
    setError("");
    try {
      if (name === "pick") {
        const { key } = await send<{ key?: string }>("POST", "/api/desktop/pick");
        if (key) {
          storeSessionKey(key);
          history.replaceState(null, "", "/");
          location.reload();
        }
      } else {
        setView(await send<View>(view[name] ? "DELETE" : "PUT", "/api/desktop/" + name));
      }
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn’t change this setting. Try again.");
    } finally { setBusy(false); }
  };
  const folder = <>
    {(!first || view.override) && <p className="desktop-path">Twin folder · <bdi>{view.home}</bdi></p>}
    {view.override ? <small className="soft">SOSIA_HOME sets this folder and takes priority over your saved choice.</small> :
      <button type="button" className="text-button" disabled={busy} onClick={() => act("pick")}>{first ? "Use a twin on this computer" : "Change folder"}</button>}
    {error && <p role="alert">{error}</p>}
  </>;
  if (first) return <div>{folder}</div>;
  const toggle = (name: "login" | "background", label: string) => view[name] !== undefined &&
    <p><label className="tick"><input type="checkbox" role="switch" checked={view[name]} disabled={busy} onChange={() => act(name)} /> {label}</label></p>;
  return (
    <section aria-labelledby="desktop">
      <h2 id="desktop">On this computer</h2>
      {folder}
      {toggle("login", "Start at login")}
      {toggle("background", "Keep running when the window is closed")}
      {view.background !== undefined && <small className="soft">Use the Sosia icon in the tray or menu bar to open or quit Sosia.</small>}
      {view.menu !== undefined && <p><button type="button" className="text-button" disabled={busy} onClick={() => act("menu")}>
        {view.menu ? "Remove from app menu" : "Add to app menu"}
      </button></p>}
    </section>
  );
}

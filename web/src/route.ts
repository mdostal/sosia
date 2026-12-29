// Where the window is: the address after "#/". A code never starts with "/", so the two do not meet.
import { useEffect, useState } from "react";

export type Route = { screen: "home" } | { screen: "record"; open: string | null } | { screen: "map" } | { screen: "waiting" } | { screen: "settings" } | { screen: "recording"; id: number; turn: number | null };

export function readRoute(hash: string = location.hash): Route {
  const [path = "", query = ""] = hash.replace(/^#/, "").split(/\?(.*)/s);
  const params = new URLSearchParams(query);
  if (path === "/record") return { screen: "record", open: params.get("open") };
  if (path === "/map") return { screen: "map" };
  if (path === "/waiting") return { screen: "waiting" };
  if (path === "/settings") return { screen: "settings" };
  const recording = /^\/recording\/(\d+)$/.exec(path);
  if (recording) {
    const turn = params.get("turn");
    return { screen: "recording", id: Number(recording[1]), turn: turn !== null && /^\d+$/.test(turn) ? Number(turn) : null };
  }
  return { screen: "home" };
}

/** The address that opens a twin link in the record's source panel. */
export const openHref = (link: string): string => `#/record?open=${encodeURIComponent(link)}`;
/** The address of a whole recording, at a turn. */
export const recordingHref = (id: number | string, turn?: number | null): string => `#/recording/${id}${turn === undefined || turn === null ? "" : `?turn=${turn}`}`;

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => readRoute());
  useEffect(() => {
    const changed = () => setRoute(readRoute());
    window.addEventListener("hashchange", changed);
    return () => window.removeEventListener("hashchange", changed);
  }, []);
  return route;
}

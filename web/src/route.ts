// Where the window is: the address after "#/". A code never starts with "/", so the two do not meet.
import { useEffect, useState } from "react";

/** What the record shows: a view, a sort ("level", or "-level" for the other way) and a filter. */
export type RecordState = { view: string | null; sort: string | null; only: string | null };
export type Route = { screen: "home" } | { screen: "talk"; ask: string | null } | ({ screen: "record"; open: string | null } & RecordState) | { screen: "map" } | { screen: "add"; open?: string; read?: boolean; forFact?: number } | { screen: "waiting"; card?: number | null; tab?: "auto"; judge?: true } | { screen: "voice" } | { screen: "settings"; section?: string | null; group?: string } | { screen: "sides" } | { screen: "seen" } | { screen: "public" } | { screen: "neighbours" } | { screen: "timeline"; at: string | null; open: string | null; from?: string } | { screen: "recording"; id: number; turn: number | null };

export function readRoute(hash: string = location.hash): Route {
  const stripped = hash.replace(/^#/, "");
  const [beforeAnchor = "", anchor = ""] = stripped.split(/#(.*)/s);
  const [path = "", query = ""] = beforeAnchor.split(/\?(.*)/s);
  const params = new URLSearchParams(query);
  if (path === "/record") return { screen: "record", open: params.get("open"), view: params.get("view"), sort: params.get("sort"), only: params.get("only") };
  if (path === "/talk") return { screen: "talk", ask: params.get("ask") };
  if (path === "/map") return { screen: "map" };
  if (path === "/add") {
    const open = params.get("open");
    const read = params.get("read") === "1";
    const forFact = /^[1-9]\d*$/.exec(params.get("for") ?? "")?.[0];
    return { screen: "add", ...(open ? { open } : {}), ...(read ? { read: true } : {}), ...(forFact ? { forFact: Number(forFact) } : {}) };
  }
  if (path === "/waiting") {
    const rawCard = params.get("card") ?? "";
    const m = /^s([1-9]\d*)$/.exec(rawCard);
    const auto = params.get("tab") === "auto";
    return {
      screen: "waiting",
      ...(m ? { card: Number(m[1]) } : {}),
      ...(auto ? { tab: "auto" as const } : {}),
      ...(auto && params.get("judge") === "1" ? { judge: true as const } : {}),
    };
  }
  if (path === "/voice") return { screen: "voice" };
  if (path === "/settings") {
    const section = anchor || params.get("section");
    const group = params.get("group");
    return { screen: "settings", ...(section ? { section } : {}), ...(group ? { group } : {}) };
  }
  if (path === "/sides") return { screen: "sides" };
  if (path === "/seen") return { screen: "seen" };
  if (path === "/public") return { screen: "public" };
  if (path === "/neighbours") return { screen: "neighbours" };
  if (path === "/timeline") return { screen: "timeline", at: params.get("at"), open: params.get("open"), ...(params.get("from") ? { from: params.get("from")! } : {}) };
  const recording = /^\/recording\/(\d+)$/.exec(path);
  if (recording) {
    const turn = params.get("turn");
    return { screen: "recording", id: Number(recording[1]), turn: turn !== null && /^\d+$/.test(turn) ? Number(turn) : null };
  }
  return { screen: "home" };
}

/** The address that opens a twin link in the record's source panel. */
export const openHref = (link: string): string => `#/record?open=${encodeURIComponent(link)}`;
/** The address that opens a paper in the source panel right on Add. */
export const addOpenHref = (link: string): string => `#/add?open=${encodeURIComponent(link)}`;
/** The address that lands on Add at the Read my papers card. */
export const addReadHref = (): string => "#/add?read=1";
/** The address of Add with one certificate named, whose own paper is not on file (rt-104). */
export const addForHref = (factId: number): string => `#/add?for=${factId}`;
/** The address of the record as it is shown: its view, sort and filter. */
export function recordHref({ view, sort, only }: Partial<RecordState>): string {
  const params = new URLSearchParams();
  if (view) params.set("view", view);
  if (sort) params.set("sort", sort);
  if (only) params.set("only", only);
  const query = params.toString();
  return `#/record${query ? `?${query}` : ""}`;
}
/** The address of a whole recording, at a turn. */
export const recordingHref = (id: number | string, turn?: number | null): string => `#/recording/${id}${turn === undefined || turn === null ? "" : `?turn=${turn}`}`;

/** The address that opens Talk with a question in the box, not sent. */
export const askHref = (question: string): string => `#/talk?ask=${encodeURIComponent(question)}`;

/** The address of a moment on the timeline: a chat claim links here. */
export const timelineHref = (link: string): string => `#/timeline?at=${encodeURIComponent(link)}`;
/** The address of an opened piece on the timeline (rt-79): #/timeline?open=<link>. */
export const openOnTimelineHref = (link: string): string => `#/timeline?open=${encodeURIComponent(link)}`;

/** The address that opens Waiting directly on the job card holding a waiting suggestion (rt-18). */
export const waitingCardHref = (suggestionId: number): string => `#/waiting?card=s${suggestionId}`;
/** The address that opens Waiting on the "Taken in automatically" log tab (rt-28a). */
export const waitingAutoHref = (): string => "#/waiting?tab=auto";
/** The address of the hand in which what was taken in is judged (rt-86). */
export const waitingJudgeHref = (): string => "#/waiting?tab=auto&judge=1";
/** The address of one group of Settings (rt-87). */
export const settingsGroupHref = (group: string): string => `#/settings?group=${group}`;
/** The address of one part of Settings: its group opens, and the focus lands on its heading. */
export const settingsHref = (section: string): string => `#/settings#${section}`;
/** The address that opens Settings directly at the automatic acceptance section (rt-28b). */
export const settingsAutomaticHref = (): string => "#/settings#automatic";

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => readRoute());
  useEffect(() => {
    const changed = () => setRoute(readRoute());
    window.addEventListener("hashchange", changed);
    return () => window.removeEventListener("hashchange", changed);
  }, []);
  return route;
}

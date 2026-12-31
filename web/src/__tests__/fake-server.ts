// A made-up server for the window's tests: answers by route, records each call.
import { vi } from "vitest";

/** `raw` answers with those bytes as they are, for a download. */
export type Reply = { status?: number; body: unknown; raw?: BodyInit; headers?: Record<string, string> };
export type Routes = Record<string, Reply | ((url: URL, init: RequestInit) => Reply)>;

export function fakeServer(routes: Routes) {
  const calls: Array<{ url: URL; init: RequestInit }> = [];
  const fetch = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input), "http://127.0.0.1:4000/");
    calls.push({ url, init });
    const route = routes[url.pathname];
    const reply = typeof route === "function" ? route(url, init) : (route ?? { status: 404, body: { error: { code: "not_found", message: "Nothing is here." } } });
    if (reply.raw !== undefined) return new Response(reply.raw, { status: reply.status ?? 200, headers: reply.headers ?? {} });
    return new Response(JSON.stringify(reply.body), { status: reply.status ?? 200, headers: { "Content-Type": "application/json" } });
  });
  vi.stubGlobal("fetch", fetch);
  return { fetch, calls };
}

export const STATUS = {
  skills: 6,
  skillsWithLevel: 4,
  facts: 9,
  factsConfirmed: 5,
  suggestionsWaiting: 0,
  factsDenied: 0,
  evidence: 12,
  ownPassages: 7,
  heldEvidence: 1,
  held: { private: 2, no_owner: 1 },
  mode: "own",
  importedAt: "2026-11-02T10:00:00Z",
};

export const fact = (id: number, name: string, extra: Record<string, unknown> = {}) => ({
  link: `sosia:fact/${id}`,
  kind: "skill",
  name,
  summary: null,
  level: null,
  confirmation: "unconfirmed",
  confirmed: false,
  withdrawn: false,
  validFrom: null,
  validTo: null,
  end: extra.validTo ? "known" : "unknown",
  datesRead: false,
  employers: [],
  lastPracticedAt: null,
  evidence: 1,
  held: 0,
  ...extra,
});

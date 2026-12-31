// The twin's status, and what a screen says when the twin does not open
// (rt-40a). One place decides, so no screen takes a twin it cannot read for
// "no twin".
import { ApiError, get, type Busy, type Status } from "../api.ts";

const NOW = "Sosia could not read the twin just now. Nothing was changed. Try again in a moment.";

/** The server's own sentence when it knows why (409): too little room, open elsewhere, busy, not upgraded. */
export const whyNotOpen = (error: unknown): string => (error instanceof ApiError && error.status === 409 ? error.message : NOW);

/** /api/status, where `twin: null` means there is none: while something holds the folder the server cannot say, and that is an error here. */
export async function getStatus<T extends object = object>(): Promise<{ twin: Status | null } & T> {
  const found = await get<{ twin: Status | null; busy?: Busy | null } & T>("/api/status");
  if (!found.twin && found.busy) throw new ApiError(409, "busy", "Another part of Sosia is using the twin. Nothing was changed. Try again in a moment.");
  return found;
}

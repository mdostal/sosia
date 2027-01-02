// What /api/own says (rt-87): who owns the records, a switch that runs, and what going back would lose.

/** The checks of a switch, in the order they pass. */
export const OWN_STEPS = ["backup", "import", "links", "copy", "yours"] as const;
export type OwnStep = (typeof OWN_STEPS)[number];

/** Why it did not happen. `unknown` carries the words as they came. */
export type OwnRefusal =
  | "no_file" | "not_file" | "not_gigradar" | "newer_gigradar" | "own_twin" | "asked_before" | "no_sign" | "proposals" | "links"
  | "import" | "backup" | "no_room" | "busy" | "already" | "no_names" | "closed" | "copy_gone" | "died" | "cut_off" | "unknown";
export interface OwnRefused {
  code: OwnRefusal;
  message: string;
}

export interface OwnView {
  /** "mirror": a copy of what GigRadar holds. */
  mode: "mirror" | "own";
  /** Null for a twin that never was a copy. */
  switchedAt: string | null;
  wayBackUntil: string | null;
  /** True while going back is possible. */
  wayBack: boolean;
  /** False on a paired device: both ways work at the computer Sosia runs on only. */
  here: boolean;
  /** How the last try at this computer ended, when it was refused; gone with the next one and with a restart. */
  refused?: OwnRefused & { what: "own" | "back" };
}
/** While it runs the twin is not opened, so only what runs is said. */
export interface OwnRunning {
  running: { what: "own" | "back" | "elsewhere"; done: OwnStep[] };
}
export type OwnAnswer = OwnView | OwnRunning;

export type OwnInput = { source: string } & ({ gigradar: string } | { neverAsked: true });

/** The lines of POST /api/own: one per check, and one at the end. */
export type OwnLine =
  | { step: OwnStep }
  /** `brokenBefore`: links that led nowhere in GigRadar already; null when it is not known. */
  | { done: true; state: OwnView; brokenBefore: number | null }
  /** `state` is how the twin is now; null when it could not be read. */
  | { done: false; refused: OwnRefused; state: OwnView | null };

export interface WrittenKind {
  kind: "fact" | "document" | "recording" | "suggestion" | "other" | "removed";
  n: number;
  /** A few of their names. */
  names: string[];
}
export interface OwnLost {
  writtenSince: WrittenKind[];
}
export interface OwnGoneBack {
  done: true;
  state: OwnView;
}

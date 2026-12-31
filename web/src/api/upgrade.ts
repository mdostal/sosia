// What the /api/upgrade routes answer (src/app/routes/upgrade.ts).

/** What going back would lose, or lost: numbers only. */
export interface BackReport {
  to: number;
  /** The file it goes back to; its name holds the time of the update. */
  snapshot: string;
  /** The Sosia to install for it. */
  installVersion: string;
  /** `yeses` counts what was taken in automatically too, and `ties` are among the yeses. */
  lost: { yeses: number; noes: number; added: number; recordings: number; heldRecordings: number; ties: number; automatic: number; holds: number };
}

/** GET /api/upgrade/back. Both null: there is nothing to go back to. */
export interface WayBackAnswer {
  goneBack: { format: number; at: string; installVersion: string } | null;
  report: BackReport | null;
  /** The Sosia that runs. */
  version: string;
  /** The only older twin here is from when it was a copy of GigRadar. */
  olderIsCopy?: boolean;
}

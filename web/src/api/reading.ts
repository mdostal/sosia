// Shared types for reading all papers (rt-74, PANT-4869).
// Used by src/app/routes/reading.ts and web/src/parts/ReadPapers.tsx.

export type ReadingStatus = "going" | "stopped" | "limit" | "done";

export type ReadingStopCode =
  | "no_model"
  | "bad_key"
  | "offline"
  | "too_many"
  | "model_not_running"
  | "unknown_model"
  | "not_signed_in"
  | "unsafe_tools"
  | "failed"
  | "incomplete"
  | "write_problem";

export type SourceKindId = "resumes" | "linkedin" | "site" | "certificates" | "said" | "notes";

export interface ReadingModelInfo {
  /** Plain-word destination label: e.g. "your Claude", "the model on this computer", "OpenAI". */
  who: string;
  /** True when the chosen model runs on this computer (Ollama or local address). */
  here: boolean;
  provider: string;
  model: string;
}

export interface ReadingCertPaper {
  name: string;
  /** True when the certificate's own paper is on file but held (never leaks the held paper's name). */
  held: boolean;
}

export interface ReadingSourceKind {
  id: SourceKindId;
  /** Total items of this kind in the twin (for `said`, recordings plus transcripts). */
  in: number;
  /** Already read (by the model, or by code for LinkedIn). */
  read: number;
  /** Waiting to be read (excluding held, close versions, and unlooked papers). */
  notRead: number;
  /** Held papers of this kind (count only, never names). */
  held: number;
  /** Close versions of this kind skipped by family deduplication. */
  close: number;
  /** True for LinkedIn export (taken line by line without sending to a model). */
  byLine?: boolean;
  /** Certificates without a free paper on file (`paperOf` returned `null` or `"held"`). */
  missingPapers?: ReadingCertPaper[];
}

export interface ReadingPaperItem {
  link: string;
  name: string;
  kind: SourceKindId;
  read: boolean;
}

export interface ReadingCloseVersion {
  link: string;
  name: string;
  kind: SourceKindId;
  /** Name of the longer or already-read non-held paper in the same family. */
  closeOf: string;
}

export interface ReadingFailedPaper {
  link: string;
  name: string;
  kind: SourceKindId;
  reason: string;
}

export interface ReadingReceipt {
  /** Mirrors `PASSES_OPEN`: while false, `takenIn` is null and the first receipt link is omitted. */
  passesOpen: boolean;
  /** Lines taken in automatically when passes are open, or null while passes are shut. */
  takenIn: number | null;
  /** Open questions / suggestions waiting for the owner. */
  questions: number;
  /** Facts backed by one source so far. */
  oneSource: number;
}

export interface ReadingFound {
  jobs: number;
  tech: number;
}

export interface ReadingLook {
  going: boolean;
  looked: number;
  all: number;
}

export interface ReadingStateAnswer {
  state: ReadingStatus;
  byOwner: boolean;
  read: number;
  left: number;
  held: number;
  close: number;
  msPerPaper: number | null;
  stopped: string | null;
}

export interface ReadingView extends ReadingStateAnswer {
  mode: "own" | "mirror";
  hasStarted: boolean;
  restarted: boolean;
  stopCode: ReadingStopCode | null;
  nextRetryAt: string | null;
  followOn: boolean;
  runBase: number;
  /** Papers not yet looked at by `checkPapers`. */
  unlooked: number;
  look: ReadingLook;
  /** Chosen model info, or null when no model is saved. */
  model: ReadingModelInfo | null;
  /** Name of a non-held paper currently being read, or null. */
  current: string | null;
  found: ReadingFound;
  receipt: ReadingReceipt;
  kinds: ReadingSourceKind[];
  /** Non-held papers: waiting first in reading order, then already read. */
  goes: ReadingPaperItem[];
  /** Non-held close versions offered to read one by one if the owner wants. */
  closeVersions: ReadingCloseVersion[];
  /** Non-held papers that could not be read in this run, with plain-word reasons. */
  failed: ReadingFailedPaper[];
}

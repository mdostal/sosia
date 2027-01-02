// Types for listing and taking pages from the owner's website (story rt-69),
// shared by src/app/routes/pages.ts and the window (rt-70).

export interface ListedPage {
  url: string;
  title: string | null;
  /** True when a page of this address is a paper of the twin already (rt-70). Left out otherwise. */
  onFile?: true;
}

/** Why an address was left out; explained in src/material/page-list.ts. */
export type LeftOutReason = "limit" | "time" | "failed" | "unreadable" | "not followed" | "www twin" | "other host" | "refused";

/** POST /api/pages/list { url } */
export interface PagesListAnswer {
  list: string;
  pages: ListedPage[];
  /** False means: Sosia knows of no page it left out. */
  cut: boolean;
  /** What it left out or did not look at, counted by reason. Empty when `cut` is false. */
  leftOut: Partial<Record<LeftOutReason, number>>;
}

export interface AddedPage {
  as: "document";
  link: string;
  id: number;
  name: string;
  url: string;
  fetchedAt: string;
  added: boolean;
  lines: number;
  pages: number | null;
  note: "pictures only" | "no text" | null;
  text: string;
}

export interface FailedPage {
  url: string;
  reason: string;
}

/** POST /api/pages/take { list, urls } */
export interface PagesTakeAnswer {
  added: AddedPage[];
  failed: FailedPage[];
}

// Types for listing and taking pages from the owner's website (story rt-69),
// shared by src/app/routes/pages.ts and the window (rt-70).

export interface ListedPage {
  url: string;
  title: string | null;
}

/** POST /api/pages/list { url } */
export interface PagesListAnswer {
  list: string;
  pages: ListedPage[];
  /** True when there are, or may be, more pages than these: a limit was reached, or a sitemap could not be read to its end. */
  cut: boolean;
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

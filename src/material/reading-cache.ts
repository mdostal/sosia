// Zero-dependency hook so `src/forget-twin.ts` (which must not import anything
// that opens a twin folder) can clear in-memory reading state when a document
// is forgotten.

const clearers: Array<(home: string) => void> = [];

/** Registers a handler called whenever a document is forgotten in a twin folder. */
export function registerReadingCacheClearer(clearer: (home: string) => void): void {
  if (!clearers.includes(clearer)) clearers.push(clearer);
}

/** Notifies registered reading caches that a document was forgotten in `home`. */
export function notifyReadingForgot(home: string): void {
  for (const clear of clearers) {
    try {
      clear(home);
    } catch {
      // Never abort forgetting if an in-memory cache hook fails.
    }
  }
}

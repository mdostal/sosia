// The date rule of automatic acceptance, on its own so that cards can use the same one later (rt-64).

export interface AgreedDate {
  /** What every source that gives a date says together, or null. */
  at: string | null;
  /** They name different years: the date stays open for the owner. */
  open: boolean;
}

/**
 * March and May 2019 share "2019". 2018 and 2019 share nothing, so the date stays out and nobody picks a side.
 * `need`: how many distinct sources have to give a date before it counts.
 */
export function agreedDate(given: ReadonlyArray<{ identity: string; at: string | null }>, need: number): AgreedDate {
  const dated = given.filter((one): one is { identity: string; at: string } => one.at !== null);
  if (!dated.length) return { at: null, open: false };
  let shared = dated[0]!.at.split("-");
  for (const { at } of dated) {
    const parts = at.split("-"), end = shared.findIndex((part, i) => part !== parts[i]);
    if (end >= 0) shared = shared.slice(0, end);
  }
  if (!shared.length) return { at: null, open: true };
  return { at: new Set(dated.map((one) => one.identity)).size >= need ? shared.join("-") : null, open: false };
}

// Which part of Settings stands in which group (rt-87). One table: the menu and every old address read it, and so does
// the test. The names and what stands under them are in states.ts.
import type { SettingsGroup } from "./states.ts";

/** In the order they stand on a phone. `automatic` is the whole part; its heading has an id of its own. */
export const SECTIONS: ReadonlyArray<{ id: string; group: SettingsGroup; heading?: string }> = [
  { id: "who", group: "who" },
  { id: "your-sides", group: "you" },
  { id: "cards-shown", group: "you" },
  { id: "who-may-see", group: "see" },
  { id: "public-copy", group: "see" },
  { id: "neighbours", group: "see" },
  { id: "other-devices", group: "see" },
  { id: "automatic", group: "records", heading: "automatic-h" },
  { id: "own-records", group: "records" },
  { id: "automatic-backups", group: "records" },
  { id: "back-up", group: "records" },
  { id: "way-back", group: "records" },
  { id: "light-and-dark", group: "app" },
  { id: "updates", group: "app" },
  { id: "desktop", group: "app" },
  { id: "opening-again", group: "app" },
];

export const GROUPS: readonly SettingsGroup[] = ["who", "you", "see", "records", "app"];

const sectionOf = (id: string | null | undefined) => SECTIONS.find((section) => section.id === id);

/** The group an address opens: of its section, or the group it names itself; null for none, or one that is not known. */
export const groupAt = (section: string | null | undefined, group?: string | null): SettingsGroup | null => sectionOf(section)?.group ?? GROUPS.find((one) => one === group) ?? null;

/** The id of the heading the focus lands on. */
export const headingOf = (section: string | null | undefined): string | null => {
  const found = sectionOf(section);
  return found ? (found.heading ?? found.id) : null;
};

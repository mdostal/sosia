// Which part of Settings stands in which group, and that every address there ever was still opens it (rt-87).
import { describe, expect, it } from "vitest";

import { GROUPS, groupAt, headingOf, SECTIONS } from "../parts/settings-groups.ts";
import { SETTINGS_GROUP_WORDS } from "../parts/states.ts";
import { readRoute, settingsGroupHref, settingsHref } from "../route.ts";

const TABLE: Array<[string, string]> = [
  ["who", "who"],
  ["your-sides", "you"],
  ["cards-shown", "you"],
  ["who-may-see", "see"],
  ["public-copy", "see"],
  ["neighbours", "see"],
  ["other-devices", "see"],
  ["automatic", "records"],
  ["automatic-backups", "records"],
  ["back-up", "records"],
  ["way-back", "records"],
  ["light-and-dark", "app"],
  ["updates", "app"],
  ["desktop", "app"],
  ["opening-again", "app"],
];

describe("the groups of Settings", () => {
  it.each(TABLE)("#/settings#%s opens %s, both ways it can be written", (id, group) => {
    for (const address of [settingsHref(id), `#/settings?section=${id}`]) {
      const route = readRoute(address);
      expect(route).toEqual({ screen: "settings", section: id });
      expect(groupAt(id)).toBe(group);
      expect(headingOf(id)).toBe(id === "automatic" ? "automatic-h" : id);
    }
  });

  it("hold every part once, and no other", () => {
    const ids = SECTIONS.map((section) => section.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.filter((id) => id !== "own-records").sort()).toEqual(TABLE.map(([id]) => id).sort());
    expect(new Set(SECTIONS.map((section) => section.group))).toEqual(new Set(GROUPS));
  });

  it("have an address and words each, and an address nobody knows opens none", () => {
    for (const group of GROUPS) {
      expect(readRoute(settingsGroupHref(group))).toEqual({ screen: "settings", group });
      expect(groupAt(null, group)).toBe(group);
      expect(SETTINGS_GROUP_WORDS[group].name).not.toBe("");
    }
    expect(groupAt("made-up")).toBeNull();
    expect(groupAt(null, "made-up")).toBeNull();
    expect(headingOf("made-up")).toBeNull();
    expect(readRoute("#/settings")).toEqual({ screen: "settings" });
  });
});

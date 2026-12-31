// Light or dark for the window (PANT-4406). Kept in the twin's folder, as the
// window's own storage changes with its port at every start. "system" is no
// file at all: the window follows the computer.
import fs from "node:fs";
import path from "node:path";

import { THEME_FILE } from "./home.ts";

export const THEMES = ["system", "light", "dark"] as const;
export type Theme = (typeof THEMES)[number];

/** The theme chosen in Settings; "system" when none was, or the file says something else. */
export function themeOf(home: string): Theme {
  try {
    const said = fs.readFileSync(path.join(home, THEME_FILE), "utf8").trim();
    return said === "light" || said === "dark" ? said : "system";
  } catch {
    return "system";
  }
}

export function setTheme(home: string, theme: Theme): Theme {
  const file = path.join(home, THEME_FILE);
  if (theme === "system") {
    fs.rmSync(file, { force: true });
    return theme;
  }
  fs.mkdirSync(home, { recursive: true, mode: 0o700 });
  const temp = `${file}.tmp`;
  fs.writeFileSync(temp, `${theme}\n`, { mode: 0o600 });
  fs.renameSync(temp, file);
  return theme;
}

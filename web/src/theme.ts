// Light or dark (PANT-4406). The choice is kept in the twin's folder (GET, PUT /api/theme), as this
// window's own storage changes with its port. "system" leaves <html> without data-theme, so tokens.css
// follows the computer.
export type Theme = "system" | "light" | "dark";

export function applyTheme(theme: Theme, root: HTMLElement = document.documentElement): void {
  if (theme === "light" || theme === "dark") root.dataset.theme = theme;
  else delete root.dataset.theme;
}

type Turning = { finished: Promise<void> };

/** The switch in Settings (`theme-switch` in motion.yaml): the other theme is drawn over this one along one edge. Without View Transitions it changes at once. */
export function switchTheme(theme: Theme, root: HTMLElement = document.documentElement): void {
  const doc = document as Document & { startViewTransition?: (change: () => void) => Turning };
  if (typeof doc.startViewTransition !== "function") return applyTheme(theme, root);
  root.classList.add("mo-turning");
  const turn = doc.startViewTransition(() => applyTheme(theme, root));
  void turn.finished.finally(() => root.classList.remove("mo-turning"));
}

// The less-motion choice kept in this browser. The switch for it belongs to Settings;
// until then it can be set by hand, and the computer's own setting always counts.
export const MOTION_KEY = "sosia-motion";

export function applyMotionChoice(root: HTMLElement = document.documentElement): void {
  const choice = localStorage.getItem(MOTION_KEY);
  if (choice === "reduce" || choice === "full") root.dataset.motion = choice;
  else delete root.dataset.motion;
}

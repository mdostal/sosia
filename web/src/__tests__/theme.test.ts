// Light or dark on <html> (PANT-4406), and the theme-switch movement of motion.yaml around it.
import { afterEach, describe, expect, it, vi } from "vitest";

import { applyTheme, switchTheme } from "../theme.ts";

const root = document.documentElement;
afterEach(() => {
  delete root.dataset.theme;
  root.classList.remove("mo-turning");
  delete (document as { startViewTransition?: unknown }).startViewTransition;
});

describe("theme", () => {
  it("sets light or dark on <html>, and system takes it away so the computer decides", () => {
    applyTheme("dark");
    expect(root.dataset.theme).toBe("dark");
    applyTheme("light");
    expect(root.dataset.theme).toBe("light");
    applyTheme("system");
    expect(root.dataset.theme).toBeUndefined();
  });

  it("without view transitions, changes at once", () => {
    switchTheme("dark");
    expect(root.dataset.theme).toBe("dark");
    expect(root.classList.contains("mo-turning")).toBe(false);
  });

  it("with view transitions, turns while the switch runs and stops turning after", async () => {
    let finish!: () => void;
    const finished = new Promise<void>((r) => (finish = r));
    const start = vi.fn((change: () => void) => {
      expect(root.classList.contains("mo-turning")).toBe(true);
      change();
      return { finished };
    });
    (document as { startViewTransition?: unknown }).startViewTransition = start;
    switchTheme("light");
    expect(start).toHaveBeenCalledOnce();
    expect(root.dataset.theme).toBe("light");
    finish();
    await finished;
    await Promise.resolve();
    expect(root.classList.contains("mo-turning")).toBe(false);
  });
});

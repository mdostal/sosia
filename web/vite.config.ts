// The window: React, built to plain files that src/app/server.ts hands out.
// It loads nothing from outside: fonts, pictures and code all come from dist/.
import fs from "node:fs";
import { createRequire } from "node:module";

import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vitest/config";

import pkg from "./package.json" with { type: "json" };

/**
 * The brand fonts are OFL-1.1, which asks for the licence to go with them:
 * dist/assets/OFL.txt, beside the woff2 files, holds the licence of every
 * @fontsource package the window depends on.
 */
function fontLicences(): Plugin {
  const require = createRequire(import.meta.url);
  return {
    name: "sosia-font-licences",
    generateBundle() {
      const fonts = Object.keys(pkg.dependencies).filter((name) => name.startsWith("@fontsource/"));
      const source = fonts.map((name) => `${name}\n\n${fs.readFileSync(require.resolve(`${name}/LICENSE`), "utf8").trim()}\n`).join("\n\n");
      this.emitFile({ type: "asset", fileName: "assets/OFL.txt", source });
    },
  };
}

export default defineConfig({
  plugins: [react(), fontLicences()],
  base: "/",
  build: { outDir: "dist", emptyOutDir: true, assetsDir: "assets", assetsInlineLimit: 0 },
  server: { fs: { allow: [".", "../.pHive/brand"] } },
  test: { environment: "happy-dom", include: ["src/**/*.test.{ts,tsx}"], setupFiles: ["src/test-setup.ts"] },
});

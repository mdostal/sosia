// The core's tests. The window has its own, in web/ (npm test -w web).
import { defineConfig } from "vitest/config";

// 20 s a test, not 5: many tests write real SQLite files, and on a busy computer 5 s ran out with nothing wrong.
export default defineConfig({ test: { include: ["src/**/*.test.ts"], testTimeout: 20_000, hookTimeout: 20_000 } });

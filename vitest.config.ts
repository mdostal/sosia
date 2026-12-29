// The core's tests. The window has its own, in web/ (npm test -w web).
import { defineConfig } from "vitest/config";

export default defineConfig({ test: { include: ["src/**/*.test.ts"] } });

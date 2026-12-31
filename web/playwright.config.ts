import { defineConfig, devices } from "@playwright/test";

// One small suite, kept light: two workers, no GPU (PANT-1764).
export default defineConfig({
  testDir: "e2e",
  workers: 2,
  fullyParallel: true,
  forbidOnly: true,
  retries: 0,
  reporter: [["list"]],
  timeout: 30_000,
  use: { trace: "off", launchOptions: { args: ["--disable-gpu"] } },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});

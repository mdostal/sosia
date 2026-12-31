import { defineConfig, devices } from "@playwright/test";

// One small suite, kept light: two workers, no GPU (PANT-1764).
export default defineConfig({
  testDir: "e2e",
  workers: 2,
  fullyParallel: true,
  forbidOnly: true,
  retries: 0,
  reporter: [["list"]],
  // These end a test that hangs. They do not measure speed: the tests that do have their own numbers.
  // Several projects are checked on the same computer at once, so an ordinary step can take seconds.
  timeout: 90_000,
  expect: { timeout: 20_000 },
  use: { trace: "off", launchOptions: { args: ["--disable-gpu"] } },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});

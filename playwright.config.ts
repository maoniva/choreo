import { defineConfig, devices } from "@playwright/test";

// The page in the engines of the Mac and iPhone apps (WebKit) and of Chrome, on a phone and on a wide screen.
const wide = { viewport: { width: 1440, height: 900 } };
export default defineConfig({
  testDir: "test/browser",
  outputDir: "node_modules/.browser-tests",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 4 : 6,
  timeout: 20_000,
  expect: { timeout: 8_000 },
  reporter: "list",
  // A trace of each test takes about a fifth of the processor's time, and GitHub keeps none of them: there only a second try has one.
  use: { trace: process.env.CI ? "on-first-retry" : "retain-on-failure", screenshot: "only-on-failure" },
  projects: [
    { name: "phone-webkit", use: devices["iPhone 15"] },
    { name: "phone-chromium", use: devices["Pixel 7"] },
    { name: "wide-webkit", use: { ...devices["Desktop Safari"], ...wide } },
    { name: "wide-chromium", use: { ...devices["Desktop Chrome"], ...wide } },
  ],
});

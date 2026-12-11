import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 3100);

/** §16 checklist at a 360 px viewport. Run `pnpm build` first; the tests use the production server (service worker on). */
export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    ...devices["Pixel 5"],
    viewport: { width: 360, height: 780 },
    timezoneId: "Africa/Douala",
    locale: "en-GB",
    trace: "retain-on-failure",
  },
  projects: [{ name: "mobile-360", use: { browserName: "chromium", channel: process.env.PW_CHANNEL } }],
  webServer: {
    command: `pnpm start -p ${PORT}`,
    port: PORT,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});

import { defineConfig } from "@playwright/test";

/** Checks the built site (out/): run `pnpm build` first. */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  reporter: [["list"]],
  use: { baseURL: "http://localhost:3098", browserName: "chromium", channel: process.env.PW_CHANNEL, viewport: { width: 360, height: 780 }, locale: "en-GB" },
  webServer: { command: "node scripts/serve.mjs 3098", port: 3098, reuseExistingServer: !process.env.CI },
});

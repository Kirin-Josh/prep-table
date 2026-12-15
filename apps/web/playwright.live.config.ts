import { readFileSync } from "node:fs";
import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

/**
 * §16 M2 checks against the real Appwrite project in .env.local: two devices, offline edits,
 * two accounts. Opt-in (`pnpm e2e:live`): it talks to the network and uses two test users.
 * Build first with .env.local present (`pnpm build`).
 */
for (const line of readFileSync(new URL("./.env.local", import.meta.url), "utf8").split(/\r?\n/)) {
  const m = /^([A-Z_]+)=(.*)$/.exec(line.trim());
  if (m && !process.env[m[1]!]) process.env[m[1]!] = m[2]!;
}

const PORT = 3200;

export default defineConfig({
  ...base,
  testDir: "./e2e-live",
  timeout: 120_000,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  use: {
    ...base.use,
    baseURL: `http://localhost:${PORT}`,
    storageState: { cookies: [], origins: [{ origin: `http://localhost:${PORT}`, localStorage: [{ name: "intro", value: "done" }] }] },
  },
  webServer: { command: `pnpm start -p ${PORT}`, port: PORT, reuseExistingServer: false, timeout: 120_000 },
});

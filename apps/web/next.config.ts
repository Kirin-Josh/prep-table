import { randomUUID } from "node:crypto";
import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";
import withSerwistInit from "@serwist/next";

/** Every app route is precached so the whole app works offline after the first visit. */
const ROUTES = ["/week", "/plan", "/plan/edit", "/exam", "/exam/new", "/deadlines", "/add", "/setup", "/settings", "/profile", "/notes"];
const revision = randomUUID();

const withSerwist = withSerwistInit({
  swSrc: "sw.ts",
  swDest: "public/sw.js",
  disable: process.env.NODE_ENV === "development",
  // Never reload when the connection comes back: on patchy networks that would wipe half-filled forms.
  // The app is local-first; lib/sync reacts to the `online` event instead.
  reloadOnOnline: false,
  additionalPrecacheEntries: ROUTES.map((url) => ({ url, revision })),
});

const withNextIntl = createNextIntlPlugin({
  requestConfig: "./i18n/request.ts",
  // Precompiled ICU messages: no message parser shipped to the browser (§12 JS budget).
  experimental: { messages: { path: "./messages", format: "json", locales: "infer", precompile: true } },
});

const nextConfig: NextConfig = {
  reactStrictMode: true,
  transpilePackages: ["@timetable/core"],
  poweredByHeader: false,
  // For hosting as plain files (out/). `next start`, which the browser tests use, needs the normal build.
  output: process.env.STATIC_EXPORT === "1" ? "export" : undefined,
};

export default withSerwist(withNextIntl(nextConfig));

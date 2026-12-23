/// <reference lib="webworker" />
import { defaultCache } from "@serwist/next/worker";
import type { PrecacheEntry, SerwistGlobalConfig } from "serwist";
import { Serwist } from "serwist";

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}

declare const self: ServiceWorkerGlobalScope;

/** Keep in step with ROUTES in next.config.ts (they are precached). */
const APP_ROUTES = ["/week", "/plan", "/plan/edit", "/exam", "/exam/new", "/deadlines", "/add", "/setup", "/settings", "/profile", "/notes"];

/**
 * The defaults also keep answers from other servers for an hour: here that is the student's account, their
 * synced rows and AI answers, readable after signing out and served stale on slow networks. Requests to
 * other servers must not go through this worker at all, so both rules that match them are left out.
 */
const OTHER_SERVERS = "cross-origin";
const runtimeCaching = defaultCache.filter(
  ({ matcher, handler }) => String(matcher) !== "/.*/i" && (handler as { cacheName?: string }).cacheName !== OTHER_SERVERS,
);

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  precacheOptions: { ignoreURLParametersMatching: [/.*/] },
  skipWaiting: true,
  clientsClaim: true,
  // Off: everything is precached, and an offline preload rejection can abort navigations.
  navigationPreload: false,
  runtimeCaching,
  // Navigations go network-first; offline, each app route falls back to its own precached shell
  // (also for routes never visited online), anything else to the week view.
  fallbacks: {
    entries: [
      ...APP_ROUTES.map((route) => ({
        url: route,
        matcher: ({ request }: { request: Request }) => request.destination === "document" && new URL(request.url).pathname === route,
      })),
      { url: "/week", matcher: ({ request }: { request: Request }) => request.destination === "document" },
    ],
  },
});

serwist.addEventListeners();

// Copies that earlier versions kept.
self.addEventListener("activate", (event) => event.waitUntil(caches.delete(OTHER_SERVERS)));

// ---------- Web Push (§9.2) ----------

interface PushPayload {
  title: string;
  body?: string;
  url?: string;
  tag?: string;
}

self.addEventListener("push", (event) => {
  let data: PushPayload = { title: "Preptablo" };
  try {
    data = { ...data, ...(event.data?.json() as PushPayload) };
  } catch {
    if (event.data) data.body = event.data.text();
  }
  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      tag: data.tag,
      data: { url: data.url ?? "/week" },
      icon: "/icons/preptablo-192.png",
      badge: "/icons/preptablo-badge-96.png",
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL((event.notification.data as { url?: string } | null)?.url ?? "/week", self.location.origin).href;
  event.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const w of wins) {
        if (new URL(w.url).origin === self.location.origin) {
          await w.focus();
          if ("navigate" in w) await w.navigate(url).catch(() => undefined);
          return;
        }
      }
      await self.clients.openWindow(url);
    })(),
  );
});

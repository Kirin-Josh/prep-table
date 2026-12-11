/**
 * Sync (§5) — M2. Local writes already go to Dexie + the outbox (lib/db/repo.ts).
 * This module will drain the outbox to Appwrite and pull remote changes when signed in.
 * Triggers are wired now so M2 only has to fill in `runSync`.
 */
import { db } from "../db/db";

const FIVE_MINUTES = 5 * 60_000;

/** True once the user is signed in (M2). */
async function isSignedIn(): Promise<boolean> {
  return false;
}

let running: Promise<void> | null = null;

export function runSync(): Promise<void> {
  running ??= (async () => {
    try {
      if (!navigator.onLine || !(await isSignedIn())) return;
      // M2: push outbox in order (upsert by id, retry with backoff), then pull updatedAt > meta.lastPulledAt.
      void db.outbox;
    } finally {
      running = null;
    }
  })();
  return running;
}

/** Wires the §5 triggers: app start, online, tab focus, every 5 minutes. Returns a cleanup. */
export function startSync(): () => void {
  const kick = () => void runSync();
  const onVisible = () => document.visibilityState === "visible" && kick();
  kick();
  window.addEventListener("online", kick);
  document.addEventListener("visibilitychange", onVisible);
  const timer = setInterval(kick, FIVE_MINUTES);
  return () => {
    window.removeEventListener("online", kick);
    document.removeEventListener("visibilitychange", onVisible);
    clearInterval(timer);
  };
}

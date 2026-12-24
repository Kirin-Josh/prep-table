/**
 * Sync triggers (§5): app start, sign-in, `online`, tab focus, and every 5 minutes while open.
 * Signed out (or no Appwrite project configured) this does nothing and loads no SDK code.
 */
import { accountsEnabled } from "../appwrite/config";
import { getAccount, getSyncState, syncOnce } from "./engine";
import { db } from "../db/db";

const FIVE_MINUTES = 5 * 60_000;
const REMINDER_TABLES = ["classes", "tasks", "profile"];

let tail: Promise<void> = Promise.resolve();
let queued: Promise<void> | null = null;
let queuedForce = false;

/**
 * Runs a sync after the current one, if any. At most one run is going and one is queued:
 * calls made while a run is queued share it, and it starts only after they were made,
 * so it sees their changes. `force` skips the retry wait (the "Sync now" button, sign-in).
 */
export function runSync(force = false): Promise<void> {
  queuedForce ||= force;
  if (queued) return queued;
  // `.then` callbacks always run later, so `queued` is set before the run starts.
  queued = tail.then(async () => {
    const f = queuedForce;
    queuedForce = false;
    queued = null; // calls from here on queue the next run
    await once(f);
  });
  tail = queued;
  return queued;
}

async function once(force: boolean): Promise<void> {
  try {
    if (!accountsEnabled || !navigator.onLine) return;
    const me = await getAccount();
    if (!me) return;
    if (force) await db.meta.put({ key: "sync", value: { ...(await getSyncState()), retryAt: 0 } });
    const { appwriteRemote } = await import("../appwrite/remote");
    // A class, deadline or setting about to go up: the server works out this student's reminders again.
    const remindersChanged = (await db.outbox.where("table").anyOf(REMINDER_TABLES).count()) > 0;
    const result = await syncOnce(appwriteRemote, me);
    if (result === "ok" && remindersChanged && ((await db.meta.get("push"))?.value as { userId?: string } | undefined)?.userId === me.userId) {
      const { callBilling } = await import("../billing");
      await callBilling({ action: "plan" }).catch(() => {}); // the hourly plan catches up
    }
    const { startTrial } = await import("../billing");
    await startTrial(me.userId).catch(() => {}); // asked again at the next sync
    const { refreshPlus } = await import("../plan");
    await refreshPlus(me.userId).catch(() => {}); // the copy on this device stays until the next try
    const { refreshAdult } = await import("../age");
    await refreshAdult(me.userId).catch(() => {});
  } catch {
    // Never let a sync problem reach the UI as an error; state is in meta "sync".
  }
}

/** Wires the triggers. Returns a cleanup. */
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

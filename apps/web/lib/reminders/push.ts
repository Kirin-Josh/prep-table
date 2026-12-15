/**
 * Reminders with the app closed (SPEC §10.2): this device's push subscription, kept by the `billing`
 * function, which sends due reminders every minute. Needs an account and NEXT_PUBLIC_VAPID_PUBLIC_KEY.
 * Loaded on demand by Settings.
 */
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "../db/db";

export const VAPID_PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";

interface PushCopy {
  userId: string;
  endpoint: string;
}

export function pushSupported(): boolean {
  return Boolean(VAPID_PUBLIC_KEY) && typeof navigator !== "undefined" && "serviceWorker" in navigator && typeof window !== "undefined" && "PushManager" in window && "Notification" in window;
}

/** On for this account on this device (as last set here), live. */
export function usePushOn(userId: string | undefined): boolean {
  return useLiveQuery(async () => {
    const copy = (await db.meta.get("push"))?.value as PushCopy | undefined;
    return Boolean(userId && copy?.userId === userId);
  }, [userId], false);
}

export type PushProblem = "denied" | "failed";

/** Asks for permission, subscribes this device and tells the function. */
export async function enablePush(userId: string): Promise<PushProblem | null> {
  if ((await Notification.requestPermission()) !== "granted") return "denied";
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub =
      (await reg.pushManager.getSubscription()) ??
      (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromBase64Url(VAPID_PUBLIC_KEY) }));
    const { callBilling } = await import("../billing");
    await callBilling({ action: "subscribe", subscription: sub.toJSON() });
    await db.meta.put({ key: "push", value: { userId, endpoint: sub.endpoint } satisfies PushCopy });
    return null;
  } catch {
    return "failed";
  }
}

/** Stops reminders on this device. Also on sign-out. Best effort towards the function. */
export async function disablePush(): Promise<void> {
  await db.meta.delete("push");
  if (!("serviceWorker" in navigator)) return;
  const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
  if (!sub) return;
  const { callBilling } = await import("../billing");
  await callBilling({ action: "unsubscribe", subscription: { endpoint: sub.endpoint } }).catch(() => {});
  await sub.unsubscribe().catch(() => {});
}

function fromBase64Url(s: string): Uint8Array<ArrayBuffer> {
  const b = atob((s + "=".repeat((4 - (s.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(b.length));
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}

import { dueReminders, reminderKey, type DueReminder } from "@timetable/core";
import { db } from "../db/db";
import { getProfile } from "../db/repo";

export const CHECK_EVERY_MS = 20_000;
const KEEP_SENT_MS = 3 * 86_400_000;

/**
 * Reminders due now that this device has not shown yet. Marks them as shown in the local
 * reminder log (meta keys "sent:<kind>:<refId>:<occurrence>") inside one transaction, so two
 * open tabs never alert twice.
 */
export async function takeDueReminders(now = Date.now()): Promise<DueReminder[]> {
  return db.transaction("rw", [db.profile, db.classes, db.tasks, db.meta], async () => {
    const profile = await getProfile();
    const [classes, tasks] = await Promise.all([
      db.classes.filter((c) => c.deletedAt === null).toArray(),
      db.tasks.filter((t) => t.deletedAt === null && !t.done).toArray(),
    ]);
    const due = dueReminders({ classes, tasks, leadMinutes: profile.leadMinutes, timeZone: profile.timeZone, now });
    const fresh: DueReminder[] = [];
    for (const r of due) {
      const key = `sent:${reminderKey(r)}`;
      if (await db.meta.get(key)) continue;
      await db.meta.put({ key, value: now });
      fresh.push(r);
    }
    return fresh;
  });
}

export async function pruneSentLog(now = Date.now()): Promise<void> {
  await db.meta
    .where("key")
    .startsWith("sent:")
    .filter((m) => typeof m.value === "number" && now - m.value > KEEP_SENT_MS)
    .delete();
}

// ---------- Sound ----------

let audio: AudioContext | null = null;

/** Browsers only allow audio after a user gesture: call this from one (done once in ReminderRunner). */
export function unlockAudio(): void {
  try {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    audio ??= new Ctor();
    if (audio.state === "suspended") void audio.resume();
  } catch {}
}

/** Short two-tone beep (Web Audio). */
export function beep(): void {
  try {
    unlockAudio();
    if (!audio) return;
    const t0 = audio.currentTime;
    for (const [i, freq] of [880, 1175].entries()) {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      const s = t0 + i * 0.18;
      gain.gain.setValueAtTime(0.0001, s);
      gain.gain.exponentialRampToValueAtTime(0.25, s + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, s + 0.16);
      osc.connect(gain).connect(audio.destination);
      osc.start(s);
      osc.stop(s + 0.17);
    }
  } catch {}
}

// ---------- System notification (when permission was given) ----------

export type NotifyState = "granted" | "denied" | "default" | "unsupported";

export function notificationState(): NotifyState {
  if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
  return Notification.permission as NotifyState;
}

export async function requestNotifications(): Promise<NotifyState> {
  if (notificationState() === "unsupported") return "unsupported";
  try {
    return (await Notification.requestPermission()) as NotifyState;
  } catch {
    return notificationState();
  }
}

/** Shows a system notification through the service worker, if allowed. Returns whether it did. */
export async function showSystemNotification(title: string, body: string, tag: string, url = "/week"): Promise<boolean> {
  if (notificationState() !== "granted" || !("serviceWorker" in navigator)) return false;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg) return false;
    await reg.showNotification(title, { body, tag, data: { url }, icon: "/icons/preptable-192.png", badge: "/icons/preptable-badge-96.png" });
    return true;
  } catch {
    return false;
  }
}

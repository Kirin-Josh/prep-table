/**
 * Reminders with the app closed (SPEC §10.2). This function runs every minute on Appwrite's schedule: for each
 * student with a push subscription it works out what is due with the app's own rules (`dueReminders`), logs
 * each reminder once (a row per reminder, so a slow minute or a retry never sends twice), then sends it to
 * every device the student turned reminders on for. Also: the day before Plus ends.
 *
 * It lives in `billing` because the free Appwrite plan allows two functions.
 */
import { dueReminders, plusEndingPush, plusUntil, reminderPush, type Class, type PushMessage, type Task } from "@timetable/core";

export interface PushSubscriptionRow {
  id: string;
  userId: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface StudentData {
  timeZone: string;
  leadMinutes: number;
  locale: "en" | "fr";
  classes: Class[];
  tasks: Task[];
  entitlements: { startsAt: number; expiresAt: number }[];
}

export interface ReminderStore {
  subscriptions(): Promise<PushSubscriptionRow[]>;
  /** null: no profile (never synced); nothing to remind. */
  student(userId: string, now: number): Promise<StudentData | null>;
  /** false if this reminder was already logged (sent before). */
  logOnce(userId: string, key: string, now: number): Promise<boolean>;
  deleteSubscription(id: string): Promise<void>;
  /** Drops log rows older than `before` (reminders that can't come round again). */
  pruneLog(before: number): Promise<void>;
}

/** The push service's HTTP status. 404 and 410: the device unsubscribed. */
export type SendPush = (sub: PushSubscriptionRow, message: PushMessage) => Promise<number>;

export interface ReminderDeps {
  store: ReminderStore;
  send: SendPush;
  now: () => number;
  log: (msg: string) => void;
  /** PLUS_FOR_ALL: everyone has Plus during launch, so nobody's ends. */
  plusForAll: boolean;
}

const DAY = 86_400_000;

export async function sendReminders(d: ReminderDeps): Promise<{ sent: number; students: number }> {
  const now = d.now();
  const byUser = new Map<string, PushSubscriptionRow[]>();
  for (const s of await d.store.subscriptions()) byUser.set(s.userId, [...(byUser.get(s.userId) ?? []), s]);

  let sent = 0;
  for (const [userId, subs] of byUser) {
    try {
      const me = await d.store.student(userId, now);
      if (!me) continue;
      const messages = dueReminders({ classes: me.classes, tasks: me.tasks, leadMinutes: me.leadMinutes, timeZone: me.timeZone, now }).map((r) =>
        reminderPush(r, me.locale, me.timeZone),
      );
      const until = plusUntil(me.entitlements, now);
      if (!d.plusForAll && until > now && until - now <= DAY) messages.push(plusEndingPush(me.locale, until));

      for (const m of messages) {
        if (!(await d.store.logOnce(userId, m.tag, now))) continue;
        for (const s of subs) {
          const status = await d.send(s, m).catch((e: unknown) => {
            d.log(`push failed for ${s.id}: ${e instanceof Error ? e.message : String(e)}`);
            return 0;
          });
          if (status === 404 || status === 410) await d.store.deleteSubscription(s.id);
          else if (status >= 200 && status < 300) sent++;
        }
      }
    } catch (e) {
      // One student's bad data never stops the others.
      d.log(`reminders failed for ${userId}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  // Once an hour is plenty: a class's log row matters for a day, a deadline's until it's due.
  if (new Date(now).getUTCMinutes() === 0) await d.store.pruneLog(now - 3 * DAY).catch(() => {});
  return { sent, students: byUser.size };
}

/**
 * Reminders with the app closed (SPEC §10.2), in two steps, so the every-minute timer costs almost no
 * database reads (the free Appwrite plan allows 500,000 a month):
 *
 * - **Plan** (once an hour, and for one student when their app syncs a change): read each student's classes,
 *   deadlines and Plus once, work out with the app's own rules (`dueReminders`) every reminder that falls due
 *   in the next two hours, and keep them in `reminder_queue`, one row per reminder, at the minute it is due.
 * - **Send** (every minute): read only the queue rows due now (usually none: one read), log each reminder once
 *   (`reminder_log`, so a retry never sends twice), send it to every device the student turned reminders
 *   on for, and drop the row.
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

/** A reminder waiting for its minute. Its id comes from the student and the reminder (queueId). */
export interface QueuedReminder extends PushMessage {
  id: string;
  userId: string;
  sendAt: number;
}

export interface ReminderStore {
  /** Everyone's devices, or one student's. */
  subscriptions(userId?: string): Promise<PushSubscriptionRow[]>;
  /** null: no profile (never synced); nothing to remind. */
  student(userId: string, now: number): Promise<StudentData | null>;
  /** The reminder tags already sent to this student (from the log), out of `tags`. */
  sent(userId: string, tags: string[]): Promise<Set<string>>;
  /** false if this reminder was already logged (sent before). */
  logOnce(userId: string, key: string, now: number): Promise<boolean>;
  deleteSubscription(id: string): Promise<void>;
  /** Drops log rows older than `before` (reminders that can't come round again). */
  pruneLog(before: number): Promise<void>;
  /** The whole queue, or one student's. */
  queued(userId?: string): Promise<QueuedReminder[]>;
  /** Queue rows with sendAt ≤ `until`, soonest first. */
  due(until: number): Promise<QueuedReminder[]>;
  /** Creates the row, or replaces the one with the same id. */
  putQueued(row: QueuedReminder): Promise<void>;
  deleteQueued(id: string): Promise<void>;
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
  /** Same id for the same student and reminder (a hash; see appwriteReminders). */
  queueId: (userId: string, tag: string) => string;
}

const MINUTE = 60_000;
const DAY = 86_400_000;
/** How far ahead a plan looks: two hours, so one missed hourly plan loses nothing. */
export const PLAN_AHEAD = 125 * MINUTE;
/** A reminder this late is no use (the push itself also expires after 15 minutes). */
const TOO_LATE = 15 * MINUTE;

/**
 * Every reminder that falls due from `now` to `now + ahead`, each at the first minute it is due, with its
 * wording at that minute ("Maths in 10 min"). Ones already due at `now` come at `now`.
 */
export function upcoming(me: StudentData, now: number, ahead: number, plusForAll: boolean): { sendAt: number; message: PushMessage }[] {
  const out = new Map<string, { sendAt: number; message: PushMessage }>();
  const first = Math.floor(now / MINUTE) * MINUTE;
  for (let t = first; t <= now + ahead; t += MINUTE) {
    const at = Math.max(t, now);
    for (const r of dueReminders({ classes: me.classes, tasks: me.tasks, leadMinutes: me.leadMinutes, timeZone: me.timeZone, now: at })) {
      const m = reminderPush(r, me.locale, me.timeZone);
      if (!out.has(m.tag)) out.set(m.tag, { sendAt: at, message: m });
    }
  }
  if (!plusForAll) {
    const until = plusUntil(me.entitlements, now);
    const at = Math.max(now, until - DAY);
    if (until > now && at <= now + ahead) {
      const m = plusEndingPush(me.locale, until);
      out.set(m.tag, { sendAt: at, message: m });
    }
  }
  return [...out.values()];
}

const same = (a: QueuedReminder, b: QueuedReminder) =>
  a.userId === b.userId && a.sendAt === b.sendAt && a.title === b.title && a.body === b.body && a.url === b.url && a.tag === b.tag;

/**
 * Refills the queue for every student with a device (no `userId`), or for one. Rows that no longer match
 * (a class moved or deleted, a deadline done, reminders turned off) go; writes only what changed.
 */
export async function planReminders(d: ReminderDeps, userId?: string): Promise<{ students: number; queued: number }> {
  const now = d.now();
  const users = new Set((await d.store.subscriptions(userId)).map((s) => s.userId));
  const want = new Map<string, QueuedReminder>();
  for (const u of users) {
    try {
      const me = await d.store.student(u, now);
      if (!me) continue;
      const soon = upcoming(me, now, PLAN_AHEAD, d.plusForAll);
      if (!soon.length) continue;
      const sent = await d.store.sent(u, soon.map((s) => s.message.tag));
      for (const { sendAt, message } of soon) {
        if (sent.has(message.tag)) continue;
        const id = d.queueId(u, message.tag);
        want.set(id, { id, userId: u, sendAt, ...message });
      }
    } catch (e) {
      // One student's bad data never stops the others; their queued rows stay as they were.
      d.log(`reminders failed for ${u}: ${e instanceof Error ? e.message : String(e)}`);
      for (const q of await d.store.queued(u).catch(() => [])) want.set(q.id, q);
    }
  }
  const have = new Map((await d.store.queued(userId)).map((q) => [q.id, q]));
  for (const id of have.keys()) if (!want.has(id)) await d.store.deleteQueued(id);
  for (const [id, q] of want) {
    const old = have.get(id);
    if (!old || !same(old, q)) await d.store.putQueued(q);
  }
  return { students: users.size, queued: want.size };
}

/** Sends the queue rows that are due. Nothing due: one read, nothing else. */
export async function sendDue(d: ReminderDeps): Promise<{ sent: number }> {
  const now = d.now();
  const rows = await d.store.due(now + MINUTE / 2);
  if (!rows.length) return { sent: 0 };
  const subs = await d.store.subscriptions();
  let sent = 0;
  for (const r of rows) {
    try {
      if (r.sendAt >= now - TOO_LATE && (await d.store.logOnce(r.userId, r.tag, now))) {
        const message: PushMessage = { title: r.title, body: r.body, url: r.url, tag: r.tag };
        for (const s of subs.filter((s) => s.userId === r.userId)) {
          const status = await d.send(s, message).catch((e: unknown) => {
            d.log(`push failed for ${s.id}: ${e instanceof Error ? e.message : String(e)}`);
            return 0;
          });
          if (status === 404 || status === 410) await d.store.deleteSubscription(s.id);
          else if (status >= 200 && status < 300) sent++;
        }
      }
      await d.store.deleteQueued(r.id);
    } catch (e) {
      d.log(`reminder ${r.id} failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return { sent };
}

/** What the timer runs each minute: on the hour, plan (and tidy the log) first. */
export async function reminderTick(d: ReminderDeps): Promise<{ sent: number; planned?: number }> {
  const now = d.now();
  let planned: number | undefined;
  if (new Date(now).getUTCMinutes() === 0) {
    planned = (await planReminders(d)).queued;
    // A class's log row matters for a day, a deadline's until it's due.
    await d.store.pruneLog(now - 3 * DAY).catch(() => {});
  }
  const { sent } = await sendDue(d);
  return planned === undefined ? { sent } : { sent, planned };
}

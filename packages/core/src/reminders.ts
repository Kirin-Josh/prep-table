import type { Class, Task } from "./schemas";
import { localNow, toHHMM, toMinutes } from "./time";

export type ReminderKind = "class" | "task24h" | "task1h";

export interface DueReminder {
  refId: string;
  kind: ReminderKind;
  /** Local date "YYYY-MM-DD" for classes, String(dueAt) for tasks. */
  occurrence: string;
  /** Minutes until the class starts or the task is due. */
  minutesUntil: number;
  name: string;
  /** Class start "HH:MM" or task dueAt. */
  at: string | number;
  room?: string;
}

const HOUR = 60 * 60_000;

/** Dedupe key, same shape as the unique index on reminder_log. */
export const reminderKey = (r: Pick<DueReminder, "refId" | "kind" | "occurrence">): string =>
  `${r.kind}:${r.refId}:${r.occurrence}`;

/**
 * §9.1. Every reminder due at `now`. The caller drops the ones already in its log.
 * Class: 0 < minutesUntilStart ≤ leadMinutes, once per class per local day; off when leadMinutes = 0.
 * Deadlines: due in (1 h, 24 h] → task24h; due in (0, 1 h] → task1h.
 */
export function dueReminders(input: {
  classes: Class[];
  tasks: Task[];
  leadMinutes: number;
  timeZone: string;
  now: number;
}): DueReminder[] {
  const { classes, tasks, leadMinutes, timeZone, now } = input;
  const out: DueReminder[] = [];

  if (leadMinutes > 0) {
    const here = localNow(now, timeZone);
    for (const c of classes) {
      if (c.deletedAt !== null || c.kind === "commitment") continue;
      // Today's classes, and tomorrow's for a lead time that crosses midnight.
      for (const offset of [0, 1]) {
        if (c.day !== (here.day + offset) % 7) continue;
        const until = offset * 1440 + toMinutes(c.start) - here.minutes;
        if (until > 0 && until <= leadMinutes) {
          out.push({
            refId: c.id,
            kind: "class",
            occurrence: localNow(now + until * 60_000, timeZone).date,
            minutesUntil: until,
            name: c.name,
            at: c.start,
            room: c.room,
          });
        }
      }
    }
  }

  for (const t of tasks) {
    if (t.deletedAt !== null || t.done) continue;
    const ms = t.dueAt - now;
    const kind: ReminderKind | null = ms > HOUR && ms <= 24 * HOUR ? "task24h" : ms > 0 && ms <= HOUR ? "task1h" : null;
    if (kind) {
      out.push({ refId: t.id, kind, occurrence: String(t.dueAt), minutesUntil: Math.ceil(ms / 60_000), name: t.title, at: t.dueAt });
    }
  }
  return out;
}

const TEXT = {
  en: {
    classTitle: (name: string, n: number) => `${name} in ${n} min`,
    classBody: (time: string, room: string) => `Starts at ${time}${room ? ` · ${room}` : ""}`,
    task24h: (name: string) => `Due tomorrow: ${name}`,
    task1h: (name: string) => `Due within the hour: ${name}`,
    taskBody: (time: string) => `Due at ${time}`,
    plusTitle: "Your Plus ends tomorrow",
    plusBody: "Renew it to keep your exam planner and more uploads.",
  },
  fr: {
    classTitle: (name: string, n: number) => `${name} dans ${n} min`,
    classBody: (time: string, room: string) => `Commence à ${time}${room ? ` · ${room}` : ""}`,
    task24h: (name: string) => `Pour demain : ${name}`,
    task1h: (name: string) => `Dans moins d’une heure : ${name}`,
    taskBody: (time: string) => `Prévu à ${time}`,
    plusTitle: "Ton Plus se termine demain",
    plusBody: "Renouvelle-le pour garder ton planning d’examens et plus d’imports.",
  },
} as const;

export interface PushMessage {
  title: string;
  body: string;
  url: string;
  /** Same tag, one notification: repeats collapse. */
  tag: string;
}

/**
 * A reminder as a push notification, for the reminder sender (the app's own banner uses messages/*.json,
 * with the same wording).
 */
export function reminderPush(r: DueReminder, locale: "en" | "fr", timeZone: string): PushMessage {
  const t = TEXT[locale];
  const tag = reminderKey(r);
  if (r.kind === "class") return { title: t.classTitle(r.name, r.minutesUntil), body: t.classBody(String(r.at), r.room ?? ""), url: "/week", tag };
  const time = toHHMM(localNow(Number(r.at), timeZone).minutes);
  return { title: r.kind === "task24h" ? t.task24h(r.name) : t.task1h(r.name), body: t.taskBody(time), url: "/deadlines", tag };
}

/** The day before Plus ends. */
export function plusEndingPush(locale: "en" | "fr", until: number): PushMessage {
  return { title: TEXT[locale].plusTitle, body: TEXT[locale].plusBody, url: "/plus", tag: `plusEnd:${until}` };
}

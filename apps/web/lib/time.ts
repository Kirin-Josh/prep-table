/**
 * Day/time helpers (§6). Classes are weekly and local to profile.timeZone; tasks are instants.
 * The zone maths lives in @timetable/core so the send-reminders function uses the same code.
 */
import { addDays, localNow, weekStart, zonedToEpoch, type Day, type LocalNow } from "@timetable/core";

export { localNow, zonedToEpoch, addDays };
export type { Day, LocalNow };

export const nowIn = (timeZone: string): LocalNow => localNow(Date.now(), timeZone);

/** Dates ("YYYY-MM-DD") of the current week, Monday first. */
export function weekDates(timeZone: string, now = Date.now()): string[] {
  const l = localNow(now, timeZone);
  const mon = weekStart(l.date, l.day);
  return Array.from({ length: 7 }, (_, i) => addDays(mon, i));
}

/** English dates read day-first ("7 Dec"), as in the designs and in Cameroon. */
export const dateLocale = (locale: string) => (locale === "en" ? "en-GB" : locale);

const REF_MONDAY = Date.UTC(2026, 11, 7, 12); // a Monday, used for weekday names

/** Locale-aware weekday names, Monday first. */
export function dayNames(locale: string, width: "long" | "short" | "narrow" = "long"): string[] {
  const f = new Intl.DateTimeFormat(dateLocale(locale), { weekday: width, timeZone: "UTC" });
  // French short names come as "lun."; the dot only takes room here.
  return Array.from({ length: 7 }, (_, i) => f.format(REF_MONDAY + i * 86_400_000).replace(/\.$/, ""));
}

/** French day names are lower case: capital for a heading, a label or the start of a line. */
export const cap = (s: string) => s.slice(0, 1).toUpperCase() + s.slice(1);

/** "7 Dec" from "YYYY-MM-DD". */
export function shortDate(date: string, locale: string): string {
  return new Intl.DateTimeFormat(dateLocale(locale), { day: "numeric", month: "short", timeZone: "UTC" }).format(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)));
}

/** "HH:MM" of an instant in the zone. */
export function timeOf(at: number, timeZone: string): string {
  const m = localNow(at, timeZone).minutes;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** "Thu 17 Dec" for an instant in the zone. */
export function dayDate(at: number, timeZone: string, locale: string): string {
  return new Intl.DateTimeFormat(dateLocale(locale), { weekday: "short", day: "numeric", month: "short", timeZone }).format(at);
}

export function hoursMinutes(total: number): { h: number; m: number } {
  return { h: Math.floor(total / 60), m: Math.round(total % 60) };
}

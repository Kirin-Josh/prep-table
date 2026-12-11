/** Day index: 0 = Monday … 6 = Sunday. */
export type Day = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export interface LocalNow {
  day: Day;
  /** Minutes since local midnight. */
  minutes: number;
  /** Local calendar date, "YYYY-MM-DD". */
  date: string;
}

export const toMinutes = (t: string): number => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

export const toHHMM = (m: number): string => {
  const v = ((Math.round(m) % 1440) + 1440) % 1440;
  return `${String(Math.floor(v / 60)).padStart(2, "0")}:${String(v % 60).padStart(2, "0")}`;
};

const WEEKDAY: Record<string, Day> = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };
const fmtCache = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
  let f = fmtCache.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      weekday: "short",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
    fmtCache.set(timeZone, f);
  }
  return f;
}

/** Converts an instant to day/minutes/date in the given IANA zone. Never uses the host's zone. */
export function localNow(now: number, timeZone: string): LocalNow {
  const parts: Record<string, string> = {};
  for (const p of formatter(timeZone).formatToParts(new Date(now))) parts[p.type] = p.value;
  const hour = Number(parts.hour) % 24;
  return {
    day: WEEKDAY[parts.weekday ?? "Mon"] ?? 0,
    minutes: hour * 60 + Number(parts.minute),
    date: `${parts.year}-${parts.month}-${parts.day}`,
  };
}

/** Whole days from date a to date b ("YYYY-MM-DD"), b − a. */
export function daysBetween(a: string, b: string): number {
  const ms = Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10)) - Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10));
  return Math.round(ms / 86_400_000);
}

/** Adds days to a "YYYY-MM-DD" date. */
export function addDays(date: string, n: number): string {
  const d = new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10) + n));
  return d.toISOString().slice(0, 10);
}

/** Monday of the week containing `date`, given that date's day index. */
export function weekStart(date: string, day: Day): string {
  return addDays(date, -day);
}

/** Offset of `timeZone` from UTC at instant `at`, in ms (positive east of Greenwich). */
export function zoneOffset(at: number, timeZone: string): number {
  const l = localNow(at, timeZone);
  const asUtc = Date.UTC(+l.date.slice(0, 4), +l.date.slice(5, 7) - 1, +l.date.slice(8, 10), Math.floor(l.minutes / 60), l.minutes % 60);
  return asUtc - Math.floor(at / 60_000) * 60_000;
}

/** Instant for a wall-clock date ("YYYY-MM-DD") and time ("HH:MM") in `timeZone`. */
export function zonedToEpoch(date: string, time: string, timeZone: string): number {
  const guess = Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10), +time.slice(0, 2), +time.slice(3, 5));
  let at = guess - zoneOffset(guess, timeZone);
  at = guess - zoneOffset(at, timeZone); // second pass settles DST edges
  return at;
}

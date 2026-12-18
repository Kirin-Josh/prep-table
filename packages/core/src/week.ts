import type { Class, Task } from "./schemas";
import { sortClasses } from "./planner";
import { toHHMM, toMinutes, type Day, type LocalNow } from "./time";

export interface Gap {
  start: string;
  end: string;
  minutes: number;
}

const live = <T extends { deletedAt: number | null }>(list: T[]) => list.filter((x) => x.deletedAt === null);

/** Free gaps of at least `min` minutes between `from` and `to` on one day. */
export function freeTime(
  classesOfDay: Class[],
  opts: { from?: string; to?: string; min?: number } = {},
): Gap[] {
  const from = toMinutes(opts.from ?? "08:00");
  const to = toMinutes(opts.to ?? "20:00");
  const min = opts.min ?? 30;
  const busy = live(classesOfDay)
    .map((c) => [toMinutes(c.start), toMinutes(c.end)] as const)
    .sort((a, b) => a[0] - b[0]);
  const gaps: Gap[] = [];
  let cursor = from;
  const push = (s: number, e: number) => {
    if (e - s >= min) gaps.push({ start: toHHMM(s), end: toHHMM(e), minutes: e - s });
  };
  for (const [s, e] of busy) {
    if (s > cursor) push(cursor, Math.min(s, to));
    cursor = Math.max(cursor, e);
    if (cursor >= to) return gaps;
  }
  push(cursor, to);
  return gaps;
}

/**
 * The day's free gaps inside the windows the student said they are free (chosen parts of the day), or
 * between 08:00 and 20:00 when they haven't said.
 */
export function freeTimeIn(classesOfDay: Class[], windows: { from: string; to: string }[] | null, min = 30): Gap[] {
  if (!windows) return freeTime(classesOfDay, { min });
  return windows.flatMap((w) => freeTime(classesOfDay, { from: w.from, to: w.to, min }));
}

/** A study block of up to 60 minutes at the start of `gap`, named after the nearest pending task. */
export function studyBlock(gap: Gap, tasks: Task[], now: number): { start: string; end: string; name: string } {
  const next = live(tasks)
    .filter((t) => !t.done && t.dueAt > now)
    .sort((a, b) => a.dueAt - b.dueAt)[0];
  const s = toMinutes(gap.start);
  return {
    start: gap.start,
    end: toHHMM(s + Math.min(60, gap.minutes)),
    name: next ? `Study: ${next.title}`.slice(0, 60) : "Study",
  };
}

export interface Workload {
  /** Hours per day, Monday first. */
  hours: number[];
  busiest: Day | null;
  /** Lightest day that still has something on it; null if the week is empty. */
  lightest: Day | null;
  freeDays: Day[];
}

export function workload(classes: Class[]): Workload {
  const hours = [0, 0, 0, 0, 0, 0, 0];
  for (const c of live(classes)) hours[c.day]! += (toMinutes(c.end) - toMinutes(c.start)) / 60;
  const rounded = hours.map((h) => Math.round(h * 10) / 10);
  let busiest: Day | null = null;
  let lightest: Day | null = null;
  rounded.forEach((h, d) => {
    if (h <= 0) return;
    if (busiest === null || h > rounded[busiest]!) busiest = d as Day;
    if (lightest === null || h < rounded[lightest]!) lightest = d as Day;
  });
  return {
    hours: rounded,
    busiest,
    lightest,
    freeDays: rounded.flatMap((h, d) => (h <= 0 ? [d as Day] : [])),
  };
}

export interface NextClass {
  cls: Class;
  /** 0 = today, 1 = tomorrow, … 7 = same weekday next week. */
  dayOffset: number;
  label: "today" | "tomorrow" | "weekday";
  /** Minutes from now until it starts. */
  minutesUntil: number;
}

/** Next class start within the coming 7 days. Commitments are not classes, so they never show here. */
export function nextClass(classes: Class[], now: Pick<LocalNow, "day" | "minutes">): NextClass | null {
  const list = sortClasses(live(classes).filter((c) => c.kind !== "commitment"));
  for (let offset = 0; offset <= 7; offset++) {
    const d = (now.day + offset) % 7;
    const hit = list.find((c) => c.day === d && (offset === 0 ? toMinutes(c.start) > now.minutes : offset < 7 || toMinutes(c.start) <= now.minutes));
    if (hit) {
      return {
        cls: hit,
        dayOffset: offset,
        label: offset === 0 ? "today" : offset === 1 ? "tomorrow" : "weekday",
        minutesUntil: offset * 1440 + toMinutes(hit.start) - now.minutes,
      };
    }
  }
  return null;
}

export const DAY_NAMES_EN = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/** Plain-text week, ready to paste in WhatsApp. */
export function weekAsText(classes: Class[], opts: { dayNames?: string[]; title?: string; empty?: string } = {}): string {
  const names = opts.dayNames ?? DAY_NAMES_EN;
  const list = sortClasses(live(classes));
  const lines: string[] = [opts.title ?? "My timetable"];
  for (let d = 0; d < 7; d++) {
    const today = list.filter((c) => c.day === d);
    if (today.length === 0) continue;
    lines.push("", `*${names[d]}*`);
    for (const c of today) lines.push(`${c.start}–${c.end} ${c.name}${c.room ? ` (${c.room})` : ""}`);
  }
  if (lines.length === 1) lines.push("", opts.empty ?? "No classes yet.");
  return lines.join("\n");
}

/** Classes that overlap `candidate` on the same day (touching ends do not count). */
export function findOverlaps(classes: Class[], candidate: Pick<Class, "id" | "day" | "start" | "end">): Class[] {
  const s = toMinutes(candidate.start);
  const e = toMinutes(candidate.end);
  return sortClasses(
    live(classes).filter((c) => c.id !== candidate.id && c.day === candidate.day && toMinutes(c.start) < e && toMinutes(c.end) > s),
  );
}

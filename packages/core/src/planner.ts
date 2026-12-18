import type { Class, Focus, FreeWindow, PlanInputs } from "./schemas";
import type { RecordContext } from "./generator";
import { daysBetween, localNow, toHHMM, toMinutes, type Day } from "./time";

export const PLAN_WINDOW = { from: 6 * 60, to: 21 * 60 + 30 };
export const FOCUS_WINDOWS: Record<Focus, [number, number]> = {
  morning: [6 * 60, 12 * 60],
  afternoon: [12 * 60, 17 * 60],
  evening: [17 * 60, 21 * 60 + 30],
};
/** The parts of the day a student can pick as study time: the same three as the focus question. */
export type DayPart = Focus;
export const DAY_PARTS: DayPart[] = ["morning", "afternoon", "evening"];
type FreeDay = NonNullable<PlanInputs["freeTime"]>[number];

/** Every part of every day: where a student's own choice starts from, so nothing is taken away until they say so. */
export const ALL_PARTS = (): DayPart[][] => Array.from({ length: 7 }, () => [...DAY_PARTS]);

/** A day of `freeTime` as a list of windows. */
export function dayWindows(day: FreeDay | undefined): FreeWindow[] {
  return !day ? [] : Array.isArray(day) ? day : [day];
}

/** The parts picked, as windows: touching parts are joined, so a session can run from afternoon into evening. */
export function partsToWindows(parts: DayPart[]): FreeWindow[] | null {
  const out: [number, number][] = [];
  for (const p of DAY_PARTS.filter((x) => parts.includes(x))) {
    const [from, to] = FOCUS_WINDOWS[p];
    const last = out[out.length - 1];
    if (last && last[1] === from) last[1] = to;
    else out.push([from, to]);
  }
  return out.length ? out.map(([from, to]) => ({ from: toHHMM(from), to: toHHMM(to) })) : null;
}

/** The parts a saved day covers (any overlap counts), to show it again. */
export function windowsToParts(day: FreeDay | undefined): DayPart[] {
  const ws = dayWindows(day).map((w) => [toMinutes(w.from), toMinutes(w.to)] as const);
  return DAY_PARTS.filter((p) => ws.some(([f, t]) => f < FOCUS_WINDOWS[p][1] && t > FOCUS_WINDOWS[p][0]));
}

const BUFFER = 10;
const GAP_BETWEEN_SESSIONS = 10;
export const STUDY_PREFIX = "Study: ";

/** Study-plan sessions and manual study blocks ("Study", "Study: …") are not subjects. */
export const isStudy = (c: Pick<Class, "name" | "planId">): boolean =>
  c.planId !== null || c.name === "Study" || c.name.startsWith(STUDY_PREFIX);

export const isCommitment = (c: Pick<Class, "kind">): boolean => c.kind === "commitment";

/** A real lesson: not a study session and not a commitment. Only these are subjects. */
export const isLesson = (c: Pick<Class, "name" | "planId" | "kind">): boolean => !isStudy(c) && !isCommitment(c);

export interface PlanSubject {
  name: string;
  color: string;
  weight: number;
  sessions: number;
  placed: number;
  examBoost: boolean;
}

export interface PlanSummary {
  sessions: number;
  minutes: number;
  /** Subjects with the most placed sessions, best first (at most 2). */
  top: string[];
  /** Subjects whose weight an exam raised. */
  examBoosted: string[];
  unplacedSessions: number;
}

export interface StudyPlanResult {
  sessions: Class[];
  subjects: PlanSubject[];
  summary: PlanSummary;
  unplaced: string[];
}

export interface PlanContext extends RecordContext {
  timeZone: string;
  planId: string;
}

/** Unique subject names of lessons (not plan sessions, commitments or deleted rows), in week order. */
export function planSubjects(classes: Class[]): { name: string; color: string }[] {
  const seen = new Map<string, { name: string; color: string }>();
  for (const c of sortClasses(classes.filter((c) => isLesson(c) && c.deletedAt === null))) {
    if (!seen.has(c.name)) seen.set(c.name, { name: c.name, color: c.color });
  }
  return [...seen.values()];
}

export const sortClasses = <T extends { day: number; start: string }>(list: T[]): T[] =>
  [...list].sort((a, b) => a.day - b.day || toMinutes(a.start) - toMinutes(b.start));

/** Largest-remainder split of `total` by `weights`, every entry ≥ 1 (assumes total ≥ weights.length). */
export function splitByWeight(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0) || 1;
  const quotas = weights.map((w) => (total * w) / sum);
  const alloc = quotas.map(Math.floor);
  let left = total - alloc.reduce((a, b) => a + b, 0);
  const byRemainder = quotas
    .map((q, i) => ({ i, r: q - Math.floor(q), w: weights[i]! }))
    .sort((a, b) => b.r - a.r || b.w - a.w || a.i - b.i);
  for (const { i } of byRemainder) {
    if (left <= 0) break;
    alloc[i]!++;
    left--;
  }
  // Every subject gets at least one: take from the largest allocation (lowest weight on ties).
  for (let i = 0; i < alloc.length; i++) {
    if (alloc[i]! >= 1) continue;
    let donor = -1;
    for (let j = 0; j < alloc.length; j++) {
      if (alloc[j]! <= 1) continue;
      if (donor < 0 || alloc[j]! > alloc[donor]! || (alloc[j] === alloc[donor] && weights[j]! < weights[donor]!)) donor = j;
    }
    if (donor < 0) break;
    alloc[donor]!--;
    alloc[i] = 1;
  }
  return alloc;
}

interface Slot {
  day: Day;
  start: number;
  end: number;
}

/**
 * Free slots of `len` minutes around lessons and commitments with a 10-minute buffer: in the plan window,
 * or in the times the student chose for each day (`windows`, Monday first).
 */
export function candidateSlots(classes: Class[], days: Day[], len: number, windows?: PlanInputs["freeTime"]): Slot[] {
  const slots: Slot[] = [];
  for (const d of days) {
    const ranges: [number, number][] = windows
      ? dayWindows(windows[d]).map((w) => [toMinutes(w.from), toMinutes(w.to)])
      : [[PLAN_WINDOW.from, PLAN_WINDOW.to]];
    for (const [from, to] of ranges) slots.push(...gapSlots(classes, d, from, to, len));
  }
  return slots;
}

function gapSlots(classes: Class[], d: Day, from: number, to: number, len: number): Slot[] {
  const slots: Slot[] = [];
  const busy = classes
    .filter((c) => c.day === d && c.planId === null && c.deletedAt === null)
    .map((c) => [toMinutes(c.start) - BUFFER, toMinutes(c.end) + BUFFER] as [number, number])
    .sort((a, b) => a[0] - b[0]);
  let cursor = from;
  const gaps: [number, number][] = [];
  for (const [s, e] of busy) {
    if (s > cursor) gaps.push([cursor, Math.min(s, to)]);
    cursor = Math.max(cursor, e);
    if (cursor >= to) break;
  }
  if (cursor < to) gaps.push([cursor, to]);
  for (const [gs, ge] of gaps) {
    for (let s = gs; s + len <= ge; s += len + GAP_BETWEEN_SESSIONS) slots.push({ day: d, start: s, end: s + len });
  }
  return slots;
}

/** §8.2. The caller deletes the previous plan's sessions only, then saves these. */
export function buildStudyPlan(classes: Class[], inputs: PlanInputs, ctx: PlanContext): StudyPlanResult {
  const today = localNow(ctx.now, ctx.timeZone).date;
  const subjects: PlanSubject[] = planSubjects(classes).map((s) => {
    const level = inputs.levels[s.name] ?? 2;
    const exam = inputs.exams[s.name];
    let mult = 1;
    if (exam) {
      const d = daysBetween(today, exam);
      if (d >= 0 && d <= 7) mult = 2;
      else if (d >= 0 && d <= 14) mult = 1.5;
    }
    return { ...s, weight: level * mult, sessions: 0, placed: 0, examBoost: mult > 1 };
  });

  const empty: StudyPlanResult = {
    sessions: [],
    subjects,
    unplaced: [],
    summary: { sessions: 0, minutes: 0, top: [], examBoosted: [], unplacedSessions: 0 },
  };
  if (subjects.length === 0) return empty;

  const len = inputs.sessionMinutes;
  const total = Math.max(subjects.length, Math.round((inputs.hoursPerWeek * 60) / len));
  splitByWeight(total, subjects.map((s) => s.weight)).forEach((n, i) => (subjects[i]!.sessions = n));

  // Times the student chose: every day they marked, and focus no longer matters (they chose).
  const chosen = inputs.freeTime ?? null;
  const days: Day[] = chosen || inputs.weekends ? [0, 1, 2, 3, 4, 5, 6] : [0, 1, 2, 3, 4];
  const slots = candidateSlots(classes, days, len, chosen);
  const used = new Set<Slot>();
  const perDay = new Map<Day, string[]>();
  const [fs, fe] = FOCUS_WINDOWS[inputs.focus];
  const realDays = new Map<string, Set<number>>();
  for (const c of classes) {
    if (!isLesson(c) || c.deletedAt !== null) continue;
    if (!realDays.has(c.name)) realDays.set(c.name, new Set());
    realDays.get(c.name)!.add(c.day);
  }

  const order = subjects.map((s, i) => ({ s, i })).sort((a, b) => b.s.weight - a.s.weight || a.i - b.i).map((x) => x.s);
  const remaining = new Map(order.map((s) => [s, s.sessions]));
  const out: Class[] = [];
  const unplaced = new Set<string>();
  let unplacedSessions = 0;

  while ([...remaining.values()].some((n) => n > 0)) {
    for (const s of order) {
      const n = remaining.get(s)!;
      if (n <= 0) continue;
      remaining.set(s, n - 1);
      let best: Slot | null = null;
      let bestScore = Infinity;
      for (const slot of slots) {
        if (used.has(slot)) continue;
        const today = perDay.get(slot.day) ?? [];
        if (today.length >= (slot.day >= 5 ? 4 : 3)) continue;
        let score = slot.start / 10000;
        if (!chosen && (slot.start < fs || slot.end > fe)) score += 100;
        score += 12 * today.length;
        if (today.includes(s.name)) score += 40;
        if (realDays.get(s.name)?.has((slot.day + 6) % 7)) score -= 15;
        if (score < bestScore) {
          bestScore = score;
          best = slot;
        }
      }
      if (!best) {
        unplaced.add(s.name);
        unplacedSessions++;
        continue;
      }
      used.add(best);
      perDay.set(best.day, [...(perDay.get(best.day) ?? []), s.name]);
      s.placed++;
      out.push({
        id: ctx.newId(),
        userId: ctx.userId ?? "",
        name: STUDY_PREFIX + s.name,
        kind: "class",
        day: best.day,
        start: toHHMM(best.start),
        end: toHHMM(best.end),
        room: "",
        color: s.color,
        planId: ctx.planId,
        updatedAt: ctx.now,
        deletedAt: null,
      });
    }
  }

  const top = [...subjects]
    .filter((s) => s.placed > 0)
    .sort((a, b) => b.placed - a.placed || b.weight - a.weight)
    .slice(0, 2)
    .map((s) => s.name);

  return {
    sessions: out.sort((a, b) => a.day - b.day || toMinutes(a.start) - toMinutes(b.start)),
    subjects,
    unplaced: [...unplaced],
    summary: {
      sessions: out.length,
      minutes: out.length * len,
      top,
      examBoosted: subjects.filter((s) => s.examBoost).map((s) => s.name),
      unplacedSessions,
    },
  };
}

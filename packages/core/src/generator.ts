import type { Class, GeneratorInputs } from "./schemas";
import { colorFor } from "./palette";
import { toHHMM, toMinutes, type Day } from "./time";

export class DayTooShortError extends Error {
  constructor() {
    super("The school day is too short for one session.");
    this.name = "DayTooShortError";
  }
}

/** Ids and timestamps come from the caller, so the generator stays deterministic. */
export interface RecordContext {
  newId: () => string;
  now: number;
  userId?: string;
}

/** §8.1. The caller replaces all existing lessons and plan sessions with the result; commitments stay (§9.4). */
export function generateTimetable(input: GeneratorInputs, ctx: RecordContext): { classes: Class[]; dropped: number } {
  const start = toMinutes(input.dayStart);
  const end = toMinutes(input.dayEnd);
  const { sessionMinutes: session, breakMinutes: brk } = input;
  const slotsPerDay = Math.floor((end - start + brk) / (session + brk));
  if (slotsPerDay < 1) throw new DayTooShortError();

  const days = input.days.flatMap((on, i) => (on ? [i as Day] : []));
  // Per day: list of subject indexes placed, in order.
  const placed = new Map<Day, number[]>(days.map((d) => [d, []]));

  // Rounds: round r holds one session of every subject with perWeek > r.
  const rounds = Math.max(0, ...input.subjects.map((s) => s.perWeek));
  const sessions: number[] = [];
  for (let r = 0; r < rounds; r++) {
    input.subjects.forEach((s, i) => {
      if (s.perWeek > r) sessions.push(i);
    });
  }

  let dropped = 0;
  for (const subject of sessions) {
    let best: Day | null = null;
    let bestKey: [number, number, number] | null = null;
    for (const d of days) {
      const list = placed.get(d)!;
      if (list.length >= slotsPerDay) continue;
      const key: [number, number, number] = [list.includes(subject) ? 1 : 0, list.length, d];
      if (!bestKey || key[0] < bestKey[0] || (key[0] === bestKey[0] && (key[1] < bestKey[1] || (key[1] === bestKey[1] && key[2] < bestKey[2])))) {
        best = d;
        bestKey = key;
      }
    }
    if (best === null) dropped++;
    else placed.get(best)!.push(subject);
  }

  const classes: Class[] = [];
  for (const d of days) {
    placed.get(d)!.forEach((subject, slot) => {
      const s = start + slot * (session + brk);
      classes.push({
        id: ctx.newId(),
        userId: ctx.userId ?? "",
        name: input.subjects[subject]!.name.trim(),
        kind: "class",
        day: d,
        start: toHHMM(s),
        end: toHHMM(s + session),
        room: "",
        color: colorFor(subject),
        planId: null,
        updatedAt: ctx.now,
        deletedAt: null,
      });
    });
  }
  return { classes, dropped };
}

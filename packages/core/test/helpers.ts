import type { Class, PlanInputs, Task } from "../src";

let n = 0;
export const ids = () => {
  let i = 0;
  return () => `id-${++i}`;
};

export function cls(partial: Partial<Class> & Pick<Class, "name" | "day" | "start" | "end">): Class {
  return {
    id: partial.id ?? `c${++n}`,
    userId: "",
    kind: "class",
    room: "",
    color: "#2563EB",
    planId: null,
    updatedAt: 0,
    deletedAt: null,
    ...partial,
  };
}

export function task(partial: Partial<Task> & Pick<Task, "title" | "dueAt">): Task {
  return {
    id: partial.id ?? `t${++n}`,
    userId: "",
    kind: "homework",
    subject: "",
    done: false,
    updatedAt: 0,
    deletedAt: null,
    ...partial,
  };
}

export function inputs(partial: Partial<PlanInputs> = {}): PlanInputs {
  return {
    id: "pi",
    userId: "",
    levels: {},
    exams: {},
    focus: "evening",
    hoursPerWeek: 6,
    weekends: false,
    sessionMinutes: 60,
    updatedAt: 0,
    ...partial,
  };
}

/** 2026-12-07 is a Monday. Returns the instant for that week's local time in UTC (zone "UTC"). */
export const at = (day: number, hhmm: string) => Date.UTC(2026, 11, 7 + day, +hhmm.slice(0, 2), +hhmm.slice(3, 5));

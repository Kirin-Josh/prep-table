import { describe, expect, it } from "vitest";
import { buildStudyPlan, planFacts, type Class, type Plan } from "../src";
import { at, cls, ids, inputs } from "./helpers";

const now = at(0, "07:00"); // Monday 7 Dec 2026
const plan: Plan = { id: "p", inputsId: "pi", summary: "", sessionCount: 3, minutes: 180, unplaced: ["Physics"], createdAt: now, userId: "", updatedAt: now, deletedAt: null };
const study = (name: string, day: Class["day"], start: string, end: string, over: Partial<Class> = {}) => cls({ name: `Study: ${name}`, day, start, end, planId: "p", ...over });

const classes: Class[] = [
  cls({ name: "Physics", day: 1, start: "08:00", end: "10:00" }),
  cls({ name: "Maths", day: 0, start: "08:00", end: "10:00" }),
  cls({ name: "Choir", day: 3, start: "17:00", end: "18:00", kind: "commitment" }),
  study("Maths", 1, "18:00", "19:00"), // the day after Maths, in the evening
  study("Maths", 4, "14:00", "15:00"),
  study("Physics", 4, "18:00", "19:00"),
  study("Maths", 2, "18:00", "19:00", { planId: "old" }),
  study("Maths", 3, "18:00", "19:00", { deletedAt: now }),
];

describe("planFacts (F3)", () => {
  it("counts this plan's sessions and says which reasons apply", () => {
    const f = planFacts(plan, inputs({ levels: { Maths: 3, Physics: 1 }, exams: { Maths: "2026-12-18", Physics: "2027-02-01" } }), classes, "UTC");
    expect(f).toMatchObject({ focus: "evening", inFocus: 2, afterLesson: 1, commitments: true, unplaced: ["Physics"] });
    expect(f.subjects).toEqual([
      { name: "Maths", sessions: 2, level: 3, exam: "2026-12-18", examSoon: true, days: [1, 4] },
      { name: "Physics", sessions: 1, level: 1, exam: "2027-02-01", examSoon: false, days: [4] },
    ]);
  });

  it("leaves out an exam that was past when the plan was made, and counts from that day, not today", () => {
    const f = planFacts(plan, inputs({ exams: { Maths: "2026-12-06", Physics: "2026-12-21" } }), classes, "UTC");
    expect(f.subjects.map((s) => [s.name, s.exam, s.examSoon])).toEqual([
      ["Maths", "", false],
      ["Physics", "2026-12-21", true],
    ]);
  });

  it("agrees with the planner about which exams raised a subject", () => {
    const i = inputs({ exams: { Maths: "2026-12-21", Physics: "2026-12-22" } });
    const r = buildStudyPlan(classes.slice(0, 3), i, { newId: ids(), now, timeZone: "UTC", planId: "p" });
    const f = planFacts(plan, i, [...classes.slice(0, 3), ...r.sessions], "UTC");
    expect(f.subjects.filter((s) => s.examSoon).map((s) => s.name)).toEqual(r.summary.examBoosted);
    expect(f.subjects.map((s) => s.sessions).reduce((a, b) => a + b)).toBe(r.sessions.length);
  });
});

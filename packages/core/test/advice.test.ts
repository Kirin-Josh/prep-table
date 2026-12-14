import { describe, expect, it } from "vitest";
import { buildStudyPlan, dueReminders, isLesson, nextClass, planSubjects, sessionAdvice, toMinutes, type Class } from "../src";
import { at, cls, ids, inputs } from "./helpers";

const now = at(0, "07:00"); // Monday 7 Dec 2026, UTC
const ctx = { now, timeZone: "UTC" };
const study = (name: string, day: number, start: string, end: string) => ({ name: `Study: ${name}`, day, start, end });

const week: Class[] = [
  cls({ name: "Maths", day: 0, start: "08:00", end: "12:00" }),
  cls({ name: "Physics", day: 1, start: "08:00", end: "12:00" }),
  cls({ name: "Maths", day: 2, start: "08:00", end: "09:00" }),
];

describe("sessionAdvice (§9.5)", () => {
  it("picks past papers when the exam is within 7 days, with the exam as the first reason", () => {
    const a = sessionAdvice(study("Maths", 1, "18:00", "19:00"), week, inputs({ exams: { Maths: "2026-12-12" } }), ctx);
    expect(a.method).toBe("pastPapers");
    expect(a.reasons[0]).toEqual({ kind: "exam", date: "2026-12-12", days: 5 });
  });

  it("picks active recall + spaced review when the exam is 8–14 days away", () => {
    const a = sessionAdvice(study("Maths", 3, "18:00", "19:00"), week, inputs({ exams: { Maths: "2026-12-18" } }), ctx);
    expect(a.method).toBe("recallSpaced");
  });

  it("ignores past exams and exams more than 14 days away", () => {
    expect(sessionAdvice(study("Physics", 4, "18:00", "19:00"), week, inputs({ exams: { Physics: "2026-12-01" } }), ctx).method).toBe("activeRecall");
    expect(sessionAdvice(study("Physics", 4, "18:00", "19:00"), week, inputs({ exams: { Physics: "2027-01-30" } }), ctx).method).toBe("activeRecall");
  });

  it("suggests reviewing notes the day after a class, and says so", () => {
    const a = sessionAdvice(study("Maths", 1, "18:00", "19:00"), week, inputs(), ctx);
    expect(a.method).toBe("reviewNotes");
    expect(a.reasons).toContainEqual({ kind: "dayAfterClass" });
  });

  it("wraps Sunday to Monday when looking for the class the day before", () => {
    const sunday = [cls({ name: "Art", day: 6, start: "10:00", end: "11:00" })];
    expect(sessionAdvice(study("Art", 0, "18:00", "19:00"), sunday, inputs(), ctx).method).toBe("reviewNotes");
  });

  it("suggests worked examples for a struggling subject", () => {
    const a = sessionAdvice(study("Physics", 4, "18:00", "19:00"), week, inputs({ levels: { Physics: 3 } }), ctx);
    expect(a.method).toBe("workedExamples");
    expect(a.reasons).toContainEqual({ kind: "hardest" });
  });

  it("falls back to active recall", () => {
    expect(sessionAdvice(study("Physics", 4, "18:00", "19:00"), week, inputs(), ctx).method).toBe("activeRecall");
  });

  it("splits sessions of 60 minutes or more", () => {
    expect(sessionAdvice(study("Physics", 4, "18:00", "19:00"), week, inputs(), ctx).split).toBe(true);
    expect(sessionAdvice(study("Physics", 4, "18:00", "18:45"), week, inputs(), ctx).split).toBe(false);
  });

  it("names the focus window and a light day, and never gives more than two reasons", () => {
    const evening = sessionAdvice(study("Physics", 4, "18:00", "19:00"), week, inputs({ focus: "evening" }), ctx);
    expect(evening.reasons).toEqual([{ kind: "focus" }, { kind: "lightDay" }]);
    const busy = sessionAdvice(study("Physics", 0, "18:00", "19:00"), week, inputs({ focus: "morning" }), ctx);
    expect(busy.reasons).toEqual([]);
    const all = sessionAdvice(study("Maths", 1, "18:00", "19:00"), week, inputs({ levels: { Maths: 3 }, exams: { Maths: "2026-12-10" } }), ctx);
    expect(all.reasons).toHaveLength(2);
  });

  it("does not count commitments as a class the day before or as lesson time", () => {
    const withWork = [...week, cls({ name: "Physics", day: 3, start: "08:00", end: "17:00", kind: "commitment" })];
    const a = sessionAdvice(study("Physics", 4, "18:00", "19:00"), withWork, inputs(), ctx);
    expect(a.method).toBe("activeRecall");
    expect(sessionAdvice(study("Physics", 3, "18:00", "19:00"), withWork, inputs(), ctx).reasons).toContainEqual({ kind: "lightDay" });
  });
});

describe("commitments (§9.4)", () => {
  const work = cls({ name: "Shop shift", day: 1, start: "15:00", end: "21:00", kind: "commitment" });
  const church = cls({ name: "Choir", day: 3, start: "17:00", end: "20:00", kind: "commitment" });
  const classes = [...week, work, church];

  it("are never study-plan subjects", () => {
    expect(planSubjects(classes).map((s) => s.name)).toEqual(["Maths", "Physics"]);
    expect(isLesson(work)).toBe(false);
  });

  it("block study time with the 10-minute buffer", () => {
    const r = buildStudyPlan(classes, inputs({ hoursPerWeek: 20, focus: "evening", sessionMinutes: 60 }), {
      newId: ids(),
      now,
      timeZone: "UTC",
      planId: "p",
    });
    expect(r.sessions.length).toBeGreaterThan(0);
    for (const s of r.sessions) {
      for (const c of [work, church]) {
        if (s.day !== c.day) continue;
        const clear = toMinutes(s.end) + 10 <= toMinutes(c.start) || toMinutes(s.start) >= toMinutes(c.end) + 10;
        expect(clear, `${s.name} ${s.start}-${s.end} vs ${c.name}`).toBe(true);
      }
      expect(s.kind).toBe("class");
    }
  });

  it("get no class reminders and never show as the next class", () => {
    const shift = cls({ name: "Shift", day: 0, start: "07:05", end: "09:00", kind: "commitment" });
    expect(dueReminders({ classes: [shift], tasks: [], leadMinutes: 10, timeZone: "UTC", now })).toEqual([]);
    expect(nextClass([shift, ...week], { day: 0, minutes: 7 * 60 })?.cls.name).toBe("Maths");
  });
});

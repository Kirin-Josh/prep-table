import { describe, expect, it } from "vitest";
import { buildStudyPlan, classSchema, partsToWindows, splitByWeight, toMinutes, windowsToParts, type Class } from "../src";
import { at, cls, ids, inputs } from "./helpers";

const week: Class[] = [
  cls({ name: "Maths", day: 0, start: "08:00", end: "10:00", color: "#2563EB" }),
  cls({ name: "Physics", day: 1, start: "08:00", end: "10:00", color: "#7C3AED" }),
  cls({ name: "Maths", day: 2, start: "13:00", end: "15:00", color: "#2563EB" }),
  cls({ name: "Physics", day: 3, start: "17:00", end: "19:00", color: "#7C3AED" }),
  cls({ name: "English", day: 4, start: "08:00", end: "09:00", color: "#0D9488" }),
];
const now = at(0, "07:00"); // Monday 7 Dec 2026, UTC
const ctx = () => ({ newId: ids(), now, timeZone: "UTC", planId: "plan-1" });
const countFor = (sessions: Class[], s: string) => sessions.filter((x) => x.name === `Study: ${s}`).length;

describe("splitByWeight", () => {
  it("sums to total and gives everyone at least one", () => {
    const r = splitByWeight(5, [3, 1, 1, 1, 1]);
    expect(r.reduce((a, b) => a + b, 0)).toBe(5);
    expect(Math.min(...r)).toBeGreaterThanOrEqual(1);
  });
  it("follows weights", () => {
    expect(splitByWeight(8, [3, 1])).toEqual([6, 2]);
  });
});

describe("buildStudyPlan", () => {
  it("gives a struggling subject more sessions than a strong one (checklist 7)", () => {
    const r = buildStudyPlan(week, inputs({ levels: { Maths: 3, Physics: 1, English: 1 }, hoursPerWeek: 10 }), ctx());
    expect(countFor(r.sessions, "Maths")).toBeGreaterThan(countFor(r.sessions, "Physics"));
  });

  it("raises an exam within 7 days above the same subject without one (checklist 7)", () => {
    const base = inputs({ levels: { Maths: 2, Physics: 2, English: 2 }, hoursPerWeek: 9 });
    const without = buildStudyPlan(week, base, ctx());
    const withExam = buildStudyPlan(week, { ...base, exams: { Physics: "2026-12-12" } }, ctx());
    expect(countFor(withExam.sessions, "Physics")).toBeGreaterThan(countFor(without.sessions, "Physics"));
    expect(withExam.summary.examBoosted).toEqual(["Physics"]);
  });

  it("uses ×1.5 for an exam 8–14 days away and nothing for a past exam", () => {
    const r = buildStudyPlan(week, inputs({ exams: { Maths: "2026-12-18", Physics: "2026-12-01" } }), ctx());
    const m = r.subjects.find((s) => s.name === "Maths")!;
    const p = r.subjects.find((s) => s.name === "Physics")!;
    expect(m.weight).toBe(3);
    expect(p.weight).toBe(2);
  });

  it("never overlaps a class and keeps the 10-minute buffer (checklist 7)", () => {
    const r = buildStudyPlan(week, inputs({ hoursPerWeek: 20, weekends: true }), ctx());
    expect(r.sessions.length).toBeGreaterThan(0);
    for (const s of r.sessions) {
      for (const c of week.filter((c) => c.day === s.day)) {
        const overlap = toMinutes(s.start) < toMinutes(c.end) + 10 && toMinutes(s.end) > toMinutes(c.start) - 10;
        expect(overlap, `${s.name} ${s.start} vs ${c.name} ${c.start}`).toBe(false);
      }
      expect(toMinutes(s.start)).toBeGreaterThanOrEqual(360);
      expect(toMinutes(s.end)).toBeLessThanOrEqual(1290);
    }
  });

  it("puts nothing on Saturday or Sunday when weekends are off (checklist 8)", () => {
    const r = buildStudyPlan(week, inputs({ hoursPerWeek: 30, sessionMinutes: 30 }), ctx());
    expect(r.sessions.some((s) => s.day >= 5)).toBe(false);
  });

  it("respects 3 per weekday and 4 per weekend day, and reports what did not fit", () => {
    const r = buildStudyPlan(week, inputs({ hoursPerWeek: 30, sessionMinutes: 30, weekends: true }), ctx());
    for (let d = 0; d < 7; d++) {
      expect(r.sessions.filter((s) => s.day === d).length).toBeLessThanOrEqual(d >= 5 ? 4 : 3);
    }
    expect(r.sessions.length).toBe(5 * 3 + 2 * 4);
    expect(r.summary.unplacedSessions).toBe(60 - 23);
    expect(r.unplaced.length).toBeGreaterThan(0);
  });

  it("prefers the focus window", () => {
    const r = buildStudyPlan(week, inputs({ focus: "morning", hoursPerWeek: 3 }), ctx());
    for (const s of r.sessions) expect(toMinutes(s.end)).toBeLessThanOrEqual(12 * 60);
  });

  it("ignores previous plan sessions and tags new ones with planId and colour", () => {
    const old = cls({ name: "Study: Maths", day: 0, start: "18:00", end: "19:00", planId: "old" });
    const r = buildStudyPlan([...week, old], inputs(), ctx());
    expect(r.subjects.map((s) => s.name)).toEqual(["Maths", "Physics", "English"]);
    expect(r.sessions.every((s) => s.planId === "plan-1")).toBe(true);
    expect(r.sessions.find((s) => s.name === "Study: English")!.color).toBe("#0D9488");
  });

  it("returns nothing without classes", () => {
    expect(buildStudyPlan([], inputs(), ctx()).sessions).toEqual([]);
  });
});

describe("isStudy", () => {
  it("treats plan sessions and manual study blocks as non-subjects", async () => {
    const { planSubjects } = await import("../src");
    const list = [...week, cls({ name: "Study: Essay", day: 0, start: "18:00", end: "19:00" }), cls({ name: "Study", day: 1, start: "18:00", end: "19:00" })];
    expect(planSubjects(list).map((s) => s.name)).toEqual(["Maths", "Physics", "English"]);
  });

  it("uses only the times the student chose, clear of classes, on the days they ticked", () => {
    const freeTime = [
      { from: "16:00", to: "19:00" }, // Mon
      null,
      { from: "12:00", to: "16:00" }, // Wed: Maths 13:00–15:00 sits in the middle
      { from: "16:00", to: "20:00" }, // Thu: Physics 17:00–19:00 leaves 16:00–16:50
      null,
      { from: "09:00", to: "12:00" }, // Sat
      null,
    ];
    const r = buildStudyPlan(week, inputs({ levels: { Maths: 2, Physics: 2, English: 2 }, hoursPerWeek: 12, sessionMinutes: 45, focus: "morning", weekends: false, freeTime }), ctx());
    expect(r.sessions.length).toBeGreaterThan(0);
    for (const s of r.sessions) {
      const w = freeTime[s.day];
      expect(w, `day ${s.day}`).toBeTruthy();
      expect(toMinutes(s.start)).toBeGreaterThanOrEqual(toMinutes(w!.from));
      expect(toMinutes(s.end)).toBeLessThanOrEqual(toMinutes(w!.to));
      for (const c of week.filter((c) => c.day === s.day)) expect(toMinutes(s.end) <= toMinutes(c.start) - 10 || toMinutes(s.start) >= toMinutes(c.end) + 10).toBe(true);
    }
    // Saturday counts although "weekends" is off: the student ticked it.
    expect(r.sessions.some((s) => s.day === 5)).toBe(true);
    // Too little time chosen: what doesn't fit is reported, not squeezed in elsewhere.
    expect(r.summary.unplacedSessions).toBeGreaterThan(0);
  });

  it("parts of the day: a morning and an evening, with the afternoon left out, on chosen days only", () => {
    const freeTime = [partsToWindows(["morning", "evening"]), null, partsToWindows(["afternoon"]), null, null, null, partsToWindows(["afternoon", "evening"])];
    const r = buildStudyPlan(week, inputs({ levels: { Maths: 2, Physics: 2, English: 2 }, hoursPerWeek: 14, sessionMinutes: 60, freeTime }), ctx());
    const inPart = (s: Class, from: string, to: string) => toMinutes(s.start) >= toMinutes(from) && toMinutes(s.end) <= toMinutes(to);
    expect(r.sessions.length).toBeGreaterThan(0);
    for (const s of r.sessions) {
      if (s.day === 0) expect(inPart(s, "06:00", "12:00") || inPart(s, "17:00", "21:30"), `${s.start}`).toBe(true);
      else if (s.day === 2) expect(inPart(s, "12:00", "17:00")).toBe(true);
      else if (s.day === 6) expect(inPart(s, "12:00", "21:30")).toBe(true);
      else throw new Error(`session on day ${s.day}`);
      for (const c of week.filter((c) => c.day === s.day)) expect(toMinutes(s.end) <= toMinutes(c.start) || toMinutes(s.start) >= toMinutes(c.end)).toBe(true);
    }
    expect(r.sessions.some((s) => s.day === 0 && toMinutes(s.start) < 12 * 60)).toBe(true);
    expect(r.sessions.some((s) => s.day === 0 && toMinutes(s.start) >= 17 * 60)).toBe(true);
  });
});

describe("parts of the day", () => {
  it("joins touching parts and reads them back, also from an exact time saved earlier", () => {
    expect(partsToWindows(["evening", "morning"])).toEqual([{ from: "06:00", to: "12:00" }, { from: "17:00", to: "21:30" }]);
    expect(partsToWindows(["morning", "afternoon"])).toEqual([{ from: "06:00", to: "17:00" }]);
    expect(partsToWindows([])).toBeNull();
    expect(windowsToParts(partsToWindows(["morning", "evening"]))).toEqual(["morning", "evening"]);
    expect(windowsToParts({ from: "16:00", to: "19:00" })).toEqual(["afternoon", "evening"]);
    expect(windowsToParts(null)).toEqual([]);
  });
});

describe("long subject names", () => {
  it("study sessions of a 60-character subject still pass the class rules", () => {
    const name = "Initiation à la traduction du français vers l'anglais (TRA1)".slice(0, 60).padEnd(60, "x");
    const lesson = classSchema.parse(cls({ name, day: 1, start: "08:00", end: "10:00" }));
    const r = buildStudyPlan([lesson], inputs({ levels: { [name]: 1 } }), { newId: ids(), now: at(0, "07:00"), timeZone: "UTC", planId: "p" });
    expect(r.sessions.length).toBeGreaterThan(0);
    for (const s of r.sessions) expect(() => classSchema.parse(s)).not.toThrow();
  });
});

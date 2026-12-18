import { describe, expect, it } from "vitest";
import { findOverlaps, freeTime, freeTimeIn, localNow, nextClass, studyBlock, weekAsText, workload } from "../src";
import { at, cls, task } from "./helpers";

const mon = [
  cls({ id: "a", name: "Maths", day: 0, start: "09:00", end: "10:30", room: "A12" }),
  cls({ id: "b", name: "Physics", day: 0, start: "13:00", end: "14:30" }),
];

describe("freeTime", () => {
  it("returns gaps ≥ 30 min between 08:00 and 20:00", () => {
    expect(freeTime(mon)).toEqual([
      { start: "08:00", end: "09:00", minutes: 60 },
      { start: "10:30", end: "13:00", minutes: 150 },
      { start: "14:30", end: "20:00", minutes: 330 },
    ]);
  });
  it("skips short gaps", () => {
    expect(freeTime([cls({ name: "x", day: 0, start: "08:20", end: "19:45" })])).toEqual([]);
  });
});

describe("studyBlock", () => {
  it("is at most 60 minutes and named after the nearest pending task", () => {
    const tasks = [
      task({ title: "Essay", dueAt: 300 }),
      task({ title: "Lab report", dueAt: 200 }),
      task({ title: "Old", dueAt: 50 }),
      task({ title: "Done one", dueAt: 150, done: true }),
    ];
    expect(studyBlock({ start: "10:30", end: "13:00", minutes: 150 }, tasks, 100)).toEqual({
      start: "10:30",
      end: "11:30",
      name: "Study: Lab report",
    });
    expect(studyBlock({ start: "10:30", end: "11:10", minutes: 40 }, [], 0)).toEqual({ start: "10:30", end: "11:10", name: "Study" });
  });
});

describe("workload", () => {
  it("sums hours per day and finds busiest and lightest", () => {
    const w = workload([...mon, cls({ name: "E", day: 2, start: "08:00", end: "09:00" })]);
    expect(w.hours).toEqual([3, 0, 1, 0, 0, 0, 0]);
    expect(w.busiest).toBe(0);
    expect(w.lightest).toBe(2);
    expect(w.freeDays).toEqual([1, 3, 4, 5, 6]);
  });
});

describe("nextClass", () => {
  it("finds a later class today", () => {
    const r = nextClass(mon, { day: 0, minutes: 11 * 60 })!;
    expect(r.cls.id).toBe("b");
    expect(r.label).toBe("today");
    expect(r.minutesUntil).toBe(120);
  });
  it("labels tomorrow and weekdays, wrapping around Sunday", () => {
    expect(nextClass(mon, { day: 6, minutes: 0 })!.label).toBe("tomorrow");
    const r = nextClass(mon, { day: 2, minutes: 0 })!;
    expect(r.label).toBe("weekday");
    expect(r.dayOffset).toBe(5);
  });
  it("can be the same class next week", () => {
    const r = nextClass([mon[0]!], { day: 0, minutes: 12 * 60 })!;
    expect(r.dayOffset).toBe(7);
  });
  it("is null with no classes", () => {
    expect(nextClass([], { day: 0, minutes: 0 })).toBeNull();
  });
});

describe("weekAsText", () => {
  it("lists days with classes", () => {
    expect(weekAsText(mon)).toBe("My timetable\n\n*Monday*\n09:00–10:30 Maths (A12)\n13:00–14:30 Physics");
  });
});

describe("findOverlaps", () => {
  it("finds overlapping classes on the same day but not touching ones or itself", () => {
    expect(findOverlaps(mon, { id: "new", day: 0, start: "10:00", end: "13:30" }).map((c) => c.id)).toEqual(["a", "b"]);
    expect(findOverlaps(mon, { id: "new", day: 0, start: "10:30", end: "13:00" })).toEqual([]);
    expect(findOverlaps(mon, { id: "a", day: 0, start: "09:00", end: "10:30" })).toEqual([]);
    expect(findOverlaps(mon, { id: "new", day: 1, start: "09:00", end: "10:30" })).toEqual([]);
  });
});

describe("localNow", () => {
  it("uses the given zone, not the host's", () => {
    // 2026-12-07 23:30 UTC is Tuesday 00:30 in Douala (UTC+1).
    expect(localNow(at(0, "23:30"), "Africa/Douala")).toEqual({ day: 1, minutes: 30, date: "2026-12-08" });
    expect(localNow(at(0, "23:30"), "UTC")).toEqual({ day: 0, minutes: 23 * 60 + 30, date: "2026-12-07" });
  });
});

describe("zonedToEpoch", () => {
  it("round-trips through localNow", async () => {
    const { zonedToEpoch } = await import("../src");
    const t = zonedToEpoch("2026-12-17", "08:00", "Africa/Douala");
    expect(t).toBe(Date.UTC(2026, 11, 17, 7, 0));
    expect(localNow(t, "Africa/Douala")).toEqual({ day: 3, minutes: 480, date: "2026-12-17" });
    expect(zonedToEpoch("2026-07-01", "09:30", "Europe/Paris")).toBe(Date.UTC(2026, 6, 1, 7, 30));
  });

  it("keeps free time inside the parts of the day the student chose", () => {
    const day = [cls({ name: "x", day: 0, start: "07:30", end: "09:30" }), cls({ name: "y", day: 0, start: "14:00", end: "16:00" })];
    // Morning and evening: 09:30–12:00, then 17:00–21:30 (past the usual 20:00 end).
    expect(freeTimeIn(day, [{ from: "06:00", to: "12:00" }, { from: "17:00", to: "21:30" }])).toEqual([
      { start: "06:00", end: "07:30", minutes: 90 },
      { start: "09:30", end: "12:00", minutes: 150 },
      { start: "17:00", end: "21:30", minutes: 270 },
    ]);
    expect(freeTimeIn(day, null)).toEqual(freeTime(day));
    expect(freeTimeIn([], [])).toEqual([]);
  });
});

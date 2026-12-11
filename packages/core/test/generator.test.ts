import { describe, expect, it } from "vitest";
import { DayTooShortError, generateTimetable, PALETTE, toMinutes, type GeneratorInputs } from "../src";
import { ids } from "./helpers";

const base: GeneratorInputs = {
  subjects: [
    { name: "Maths", perWeek: 4 },
    { name: "Physics", perWeek: 2 },
    { name: "English", perWeek: 1 },
  ],
  days: [true, true, true, true, true, false],
  dayStart: "08:00",
  dayEnd: "12:00",
  sessionMinutes: 55,
  breakMinutes: 10,
};

describe("generateTimetable", () => {
  it("places the right number of sessions per subject (checklist 3)", () => {
    const { classes, dropped } = generateTimetable(base, { newId: ids(), now: 1 });
    expect(dropped).toBe(0);
    const count = (n: string) => classes.filter((c) => c.name === n).length;
    expect(count("Maths")).toBe(4);
    expect(count("Physics")).toBe(2);
    expect(count("English")).toBe(1);
  });

  it("never repeats a subject on a day when another day has room (checklist 3)", () => {
    const { classes } = generateTimetable(base, { newId: ids(), now: 1 });
    for (let d = 0; d < 7; d++) {
      const names = classes.filter((c) => c.day === d).map((c) => c.name);
      expect(new Set(names).size).toBe(names.length);
    }
  });

  it("repeats a subject on a day only when needed", () => {
    const { classes } = generateTimetable(
      { ...base, subjects: [{ name: "Maths", perWeek: 4 }], days: [true, true, false, false, false, false] },
      { newId: ids(), now: 1 },
    );
    expect(classes.filter((c) => c.day === 0)).toHaveLength(2);
    expect(classes.filter((c) => c.day === 1)).toHaveLength(2);
  });

  it("places sessions back to back with breaks, inside the day", () => {
    const { classes } = generateTimetable(base, { newId: ids(), now: 1 });
    for (let d = 0; d < 5; d++) {
      const day = classes.filter((c) => c.day === d).sort((a, b) => a.start.localeCompare(b.start));
      day.forEach((c, i) => {
        expect(toMinutes(c.start)).toBe(8 * 60 + i * 65);
        expect(toMinutes(c.end) - toMinutes(c.start)).toBe(55);
        expect(toMinutes(c.end)).toBeLessThanOrEqual(12 * 60);
      });
    }
  });

  it("uses one palette colour per subject in input order", () => {
    const { classes } = generateTimetable(base, { newId: ids(), now: 1 });
    expect(classes.find((c) => c.name === "Maths")!.color).toBe(PALETTE[0]);
    expect(classes.find((c) => c.name === "Physics")!.color).toBe(PALETTE[1]);
    expect(classes.find((c) => c.name === "English")!.color).toBe(PALETTE[2]);
  });

  it("drops and counts sessions that do not fit", () => {
    const { classes, dropped } = generateTimetable(
      { ...base, days: [true, false, false, false, false, false], dayEnd: "10:00" },
      { newId: ids(), now: 1 },
    );
    expect(classes).toHaveLength(2); // (120 + 10) / (55 + 10) = 2 slots
    expect(dropped).toBe(5);
  });

  it("throws DayTooShortError when not even one session fits (checklist 4)", () => {
    expect(() => generateTimetable({ ...base, dayEnd: "08:30" }, { newId: ids(), now: 1 })).toThrow(DayTooShortError);
  });

  it("is deterministic", () => {
    const a = generateTimetable(base, { newId: ids(), now: 1 });
    const b = generateTimetable(base, { newId: ids(), now: 1 });
    expect(a).toEqual(b);
  });
});

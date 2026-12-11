import { describe, expect, it } from "vitest";
import { dueReminders, reminderKey } from "../src";
import { at, cls, task } from "./helpers";

const physics = cls({ id: "p", name: "Physics", day: 0, start: "13:00", end: "14:30" });
const run = (now: number, extra: Partial<Parameters<typeof dueReminders>[0]> = {}) =>
  dueReminders({ classes: [physics], tasks: [], leadMinutes: 5, timeZone: "UTC", now, ...extra });

describe("class reminders (checklist 5)", () => {
  it("fires inside (0, lead] and not outside it", () => {
    expect(run(at(0, "12:54"))).toEqual([]);
    expect(run(at(0, "12:55"))).toHaveLength(1);
    expect(run(at(0, "12:59"))).toHaveLength(1);
    expect(run(at(0, "13:00"))).toEqual([]);
  });

  it("fires once per day: same key all through the window, new key next week", () => {
    const keys = new Set([at(0, "12:55"), at(0, "12:57"), at(0, "12:59")].flatMap((t) => run(t).map(reminderKey)));
    expect(keys.size).toBe(1);
    const nextWeek = run(at(7, "12:56")).map(reminderKey);
    expect(keys.has(nextWeek[0]!)).toBe(false);
  });

  it("is off when leadMinutes is 0", () => {
    expect(run(at(0, "12:58"), { leadMinutes: 0 })).toEqual([]);
  });

  it("crosses midnight", () => {
    const early = cls({ id: "e", name: "Early", day: 1, start: "00:05", end: "01:00" });
    const r = dueReminders({ classes: [early], tasks: [], leadMinutes: 10, timeZone: "UTC", now: at(0, "23:58") });
    expect(r).toHaveLength(1);
    expect(r[0]!.occurrence).toBe("2026-12-08");
  });

  it("uses the user's zone", () => {
    // 11:56 UTC = 12:56 in Douala.
    expect(run(at(0, "11:56"), { timeZone: "Africa/Douala" })).toHaveLength(1);
    expect(run(at(0, "11:56"))).toEqual([]);
  });
});

describe("deadline reminders (checklist 6)", () => {
  const now = at(0, "08:00");
  it("due in 50 minutes → 1 h reminder only", () => {
    const r = run(now, { classes: [], tasks: [task({ id: "t", title: "Essay", dueAt: now + 50 * 60_000 })] });
    expect(r.map((x) => x.kind)).toEqual(["task1h"]);
  });
  it("due in 20 hours → 24 h reminder", () => {
    const r = run(now, { classes: [], tasks: [task({ id: "t", title: "Essay", dueAt: now + 20 * 3_600_000 })] });
    expect(r.map((x) => x.kind)).toEqual(["task24h"]);
  });
  it("skips done, deleted, overdue and far-off tasks", () => {
    const tasks = [
      task({ title: "done", dueAt: now + 60_000, done: true }),
      task({ title: "deleted", dueAt: now + 60_000, deletedAt: 1 }),
      task({ title: "overdue", dueAt: now - 60_000 }),
      task({ title: "later", dueAt: now + 25 * 3_600_000 }),
    ];
    expect(run(now, { classes: [], tasks })).toEqual([]);
  });
  it("boundaries: exactly 1 h is task1h, exactly 24 h is task24h", () => {
    const tasks = [task({ id: "a", title: "a", dueAt: now + 3_600_000 }), task({ id: "b", title: "b", dueAt: now + 24 * 3_600_000 })];
    expect(run(now, { classes: [], tasks }).map((x) => `${x.refId}:${x.kind}`)).toEqual(["a:task1h", "b:task24h"]);
  });
});

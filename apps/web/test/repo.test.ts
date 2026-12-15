import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db/db";
import {
  addClass,
  addTask,
  clearAll,
  getProfile,
  removeClass,
  replaceAllClasses,
  restoreClass,
  saveExamPlan,
  savePlan,
  setExamSessionDone,
  updateClass,
  updateProfile,
} from "@/lib/db/repo";
import { generateAndSave, parseSubjects } from "@/lib/generate";
import { adoptLocalData } from "@/lib/sync/engine";
import { takeDueReminders } from "@/lib/reminders/inPage";

const live = () => db.classes.filter((c) => c.deletedAt === null).toArray();

beforeEach(async () => {
  await db.delete();
  await db.open();
});

describe("exam plans", () => {
  const plan = (id: string, examTaskId: string) => ({
    id,
    examTaskId,
    subject: "Maths",
    date: "2026-12-20",
    topics: [],
    settings: { focus: "evening" as const, weekends: true, sessionMinutes: 60 as const, perDay: 1 as const },
    sessions: [
      { id: "s1", kind: "learn" as const, topicIds: [], date: "2026-12-10", start: "18:00", end: "19:00", done: false },
      { id: "s2", kind: "final" as const, topicIds: [], date: "2026-12-19", start: "18:00", end: "19:00", done: false },
    ],
    left: [],
  });

  it("keeps one plan per exam, ticks one session, stays out of sync and goes with the rest", async () => {
    await saveExamPlan(plan("a", "exam1"));
    await saveExamPlan(plan("other", "exam2"));
    await saveExamPlan(plan("b", "exam1"));
    expect((await db.examPlans.toArray()).map((p) => p.id).sort()).toEqual(["b", "other"]);
    await setExamSessionDone("b", "s2", true);
    expect((await db.examPlans.get("b"))!.sessions.map((s) => s.done)).toEqual([false, true]);
    expect((await db.examPlans.get("other"))!.sessions.map((s) => s.done)).toEqual([false, false]);
    expect(await db.outbox.count()).toBe(0);
    await clearAll();
    expect(await db.examPlans.count()).toBe(0);
  });

  it("follows its exam when records of another account get new ids", async () => {
    const exam = await addTask({ title: "Maths exam", kind: "exam", subject: "Maths", dueAt: 1 });
    await db.tasks.update(exam.id, { userId: "someone" });
    await saveExamPlan(plan("a", exam.id));
    await adoptLocalData("u1");
    const [task] = await db.tasks.toArray();
    expect(task!.id).not.toBe(exam.id);
    expect((await db.examPlans.get("a"))!.examTaskId).toBe(task!.id);
  });
});

describe("repositories", () => {
  it("validates, writes and queues every change", async () => {
    const c = await addClass({ name: " Physics ", day: 2, start: "13:00", end: "14:30", room: "A1" });
    expect(c.name).toBe("Physics");
    expect(c.color).toMatch(/^#/);
    expect(await db.outbox.where("recordId").equals(c.id).count()).toBe(1);
    await expect(addClass({ name: "Bad", day: 2, start: "14:00", end: "13:00", room: "" })).rejects.toThrow();
    await expect(addClass({ name: "", day: 2, start: "13:00", end: "14:00", room: "" })).rejects.toThrow();
    expect(await db.classes.count()).toBe(1);
  });

  it("reuses a subject's colour and picks a new one for a new subject", async () => {
    const a = await addClass({ name: "Maths", day: 0, start: "08:00", end: "09:00", room: "" });
    const b = await addClass({ name: "maths", day: 1, start: "08:00", end: "09:00", room: "" });
    const c = await addClass({ name: "English", day: 1, start: "10:00", end: "11:00", room: "" });
    expect(b.color).toBe(a.color);
    expect(c.color).not.toBe(a.color);
  });

  it("soft-deletes and restores (undo)", async () => {
    const c = await addClass({ name: "Maths", day: 0, start: "08:00", end: "09:00", room: "" });
    await removeClass(c.id);
    expect(await live()).toHaveLength(0);
    expect((await db.classes.get(c.id))!.deletedAt).not.toBeNull();
    await restoreClass(c.id);
    expect(await live()).toHaveLength(1);
  });

  it("edits a class and keeps its id", async () => {
    const c = await addClass({ name: "Maths", day: 0, start: "08:00", end: "09:00", room: "" });
    const u = await updateClass(c.id, { start: "10:00", end: "11:00", room: "B2" });
    expect(u).toMatchObject({ id: c.id, start: "10:00", room: "B2", color: c.color });
  });

  it("generator replaces all classes, plan sessions and plan included", async () => {
    await addClass({ name: "Old", day: 0, start: "08:00", end: "09:00", room: "" });
    await addClass({ name: "Study: Old", day: 0, start: "18:00", end: "19:00", room: "", planId: "p1" });
    await db.plans.add({ id: "p1", userId: "", inputsId: "i", summary: "", sessionCount: 1, minutes: 60, unplaced: [], createdAt: 1, updatedAt: 1, deletedAt: null });
    const r = await generateAndSave({
      subjects: [{ name: "Maths", perWeek: 2 }],
      days: [true, true, true, true, true, false],
      dayStart: "08:00",
      dayEnd: "12:00",
      sessionMinutes: 60,
      breakMinutes: 10,
    });
    expect(r).toEqual({ count: 2, dropped: 0 });
    expect((await live()).map((c) => c.name)).toEqual(["Maths", "Maths"]);
    expect((await db.plans.get("p1"))!.deletedAt).not.toBeNull();
    expect((await getProfile()).generator?.subjects).toEqual([{ name: "Maths", perWeek: 2 }]);
  });

  it("saving a plan deletes only the previous plan's sessions", async () => {
    const real = await addClass({ name: "Maths", day: 0, start: "08:00", end: "09:00", room: "" });
    const old = await addClass({ name: "Study: Maths", day: 1, start: "18:00", end: "19:00", room: "", planId: "old" });
    await savePlan(
      { id: "pi", userId: "", levels: { Maths: 3 }, exams: {}, focus: "evening", hoursPerWeek: 1, weekends: false, sessionMinutes: 60, updatedAt: 0 },
      { id: "new", inputsId: "pi", summary: "s", sessionCount: 1, minutes: 60, unplaced: [], createdAt: 2 },
      [{ ...old, id: "s1", planId: "new", day: 2 }],
    );
    const ids = (await live()).map((c) => c.id).sort();
    expect(ids).toEqual([real.id, "s1"].sort());
  });

  it("clear all removes everything and resets onboarding but keeps theme", async () => {
    await updateProfile({ onboarded: true, theme: "dark", name: "A" });
    await addClass({ name: "Maths", day: 0, start: "08:00", end: "09:00", room: "" });
    await addTask({ title: "Essay", kind: "homework", subject: "", dueAt: Date.now() + 1e6 });
    await clearAll();
    expect(await live()).toHaveLength(0);
    expect(await db.tasks.filter((t) => t.deletedAt === null).count()).toBe(0);
    expect(await getProfile()).toMatchObject({ onboarded: false, theme: "dark", name: "" });
  });
});

describe("in-page reminder log", () => {
  it("returns a due reminder once", async () => {
    await updateProfile({ timeZone: "UTC", leadMinutes: 5 });
    const now = Date.UTC(2026, 11, 7, 12, 56); // Monday 12:56 UTC
    await addClass({ name: "Physics", day: 0, start: "13:00", end: "14:00", room: "" });
    expect(await takeDueReminders(now)).toHaveLength(1);
    expect(await takeDueReminders(now + 20_000)).toHaveLength(0);
    expect(await takeDueReminders(now + 60_000)).toHaveLength(0);
  });
});

describe("parseSubjects", () => {
  it("reads 'Name, n' lines and flags bad ones", () => {
    expect(parseSubjects("Maths, 3\n\nPhysics;2\nEnglish 1\nArt")).toEqual({
      subjects: [
        { name: "Maths", perWeek: 3 },
        { name: "Physics", perWeek: 2 },
        { name: "English", perWeek: 1 },
        { name: "Art", perWeek: 1 },
      ],
      badLine: null,
    });
    expect(parseSubjects("Maths, 9").badLine).toBe(1);
  });
});

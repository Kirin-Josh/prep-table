import Dexie from "dexie";
import { beforeEach, describe, expect, it } from "vitest";
import { db, TimetableDB } from "@/lib/db/db";
import { addClass, addCommitments, COMMITMENT_COLOR } from "@/lib/db/repo";
import { generateAndSave } from "@/lib/generate";
import { AiError, parseAnswer } from "@/lib/ai/gateway";
import { invalidDeadlines, saveProposal, toProposal } from "@/lib/ai/quickAdd";
import { parseResult } from "@/lib/import/read";
import { emptyRow, invalidRows, rowOverlaps, saveRows, toRows, type Row } from "@/lib/import/save";
import { fromRow, toRow } from "@/lib/sync/rows";

const live = () => db.classes.filter((c) => c.deletedAt === null).toArray();
const row = (p: Partial<Row>): Row => ({ ...emptyRow(), ...p });

beforeEach(async () => {
  await db.delete();
  await db.open();
});

describe("Dexie v2 (§9.4)", () => {
  it("marks classes saved before v2 as lessons", async () => {
    const name = "upgrade-test";
    await Dexie.delete(name);
    const v1 = new Dexie(name);
    v1.version(1).stores({ classes: "id, day, planId, updatedAt, deletedAt" });
    await v1.table("classes").add({ id: "old", name: "Maths", day: 0, start: "08:00", end: "09:00", room: "", color: "#2563EB", planId: null, userId: "", updatedAt: 1, deletedAt: null });
    v1.close();

    const v2 = new TimetableDB(name);
    expect((await v2.classes.get("old"))?.kind).toBe("class");
    v2.close();
    await Dexie.delete(name);
  });
});

describe("commitments in the repositories", () => {
  it("are kept when the generator replaces the classes", async () => {
    await addCommitments([{ name: "Shop shift", day: 5, start: "09:00", end: "17:00", room: "" }]);
    await addClass({ name: "Old", day: 0, start: "08:00", end: "09:00", room: "" });
    await generateAndSave({ subjects: [{ name: "Maths", perWeek: 1 }], days: [true, false, false, false, false, false], dayStart: "08:00", dayEnd: "12:00", sessionMinutes: 60, breakMinutes: 0 });
    const names = (await live()).map((c) => `${c.name}:${c.kind}`).sort();
    expect(names).toEqual(["Maths:class", "Shop shift:commitment"]);
  });

  it("get the neutral colour and do not steal a subject colour", async () => {
    await addCommitments([{ name: "Church", day: 6, start: "09:00", end: "12:00", room: "St Paul" }]);
    const [c] = await live();
    expect(c).toMatchObject({ kind: "commitment", color: COMMITMENT_COLOR, room: "St Paul" });
    const lesson = await addClass({ name: "Physics", day: 0, start: "08:00", end: "09:00", room: "" });
    expect(lesson.kind).toBe("class");
    expect(lesson.color).not.toBe(COMMITMENT_COLOR);
  });
});

describe("import review", () => {
  it("turns reader entries into rows and flags low confidence", () => {
    const rows = toRows([
      { name: "Maths", day: 0, start: "08:00", end: "10:00", room: "B12", confidence: "high" },
      { name: "SVT", day: 1, start: "10:00", end: "12:00", room: "", confidence: "low" },
    ]);
    expect(rows.map((r) => [r.name, r.low])).toEqual([
      ["Maths", false],
      ["SVT", true],
    ]);
  });

  it("blocks saving on empty names and end-before-start", () => {
    const ok = row({ name: "Maths" });
    const noName = row({ name: "  " });
    const backwards = row({ name: "Physics", start: "10:00", end: "09:00" });
    expect([...invalidRows([ok, noName, backwards])]).toEqual([noName.key, backwards.key]);
  });

  it("warns about overlaps with other rows and with existing lessons", async () => {
    const a = row({ name: "Work", day: 2, start: "16:00", end: "18:00" });
    const b = row({ name: "Football", day: 2, start: "17:00", end: "19:00" });
    const lesson = await addClass({ name: "Physics", day: 2, start: "15:00", end: "16:30", room: "" });
    expect(rowOverlaps(a, [a, b], [lesson])).toEqual(["Physics 15:00–16:30", "Football 17:00–19:00"]);
  });

  it("saves classes with one colour per subject, replacing lessons but keeping commitments", async () => {
    await addCommitments([{ name: "Choir", day: 3, start: "17:00", end: "19:00", room: "" }]);
    await addClass({ name: "Typed earlier", day: 4, start: "08:00", end: "09:00", room: "" });
    const n = await saveRows("classes", [
      row({ name: "Maths", day: 0, start: "08:00", end: "10:00" }),
      row({ name: " Physics ", day: 1, start: "08:00", end: "10:00" }),
      row({ name: "maths", day: 2, start: "08:00", end: "10:00" }),
    ]);
    expect(n).toBe(3);
    const all = await live();
    expect(all.map((c) => c.name).sort()).toEqual(["Choir", "Maths", "Physics", "maths"]);
    const color = (name: string) => all.find((c) => c.name === name)!.color;
    expect(color("Maths")).toBe(color("maths"));
    expect(color("Maths")).not.toBe(color("Physics"));
  });

  it("adds commitments without touching lessons", async () => {
    await addClass({ name: "Maths", day: 0, start: "08:00", end: "09:00", room: "" });
    await saveRows("commitments", [row({ name: "Market", day: 5, start: "07:00", end: "12:00" })]);
    expect((await live()).map((c) => `${c.name}:${c.kind}`).sort()).toEqual(["Market:commitment", "Maths:class"]);
  });

  it("guards the shape of the function's answer", () => {
    expect(parseResult(null)).toEqual({ entries: [], warnings: [] });
    expect(parseResult({ entries: [], warnings: ["a", 3] })).toEqual({ entries: [], warnings: ["a"] });
  });
});

describe("sync rows carry kind", () => {
  it("sends kind up and treats a row without it as a lesson", async () => {
    await addCommitments([{ name: "Work", day: 1, start: "08:00", end: "12:00", room: "" }]);
    const [c] = await live();
    expect(toRow("classes", c!, "u").data.kind).toBe("commitment");
    const { kind: _drop, ...noKind } = toRow("classes", c!, "u").data;
    expect(fromRow("classes", "x", noKind)?.kind).toBe("class");
  });
});

describe("gateway answers (§11.6)", () => {
  const quota = { limit: 3, remaining: 2, resetsOn: "2027-01-01" };
  const errorOf = (status: number, text: string) => {
    try {
      parseAnswer(status, text);
    } catch (e) {
      return e as AiError;
    }
    throw new Error("expected an error");
  };

  it("passes the result and what is left", () => {
    expect(parseAnswer(200, JSON.stringify({ result: { entries: [] }, quota }))).toEqual({ result: { entries: [] }, quota });
  });

  it("turns server errors into codes, with the rows that could be saved", () => {
    expect(errorOf(422, JSON.stringify({ error: "unreadable", quota, partial: { entries: [1] } }))).toMatchObject({ code: "unreadable", quota, partial: { entries: [1] } });
    expect(errorOf(429, JSON.stringify({ error: "limit", quota: { ...quota, remaining: 0 } }))).toMatchObject({ code: "limit", quota: { remaining: 0 } });
    expect(errorOf(500, "<html>").code).toBe("failed");
    expect(errorOf(200, "").code).toBe("failed");
  });
});

describe("quick add (F2)", () => {
  const result = {
    classes: [{ name: "Maths", day: 0, start: "08:00", end: "10:00", room: "A12", confidence: "high" }],
    deadlines: [{ title: "Report", kind: "homework", subject: "Maths", date: "2026-12-14", time: "", confidence: "high" }],
  };

  it("flags a deadline without a time and fills in the form's default", () => {
    expect(toProposal(result).deadlines[0]).toMatchObject({ title: "Report", time: "18:00", low: true });
    expect(toProposal(null)).toEqual({ classes: [], deadlines: [] });
  });

  it("adds to what is there, in the student's time zone, and syncs it", async () => {
    await addClass({ name: "Physics", day: 1, start: "08:00", end: "09:00", room: "" });
    const before = await db.outbox.count();
    expect(await saveProposal(toProposal(result), "Africa/Douala")).toBe(2);
    expect((await live()).map((c) => c.name).sort()).toEqual(["Maths", "Physics"]);
    expect(await db.tasks.toArray()).toMatchObject([{ title: "Report", dueAt: Date.UTC(2026, 11, 14, 17), done: false }]);
    expect(await db.outbox.count()).toBe(before + 2);
  });

  it("saves nothing when one row is bad", async () => {
    const p = toProposal(result);
    p.deadlines[0]!.title = " ";
    expect(invalidDeadlines(p.deadlines).size).toBe(1);
    await expect(saveProposal(p, "Africa/Douala")).rejects.toThrow();
    expect(await live()).toHaveLength(0);
  });
});

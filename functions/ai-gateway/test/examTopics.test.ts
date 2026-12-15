import { describe, expect, it, vi } from "vitest";
import type { AiPlan } from "@timetable/core";
import { readConfig } from "../src/config";
import { MAX_SYLLABUS, type ExamTopicsResult } from "../src/features/examTopics";
import { handle, type Deps } from "../src/handler";
import type { Complete, Completion } from "../src/providers/types";
import { memoryStore } from "../src/store";

const NOW = Date.UTC(2026, 11, 16, 9);
const SYLLABUS = "Chapter 1: Sets and functions\nChapter 2: Quadratic equations (factorising, the formula)\nChapter 3: Trigonometry. Teacher: 677123456";
const topic = (name: string, over: object = {}) => ({ name, covers: "", size: 2, ...over });
const GOOD = { problem: "none", topics: [topic("Chapter 1: Sets and functions"), topic("Quadratic equations", { covers: "factorising, the formula", size: 3 }), topic("Trigonometry", { size: 1 })] };
const done = (o: unknown): Completion => ({ text: typeof o === "string" ? o : JSON.stringify(o), stop: "done", inputTokens: 1, outputTokens: 1 });

function setup(answer: () => unknown, plan: AiPlan = "plus") {
  const tiers: string[] = [];
  const model = vi.fn<Complete>(async () => done(answer()));
  const store = memoryStore();
  const d: Deps = {
    config: { target: (t) => (t !== "fallback" && tiers.push(t), { provider: "p", model: "m", complete: model }), filesFallback: () => [],
 dailyCap: () => null, monthlyBudget: null, prices: {}, plusForAll: false },
    store,
    now: () => NOW,
    log: () => {},
    deadline: NOW + 100_000,
    wait: async () => {},
    plan: async () => plan,
    adult: async () => true,
  };
  return { d, model, tiers, uses: () => store.counts.get("u1|examTopics|2026-12") ?? 0 };
}
const ask = (input: object, d: Deps) => handle("u1", { feature: "examTopics", input }, d);
const result = (a: Awaited<ReturnType<typeof ask>>) => (a.body as { result: ExamTopicsResult }).result;

describe("examTopics", () => {
  it("lists the topics without chapter numbers, and counts one use of the month", async () => {
    const { d, model, tiers, uses } = setup(() => GOOD);
    const a = await ask({ text: SYLLABUS, subject: "Maths" }, d);
    expect(a).toMatchObject({ status: 200, body: { quota: { limit: 10, remaining: 9, resetsOn: "2027-01-01" } } });
    expect(result(a)).toEqual({ problem: "none", topics: [topic("Sets and functions"), topic("Quadratic equations", { covers: "factorising, the formula", size: 3 }), topic("Trigonometry", { size: 1 })] });
    expect(uses()).toBe(1);
    expect(tiers).toEqual(["reasoning"]);
    expect(model.mock.calls[0]![0].input).toContain('"Maths"');
    expect(model.mock.calls[0]![0].input).not.toContain("677123456");
  });

  it("is for Plus only: on the free plan no model is asked", async () => {
    const { d, model, uses } = setup(() => GOOD, "free");
    expect(await ask({ text: SYLLABUS }, d)).toMatchObject({ status: 429, body: { error: "limit", quota: { limit: 0, remaining: 0 } } });
    expect(model).not.toHaveBeenCalled();
    expect(uses()).toBe(0);
  });

  it("leaves out topics the text doesn't mention, repeats and empty names", async () => {
    const { d } = setup(() => ({ problem: "none", topics: [topic("Trigonometry"), topic("Organic chemistry"), topic("trigonometry."), topic("  "), topic("Functions")] }));
    expect(result(await ask({ text: SYLLABUS }, d)).topics.map((t) => t.name)).toEqual(["Trigonometry", "Functions"]);
  });

  it("recognises topics whatever the accents, and cuts long texts at a whole word", async () => {
    const { d } = setup(() => ({ problem: "none", topics: [topic("Électricité", { covers: "résistances, ".repeat(20), size: 9 })] }));
    const [t] = result(await ask({ text: "Programme : electricite et optique" }, d)).topics;
    expect(t).toMatchObject({ name: "Électricité", size: 2 });
    expect(t!.covers).toMatch(/résistances$/);
    expect(t!.covers.length).toBeLessThanOrEqual(160);
    const long = setup(() => ({ problem: "none", topics: [topic("Speed, velocity, acceleration; distance-time and velocity-time graphs"), topic("Optique", { covers: "optique." })] }));
    expect(result(await ask({ text: "Speed, velocity… et optique" }, long.d)).topics).toEqual([topic("Speed, velocity, acceleration"), topic("Optique")]);
  });

  it("reads a file with the small reader, and takes its word for what is in it", async () => {
    const { d, tiers, model } = setup(() => GOOD);
    expect(result(await ask({ mediaType: "application/pdf", data: "QUJD" }, d)).topics).toHaveLength(3);
    expect(tiers).toEqual(["read"]);
    expect(model.mock.calls[0]![0].files).toHaveLength(1);
  });

  it("doesn't count a file with nothing to revise", async () => {
    const { d, uses } = setup(() => ({ problem: "noTopics", topics: [topic("Trigonometry")] }));
    expect(result(await ask({ text: SYLLABUS }, d))).toEqual({ problem: "noTopics", topics: [] });
    expect(uses()).toBe(0);
  });

  it("saves the complete topics of a broken answer, and answers classmates from the cache", async () => {
    const broken = setup(() => JSON.stringify(GOOD).slice(0, -30));
    const a = await ask({ text: SYLLABUS }, broken.d);
    expect(a).toMatchObject({ status: 422, body: { error: "unreadable", partial: { topics: [{ name: "Sets and functions" }, { name: "Quadratic equations" }] } } });
    expect(broken.uses()).toBe(0);
    const { d, model } = setup(() => GOOD);
    await ask({ text: SYLLABUS }, d);
    await handle("u2", { feature: "examTopics", input: { text: SYLLABUS } }, d);
    expect(model).toHaveBeenCalledTimes(1);
  });

  it("refuses empty, too long and unknown input", async () => {
    const { d } = setup(() => GOOD);
    expect((await ask({ text: "  " }, d)).status).toBe(400);
    expect((await ask({}, d)).status).toBe(400);
    expect((await ask({ mediaType: "text/html", data: "QUJD" }, d)).status).toBe(400);
    expect((await ask({ text: "a".repeat(MAX_SYLLABUS + 1) }, d)).status).toBe(413);
  });
});

it("turns Plus on for everyone only when asked to", () => {
  expect(readConfig({}).plusForAll).toBe(false);
  expect(readConfig({ PLUS_FOR_ALL: "0" }).plusForAll).toBe(false);
  expect(readConfig({ PLUS_FOR_ALL: "1" }).plusForAll).toBe(true);
});

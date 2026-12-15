import type { PlanFacts } from "@timetable/core";
import { describe, expect, it, vi } from "vitest";
import { whyPlan } from "../src/features/whyPlan";
import { handle, type Deps } from "../src/handler";
import type { Complete, Completion } from "../src/providers/types";
import { memoryStore } from "../src/store";

const NOW = Date.UTC(2026, 11, 12, 9);
const FACTS: PlanFacts = {
  focus: "evening",
  hoursPerWeek: 8,
  sessionMinutes: 60,
  weekends: false,
  inFocus: 5,
  afterLesson: 2,
  commitments: true,
  subjects: [
    { name: "Maths", sessions: 4, level: 3, exam: "2026-12-18", examSoon: true, days: [0, 2] },
    { name: "English 677123456", sessions: 1, level: 1, exam: "", examSoon: false, days: [4] },
  ],
  unplaced: ["Maths"],
};
const EN = { explanation: "Maths gets 4 sessions because you find it hard and your exam on 18 December is close.", tip: "Do one Maths past paper in 60 minutes." };
const FR = { explanation: "Tu as 4 séances de maths, car l’examen du 18 décembre est proche.", tip: "Fais un ancien sujet." };
const input = (over: object = {}, locale = "en") => whyPlan.parseInput({ facts: { ...FACTS, ...over }, locale }, NOW);

describe("why this plan", () => {
  it("rejects facts that don't look like a plan", () => {
    for (const over of [{ subjects: [] }, { focus: "night" }, { hoursPerWeek: 999 }, { subjects: [{ ...FACTS.subjects[0], exam: "2026-02-30" }] }]) {
      expect(() => input(over)).toThrow("bad_request");
    }
    expect(() => whyPlan.parseInput(null, NOW)).toThrow("bad_request");
  });

  it("gives the model facts in words, in the student's language, without phone numbers", () => {
    const en = whyPlan.prompt(input()).input;
    expect(en).toContain("Maths: 4 session(s) a week (Monday, Wednesday); level: finds it hard; exam on 18 December, close, so it got more time");
    expect(en).toContain("English [phone]: 1 session(s)");
    expect(en).toContain("in English.");
    const fr = whyPlan.prompt(input({}, "fr")).input;
    expect(fr).toContain("exam on 18 décembre");
    expect(fr).toContain("in French");
  });

  it("turns down made-up numbers, the wrong language and empty or runaway answers", () => {
    expect(whyPlan.parseOutput(EN, input())).toEqual(EN);
    expect(whyPlan.parseOutput(FR, input({}, "fr"))).toEqual(FR);
    expect(whyPlan.parseOutput({ ...EN, explanation: EN.explanation.replace("18", "19") }, input())).toBeNull();
    expect(whyPlan.parseOutput(FR, input())).toBeNull();
    expect(whyPlan.parseOutput(EN, input({}, "fr"))).toBeNull();
    expect(whyPlan.parseOutput({ ...EN, tip: " " }, input())).toBeNull();
    expect(whyPlan.parseOutput({ ...EN, tip: "a".repeat(500) }, input())).toBeNull();
    expect(whyPlan.parseOutput({ ...EN, tip: "**Do** one\n\npaper." }, input())?.tip).toBe("Do one paper.");
  });

  it("has no monthly limit and isn't cached on the server, but the daily cap holds", async () => {
    const done = (o: unknown): Completion => ({ text: JSON.stringify(o), stop: "done", inputTokens: 1, outputTokens: 1 });
    const model = vi.fn<Complete>(async () => done(EN));
    const store = memoryStore();
    const d: Deps = {
      config: { target: () => ({ provider: "groq", model: "m", complete: model }), filesFallback: () => [],
 dailyCap: () => null, monthlyBudget: null, prices: {}, plusForAll: false },
      store,
      now: () => NOW,
      log: () => {},
      deadline: NOW + 100_000,
      wait: async () => {},
      plan: async () => "free",
      adult: async () => true,
    };
    const body = { feature: "whyPlan", input: { facts: FACTS, locale: "en" } };
    for (let i = 0; i < 40; i++) expect(await handle("u1", body, d)).toMatchObject({ status: 200, body: { result: EN } });
    expect(store.cache.size).toBe(0);
    expect(await handle("u1", body, d)).toMatchObject({ status: 429, body: { error: "daily_limit" } });
  });
});

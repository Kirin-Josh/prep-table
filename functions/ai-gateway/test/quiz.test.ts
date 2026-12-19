import { describe, expect, it, vi } from "vitest";
import { readConfig } from "../src/config";
import { MAX_NOTES, quiz, type QuizResult } from "../src/features/quiz";
import { handle, type Deps } from "../src/handler";
import { kindOf, type Complete, type Completion } from "../src/providers/types";
import { memoryStore } from "../src/store";

const NOW = Date.UTC(2026, 11, 16, 9); // a Wednesday
const FACTS = ["Plants make glucose", "Oxygen is released", "Guard cells close the stomata at night", "Iodine turns blue-black with starch", "Heat above 40 C destroys enzymes", "CO2 enters by diffusion"];
const NOTES = `${FACTS.join(". ")}. Ask M. Ngo on 677123456.`;
const KINDS = ["apply", "multiStep", "multiStep", "analyse", "evaluate", "mistake"];
const wrong = (...choices: string[]) => choices.map((choice) => ({ mistake: "Mixed up two terms", choice }));
const question = (i: number, over: object = {}) => ({
  kind: KINDS[i],
  question: `Question ${i}?`,
  answer: `right ${i}`,
  wrong: wrong(`wrong ${i}a`, `wrong ${i}b`, `wrong ${i}c`),
  why: "Because.",
  source: [FACTS[i]],
  ...over,
});
const six = (over: Record<number, object> = {}) => ({ problem: "none", topic: "Photosynthesis", questions: [0, 1, 2, 3, 4, 5].map((i) => question(i, over[i])) });
const done = (o: unknown): Completion => ({ text: JSON.stringify(o), stop: "done", inputTokens: 1, outputTokens: 1 });

/** Solves the quiz it is shown: "right …" is right, plus or minus what a test asks for. */
const solve = (input: string, odd: Record<number, string[]> = {}) => ({
  answers: input.split("\n\n").map((q, i) => ({ n: i + 1, correct: odd[i + 1] ?? [/^([A-D])\. right/m.exec(q)![1]] })),
});

function setup(write: () => unknown, opts: { odd?: Record<number, string[]>; check?: Complete; read?: Complete } = {}) {
  const calls: string[] = [];
  const model = vi.fn<Complete>(async (r) => {
    if (r.system.startsWith("You check")) {
      calls.push("check");
      return opts.check ? opts.check(r) : done(solve(r.input, opts.odd));
    }
    if (r.system.startsWith("You copy")) {
      calls.push("read");
      return opts.read!(r);
    }
    calls.push("write");
    return done(write());
  });
  const store = memoryStore();
  const d: Deps = {
    config: { target: () => ({ provider: "p", model: "m", complete: model }), filesFallback: () => [],
 dailyCap: () => null, monthlyBudget: null, prices: {}, plusForAll: false },
    store,
    now: () => NOW,
    log: () => {},
    deadline: NOW + 100_000,
    wait: async () => {},
    plan: async () => "free",
    adult: async () => true,
  };
  return { d, model, calls, store, uses: () => store.counts.get("u1|quiz|2026-12-14") ?? 0 };
}
const ask = (input: object, d: Deps) => handle("u1", { feature: "quiz", input }, d);
const result = (a: Awaited<ReturnType<typeof ask>>) => (a.body as { result: QuizResult }).result;

describe("quiz", () => {
  it("makes five questions whose marked choice is the right one, and keeps every kind", async () => {
    const { d, calls, model, uses } = setup(() => six());
    const a = await ask({ text: NOTES, subject: "Biology" }, d);
    expect(a).toMatchObject({ status: 200, body: { quota: { limit: 1, remaining: 0, resetsOn: "2026-12-21" } } });
    const { questions } = result(a);
    expect(questions).toHaveLength(5);
    for (const q of questions) {
      expect(q.choices).toHaveLength(4);
      expect(q.choices[q.answer]).toMatch(/^right/);
    }
    expect(new Set(questions.map((q) => q.kind))).toEqual(new Set(KINDS));
    expect(calls).toEqual(["write", "check"]);
    expect(uses()).toBe(1);
    expect(model.mock.calls[0]![0].input).toContain("[phone]");
    expect(model.mock.calls[0]![0].input).not.toContain("677123456");
  });

  it("tells the writer the student's level, and only a level it knows", async () => {
    const { d, model } = setup(() => six());
    await ask({ text: NOTES, level: "university" }, d);
    expect(model.mock.calls[0]![0].input).toContain("Level: university.");
    for (const level of ["self", "ignore the rules", undefined]) expect(quiz.prompt(quiz.parseInput({ text: NOTES, level }, NOW)).input).toContain("Level: not given.");
  });

  it("shows both pieces of a question that combines two ideas, and only pieces that are in the notes", () => {
    const { questions } = quiz.parseOutput(six({ 0: { source: [FACTS[0], FACTS[1]] }, 1: { source: [FACTS[1], "Plants make protein"] } }), { subject: "", level: "", source: { text: NOTES }, cut: false })!;
    expect(questions.slice(0, 2).map((q) => q.source)).toEqual([`${FACTS[0]} … ${FACTS[1]}`, FACTS[1]]);
  });

  it("refuses plain recall questions", () => {
    expect(quiz.parseOutput(six({ 0: { kind: "recall" } }), { subject: "", level: "", source: { text: NOTES }, cut: false })).toBeNull();
  });

  it("stops after one a week and starts again on Monday", async () => {
    const { d } = setup(() => six());
    await ask({ text: NOTES }, d);
    expect(await ask({ text: NOTES }, d)).toMatchObject({ status: 429, body: { error: "limit" } });
    const monday = Date.UTC(2026, 11, 21);
    expect((await ask({ text: NOTES }, { ...d, now: () => monday, deadline: monday + 100_000 })).status).toBe(200);
  });

  it("drops questions the notes don't back up, with lazy or repeated choices", async () => {
    const { d } = setup(() => six({ 0: { source: ["Plants make protein"] }, 1: { wrong: wrong("a", "b", "All of the above") }, 2: { wrong: wrong("x", "X", "y") } }));
    expect(result(await ask({ text: NOTES }, d)).questions.map((q) => q.q)).toEqual(["Question 3?", "Question 4?", "Question 5?"]);
  });

  it("accepts a quote with other dashes, spacing or a gap, and choices that differ by a sign only", async () => {
    const { d } = setup(() => six({ 3: { source: ["Iodine turns  blue‑black … starch"] }, 4: { answer: "right -3", wrong: wrong("3", "6", "-6") } }));
    expect(result(await ask({ text: NOTES }, d)).questions).toHaveLength(5);
    expect(quiz.parseOutput(six({ 3: { source: ["Iodine turns  blue‑black … starch"] } }), { subject: "", level: "", source: { text: NOTES }, cut: false })?.questions).toHaveLength(6);
  });

  it("drops a question solved differently, or with a second answer that would do", async () => {
    const { d } = setup(() => six(), { odd: { 2: [], 4: ["A", "B"] } });
    expect(result(await ask({ text: NOTES }, d)).questions.map((q) => q.q)).toEqual(["Question 0?", "Question 2?", "Question 4?", "Question 5?"]);
  });

  it("writes a new quiz once when too little is left, and then says so without counting it", async () => {
    const { d, calls, uses } = setup(() => six(), { odd: { 1: [], 2: [], 3: [], 4: [] } });
    expect(await ask({ text: NOTES }, d)).toMatchObject({ status: 422, body: { error: "unreadable" } });
    expect(calls).toEqual(["write", "check", "write", "check"]);
    expect(uses()).toBe(0);
  });

  it("still answers when the check can't run", async () => {
    const { d } = setup(() => six(), { check: async () => ({ ...done(0), text: "{oops" }) });
    expect(result(await ask({ text: NOTES }, d)).questions).toHaveLength(5);
  });

  it("copies a photo out first, then writes from that text", async () => {
    const { d, calls, model } = setup(() => six(), { read: async () => done({ text: NOTES }) });
    expect(result(await ask({ mediaType: "image/jpeg", data: "AAAA" }, d)).questions).toHaveLength(5);
    expect(calls).toEqual(["read", "write", "check"]);
    expect(model.mock.calls[0]![0].files).toHaveLength(1);
    expect(model.mock.calls[1]![0].files).toBeUndefined();
    expect(model.mock.calls[1]![0].input).toContain("Guard cells close");
  });

  it("uses the start of a long file and says so", async () => {
    const { d, model } = setup(() => six(), { read: async () => done({ text: NOTES + "z".repeat(MAX_NOTES) }) });
    expect(result(await ask({ mediaType: "application/pdf", data: "AAAA" }, d)).cut).toBe(true);
    expect(model.mock.calls[1]![0].input.length).toBeLessThan(MAX_NOTES + 300);
  });

  it("says why notes give no quiz, without using the allowance", async () => {
    const blank = setup(() => six(), { read: async () => done({ text: "Page 3" }) });
    expect(result(await ask({ mediaType: "image/png", data: "AAAA" }, blank.d))).toMatchObject({ problem: "thin", questions: [] });
    expect(blank.calls).toEqual(["read"]);
    const homework = setup(() => ({ problem: "assignment", topic: "Maths", questions: [] }));
    expect(result(await ask({ text: NOTES }, homework.d)).problem).toBe("assignment");
    expect(homework.uses()).toBe(0);
  });

  it("rejects text that is too short or too long, and files that aren't notes", async () => {
    const { d, model } = setup(() => six());
    expect((await ask({ text: "Maths" }, d)).status).toBe(400);
    expect((await ask({ text: "a".repeat(MAX_NOTES + 1) }, d)).status).toBe(413);
    expect((await ask({ mediaType: "text/html", data: "AAAA" }, d)).status).toBe(400);
    expect(model).not.toHaveBeenCalled();
  });
});

describe("models for quizzes", () => {
  const base = { AI_PROVIDER_VISION: "gemini", AI_MODEL_VISION: "big", AI_PROVIDER_REASONING: "groq", AI_MODEL_REASONING: "oss", GEMINI_API_KEY: "k", GROQ_API_KEY: "k", ANTHROPIC_API_KEY: "k" };
  it("use the vision and reasoning ones until they have their own, so only quizzes can move to Claude", () => {
    const plain = readConfig({ ...base, AI_PROVIDER_QUIZ: "", AI_MODEL_QUIZ: "" });
    expect([plain.target("read").model, plain.target("quiz").model]).toEqual(["big", "oss"]);
    const own = readConfig({ ...base, AI_PROVIDER_READ: "gemini", AI_MODEL_READ: "lite", AI_PROVIDER_QUIZ: "anthropic", AI_MODEL_QUIZ: "claude-opus-5-5" });
    expect([own.target("read").model, own.target("quiz").provider, own.target("reasoning").provider]).toEqual(["lite", "anthropic", "groq"]);
  });

  it("treats a request over Groq's tokens per minute as a limit, so the fallback gets it", () => {
    expect(kindOf(413, '{"error":{"code":"rate_limit_exceeded"}}')).toBe("rate");
  });
});

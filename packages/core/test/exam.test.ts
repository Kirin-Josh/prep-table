import { describe, expect, it } from "vitest";
import { addDays, buildExamPlan, examTrouble, MAX_TOPICS, replacedBy, toMinutes, type ExamPlanInput, type ExamSession, type ExamTopic } from "../src";
import { at, cls, ids } from "./helpers";

const TODAY = "2026-12-07"; // a Monday
const topics = (n: number, over: Partial<ExamTopic> = {}): ExamTopic[] =>
  Array.from({ length: n }, (_, i) => ({ id: `t${i + 1}`, name: `Topic ${i + 1}`, covers: "", size: 2, level: 2, ...over }));
const input = (over: Partial<ExamPlanInput> & { days?: number } = {}): ExamPlanInput => ({
  subject: "Maths",
  examDate: addDays(TODAY, over.days ?? 21),
  topics: topics(6),
  settings: { focus: "evening", weekends: true, sessionMinutes: 60, perDay: 1 },
  classes: [],
  taken: [],
  done: [],
  ...over,
});
const ctx = (now = at(0, "08:00")) => ({ now, timeZone: "UTC", newId: ids() });
const of = (list: ExamSession[], kind: ExamSession["kind"]) => list.filter((s) => s.kind === kind);

/** What must hold for any plan. */
function sound(p: ExamPlanInput, r: ReturnType<typeof buildExamPlan>) {
  const fresh = r.sessions.filter((s) => !s.done);
  for (const s of fresh) {
    expect(s.date >= TODAY && s.date < p.examDate).toBe(true);
    const day = (new Date(`${s.date}T00:00:00Z`).getUTCDay() + 6) % 7;
    for (const c of p.classes.filter((c) => c.day === day && c.planId === null)) {
      expect(toMinutes(s.start) >= toMinutes(c.end) + 10 || toMinutes(s.end) + 10 <= toMinutes(c.start)).toBe(true);
    }
  }
  for (const d of new Set(fresh.map((s) => s.date))) {
    const own = fresh.filter((s) => s.date === d);
    expect(own.length).toBeLessThanOrEqual(p.settings.perDay);
    own.slice(1).forEach((s, i) => expect(s.start >= own[i]!.end).toBe(true));
  }
  // Every topic is learnt or named as left out, never both.
  const learnt = new Set(of(r.sessions, "learn").flatMap((s) => s.topicIds));
  for (const t of p.topics) expect(learnt.has(t.id)).toBe(!r.left.includes(t.id));
}

describe("buildExamPlan", () => {
  it("learns in order, looks back later, and ends with practice and a last look", () => {
    const p = input();
    const r = buildExamPlan(p, ctx());
    sound(p, r);
    expect(r.left).toEqual([]);
    const first = p.topics.map((t) => r.sessions.findIndex((s) => s.kind === "learn" && s.topicIds[0] === t.id));
    expect(first).toEqual([...first].sort((a, b) => a - b));
    for (const s of of(r.sessions, "review")) {
      const i = r.sessions.indexOf(s);
      expect(s.topicIds.every((id) => r.sessions.slice(0, i).some((x) => x.kind === "learn" && x.topicIds[0] === id))).toBe(true);
    }
    expect(of(r.sessions, "practice")).toHaveLength(2);
    expect(r.sessions.at(-1)!.kind).toBe("final");
    expect(r.sessions.at(-1)!.date).toBe(addDays(p.examDate, -1));
  });

  it("gives a big, hard topic more sessions than a small, known one, and puts the weakest in the last look", () => {
    const list = topics(2);
    list[0] = { ...list[0]!, size: 1, level: 1 };
    list[1] = { ...list[1]!, size: 3, level: 3 };
    const r = buildExamPlan(input({ topics: list }), ctx());
    expect(of(r.sessions, "learn").map((s) => s.topicIds[0])).toEqual(["t1", "t2", "t2", "t2", "t2"]);
    expect(of(r.sessions, "final")[0]!.topicIds[0]).toBe("t2");
  });

  it("holds for any number of topics, days and sessions a day", () => {
    const classes = [0, 1, 2, 3, 4].map((day) => cls({ name: "Physics", day: day as 0, start: "08:00", end: "19:30" }));
    for (const n of [1, 2, 3, 4, 7, 13, MAX_TOPICS])
      for (const days of [1, 2, 3, 5, 9, 30, 120])
        for (const perDay of [1, 2, 3] as const)
          for (const level of [1, 3] as const)
            for (const weekends of [true, false]) {
              const p = input({ topics: topics(n, { level }), days, classes, settings: { focus: "evening", weekends, sessionMinutes: 45, perDay } });
              sound(p, buildExamPlan(p, ctx()));
            }
  });

  it("puts topics together when time is short, and names the best known ones that don't fit", () => {
    const list = topics(12).map((t, i) => ({ ...t, level: (i < 6 ? 1 : 3) as 1 | 3 }));
    const r = buildExamPlan(input({ topics: list, days: 3, settings: { focus: "evening", weekends: true, sessionMinutes: 60, perDay: 2 } }), ctx());
    expect(r.left).toEqual([]);
    expect(of(r.sessions, "learn").map((s) => s.topicIds.length)).toEqual([3, 3, 3, 3]);
    const tight = buildExamPlan(input({ topics: list, days: 1, settings: { focus: "evening", weekends: true, sessionMinutes: 60, perDay: 2 } }), ctx());
    expect(tight.left).toEqual(["t6", "t5", "t4", "t3", "t2", "t1"]);
  });

  it("plans nothing on or after the exam day, or in the hours already gone", () => {
    expect(buildExamPlan(input({ days: 0 }), ctx())).toEqual({ sessions: [], left: ["t6", "t5", "t4", "t3", "t2", "t1"] });
    expect(buildExamPlan(input({ days: -3 }), ctx()).sessions).toEqual([]);
    expect(buildExamPlan(input({ days: 1 }), ctx(at(0, "18:10"))).sessions.every((s) => s.start >= "18:25")).toBe(true);
    expect(buildExamPlan(input({ days: 1 }), ctx(at(0, "21:00"))).sessions).toEqual([]);
  });

  it("takes the weekly plan's place for the same subject and stays clear of the others", () => {
    const classes = [
      cls({ name: "Study: maths", day: 1, start: "06:30", end: "07:30", planId: "p" }),
      ...[0, 1, 2, 3, 4, 5, 6].map((day) => cls({ name: "Study: Physics", day: day as 0, start: "17:00", end: "18:00", planId: "p" })),
    ];
    const r = buildExamPlan(input({ classes, topics: topics(6, { level: 3 }) }), ctx());
    const tuesday = r.sessions.find((s) => s.date === "2026-12-08")!;
    expect(tuesday).toMatchObject({ start: "06:30", end: "07:30" });
    expect(replacedBy(classes[0]!, "Maths", tuesday)).toBe(true);
    expect(replacedBy(classes[2]!, "Maths", tuesday)).toBe(false);
    expect(r.sessions.filter((s) => s.date !== "2026-12-08" && s.start < "18:00" && s.end > "17:00")).toEqual([]);
  });

  it("stays clear of the plan for another exam", () => {
    const other = buildExamPlan(input({ subject: "Physics", days: 10 }), ctx());
    const r = buildExamPlan(input({ days: 10, taken: other.sessions }), ctx());
    for (const s of r.sessions) expect(other.sessions.some((o) => o.date === s.date && o.start < s.end && o.end > s.start)).toBe(false);
  });

  it("keeps what is done and plans only the rest", () => {
    const p = input();
    const first = buildExamPlan(p, ctx());
    const done = first.sessions.filter((s) => s.kind === "learn").slice(0, 4).map((s) => ({ ...s, done: true }));
    const again = buildExamPlan({ ...p, done }, ctx(at(6, "08:00")));
    expect(again.sessions.filter((s) => s.done)).toEqual(done);
    expect(again.sessions.filter((s) => !s.done).every((s) => s.date >= "2026-12-13")).toBe(true);
    const fresh = again.sessions.filter((s) => !s.done && s.kind === "learn").flatMap((s) => s.topicIds);
    expect(fresh).not.toContain("t1");
    expect(again.left).toEqual([]);
    for (const t of p.topics) expect(again.sessions.some((s) => s.kind === "learn" && s.topicIds.includes(t.id))).toBe(true);
  });
});

describe("examTrouble", () => {
  it("counts sessions gone by without a tick and those on top of something new", () => {
    const { sessions } = buildExamPlan(input(), ctx());
    const plan = { subject: "Maths", sessions };
    expect(examTrouble(plan, [], [], { now: at(0, "08:00"), timeZone: "UTC" })).toEqual({ missed: 0, clashes: 0 });
    const later = { now: at(2, "08:00"), timeZone: "UTC" };
    expect(examTrouble(plan, [], [], later).missed).toBe(sessions.filter((s) => s.date < "2026-12-09").length);
    expect(examTrouble({ ...plan, sessions: sessions.map((s) => ({ ...s, done: true })) }, [], [], later)).toEqual({ missed: 0, clashes: 0 });
    const next = sessions.find((s) => s.date > "2026-12-09")!;
    const day = ((new Date(`${next.date}T00:00:00Z`).getUTCDay() + 6) % 7) as 0;
    const here = { day, start: next.start, end: next.end };
    expect(examTrouble(plan, [cls({ name: "Choir", kind: "commitment", ...here })], [], later).clashes).toBeGreaterThan(0);
    expect(examTrouble(plan, [cls({ name: "Study: Maths", planId: "p", ...here })], [], later).clashes).toBe(0);
  });
});

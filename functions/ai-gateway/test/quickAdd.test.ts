import { describe, expect, it, vi } from "vitest";
import { checkDate, DAYS } from "../src/features/dates";
import { MAX_TEXT, quickAdd } from "../src/features/quickAdd";
import { redact } from "../src/features/redact";
import { handle, type Deps } from "../src/handler";
import { ProviderError, type Complete, type Completion } from "../src/providers/types";
import { memoryStore } from "../src/store";

/** Saturday 12 December 2026, 09:00 in UTC. */
const NOW = Date.UTC(2026, 11, 12, 9);
const done = (o: unknown): Completion => ({ text: typeof o === "string" ? o : JSON.stringify(o), stop: "done", inputTokens: 1, outputTokens: 1 });
const parse = (text: string, over: object = {}) => quickAdd.parseInput({ text, timeZone: "Africa/Douala", subjects: ["Maths"], ...over }, NOW);

function deps(groq: Complete, gem: Complete = groq): Deps {
  return {
    config: {
      target: (t) => (t === "fast" ? { provider: "groq", model: "q", complete: groq } : { provider: "gemini", model: "g", complete: gem }),
      filesFallback: () => [],
      dailyCap: () => null,
      monthlyBudget: null,
      prices: {},
      plusForAll: false,
    },
    store: memoryStore(),
    now: () => NOW,
    log: () => {},
    deadline: NOW + 100_000,
    wait: async () => {},
    plan: async () => "free",
    adult: async () => true,
  };
}
const body = { feature: "quickAdd", input: { text: "Maths lundi et mercredi 8h–10h salle A12", timeZone: "Africa/Douala", subjects: ["Maths"] } };
const slot = (day: number) => ({ name: "Maths", day, start: "08:00", end: "10:00", room: "A12", confidence: "high" });
/** As the model writes them: days by name, and the words the date came from. */
const sentSlot = (day: number) => ({ ...slot(day), day: DAYS[day] });
const wire = (d: object, dateText = "") => ({ ...d, dateText });
const report = { title: "Linked lists report", kind: "homework", subject: "", date: "2026-12-14", time: "", confidence: "high" };

describe("redact", () => {
  it("drops WhatsApp sender names but keeps the sent date", () => {
    expect(redact("[12/12, 14:03] Jean Paul: CC de maths demain\n[12/12/2026, 14:05:10] Mme Ngo: salle B2")).toBe(
      "[12/12, 14:03] CC de maths demain\n[12/12/2026, 14:05:10] salle B2",
    );
    expect(redact("12/12/2026, 14:03 - Délégué L2: TP lundi: page 4")).toBe("[12/12/2026, 14:03] TP lundi: page 4");
  });

  it("drops phone numbers and emails, and leaves dates, times and rooms alone", () => {
    expect(redact("call +237 677 12 34 56 or 677123456 or 6 77 12 34 56, 699 123 456, a.b@uni.cm")).toBe("call [phone] or [phone] or [phone], [phone], [email]");
    const keep = "Physics 2026-12-14 08:00-10:00, 14/12/2026 8h30, Amphi 500, 10-12 Room 214";
    expect(redact(keep)).toBe(keep);
  });
});

describe("quick add", () => {
  it("rejects empty or oversize text and unknown time zones", () => {
    expect(() => parse("  ")).toThrow("bad_request");
    expect(() => parse("a".repeat(MAX_TEXT + 1))).toThrow("too_large");
    expect(() => parse("Maths", { timeZone: "Mars/Base" })).toThrow("bad_request");
  });

  it("gives the model a calendar in the student's own time zone", () => {
    const late = quickAdd.parseInput({ text: "x", timeZone: "Africa/Douala" }, Date.UTC(2026, 11, 12, 23, 30));
    expect(late).toMatchObject({ today: "2026-12-13", day: 6 });
    const { input } = quickAdd.prompt(parse("Report due next Monday"));
    expect(input).toContain("Saturday 2026-12-12 (today)");
    expect(input).toContain("Monday 2026-12-14\n");
    expect(input).toContain('["Maths"]');
  });

  it("keeps valid rows, marks doubtful dates, and drops impossible ones", () => {
    const out = quickAdd.parseOutput(
      {
        classes: [sentSlot(0), { ...sentSlot(1), end: "07:00" }],
        deadlines: [
          wire({ ...report, time: "9:30" }, "next Monday"),
          wire({ ...report, title: "Past", date: "2026-12-01" }),
          wire({ ...report, title: "No such day", date: "2026-02-30" }),
          wire({ ...report, title: "Nonsense", date: "soon" }),
          wire({ ...report, title: "Odd time", time: "evening" }),
        ],
      },
      parse("x"),
    )!;
    expect(out.classes).toEqual([slot(0)]);
    expect(out.deadlines.map((d) => [d.title, d.time, d.confidence])).toEqual([
      ["Past", "", "low"],
      ["Odd time", "", "high"],
      ["Linked lists report", "09:30", "high"],
    ]);
    expect(quickAdd.parseOutput({ classes: [] }, parse("x"))).toBeNull();
  });

  it("works out simple dates itself and flags what the model got wrong", () => {
    const today = "2026-12-12"; // Saturday
    const check = (phrase: string, date: string, sent = false) => {
      const r = checkDate(phrase, date, today, sent);
      return `${r.date} ${r.sure ? "sure" : "check"}`;
    };
    // Both seen with a real model: a Wednesday for "vendredi prochain", a Monday for "mardi prochain".
    expect(check("vendredi prochain", "2026-12-23")).toBe("2026-12-18 check");
    expect(check("pour mardi prochain", "2026-12-14")).toBe("2026-12-15 check");
    expect(check("next Monday", "2026-12-14")).toBe("2026-12-14 sure");
    expect(check("demain", "2026-12-14")).toBe("2026-12-13 check");
    // "Saturday" on a Saturday can be today; "next Saturday" can't.
    expect(check("Saturday", "2026-12-12")).toBe("2026-12-12 sure");
    expect(check("next Saturday", "2026-12-12")).toBe("2026-12-19 check");
    // Too rich to redo, but the weekday must still fit.
    expect(check("in two weeks on Friday", "2026-12-25")).toBe("2026-12-25 sure");
    expect(check("vendredi 15 janvier", "2027-01-14")).toBe("2027-01-14 check");
    expect(check("le 15 janvier", "2027-01-15")).toBe("2027-01-15 sure");
    // A pasted message counts from the day it was sent.
    expect(check("demain", "2026-12-11", true)).toBe("2026-12-11 sure");
  });

  it("uses the text provider, counts against its own allowance and isn't cached", async () => {
    const groq = vi.fn<Complete>(async () => done({ classes: [sentSlot(0), sentSlot(2)], deadlines: [] }));
    const d = deps(groq);
    expect(await handle("u1", body, d)).toMatchObject({ status: 200, body: { result: { classes: [slot(0), slot(2)] }, quota: { limit: 30, remaining: 29 } } });
    await handle("u1", body, d);
    expect(groq).toHaveBeenCalledTimes(2);
    expect(groq.mock.calls[0]![0].files).toBeUndefined();
  });

  it("falls back to Gemini when Groq is rate-limited", async () => {
    const gem = vi.fn(async () => done({ classes: [], deadlines: [wire(report)] }));
    const a = await handle("u1", body, deps(async () => Promise.reject(new ProviderError("rate", "x")), gem));
    expect(a).toMatchObject({ status: 200, body: { result: { deadlines: [report] } } });
    expect(gem).toHaveBeenCalledTimes(1);
  });

  it("doesn't count text with nothing to add", async () => {
    expect(await handle("u1", body, deps(async () => done({ classes: [], deadlines: [] })))).toMatchObject({ status: 200, body: { quota: { remaining: 30 } } });
  });

  it("saves what it can from a broken answer", async () => {
    const broken = `{"classes": [${JSON.stringify(sentSlot(0))}], "deadlines": [${JSON.stringify(report)}, {"title": "cut o`;
    expect(await handle("u1", body, deps(async () => done(broken)))).toMatchObject({
      status: 422,
      body: { error: "unreadable", partial: { classes: [{ name: "Maths", confidence: "low" }], deadlines: [{ title: "Linked lists report", confidence: "low" }] } },
    });
  });
});

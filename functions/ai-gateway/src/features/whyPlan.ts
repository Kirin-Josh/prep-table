/**
 * F3 Why this plan?: the facts behind a study plan, put into plain words, plus one tip. The app works
 * the facts out (`planFacts` in core); the model only words them.
 */
import type { PlanFacts } from "@timetable/core";
import { z } from "zod";
import system from "../../prompts/whyPlan.md";
import { DAYS, isDate } from "./dates";
import { redact } from "./redact";
import { str } from "./snap";
import { InputError, type Feature, type Locale } from "./types";

export interface WhyPlanInput {
  facts: PlanFacts;
  locale: Locale;
}

export interface WhyPlanResult {
  explanation: string;
  tip: string;
}

const name = z.string().trim().min(1).max(60);
const count = z.int().min(0).max(100);
const factsSchema: z.ZodType<PlanFacts> = z.object({
  focus: z.enum(["morning", "afternoon", "evening"]),
  hoursPerWeek: z.int().min(1).max(30),
  sessionMinutes: z.int().min(10).max(240),
  weekends: z.boolean(),
  inFocus: count,
  afterLesson: count,
  commitments: z.boolean(),
  subjects: z
    .array(
      z.object({
        name,
        sessions: count,
        level: z.union([z.literal(1), z.literal(2), z.literal(3)]),
        exam: z.string().refine((d) => d === "" || isDate(d)),
        examSoon: z.boolean(),
        days: z.array(z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5), z.literal(6)])).max(7),
      }),
    )
    .min(1)
    .max(30),
  unplaced: z.array(name).max(30),
});

const wire = z.object({ explanation: z.string(), tip: z.string() });
const { $schema: _, ...schema } = z.toJSONSchema(wire) as Record<string, unknown>;

const LEVEL = { 1: "strong", 2: "getting there", 3: "finds it hard" } as const;
const FOCUS = { morning: "morning (06:00-12:00)", afternoon: "afternoon (12:00-17:00)", evening: "evening (17:00-21:30)" } as const;
const LANGUAGE: Record<Locale, string> = {
  en: "Write both fields in English.",
  fr: 'Write both fields in French: say "tu", use everyday school words ("séance", "cours", "matière", "le soir"), and no adjective that shows whether the student is a boy or a girl ("cette matière te va bien", not "tu es fort").',
};
/** Seen live: an English request answered in French. These words turn up in any French answer to a "tu". */
const FRENCH = /(?<!\p{L})(?:tu|ton|ta|tes|séances?)(?!\p{L})/iu;

function describeFacts({ facts: f, locale }: WhyPlanInput): string {
  const total = f.subjects.reduce((n, s) => n + s.sessions, 0);
  const date = (d: string) => new Intl.DateTimeFormat(locale === "fr" ? "fr-FR" : "en-GB", { day: "numeric", month: "long", timeZone: "UTC" }).format(Date.parse(d));
  const subjects = f.subjects.map((s) =>
    [
      `- ${s.name}: ${s.sessions} session(s) a week${s.days.length ? ` (${s.days.map((d) => DAYS[d]).join(", ")})` : ""}`,
      `level: ${LEVEL[s.level]}`,
      s.exam ? `exam on ${date(s.exam)}${s.examSoon ? ", close, so it got more time" : ", not close yet, so it did not change the plan"}` : "no exam date given",
    ].join("; "),
  );
  return [
    `Sessions placed: ${total}, of ${f.sessionMinutes} minutes each. The student asked for ${f.hoursPerWeek} hours a week${f.weekends ? ", weekends included" : ", weekdays only"}.`,
    `Best focus time, chosen by the student: ${FOCUS[f.focus]}. Sessions inside it: ${f.inFocus} of ${total}.`,
    `Sessions on the day after a lesson in the same subject (not the same day), to go over it while it is fresh: ${f.afterLesson} of ${total}.`,
    f.commitments ? "Sessions were kept clear of lessons and of the student's other commitments." : "Sessions were kept clear of lessons.",
    `Subjects, most sessions first:\n${subjects.join("\n")}`,
    f.unplaced.length ? `The plan wanted at least one more session for ${f.unplaced.join(", ")}, but there was no free time left for it.` : "Every session found a place.",
    `\n${LANGUAGE[locale]}`,
  ].join("\n");
}

/** One paragraph of plain text. */
const plain = (v: string, max: number) => str(v.replace(/[*_#`]+/g, "").replace(/\s+/g, " "), max + 1);

export const whyPlan: Feature<WhyPlanInput, WhyPlanResult> = {
  // The small model mixed the facts up ("right after the lesson" for the day after) and wrote poor French.
  tier: () => "reasoning",
  system,
  schema,

  parseInput(raw) {
    const b = (raw ?? {}) as Record<string, unknown>;
    const r = factsSchema.safeParse(b.facts);
    if (!r.success) throw new InputError("bad_request");
    // A subject may carry a teacher's number ("Maths 677…"); the model has no use for it.
    const subjects = r.data.subjects.map((s) => ({ ...s, name: redact(s.name) }));
    return { facts: { ...r.data, subjects, unplaced: r.data.unplaced.map(redact) }, locale: b.locale === "fr" ? "fr" : "en" };
  },

  prompt: (input) => ({ input: describeFacts(input) }),

  parseOutput(raw, input) {
    const r = wire.safeParse(raw);
    if (!r.success) return null;
    const explanation = plain(r.data.explanation, 900);
    const tip = plain(r.data.tip, 400);
    if (!explanation || !tip || explanation.length > 900 || tip.length > 400) return null;
    if (FRENCH.test(explanation) !== (input.locale === "fr")) return null;
    // A number that isn't in the facts was made up: ask again rather than tell a student a wrong exam date.
    const known = new Set(describeFacts(input).match(/\d+/g));
    if ((explanation.match(/\d+/g) ?? []).some((n) => !known.has(n))) return null;
    return { explanation, tip };
  },

  // Half an explanation helps nobody.
  salvage: () => ({ explanation: "", tip: "" }),

  worthCounting: () => true,

  // About one student's plan. The app keeps it on their device.
  cacheable: () => false,
};

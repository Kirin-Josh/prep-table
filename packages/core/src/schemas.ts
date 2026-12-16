// zod/mini: same validation as `zod`, tree-shakable, so the web bundle stays within budget (§12).
import * as z from "zod/mini";

/** "HH:MM", 24-hour. */
export const hhmm = z.string().check(z.regex(/^([01]\d|2[0-3]):[0-5]\d$/, "time"));
const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const intIn = (min: number, max: number) => z.int().check(z.minimum(min), z.maximum(max));
const timestamp = z.int().check(z.minimum(0));
const text = (min: number, max: number) => z.string().check(z.trim(), z.minLength(min), z.maxLength(max));

export const DAY_COUNT = 7;
export const day = intIn(0, 6);
export const hexColor = z.string().check(z.regex(/^#[0-9a-fA-F]{6}$/));

const syncFields = {
  userId: z.string(),
  updatedAt: timestamp,
  deletedAt: z.nullable(timestamp),
};

export const generatorInputsSchema = z
  .object({
    subjects: z.array(z.object({ name: text(1, 60), perWeek: intIn(1, 7) })).check(z.minLength(1)),
    days: z.array(z.boolean()).check(z.length(6)),
    dayStart: hhmm,
    dayEnd: hhmm,
    sessionMinutes: intIn(10, 240),
    breakMinutes: intIn(0, 120),
  })
  .check(
    z.refine((g) => toMin(g.dayEnd) > toMin(g.dayStart), { path: ["dayEnd"], message: "endAfterStart" }),
    z.refine((g) => g.days.some(Boolean), { path: ["days"], message: "noDays" }),
  );
export type GeneratorInputs = z.infer<typeof generatorInputsSchema>;

export const levelSchema = z.enum(["secondary", "university", "self"]);
export const leadMinutesSchema = z.union([z.literal(0), z.literal(5), z.literal(10), z.literal(15), z.literal(30)]);

export const profileSchema = z.object({
  id: z.string(),
  name: z.string().check(z.maxLength(60)),
  level: levelSchema,
  timeZone: z.string().check(z.minLength(1)),
  leadMinutes: leadMinutesSchema,
  locale: z.enum(["en", "fr"]),
  /** "system": not chosen yet (Settings only offers light and dark; see resolveTheme in apps/web/lib/theme.ts). */
  theme: z.enum(["system", "light", "dark"]),
  onboarded: z.boolean(),
  generator: z.nullable(generatorInputsSchema),
  updatedAt: timestamp,
});
export type Profile = z.infer<typeof profileSchema>;

/** "commitment" = anything that isn't a lesson (work, chores, church, sport): busy time, never a study subject (§9.4). */
export const classKindSchema = z.enum(["class", "commitment"]);
export type ClassKind = z.infer<typeof classKindSchema>;

export const classSchema = z
  .object({
    id: z.string().check(z.minLength(1)),
    // 60 for what students type, plus 7 for "Study: " (STUDY_PREFIX) on study sessions of a 60-character subject.
    name: text(1, 67),
    // Rows written before v2 (Dexie v1, Appwrite without the column) have no kind.
    kind: z._default(classKindSchema, "class"),
    day,
    start: hhmm,
    end: hhmm,
    room: z.string().check(z.maxLength(40)),
    color: hexColor,
    planId: z.nullable(z.string()),
    ...syncFields,
  })
  .check(z.refine((c) => toMin(c.end) > toMin(c.start), { path: ["end"], message: "endAfterStart" }));
export type Class = z.infer<typeof classSchema>;

export const taskSchema = z.object({
  id: z.string().check(z.minLength(1)),
  title: text(1, 120),
  kind: z.enum(["homework", "exam"]),
  subject: z.string().check(z.maxLength(60)),
  dueAt: z.int(),
  done: z.boolean(),
  ...syncFields,
});
export type Task = z.infer<typeof taskSchema>;

export const comfortSchema = z.union([z.literal(1), z.literal(2), z.literal(3)]);
export type Comfort = z.infer<typeof comfortSchema>;
export const freeWindowSchema = z.object({ from: hhmm, to: hhmm });
export type FreeWindow = z.infer<typeof freeWindowSchema>;

export const focusSchema = z.enum(["morning", "afternoon", "evening"]);
export type Focus = z.infer<typeof focusSchema>;

export const planInputsSchema = z.object({
  id: z.string().check(z.minLength(1)),
  userId: z.string(),
  levels: z.record(z.string(), comfortSchema),
  exams: z.record(z.string(), z.union([z.string().check(z.regex(/^\d{4}-\d{2}-\d{2}$/)), z.literal("")])),
  focus: focusSchema,
  hoursPerWeek: intIn(1, 30),
  weekends: z.boolean(),
  sessionMinutes: z.union([z.literal(30), z.literal(45), z.literal(60), z.literal(90)]),
  /**
   * The times the student chose to study, Monday to Sunday: the parts of the day they picked, as windows
   * (one window, from an earlier version, is still read). null: not that day. Absent or null: the plan
   * finds free time itself, between classes, guided by `focus` and `weekends`.
   */
  freeTime: z.optional(z.nullable(z.array(z.union([z.null(), freeWindowSchema, z.array(freeWindowSchema)])).check(z.length(7)))),
  updatedAt: timestamp,
});
export type PlanInputs = z.infer<typeof planInputsSchema>;

export const planSchema = z.object({
  id: z.string().check(z.minLength(1)),
  inputsId: z.string(),
  summary: z.string(),
  sessionCount: z.int().check(z.minimum(0)),
  minutes: z.int().check(z.minimum(0)),
  unplaced: z.array(z.string()),
  createdAt: timestamp,
  ...syncFields,
});
export type Plan = z.infer<typeof planSchema>;

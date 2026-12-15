/**
 * F2 Quick add: "Physics Tue and Thu 8–10 Amphi 500", or a pasted class message, becomes weekly
 * classes and deadlines. The student confirms them before anything is saved.
 */
import { addDays, daysBetween, hhmm, localNow } from "@timetable/core";
import { z } from "zod";
import system from "../../prompts/quickAdd.md";
import { checkDate, DAYS, isDate } from "./dates";
import { redact } from "./redact";
import { clean as cleanSlots, flatObjects, str, type SnapEntry } from "./snap";
import { InputError, type Feature } from "./types";

export const MAX_TEXT = 1000;
const MAX_SUBJECTS = 20;

export interface QuickAddInput {
  text: string;
  /** The student's date, "YYYY-MM-DD", and weekday (0 = Monday). */
  today: string;
  day: number;
  subjects: string[];
}

export interface QuickAddDeadline {
  title: string;
  kind: "homework" | "exam";
  subject: string;
  date: string;
  /** "" when the text gives no time. */
  time: string;
  confidence: "high" | "low";
}

export interface QuickAddResult {
  classes: SnapEntry[];
  deadlines: QuickAddDeadline[];
}

const confidence = z.enum(["high", "low"]);
const wire = z.object({
  classes: z.array(
    z.object({
      name: z.string(),
      day: z.enum(DAYS),
      start: z.string().describe('24-hour "HH:MM".'),
      end: z.string().describe('24-hour "HH:MM", after start.'),
      room: z.string(),
      confidence,
    }),
  ),
  deadlines: z.array(
    z.object({
      title: z.string(),
      kind: z.enum(["homework", "exam"]),
      subject: z.string(),
      dateText: z.string().describe("The exact words that say when, copied from the text."),
      date: z.string().describe('"YYYY-MM-DD".'),
      time: z.string().describe('24-hour "HH:MM", or "" if not given.'),
      confidence,
    }),
  ),
});
const { $schema: _, ...schema } = z.toJSONSchema(wire) as Record<string, unknown>;

/** The text carries its own sent date, as messages copied from WhatsApp do. */
const SENT = /^\[\d{1,2}[/.]\d{1,2}/m;

function cleanDeadlines(raw: unknown[], { today, text }: QuickAddInput): QuickAddDeadline[] {
  return raw
    .flatMap((e): QuickAddDeadline[] => {
      const x = (e ?? {}) as Record<string, unknown>;
      const title = str(x.title, 120);
      const read = str(x.date, 10);
      if (!title || !isDate(read)) return [];
      const { date, sure } = checkDate(str(x.dateText, 120), read, today, SENT.test(text));
      const t = str(x.time, 5);
      const time = t && hhmm.safeParse(t.padStart(5, "0")).success ? t.padStart(5, "0") : "";
      const away = daysBetween(today, date);
      return [
        {
          title,
          kind: x.kind === "exam" ? "exam" : "homework",
          subject: str(x.subject, 60),
          date,
          time,
          // Already past, or more than a year off: probably a misread date.
          confidence: x.confidence === "high" && sure && away >= 0 && away <= 366 ? "high" : "low",
        },
      ];
    })
    .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
}

export const quickAdd: Feature<QuickAddInput, QuickAddResult> = {
  tier: () => "fast",
  system,
  schema,

  parseInput(raw, now) {
    const b = (raw ?? {}) as Record<string, unknown>;
    if (typeof b.text !== "string" || !b.text.trim() || typeof b.timeZone !== "string") throw new InputError("bad_request");
    if (b.text.length > MAX_TEXT) throw new InputError("too_large");
    let here;
    try {
      here = localNow(now, b.timeZone);
    } catch {
      throw new InputError("bad_request"); // unknown time zone
    }
    const subjects = (Array.isArray(b.subjects) ? b.subjects : []).map((s) => str(s, 60)).filter(Boolean);
    return { text: redact(b.text.trim()), today: here.date, day: here.day, subjects: subjects.slice(0, MAX_SUBJECTS) };
  },

  prompt({ text, today, day, subjects }) {
    // Models are poor at date arithmetic, so give them a calendar to look dates up in (`checkDate` then checks).
    const calendar = Array.from({ length: 15 }, (_, i) => `${DAYS[(day + i) % 7]} ${addDays(today, i)}${i === 0 ? " (today)" : i === 1 ? " (tomorrow)" : ""}`);
    return {
      input: [
        `Calendar:\n${calendar.join("\n")}`,
        `The student's subjects: ${subjects.length ? JSON.stringify(subjects) : "none yet"}`,
        `The student's text, between the lines:\n-----\n${text}\n-----`,
      ].join("\n\n"),
    };
  },

  parseOutput(raw, input) {
    const r = wire.safeParse(raw);
    if (!r.success) return null;
    return { classes: cleanSlots({ entries: r.data.classes, warnings: [] }).entries, deadlines: cleanDeadlines(r.data.deadlines, input) };
  },

  salvage(text, input) {
    const rows = flatObjects(text);
    const low = <T extends object>(list: T[]) => list.map((e) => ({ ...e, confidence: "low" as const }));
    return {
      classes: low(cleanSlots({ entries: rows.filter((r) => "name" in r), warnings: [] }).entries),
      deadlines: low(cleanDeadlines(rows.filter((r) => "title" in r), input)),
    };
  },

  worthCounting: (out) => out.classes.length + out.deadlines.length > 0,

  // Depends on the day and the student, and pasted messages are private.
  cacheable: () => false,
};

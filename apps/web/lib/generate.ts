import { generateTimetable, generatorInputsSchema, type GeneratorInputs, type Profile } from "@timetable/core";
import { replaceAllClasses, updateProfile } from "./db/repo";
import { newId } from "./ids";

type Times = Pick<GeneratorInputs, "dayStart" | "dayEnd" | "sessionMinutes" | "breakMinutes">;

/** Defaults per level, as shown on the setup screen. */
export const LEVEL_DEFAULTS: Record<Profile["level"], Times> = {
  secondary: { dayStart: "07:30", dayEnd: "15:30", sessionMinutes: 55, breakMinutes: 10 },
  university: { dayStart: "08:00", dayEnd: "17:00", sessionMinutes: 90, breakMinutes: 15 },
  self: { dayStart: "09:00", dayEnd: "17:00", sessionMinutes: 60, breakMinutes: 10 },
};

export const WEEKDAYS_ONLY = [true, true, true, true, true, false];

/** "Name, 3" per line → subjects. Returns the first bad line (1-based) on error. */
export function parseSubjects(text: string): { subjects: GeneratorInputs["subjects"]; badLine: number | null } {
  const subjects: GeneratorInputs["subjects"] = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.trim();
    if (!line) continue;
    const m = /^(.+?)\s*(?:[,;:\t]\s*|\s+[x×]?)(\d+)\s*$/.exec(line);
    const name = (m ? m[1]! : line).trim().slice(0, 60);
    const perWeek = m ? Number(m[2]) : 1;
    if (!name || perWeek < 1 || perWeek > 7) return { subjects, badLine: i + 1 };
    subjects.push({ name, perWeek });
  }
  return { subjects, badLine: null };
}

export const subjectsToText = (s: GeneratorInputs["subjects"]) => s.map((x) => `${x.name}, ${x.perWeek}`).join("\n");

/**
 * Runs the generator, replaces all classes and remembers the answers.
 * Throws DayTooShortError (from core) or a ZodError for bad input.
 */
export async function generateAndSave(input: GeneratorInputs, extra: Partial<Profile> = {}): Promise<{ count: number; dropped: number }> {
  const inputs = generatorInputsSchema.parse(input);
  const { classes, dropped } = generateTimetable(inputs, { newId, now: Date.now() });
  await replaceAllClasses(classes);
  await updateProfile({ ...extra, generator: inputs });
  return { count: classes.length, dropped };
}

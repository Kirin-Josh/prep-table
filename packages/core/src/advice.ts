import type { Class, PlanInputs } from "./schemas";
import { FOCUS_WINDOWS, isLesson, STUDY_PREFIX } from "./planner";
import { daysBetween, localNow, toMinutes } from "./time";

/** §9.5. Reading methods, strongest signal first. The UI turns ids into words. */
export type Method = "pastPapers" | "recallSpaced" | "reviewNotes" | "workedExamples" | "activeRecall";

export type Reason =
  | { kind: "exam"; date: string; days: number }
  | { kind: "dayAfterClass" }
  | { kind: "focus" }
  | { kind: "hardest" }
  | { kind: "lightDay" };

export interface SessionAdvice {
  subject: string;
  method: Method;
  /** Session ≥ 60 min: suggest 25-minute blocks with 5-minute breaks. */
  split: boolean;
  /** At most two, most important first. */
  reasons: Reason[];
}

/** A day with at most this many minutes of lessons counts as light. */
const LIGHT_DAY_MINUTES = 120;

export const subjectOfSession = (name: string): string => (name.startsWith(STUDY_PREFIX) ? name.slice(STUDY_PREFIX.length) : name);

/** How to use a study session, and why it sits where it does. Pure: `now` and the zone come from the caller. */
export function sessionAdvice(
  session: Pick<Class, "name" | "day" | "start" | "end">,
  classes: Class[],
  inputs: Pick<PlanInputs, "levels" | "exams" | "focus" | "freeTime">,
  ctx: { now: number; timeZone: string },
): SessionAdvice {
  const subject = subjectOfSession(session.name);
  const lessons = classes.filter((c) => c.deletedAt === null && isLesson(c));
  const today = localNow(ctx.now, ctx.timeZone).date;

  const exam = inputs.exams[subject];
  const examDays = exam ? daysBetween(today, exam) : -1;
  const examSoon = exam && examDays >= 0 && examDays <= 14 ? { date: exam, days: examDays } : null;
  const dayBefore = (session.day + 6) % 7;
  const classDayBefore = lessons.some((c) => c.name === subject && c.day === dayBefore);
  const struggling = (inputs.levels[subject] ?? 2) === 3;

  const method: Method =
    examSoon && examSoon.days <= 7
      ? "pastPapers"
      : examSoon
        ? "recallSpaced"
        : classDayBefore
          ? "reviewNotes"
          : struggling
            ? "workedExamples"
            : "activeRecall";

  const start = toMinutes(session.start);
  const end = toMinutes(session.end);
  const [fs, fe] = FOCUS_WINDOWS[inputs.focus];
  const lessonMinutes = lessons.filter((c) => c.day === session.day).reduce((m, c) => m + toMinutes(c.end) - toMinutes(c.start), 0);

  const reasons: Reason[] = [];
  if (examSoon) reasons.push({ kind: "exam", ...examSoon });
  if (classDayBefore) reasons.push({ kind: "dayAfterClass" });
  if (!inputs.freeTime && start >= fs && end <= fe) reasons.push({ kind: "focus" });
  if (struggling) reasons.push({ kind: "hardest" });
  if (lessonMinutes <= LIGHT_DAY_MINUTES) reasons.push({ kind: "lightDay" });

  return { subject, method, split: end - start >= 60, reasons: reasons.slice(0, 2) };
}

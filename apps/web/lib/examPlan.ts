/** Exam plans (P1): fitting one in with everything else the student has on. */
import { buildExamPlan, type Class, type ExamPlanResult, type Taken } from "@timetable/core";
import type { ExamPlan } from "./db/db";
import { newId } from "./ids";

/** Times the other exam plans use. */
export const takenBy = (plans: ExamPlan[], except: string | undefined): Taken[] => plans.filter((p) => p.id !== except).flatMap((p) => p.sessions.filter((s) => !s.done));

export const fitExamPlan = (
  p: Pick<ExamPlan, "subject" | "date" | "topics" | "settings"> & { id?: string; sessions?: ExamPlan["sessions"] },
  classes: Class[],
  plans: ExamPlan[],
  ctx: { now: number; timeZone: string },
): ExamPlanResult =>
  buildExamPlan(
    { subject: p.subject, examDate: p.date, topics: p.topics, settings: p.settings, classes, taken: takenBy(plans, p.id), done: (p.sessions ?? []).filter((s) => s.done) },
    { ...ctx, newId },
  );

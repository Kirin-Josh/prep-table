import type { Class, Comfort, Focus, Plan, PlanInputs } from "./schemas";
import { subjectOfSession } from "./advice";
import { FOCUS_WINDOWS, isCommitment, isLesson, planSubjects } from "./planner";
import { daysBetween, localNow, toMinutes, type Day } from "./time";

/**
 * F3 "Why this plan?": what the planner (§9.2) did for this student, as facts. The AI only puts them into
 * words, so it has nothing to guess. Built from what is saved, so the same plan always gives the same facts.
 */
export interface PlanFacts {
  focus: Focus;
  hoursPerWeek: number;
  sessionMinutes: number;
  weekends: boolean;
  /** Sessions that start and end inside the best-focus window. */
  inFocus: number;
  /** Sessions the day after that subject's lesson. */
  afterLesson: number;
  /** The student also has work, chores, sport… that sessions were kept clear of. */
  commitments: boolean;
  /** Most sessions first. */
  subjects: {
    name: string;
    sessions: number;
    /** 1 strong · 2 getting there · 3 struggling. */
    level: Comfort;
    /** "YYYY-MM-DD", or "" for none (or one already past when the plan was made). */
    exam: string;
    /** The exam was at most 14 days away, so the subject got more time. */
    examSoon: boolean;
    days: Day[];
  }[];
  /** Subjects with a session that found no free time. */
  unplaced: string[];
}

export function planFacts(plan: Plan, inputs: PlanInputs, classes: Class[], timeZone: string): PlanFacts {
  const live = classes.filter((c) => c.deletedAt === null);
  const sessions = live.filter((c) => c.planId === plan.id);
  const lessonOn = new Set(live.filter(isLesson).map((c) => `${c.day}|${c.name}`));
  const [from, to] = FOCUS_WINDOWS[inputs.focus];
  const madeOn = localNow(plan.createdAt, timeZone).date;

  const subjects = planSubjects(live).map(({ name }) => {
    const own = sessions.filter((s) => subjectOfSession(s.name) === name);
    const date = inputs.exams[name] ?? "";
    const away = date ? daysBetween(madeOn, date) : -1;
    return {
      name,
      sessions: own.length,
      level: inputs.levels[name] ?? 2,
      exam: away >= 0 ? date : "",
      examSoon: away >= 0 && away <= 14,
      days: [...new Set(own.map((s) => s.day))].sort((a, b) => a - b) as Day[],
    };
  });

  return {
    focus: inputs.focus,
    hoursPerWeek: inputs.hoursPerWeek,
    sessionMinutes: inputs.sessionMinutes,
    weekends: inputs.weekends,
    inFocus: sessions.filter((s) => toMinutes(s.start) >= from && toMinutes(s.end) <= to).length,
    afterLesson: sessions.filter((s) => lessonOn.has(`${(s.day + 6) % 7}|${subjectOfSession(s.name)}`)).length,
    commitments: live.some(isCommitment),
    subjects: subjects.sort((a, b) => b.sessions - a.sessions || a.name.localeCompare(b.name)),
    unplaced: plan.unplaced,
  };
}

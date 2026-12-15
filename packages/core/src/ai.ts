/** AI allowances (§11.7), shared by the gateway (enforces them) and the app (shows them). */

export type AiFeature = "snap" | "quickAdd" | "whyPlan" | "quiz" | "examTopics";
export type AiPlan = "free" | "plus";

export const AI_LIMITS: Record<AiFeature, Record<AiPlan, number>> = {
  snap: { free: 3, plus: 60 },
  quickAdd: { free: 30, plus: 300 },
  /** A week for free, a day with Plus (periods for Plus come with M7). */
  quiz: { free: 1, plus: 10 },
  /** P1: reading the topics out of a syllabus. Plus only. */
  examTopics: { free: 0, plus: 10 },
  // No monthly limit: the app keeps each plan's answer, and the daily cap on attempts still applies.
  whyPlan: { free: Infinity, plus: Infinity },
};

/** The calendar month (UTC) an allowance counts against: "YYYY-MM". */
export const aiMonth = (now: number): string => new Date(now).toISOString().slice(0, 7);

/** Features counted by the week (Monday to Sunday, UTC); the others by the month. */
const WEEKLY: AiFeature[] = ["quiz"];
const DAY = 86_400_000;
/** The Monday of this week, at 00:00 UTC. */
const monday = (now: number) => Math.floor((Math.floor(now / DAY) + 3) / 7) * 7 * DAY - 3 * DAY;
const isoDate = (at: number) => new Date(at).toISOString().slice(0, 10);

/** What an allowance counts against: "YYYY-MM", or the Monday's date for a weekly one. */
export const aiPeriod = (feature: AiFeature, now: number): string => (WEEKLY.includes(feature) ? isoDate(monday(now)) : aiMonth(now));

/** The date ("YYYY-MM-DD") an allowance starts again. */
export function aiResetsOn(feature: AiFeature, now: number): string {
  if (WEEKLY.includes(feature)) return isoDate(monday(now) + 7 * DAY);
  const d = new Date(now);
  return isoDate(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
}

/** AI allowances (§11.7), shared by the gateway (enforces them) and the app (shows them). */

export type AiFeature = "snap" | "quickAdd" | "whyPlan";
export type AiPlan = "free" | "plus";

export const AI_LIMITS: Record<AiFeature, Record<AiPlan, number>> = {
  snap: { free: 3, plus: 60 },
  quickAdd: { free: 30, plus: 300 },
  // No monthly limit: the app keeps each plan's answer, and the daily cap on attempts still applies.
  whyPlan: { free: Infinity, plus: Infinity },
};

/** The calendar month (UTC) an allowance counts against: "YYYY-MM". */
export const aiMonth = (now: number): string => new Date(now).toISOString().slice(0, 7);

/** The date ("YYYY-MM-DD") a monthly allowance starts again. */
export function aiResetsOn(now: number): string {
  const d = new Date(now);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)).toISOString().slice(0, 10);
}

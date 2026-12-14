/** Why this plan? (F3, §11.2): asks for the explanation once per plan and keeps it on this device. */
import type { PlanFacts } from "@timetable/core";
import { db } from "../db/db";
import { AiError, callGateway } from "./gateway";

export interface Why {
  explanation: string;
  tip: string;
}

const KEY = "whyPlan";
/** A rebuilt or edited plan gives other facts, so its old explanation is never shown. */
const keyOf = (facts: PlanFacts, locale: string) => JSON.stringify([locale, facts]);

export async function savedWhy(facts: PlanFacts, locale: string): Promise<Why | null> {
  const v = (await db.meta.get(KEY))?.value as { for: string; why: Why } | undefined;
  return v?.for === keyOf(facts, locale) ? v.why : null;
}

export async function askWhy(facts: PlanFacts, locale: string, signal?: AbortSignal): Promise<Why> {
  const { result } = await callGateway("whyPlan", { facts, locale }, signal);
  const r = (result ?? {}) as Partial<Why>;
  if (typeof r.explanation !== "string" || typeof r.tip !== "string" || !r.explanation || !r.tip) throw new AiError("unreadable");
  const why = { explanation: r.explanation, tip: r.tip };
  await db.meta.put({ key: KEY, value: { for: keyOf(facts, locale), why } });
  return why;
}

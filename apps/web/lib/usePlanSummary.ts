"use client";
import { useLocale, useTranslations } from "next-intl";
import type { PlanSummary } from "@timetable/core";

/** The plan in a sentence or two, in the student's language. */
export function usePlanSummary(): (s: PlanSummary) => string {
  const t = useTranslations("plan.summary");
  const locale = useLocale();
  const list = new Intl.ListFormat(locale, { type: "conjunction" });
  const num = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  return (s) =>
    [
      t("base", { sessions: s.sessions, hours: num.format(s.minutes / 60) }),
      s.top.length ? t("top", { subjects: list.format(s.top) }) : "",
      s.examBoosted.length ? t("exam", { subjects: list.format(s.examBoosted) }) : "",
      s.unplacedSessions ? t("unplaced", { count: s.unplacedSessions }) : "",
    ].join("");
}

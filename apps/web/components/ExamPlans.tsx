"use client";
/** Exam plans on the Study plan screen (P1): one card per coming exam, and the way to a new one. */
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { localNow } from "@timetable/core";
import { useExamPlans } from "@/lib/db/hooks";
import { usePlan } from "@/lib/plan";
import { dayDate } from "@/lib/time";
import { btn, cx } from "./ui";

export function ExamPlans({ now, timeZone }: { now: number; timeZone: string }) {
  const tier = usePlan();
  const t = useTranslations("exam");
  const locale = useLocale();
  const plans = useExamPlans();
  const today = localNow(now, timeZone).date;
  const coming = plans?.filter((p) => p.date >= today) ?? [];
  // After Plus ends, plans already made stay readable (§11.4).
  if (!plans || (tier === "free" && coming.length === 0)) return null;

  return (
    <section className="flex flex-col gap-2.5">
      <h2 className="m-0 font-display text-lg font-bold">{t("sectionTitle")}</h2>
      {coming.length === 0 && <p className="m-0 text-sm leading-5 text-muted">{t("sectionBody")}</p>}
      {coming.length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {coming.map((p) => {
            const done = p.sessions.filter((s) => s.done).length;
            return (
              <li key={p.id}>
                <Link href={`/exam?id=${p.id}`} className="flex min-h-14 flex-col gap-2 rounded-2xl border border-line bg-surface p-3.5 text-ink no-underline">
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 truncate text-[15px] font-semibold">{p.subject}</span>
                    <span className="shrink-0 text-[13px] text-muted">{t("examOn", { date: dayDate(p.exam.dueAt, timeZone, locale) })}</span>
                  </span>
                  <span className="h-2 overflow-hidden rounded bg-surface-2" aria-hidden="true">
                    <span className="block h-2 rounded bg-accent" style={{ width: `${p.sessions.length ? (done / p.sessions.length) * 100 : 0}%` }} />
                  </span>
                  <span className="text-[13px] text-muted">{t("progress", { done, total: p.sessions.length })}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {tier === "plus" && (
        <Link href="/exam/new" className={cx(btn.secondary, "h-12 text-[15px] no-underline")}>
          {t("planExam")}
        </Link>
      )}
    </section>
  );
}

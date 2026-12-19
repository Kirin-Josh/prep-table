"use client";
import Link from "next/link";
import { useMemo } from "react";
import { useLocale, useTranslations } from "next-intl";
import { isCommitment, isLesson, planFacts, STUDY_PREFIX, workload, type Plan, type PlanInputs } from "@timetable/core";
import { useClasses, usePlan, usePlanInputs, useProfile } from "@/lib/db/hooks";
import { cap, dayNames } from "@/lib/time";
import { usePlanSummary } from "@/lib/usePlanSummary";
import { useNow } from "@/lib/useNow";
import { btn, cx, Note } from "@/components/ui";
import { ExamPlans } from "@/components/ExamPlans";
import { PlanSessions } from "@/components/PlanSessions";
import { WhyPlanButton } from "@/components/WhyPlanButton";
import { TimetableImage } from "@/components/TimetableImage";

export default function PlanPage() {
  const t = useTranslations("plan");
  const tf = useTranslations("planEdit.focus");
  const locale = useLocale();
  const summaryText = usePlanSummary();
  const classes = useClasses();
  const plan = usePlan();
  const inputs = usePlanInputs();
  const profile = useProfile();
  const now = useNow(60_000);
  const shortNames = useMemo(() => dayNames(locale, "short"), [locale]);
  const longNames = useMemo(() => dayNames(locale, "long"), [locale]);
  const num = useMemo(() => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }), [locale]);
  const list = useMemo(() => new Intl.ListFormat(locale, { type: "conjunction" }), [locale]);

  if (!classes || plan === undefined || inputs === undefined || !profile) return <div className="min-h-dvh" aria-busy="true" />;

  const hasReal = classes.some(isLesson);
  const header = (
    <div>
      <p className="m-0 text-[13px] text-muted">{t("kicker")}</p>
      <h1 className="m-0 font-display text-[30px] font-bold leading-9 tracking-tight">{t("title")}</h1>
    </div>
  );

  if (!hasReal || !plan) {
    return (
      <main className="pt-[calc(env(safe-area-inset-top)+16px)] mx-auto flex min-h-dvh w-full max-w-[720px] flex-col gap-4 px-5 pb-40">
        {header}
        <div className="flex flex-col gap-3 rounded-[20px] bg-inverse p-5 text-on-inverse">
          <p className="m-0 font-display text-xl font-bold">{hasReal ? t("introTitle") : t("needClasses")}</p>
          <p className="m-0 text-sm leading-5 text-on-inverse-muted">{hasReal ? t("introBody") : t("needClassesBody")}</p>
          <Link href={hasReal ? "/plan/edit" : "/week"} className="mt-1 inline-flex h-12 items-center justify-center rounded-2xl bg-on-inverse px-5 text-[15px] font-semibold text-inverse no-underline">
            {hasReal ? t("start") : t("goWeek")}
          </Link>
        </div>
        <ExamPlans now={now} timeZone={profile.timeZone} />
      </main>
    );
  }

  const sessions = classes.filter((c) => c.planId === plan.id);
  const bySubject = new Map<string, { name: string; color: string; n: number }>();
  for (const s of sessions) {
    const name = s.name.startsWith(STUDY_PREFIX) ? s.name.slice(STUDY_PREFIX.length) : s.name;
    const cur = bySubject.get(name) ?? { name, color: s.color, n: 0 };
    cur.n++;
    bySubject.set(name, cur);
  }
  const subjects = [...bySubject.values()].sort((a, b) => b.n - a.n);
  const maxN = Math.max(1, ...subjects.map((s) => s.n));

  // Workload is lessons + study: commitments are someone else's time, not school work.
  const load = workload(classes.filter((c) => !isCommitment(c)));
  const maxH = Math.max(1, ...load.hours);
  const minutes = sessions.length * (inputs?.sessionMinutes ?? 60);

  const facts = inputs && planFacts(plan, inputs, classes, profile.timeZone);
  // Worded here and not read from plan.summary, which stays in the language the plan was made in.
  const summary = facts
    ? summaryText({
        sessions: sessions.length,
        minutes,
        top: [...facts.subjects]
          .filter((s) => s.sessions > 0)
          .sort((a, b) => b.sessions - a.sessions || b.level * (b.examSoon ? 2 : 1) - a.level * (a.examSoon ? 2 : 1))
          .slice(0, 2)
          .map((s) => s.name),
        examBoosted: facts.subjects.filter((s) => s.examSoon).map((s) => s.name),
        unplacedSessions: plan.unplaced.length ? unplacedCount(plan, inputs) : 0,
      })
    : plan.summary;

  return (
    <main className="pt-[calc(env(safe-area-inset-top)+16px)] mx-auto flex min-h-dvh w-full max-w-[720px] flex-col gap-4 px-5 pb-40">
      {header}

      <section aria-label={t("title")} className="on-inverse flex flex-col gap-3.5 rounded-[20px] bg-inverse p-[18px] text-on-inverse">
        <dl className="m-0 flex flex-wrap gap-x-5 gap-y-2">
          <div className="flex flex-col-reverse">
            <dt className="text-[13px] text-on-inverse-muted">{t("sessions")}</dt>
            <dd className="m-0 font-display text-[30px] font-bold">{sessions.length}</dd>
          </div>
          <div className="flex flex-col-reverse">
            <dt className="text-[13px] text-on-inverse-muted">{t("thisWeek")}</dt>
            <dd className="m-0 font-display text-[30px] font-bold">{num.format(minutes / 60)} h</dd>
          </div>
          {inputs && (
            <div className="flex flex-col-reverse">
              <dt className="text-[13px] text-on-inverse-muted">{inputs.freeTime ? t("studyTimes") : t("bestFocus")}</dt>
              <dd className="m-0 font-display text-[30px] font-bold">{inputs.freeTime ? t("chosen") : tf(inputs.focus)}</dd>
            </div>
          )}
        </dl>
        <p className="m-0 text-sm leading-5 text-on-inverse/90">{summary}</p>
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {subjects.map((s) => (
            <li key={s.name} className="flex items-center gap-2.5 text-[13px]">
              <span className="w-[110px] shrink-0 truncate">{s.name}</span>
              <span className="h-2 flex-1 overflow-hidden rounded bg-inverse-track" aria-hidden="true">
                <span className="block h-2 rounded bg-subject" data-subject={s.color.toUpperCase()} style={{ width: `${(s.n / maxN) * 100}%`, ["--subject-light" as string]: s.color }} />
              </span>
              <span className="w-14 text-right text-on-inverse-muted">{t("sessShort", { n: s.n })}</span>
            </li>
          ))}
        </ul>
      </section>

      {facts && <WhyPlanButton facts={facts} />}

      {plan.unplaced.length > 0 && (
        <Note>{t("unplaced", { count: unplacedCount(plan, inputs), subjects: list.format(plan.unplaced) })}</Note>
      )}

      <ExamPlans now={now} timeZone={profile.timeZone} />

      <TimetableImage classes={classes} studyHours={num.format(minutes / 60)} />

      {inputs && <PlanSessions sessions={sessions} classes={classes} inputs={inputs} now={now} timeZone={profile.timeZone} shortNames={shortNames} longNames={longNames} />}

      <section className="flex flex-col gap-2.5">
        <div className="flex items-baseline justify-between">
          <h2 className="m-0 font-display text-lg font-bold">{t("workload")}</h2>
          <p className="m-0 text-[13px] text-muted">{t("workloadHint")}</p>
        </div>
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
          {load.hours.map((h, d) => {
            const top = d === load.busiest;
            return (
              <li key={d} className="flex items-center gap-2.5 text-[13px]" aria-label={`${longNames[d]}: ${h ? `${num.format(h)} h` : t("free")}`}>
                <span className={cx("w-9", top ? "font-bold" : "font-medium")} aria-hidden="true">
                  {cap(shortNames[d]!)}
                </span>
                <span className="h-3.5 flex-1 overflow-hidden rounded-full bg-surface-2" aria-hidden="true">
                  <span className={cx("block h-3.5 rounded-full", top ? "bg-accent" : "bg-bar")} style={{ width: `${(h / maxH) * 100}%` }} />
                </span>
                <span className={cx("w-11 text-right", top ? "font-bold text-ink" : "font-medium text-muted")} aria-hidden="true">
                  {h ? `${num.format(h)} h` : t("free")}
                </span>
              </li>
            );
          })}
        </ul>
        <p className="m-0 text-[13px] leading-[18px] text-muted">
          {load.busiest !== null && t("busiest", { day: longNames[load.busiest]! })}
          {load.freeDays.length > 0 && ` ${t("freeDays", { days: list.format(load.freeDays.map((d) => longNames[d]!)), count: load.freeDays.length })}`}
        </p>
      </section>

      <Link href="/plan/edit" className={cx(btn.outline, "mt-2 h-[52px] no-underline")}>
        {t("change")}
      </Link>
    </main>
  );
}

/** Sessions asked for (same formula as the planner) minus sessions placed. */
function unplacedCount(plan: Plan, inputs: PlanInputs | null): number {
  if (!inputs) return plan.unplaced.length;
  const subjects = Object.keys(inputs.levels).length;
  const asked = Math.max(subjects, Math.round((inputs.hoursPerWeek * 60) / inputs.sessionMinutes));
  return Math.max(plan.unplaced.length, asked - plan.sessionCount);
}

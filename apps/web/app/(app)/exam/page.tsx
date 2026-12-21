"use client";
import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { daysBetween, examTrouble, localNow, type Class, type ExamSession, type Profile } from "@timetable/core";
import type { ExamPlan } from "@/lib/db/db";
import { useClasses, useExamPlans, useProfile } from "@/lib/db/hooks";
import { removeExamPlan, saveExamPlan, setExamSessionDone } from "@/lib/db/repo";
import { fitExamPlan, takenBy } from "@/lib/examPlan";
import { usePlan } from "@/lib/plan";
import { dayDate, timeOf, zonedToEpoch } from "@/lib/time";
import { useExamText } from "@/lib/useExamText";
import { useNow } from "@/lib/useNow";
import { IconCheck } from "@/components/icons";
import { useToast } from "@/components/Toaster";
import { btn, cx, Note, TopBar, TwoTapButton } from "@/components/ui";

export default function ExamPage() {
  return (
    <Suspense>
      <Exam />
    </Suspense>
  );
}

function Exam() {
  const t = useTranslations("exam");
  const tn = useTranslations("nav");
  const id = useSearchParams().get("id");
  const plans = useExamPlans();
  const classes = useClasses();
  const profile = useProfile();
  if (!plans || !classes || !profile) return <div className="min-h-dvh" aria-busy="true" />;
  const plan = plans.find((p) => p.id === id);
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[720px] flex-col gap-4 px-5 pb-40 pt-[calc(env(safe-area-inset-top)+16px)]">
      <TopBar title={plan?.subject ?? t("title")} back="/plan" backLabel={tn("back")} />
      {plan ? <PlanView plan={plan} plans={plans} classes={classes} profile={profile} /> : <Note tone="info">{t("gone")}</Note>}
    </main>
  );
}

function PlanView({ plan, plans, classes, profile }: { plan: ExamPlan & { exam: { dueAt: number } }; plans: ExamPlan[]; classes: Class[]; profile: Profile }) {
  const tier = usePlan();
  const t = useTranslations("exam");
  const tc = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const toast = useToast();
  const text = useExamText();
  const now = useNow();
  const [busy, setBusy] = useState(false);
  const tz = profile.timeZone;
  const today = localNow(now, tz).date;
  const daysLeft = daysBetween(today, plan.date);
  const over = daysLeft < 0;

  const trouble = daysLeft > 0 ? examTrouble(plan, classes, takenBy(plans, plan.id), { now, timeZone: tz }) : { missed: 0, clashes: 0 };
  const done = plan.sessions.filter((s) => s.done).length;
  const next = plan.sessions.find((s) => !s.done && zonedToEpoch(s.date, s.end, tz) > now);
  const left = plan.topics.filter((x) => plan.left.includes(x.id));
  const date = (d: string) => dayDate(zonedToEpoch(d, "12:00", tz), tz, locale);

  const refit = async () => {
    setBusy(true);
    try {
      const { sessions, left } = fitExamPlan(plan, classes, plans, { now: Date.now(), timeZone: tz });
      const { id, examTaskId, subject, date, topics, settings } = plan;
      await saveExamPlan({ id, examTaskId, subject, date, topics, settings, sessions, left });
      toast(t("refitted"));
    } finally {
      setBusy(false);
    }
  };

  // What is past gets its own fold, so the page opens on what to do now.
  const earlier = plan.sessions.filter((s) => s.date < today);
  const coming = plan.sessions.filter((s) => s.date >= today);
  const days = (list: ExamSession[]) =>
    [...new Set(list.map((s) => s.date))].map((d) => (
      <section key={d} className="flex flex-col gap-2">
        <h2 className="m-0 text-[13px] font-semibold text-muted">{d === today ? t("today") : date(d)}</h2>
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {list
            .filter((s) => s.date === d)
            .map((s) => (
              <Row key={s.id} s={s} plan={plan} />
            ))}
        </ul>
      </section>
    ));

  return (
    <>
      <section aria-label={t("overview")} className="on-inverse flex flex-col gap-3 rounded-[20px] bg-inverse p-[18px] text-on-inverse">
        <div>
          <p className="m-0 font-display text-[30px] font-bold leading-9">{over ? t("over") : t("daysLeft", { count: daysLeft })}</p>
          <p className="m-0 text-[13px] text-on-inverse-muted">{t("examOn", { date: `${dayDate(plan.exam.dueAt, tz, locale)} ${timeOf(plan.exam.dueAt, tz)}` })}</p>
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="h-2 overflow-hidden rounded bg-inverse-track" aria-hidden="true">
            <span className="block h-2 rounded bg-highlight" style={{ width: `${plan.sessions.length ? (done / plan.sessions.length) * 100 : 0}%` }} />
          </span>
          <p className="m-0 text-[13px] text-on-inverse-muted">{t("progress", { done, total: plan.sessions.length })}</p>
        </div>
        {next && (
          <div className="border-0 border-t border-solid border-inverse-track pt-3">
            <p className="m-0 text-[13px] text-on-inverse-muted">
              {t("next")} · {next.date === today ? t("today") : date(next.date)} {next.start} · {text(next, plan.topics).label}
            </p>
            <p className="m-0 mt-0.5 text-[15px] font-semibold">{text(next, plan.topics).title}</p>
            <p className="m-0 mt-1 text-sm leading-5 text-on-inverse/90">{t(`how.${next.kind}`)}</p>
          </div>
        )}
      </section>

      {trouble.missed + trouble.clashes > 0 && (
        <div className="flex flex-col gap-3 rounded-2xl border border-warn-line bg-warn-bg p-4 text-warn-ink">
          <p className="m-0 text-sm leading-5">
            {trouble.missed > 0 && t("missed", { count: trouble.missed })} {trouble.clashes > 0 && t("clashes", { count: trouble.clashes })}
          </p>
          {tier === "plus" && (
            <button type="button" onClick={refit} disabled={busy} className={cx(btn.secondary, "h-12 text-[15px]")}>
              {t("refit")}
            </button>
          )}
        </div>
      )}
      {left.length > 0 && !over && <Note>{t("left", { count: left.length, topics: left.map((x) => x.name).join(", ") })}</Note>}

      {days(coming)}
      {earlier.length > 0 && (
        <details open={coming.length === 0}>
          <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-accent-soft-ink">{t("earlier", { count: earlier.length })}</summary>
          <div className="flex flex-col gap-4 pt-2">{days(earlier)}</div>
        </details>
      )}

      <p className="m-0 text-[13px] leading-[18px] text-muted">{t("onDevice")}</p>
      {tier === "plus" && daysLeft > 0 && (
        <Link href={`/exam/new?plan=${plan.id}`} className={cx(btn.outline, "no-underline")}>
          {t("change")}
        </Link>
      )}
      <TwoTapButton
        label={t("remove")}
        confirmLabel={tc("confirmDelete")}
        onConfirm={async () => {
          await removeExamPlan(plan.id);
          toast(t("removed"));
          router.replace("/plan");
        }}
        className="h-11 self-center rounded-xl px-4 text-sm font-semibold text-muted"
        armedClassName="bg-warn-bg !text-warn-ink"
      />
    </>
  );
}

function Row({ s, plan }: { s: ExamSession; plan: ExamPlan }) {
  const t = useTranslations("exam");
  const { label, title, covers } = useExamText()(s, plan.topics);
  return (
    <li className="flex items-start gap-1 rounded-2xl border border-line bg-surface py-1.5 pl-1.5 pr-3.5">
      <button
        type="button"
        role="checkbox"
        aria-checked={s.done}
        aria-label={t("markDone", { title: `${label}, ${title}` })}
        onClick={() => void setExamSessionDone(plan.id, s.id, !s.done)}
        className="flex h-11 w-11 shrink-0 items-center justify-center"
      >
        <span className={cx("flex h-6 w-6 items-center justify-center rounded-lg", s.done ? "bg-accent text-on-accent" : "border-2 border-subtle bg-surface")}>{s.done && <IconCheck />}</span>
      </button>
      <div className="min-w-0 flex-1 py-1">
        <p className="m-0 text-[13px] text-muted">
          {s.start}–{s.end} · {label}
        </p>
        <p className={cx("m-0 text-[15px] font-semibold leading-5", s.done && "text-muted line-through")}>{title}</p>
        {covers && <p className="m-0 mt-0.5 text-[13px] leading-[18px] text-muted">{covers}</p>}
      </div>
    </li>
  );
}

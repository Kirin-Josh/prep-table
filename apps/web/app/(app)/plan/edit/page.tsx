"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { buildStudyPlan, DAY_PARTS, partsToWindows, planSubjects, windowsToParts, type Class, type Comfort, type DayPart, type Focus, type PlanInputs, type Profile } from "@timetable/core";
import { useClasses, usePlanInputs, useProfile } from "@/lib/db/hooks";
import { savePlan } from "@/lib/db/repo";
import { newId } from "@/lib/ids";
import { usePlanSummary } from "@/lib/usePlanSummary";
import { dayNames, shortDate } from "@/lib/time";
import { useToast } from "@/components/Toaster";
import { btn, cx, ErrorText, Segmented, Stepper, subjectProps, Switch, TopBar } from "@/components/ui";

/** What the days start with when the student first chooses their own times: weekday evenings, weekend mornings. */
const DEFAULT_PARTS = (weekends: boolean): DayPart[][] => [0, 1, 2, 3, 4, 5, 6].map((d) => (d < 5 ? ["evening"] : weekends ? ["morning"] : []));
import { IconX } from "@/components/icons";

const FOCUS: Focus[] = ["morning", "afternoon", "evening"];
const LENGTHS = [30, 45, 60, 90] as const;
const COMFORT: Comfort[] = [3, 2, 1];

export default function PlanEditPage() {
  const classes = useClasses();
  const inputs = usePlanInputs();
  const profile = useProfile();
  if (!classes || inputs === undefined || !profile) return <div className="min-h-dvh" aria-busy="true" />;
  return <PlanEdit classes={classes} saved={inputs} profile={profile} />;
}

function PlanEdit({ classes, saved, profile }: { classes: Class[]; saved: PlanInputs | null; profile: Profile }) {
  const t = useTranslations("planEdit");
  const tn = useTranslations("nav");
  const te = useTranslations("errors");
  const locale = useLocale();
  const router = useRouter();
  const toast = useToast();
  const summaryText = usePlanSummary();
  const subjects = useMemo(() => planSubjects(classes), [classes]);

  const [levels, setLevels] = useState<Record<string, Comfort>>(() =>
    Object.fromEntries(subjects.map((s) => [s.name, saved?.levels[s.name] ?? 2])),
  );
  const [exams, setExams] = useState<Record<string, string>>(() =>
    Object.fromEntries(subjects.map((s) => [s.name, saved?.exams[s.name] ?? ""])),
  );
  const [openExam, setOpenExam] = useState<string | null>(null);
  const [focus, setFocus] = useState<Focus>(saved?.focus ?? "evening");
  const [hours, setHours] = useState(saved?.hoursPerWeek ?? 6);
  const [weekends, setWeekends] = useState(saved?.weekends ?? false);
  const [len, setLen] = useState<PlanInputs["sessionMinutes"]>(saved?.sessionMinutes ?? 60);
  // Chosen times: the parts of each day the student is usually free. Kept while switching back and forth.
  const [choose, setChoose] = useState(Boolean(saved?.freeTime));
  const [parts, setParts] = useState<DayPart[][]>(() => saved?.freeTime?.map(windowsToParts) ?? DEFAULT_PARTS(saved?.weekends ?? false));
  const days = dayNames(locale);
  const shortDays = dayNames(locale, "short");
  const togglePart = (d: number, p: DayPart) => {
    setError(null);
    setParts(parts.map((x, i) => (i !== d ? x : x.includes(p) ? x.filter((y) => y !== p) : [...x, p])));
  };
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const build = async () => {
    setError(null);
    if (choose && !parts.some((p) => p.length)) return setError(t("freeNone"));
    setBusy(true);
    try {
      const now = Date.now();
      const inputs: PlanInputs = {
        id: saved?.id ?? newId(),
        userId: "",
        levels,
        exams,
        focus,
        hoursPerWeek: hours,
        weekends,
        sessionMinutes: len,
        freeTime: choose ? parts.map(partsToWindows) : null,
        updatedAt: now,
      };
      const planId = newId();
      const r = buildStudyPlan(classes, inputs, { newId, now, timeZone: profile.timeZone, planId });
      await savePlan(
        inputs,
        {
          id: planId,
          inputsId: inputs.id,
          summary: summaryText(r.summary),
          sessionCount: r.summary.sessions,
          minutes: r.summary.minutes,
          unplaced: r.unplaced,
          createdAt: now,
        },
        r.sessions,
      );
      toast(t("built"));
      router.push("/plan");
    } catch (e) {
      console.error(e);
      setError(te("invalid"));
      setBusy(false);
    }
  };

  return (
    <main className="pt-[env(safe-area-inset-top)] mx-auto flex min-h-dvh w-full max-w-[720px] flex-col">
      <div className="px-5 pb-3 pt-4">
        <TopBar title={t("title")} back="/plan" backLabel={tn("back")} />
      </div>
      <div className="flex flex-col gap-6 px-5 pb-40 pt-1">
        <section className="flex flex-col gap-2.5">
          <h2 className="m-0 text-[15px] font-semibold">{t("q1")}</h2>
          {subjects.map((s) => {
            const exam = exams[s.name] ?? "";
            const editingExam = openExam === s.name;
            return (
              <div key={s.name} className="flex flex-col gap-2.5 rounded-2xl border border-line bg-surface p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="m-0 flex min-w-0 items-center gap-2 text-[15px] font-semibold">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-subject" {...subjectProps(s.color)} aria-hidden="true" />
                    <span className="truncate">{s.name}</span>
                  </p>
                  {editingExam ? (
                    <span className="flex items-center gap-1">
                      <input
                        type="date"
                        autoFocus
                        aria-label={t("examDate", { name: s.name })}
                        value={exam}
                        onChange={(e) => setExams({ ...exams, [s.name]: e.target.value })}
                        onBlur={() => setOpenExam(null)}
                        className="h-11 rounded-xl border border-line bg-bg px-2 text-[13px]"
                      />
                    </span>
                  ) : exam ? (
                    <span className="flex items-center">
                      <button type="button" onClick={() => setOpenExam(s.name)} className="h-11 rounded-xl bg-warn-bg px-2.5 text-xs font-semibold text-warn-ink">
                        {t("exam", { date: shortDate(exam, locale) })}
                      </button>
                      <button type="button" aria-label={`${t("clearExam")}: ${s.name}`} onClick={() => setExams({ ...exams, [s.name]: "" })} className="flex h-11 w-9 items-center justify-center text-muted">
                        <IconX size={16} />
                      </button>
                    </span>
                  ) : (
                    <button type="button" onClick={() => setOpenExam(s.name)} className="h-11 rounded-xl px-2.5 text-xs font-semibold text-accent-soft-ink" aria-label={t("examDate", { name: s.name })}>
                      {t("addExam")}
                    </button>
                  )}
                </div>
                <Segmented
                  label={t("comfortGroup", { name: s.name })}
                  value={levels[s.name] ?? 2}
                  onChange={(v) => setLevels({ ...levels, [s.name]: v })}
                  options={COMFORT.map((c) => ({ value: c, label: t(`comfort.${c}`) }))}
                />
              </div>
            );
          })}
        </section>

        <section className="flex flex-col gap-2.5">
          <h2 className="m-0 text-[15px] font-semibold">{t("q2")}</h2>
          <Segmented
            label={t("whenGroup")}
            value={choose ? "choose" : "auto"}
            onChange={(v) => setChoose(v === "choose")}
            size="lg"
            options={[
              { value: "auto", label: t("whenAuto"), hint: t("whenAutoHint") },
              { value: "choose", label: t("whenChoose"), hint: t("whenChooseHint") },
            ]}
          />
          {choose ? (
            <>
              <p className="m-0 text-[13px] leading-[18px] text-muted">{t("partsHint")}</p>
              <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                {days.map((name, d) => (
                  <li key={d} role="group" aria-label={name} className="grid grid-cols-[2.75rem_repeat(3,minmax(0,1fr))] items-center gap-1.5">
                    <span aria-hidden className={cx("text-sm font-semibold capitalize", !parts[d]!.length && "text-muted")}>
                      {shortDays[d]}
                    </span>
                    {DAY_PARTS.map((p) => {
                      const on = parts[d]!.includes(p);
                      return (
                        <button
                          key={p}
                          type="button"
                          aria-pressed={on}
                          aria-label={t("partOf", { day: name, part: t(`focus.${p}`) })}
                          onClick={() => togglePart(d, p)}
                          className={cx(
                            "min-h-11 rounded-xl border px-1 text-[13px] font-semibold",
                            on ? "border-ink bg-ink text-surface" : "border-line bg-surface text-muted",
                          )}
                        >
                          {t(`focus.${p}`)}
                        </button>
                      );
                    })}
                  </li>
                ))}
              </ul>
              <p className="m-0 text-[13px] leading-[18px] text-muted">{t("freeHint")}</p>
            </>
          ) : (
            <>
              <h3 className="m-0 mt-1 text-sm font-semibold">{t("focusQ")}</h3>
              <Segmented
                label={t("focusGroup")}
                value={focus}
                onChange={setFocus}
                size="lg"
                options={FOCUS.map((f) => ({ value: f, label: t(`focus.${f}`), hint: t(`focusHint.${f}`) }))}
              />
            </>
          )}
        </section>

        <section className="flex flex-col gap-2.5">
          <h2 className="m-0 text-[15px] font-semibold">{t("q3")}</h2>
          <div className="flex items-center justify-between rounded-2xl border border-line bg-surface py-2 pl-4 pr-2">
            <p className="m-0 text-[15px]">{t("hours")}</p>
            <Stepper value={hours} min={1} max={30} onChange={setHours} label={t("hours")} lessLabel={t("fewerHours")} moreLabel={t("moreHours")} />
          </div>
          {!choose && (
            <Switch checked={weekends} onChange={setWeekends}>
              {t("weekends")}
            </Switch>
          )}
        </section>

        <section className="flex flex-col gap-2.5">
          <h2 className="m-0 text-[15px] font-semibold">{t("q4")}</h2>
          <Segmented label={t("lengthGroup")} value={len} onChange={setLen} options={LENGTHS.map((n) => ({ value: n, label: `${n} min` }))} />
        </section>
        <ErrorText>{error}</ErrorText>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-bg">
        <div className="pb-[calc(env(safe-area-inset-bottom)+24px)] mx-auto max-w-[720px] px-5 pt-4">
          <button type="button" onClick={build} disabled={busy || subjects.length === 0} className={cx(btn.primary, "w-full")}>
            {t("build")}
          </button>
        </div>
      </div>
    </main>
  );
}

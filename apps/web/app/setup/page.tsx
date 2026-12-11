"use client";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { DayTooShortError, generateTimetable, toMinutes, type Profile } from "@timetable/core";
import { useProfile } from "@/lib/db/hooks";
import { updateProfile } from "@/lib/db/repo";
import { generateAndSave, LEVEL_DEFAULTS, WEEKDAYS_ONLY } from "@/lib/generate";
import { notificationState, requestNotifications, type NotifyState } from "@/lib/reminders/inPage";
import { dayNames } from "@/lib/time";
import { useToast } from "@/components/Toaster";
import { btn, cx, DayChips, ErrorText, Field, inputCls, Segmented, Stepper } from "@/components/ui";
import { IconX } from "@/components/icons";

type Level = Profile["level"];
const LEVELS: Level[] = ["secondary", "university", "self"];
const LEADS = [0, 5, 10, 15, 30] as const;

export default function SetupPage() {
  const profile = useProfile();
  if (!profile) return <div className="min-h-dvh" aria-busy="true" />;
  return <Setup profile={profile} />;
}

function Setup({ profile }: { profile: Profile }) {
  const t = useTranslations("setup");
  const te = useTranslations("errors");
  const ta = useTranslations("add");
  const tl = useTranslations("lead");
  const tc = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const toast = useToast();
  const names = useMemo(() => dayNames(locale, "long").slice(0, 6), [locale]);
  const g = profile.generator;

  const [step, setStep] = useState(1);
  const [name, setName] = useState(profile.name);
  const [level, setLevel] = useState<Level>(profile.level);
  const [subjects, setSubjects] = useState(g?.subjects.length ? g.subjects : [{ name: "", perWeek: 2 }]);
  const [days, setDays] = useState<boolean[]>(g?.days ?? WEEKDAYS_ONLY);
  const [times, setTimes] = useState(g ? { dayStart: g.dayStart, dayEnd: g.dayEnd, sessionMinutes: g.sessionMinutes, breakMinutes: g.breakMinutes } : LEVEL_DEFAULTS[profile.level]);
  const [lead, setLead] = useState<Profile["leadMinutes"]>(profile.leadMinutes || 10);
  const [notify, setNotify] = useState<NotifyState>("default");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => setNotify(notificationState()), []);
  useEffect(() => {
    setError(null);
    document.getElementById("step-title")?.focus();
  }, [step]);

  const pickLevel = (l: Level) => {
    setLevel(l);
    if (!g) setTimes(LEVEL_DEFAULTS[l]);
  };

  const cleanSubjects = subjects.map((s) => ({ ...s, name: s.name.trim() })).filter((s) => s.name);

  const skip = async () => {
    await updateProfile({ onboarded: true, name: name.trim(), level });
    router.replace("/week");
  };

  const next = async () => {
    setError(null);
    if (step === 2 && cleanSubjects.length === 0) return setError(te("noSubjects"));
    if (step === 3) {
      if (!days.some(Boolean)) return setError(te("noDays"));
      if (!/^\d\d:\d\d$/.test(times.dayStart) || !/^\d\d:\d\d$/.test(times.dayEnd) || toMinutes(times.dayEnd) <= toMinutes(times.dayStart))
        return setError(te("endAfterStart"));
      try {
        generateTimetable({ subjects: cleanSubjects, days, ...times }, { newId: () => "x", now: 0 });
      } catch (e) {
        return setError(e instanceof DayTooShortError ? te("dayTooShort") : te("invalid"));
      }
    }
    if (step < 4) return setStep(step + 1);

    setBusy(true);
    try {
      const r = await generateAndSave(
        { subjects: cleanSubjects, days, ...times },
        { name: name.trim(), level, leadMinutes: lead, onboarded: true },
      );
      toast(r.dropped ? ta("dropped", { count: r.dropped }) : ta("generated", { count: r.count }));
      router.replace("/week");
    } catch (e) {
      setBusy(false);
      setError(e instanceof DayTooShortError ? te("dayTooShort") : te("invalid"));
    }
  };

  const titles: Record<number, [string, string]> = {
    1: [t("s1Title"), t("s1Body")],
    2: [t("s2Title"), t("s2Body")],
    3: [t("s3Title"), t("s3Body")],
    4: [t("s4Title"), t("s4Body")],
  };

  return (
    <main className="pt-[calc(env(safe-area-inset-top)+16px)] mx-auto flex min-h-dvh w-full max-w-[720px] flex-col gap-6 px-5 pb-36">
      <div className="flex h-11 items-center justify-between">
        <div className="flex gap-1.5" role="img" aria-label={t("stepOf", { step })}>
          {[1, 2, 3, 4].map((i) => (
            <span key={i} className={cx("h-1.5 w-7 rounded-full", i <= step ? "bg-accent" : "bg-line")} />
          ))}
        </div>
        <button type="button" onClick={skip} className={btn.ghost}>
          {t("skip")}
        </button>
      </div>

      <div className="flex flex-col gap-2">
        <p className="m-0 text-[13px] font-semibold text-accent">{t("stepOf", { step })}</p>
        <h1 id="step-title" tabIndex={-1} className="m-0 font-display text-[32px] font-bold leading-[38px] tracking-tight outline-none">
          {step === 2 && name.trim() ? `${t("hello", { name: name.trim() })} ` : ""}
          {titles[step]![0]}
        </h1>
        <p className="m-0 text-[15px] leading-[22px] text-muted">{titles[step]![1]}</p>
      </div>

      {step === 1 && (
        <>
          <Field label={t("name")} optional={tc("optional")} htmlFor="setup-name">
            <input id="setup-name" className={inputCls} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoComplete="given-name" placeholder={t("namePlaceholder")} />
          </Field>
          <fieldset className="m-0 flex flex-col gap-2.5 border-0 p-0">
            <legend className="mb-2.5 p-0 text-sm font-semibold">{t("where")}</legend>
            {LEVELS.map((l) => {
              const on = l === level;
              return (
                <button
                  key={l}
                  type="button"
                  aria-pressed={on}
                  onClick={() => pickLevel(l)}
                  className={cx("flex items-center gap-3.5 rounded-2xl border-2 p-4 text-left text-ink", on ? "border-accent bg-accent-soft" : "border-line bg-surface")}
                >
                  <span className={cx("flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full border-2", on ? "border-accent" : "border-line-strong")}>
                    <span className={cx("h-2.5 w-2.5 rounded-full", on && "bg-accent")} />
                  </span>
                  <span className="flex-1">
                    <span className="block text-base font-semibold">{t(`levels.${l}`)}</span>
                    <span className="mt-0.5 block text-[13px] text-muted">{t(`levelHints.${l}`)}</span>
                  </span>
                </button>
              );
            })}
          </fieldset>
        </>
      )}

      {step === 2 && (
        <div className="flex flex-col gap-2.5">
          {subjects.map((s, i) => {
            const label = s.name.trim() || t("subjectN", { n: i + 1 });
            return (
              <div key={i} className="flex items-center gap-2 rounded-2xl border border-line bg-surface p-2 pl-3">
                <input
                  aria-label={t("subjectN", { n: i + 1 })}
                  value={s.name}
                  onChange={(e) => setSubjects(subjects.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
                  maxLength={60}
                  placeholder={t("subjectN", { n: i + 1 })}
                  className="h-11 min-w-0 flex-1 bg-transparent text-base font-medium outline-offset-4"
                />
                <Stepper
                  value={s.perWeek}
                  min={1}
                  max={7}
                  label={t("perWeek")}
                  lessLabel={t("fewer", { name: label })}
                  moreLabel={t("more", { name: label })}
                  onChange={(v) => setSubjects(subjects.map((x, j) => (j === i ? { ...x, perWeek: v } : x)))}
                />
                <button
                  type="button"
                  aria-label={t("remove", { name: label })}
                  disabled={subjects.length === 1}
                  onClick={() => setSubjects(subjects.filter((_, j) => j !== i))}
                  className="flex h-11 w-9 shrink-0 items-center justify-center text-muted disabled:opacity-30"
                >
                  <IconX />
                </button>
              </div>
            );
          })}
          <p className="m-0 text-[13px] text-muted">{t("perWeek")}: 1–7</p>
          <button type="button" onClick={() => setSubjects([...subjects, { name: "", perWeek: 2 }])} className={cx(btn.secondary, "h-12 border-dashed")}>
            {t("addSubject")}
          </button>
        </div>
      )}

      {step === 3 && (
        <div className="flex flex-col gap-[18px]">
          <div className="flex flex-col gap-2">
            <p className="m-0 text-sm font-semibold">{ta("studyDays")}</p>
            <DayChips labels={names} value={days} onChange={setDays} label={ta("studyDays")} />
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <Field label={ta("dayStarts")} htmlFor="s-start">
              <input id="s-start" type="time" className={inputCls} value={times.dayStart} onChange={(e) => setTimes({ ...times, dayStart: e.target.value })} />
            </Field>
            <Field label={ta("dayEnds")} htmlFor="s-end">
              <input id="s-end" type="time" className={inputCls} value={times.dayEnd} onChange={(e) => setTimes({ ...times, dayEnd: e.target.value })} />
            </Field>
            <Field label={ta("sessionMin")} htmlFor="s-session">
              <input id="s-session" type="number" inputMode="numeric" min={10} max={240} className={inputCls} value={times.sessionMinutes} onChange={(e) => setTimes({ ...times, sessionMinutes: Number(e.target.value) })} />
            </Field>
            <Field label={ta("breakMin")} htmlFor="s-break">
              <input id="s-break" type="number" inputMode="numeric" min={0} max={120} className={inputCls} value={times.breakMinutes} onChange={(e) => setTimes({ ...times, breakMinutes: Number(e.target.value) })} />
            </Field>
          </div>
        </div>
      )}

      {step === 4 && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <p className="m-0 text-sm font-semibold">{t("lead")}</p>
            <Segmented label={t("lead")} value={lead} onChange={setLead} options={LEADS.map((v) => ({ value: v, label: tl(String(v)) }))} />
          </div>
          {notify === "default" && (
            <button type="button" onClick={async () => setNotify(await requestNotifications())} className={cx(btn.secondary, "w-full")}>
              {t("notifyOn")}
            </button>
          )}
          {notify !== "default" && (
            <p role="status" className="m-0 rounded-xl bg-surface-2 px-3 py-2.5 text-[13px] leading-[18px]">
              {t(notify === "granted" ? "notifyGranted" : notify === "denied" ? "notifyDenied" : "notifyUnsupported")}
            </p>
          )}
        </div>
      )}

      <ErrorText>{error}</ErrorText>

      <div className="fixed inset-x-0 bottom-0 z-20 bg-bg">
        <div className="pb-[calc(env(safe-area-inset-bottom)+24px)] mx-auto grid max-w-[720px] grid-cols-[1fr_2fr] gap-2.5 px-5 pt-3">
          <button type="button" disabled={step === 1 || busy} onClick={() => setStep(step - 1)} className={btn.secondary}>
            {t("back")}
          </button>
          <button type="button" disabled={busy} onClick={next} className={btn.primary}>
            {step === 4 ? t("finish") : t("next")}
          </button>
        </div>
      </div>
    </main>
  );
}

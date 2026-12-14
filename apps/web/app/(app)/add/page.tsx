"use client";
import { Suspense, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import {
  DayTooShortError,
  findOverlaps,
  isLesson,
  pickColor,
  toMinutes,
  type Class,
  type Day,
  type GeneratorInputs,
} from "@timetable/core";
import { useClasses, useProfile } from "@/lib/db/hooks";
import { addClass, updateClass } from "@/lib/db/repo";
import { generateAndSave, LEVEL_DEFAULTS, parseSubjects, subjectsToText, WEEKDAYS_ONLY } from "@/lib/generate";
import { dayNames, localNow } from "@/lib/time";
import { useClassName } from "@/lib/useClassName";
import { useToast } from "@/components/Toaster";
import { btn, chipCls, cx, DayChips, subjectProps, ErrorText, Field, inputCls, Note, Segmented, TopBar } from "@/components/ui";

// The import screen and the Appwrite SDK load only when the "From a file" tab opens.
const ImportFlow = dynamic(() => import("@/components/ImportFlow").then((m) => m.ImportFlow), {
  ssr: false,
  loading: () => <div className="h-40" aria-busy="true" />,
});

type Tab = "one" | "import" | "gen";

export default function AddPage() {
  return (
    <Suspense>
      <Add />
    </Suspense>
  );
}

function Add() {
  const t = useTranslations("add");
  const tn = useTranslations("nav");
  const params = useSearchParams();
  const editId = params.get("edit");
  const [tab, setTab] = useState<Tab>(params.get("tab") === "generate" ? "gen" : params.get("tab") === "import" ? "import" : "one");
  const classes = useClasses();
  const profile = useProfile();
  if (!classes || !profile) return <div className="min-h-dvh" aria-busy="true" />;

  const editing = editId ? classes.find((c) => c.id === editId) : undefined;

  return (
    <main className="pt-[calc(env(safe-area-inset-top)+16px)] mx-auto flex min-h-dvh w-full max-w-[720px] flex-col gap-5 px-5 pb-32">
      <TopBar title={editId ? t("editTitle") : t("title")} back="/week" backLabel={tn("back")} />
      {editId && !editing ? (
        <Note>{t("notFound")}</Note>
      ) : editing ? (
        <ClassForm classes={classes} editing={editing} timeZone={profile.timeZone} />
      ) : (
        <>
          <div role="tablist" className="grid grid-cols-3 gap-1 rounded-2xl bg-surface-2 p-1">
            {(["one", "import", "gen"] as const).map((k) => (
              <button
                key={k}
                type="button"
                role="tab"
                id={`tab-${k}`}
                aria-selected={tab === k}
                aria-controls={`panel-${k}`}
                onClick={() => setTab(k)}
                className={cx("h-11 rounded-xl text-sm font-semibold", tab === k ? "bg-surface text-ink shadow-[0_1px_2px_rgb(21_33_27/0.12)]" : "text-muted")}
              >
                {k === "one" ? t("tabOne") : k === "import" ? t("tabImport") : t("tabGenerate")}
              </button>
            ))}
          </div>
          <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
            {tab === "one" ? (
              <ClassForm classes={classes} timeZone={profile.timeZone} />
            ) : tab === "import" ? (
              <ImportTab initial={params.get("target") === "commitments" ? "commitments" : "classes"} />
            ) : (
              <GenerateForm initial={profile.generator} level={profile.level} />
            )}
          </div>
        </>
      )}
    </main>
  );
}

function ImportTab({ initial }: { initial: "classes" | "commitments" }) {
  const t = useTranslations("import");
  const router = useRouter();
  const toast = useToast();
  const [target, setTarget] = useState(initial);
  return (
    <div className="flex flex-col gap-4">
      <Segmented
        label={t(target === "classes" ? "pickTitleClasses" : "pickTitleCommitments")}
        value={target}
        onChange={setTarget}
        options={[
          { value: "classes", label: t("segClasses") },
          { value: "commitments", label: t("segCommitments") },
        ]}
      />
      <ImportFlow
        key={target}
        target={target}
        onSaved={(n) => {
          toast(t(target === "classes" ? "savedClasses" : "savedCommitments", { count: n }));
          router.push(target === "classes" ? "/plan" : "/week");
        }}
      />
    </div>
  );
}

function ClassForm({ classes, editing, timeZone }: { classes: Class[]; editing?: Class; timeZone: string }) {
  const t = useTranslations("add");
  const te = useTranslations("errors");
  const tc = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const params = useSearchParams();
  const toast = useToast();
  const names = useMemo(() => dayNames(locale, "long"), [locale]);

  const initialDay = (() => {
    if (editing) return editing.day as Day;
    const p = params.get("day");
    return p && /^[0-6]$/.test(p) ? (Number(p) as Day) : localNow(Date.now(), timeZone).day;
  })();
  const className = useClassName();
  const shownName = editing ? className(editing.name) : "";
  const [name, setName] = useState(shownName);
  const [day, setDay] = useState<Day>(initialDay);
  const [start, setStart] = useState(editing?.start ?? "08:00");
  const [end, setEnd] = useState(editing?.end ?? "09:30");
  const [room, setRoom] = useState(editing?.room ?? "");
  const [errors, setErrors] = useState<{ name?: string; end?: string }>({});
  const [confirmOverlap, setConfirmOverlap] = useState(false);
  const [busy, setBusy] = useState(false);

  const subjects = useMemo(() => [...new Set(classes.filter(isLesson).map((c) => c.name))], [classes]);
  const color = editing?.color ?? pickColor(name || "?", classes.filter(isLesson));
  const overlaps = /^\d\d:\d\d$/.test(start) && /^\d\d:\d\d$/.test(end) ? findOverlaps(classes, { id: editing?.id ?? "", day, start, end }) : [];

  // Changing the slot clears a pending "Save anyway".
  useEffect(() => setConfirmOverlap(false), [day, start, end]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next: typeof errors = {};
    if (!name.trim()) next.name = te("required");
    if (!/^\d\d:\d\d$/.test(start) || !/^\d\d:\d\d$/.test(end) || toMinutes(end) <= toMinutes(start)) next.end = te("endAfterStart");
    setErrors(next);
    if (Object.keys(next).length) return;
    if (overlaps.length && !confirmOverlap) {
      setConfirmOverlap(true);
      return;
    }
    setBusy(true);
    try {
      // Untouched: keep the saved name, so a study session stays one in every language.
      const input = { name: editing && name.trim() === shownName ? editing.name : name, day, start, end, room };
      if (editing) {
        await updateClass(editing.id, input);
        toast(t("updated", { name: name.trim() }));
      } else {
        await addClass(input);
        toast(t("added", { name: name.trim(), day: names[day]! }));
      }
      router.push(`/week?day=${day}`);
    } catch {
      setErrors({ name: te("invalid") });
      setBusy(false);
    }
  };

  const overlapText = overlaps.map((c) => `${className(c.name)} ${c.start}–${c.end}`).join(", ");

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-[18px]">
      <Field label={t("subject")} htmlFor="cls-name" error={errors.name}>
        <input
          id="cls-name"
          className={inputCls}
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={60}
          list="subject-list"
          autoComplete="off"
          placeholder={t("subjectPlaceholder")}
          aria-invalid={!!errors.name}
          required
        />
        <datalist id="subject-list">
          {subjects.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      </Field>

      <div className="flex flex-col gap-2">
        <p id="day-label" className="m-0 text-sm font-semibold">
          {t("day")}
        </p>
        <div role="radiogroup" aria-labelledby="day-label" className="grid grid-cols-7 gap-1">
          {names.map((n, i) => (
            <button key={i} type="button" role="radio" aria-checked={day === i} aria-label={n} onClick={() => setDay(i as Day)} className={chipCls(day === i)}>
              <span aria-hidden="true">{n.slice(0, 1).toUpperCase()}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <Field label={t("starts")} htmlFor="cls-start">
          <input id="cls-start" type="time" className={inputCls} value={start} onChange={(e) => setStart(e.target.value)} required />
        </Field>
        <Field label={t("ends")} htmlFor="cls-end">
          <input id="cls-end" type="time" className={inputCls} value={end} onChange={(e) => setEnd(e.target.value)} aria-invalid={!!errors.end} aria-describedby="end-error" required />
        </Field>
      </div>
      <ErrorText id="end-error">{errors.end}</ErrorText>

      <Field label={t("room")} optional={tc("optional")} htmlFor="cls-room">
        <input id="cls-room" className={inputCls} value={room} onChange={(e) => setRoom(e.target.value)} maxLength={40} placeholder={t("roomPlaceholder")} />
      </Field>

      <p className="m-0 flex items-center gap-2 text-[13px] text-muted">
        <span className="h-3.5 w-3.5 rounded bg-subject" {...subjectProps(color)} aria-hidden="true" />
        {editing ? t("keepColor") : t("autoColor")}
      </p>

      {confirmOverlap && overlaps.length > 0 && (
        <p role="alert" className="m-0 rounded-xl bg-warn-bg px-3 py-2.5 text-[13px] leading-[18px] text-warn-ink">
          {t("overlap", { list: overlapText })}
        </p>
      )}

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-bg">
        <div className="pb-[calc(env(safe-area-inset-bottom)+24px)] mx-auto max-w-[720px] px-5 pt-4">
          <button type="submit" disabled={busy} className={cx(btn.primary, "w-full")}>
            {confirmOverlap ? t("saveAnyway") : editing ? t("saveChanges") : t("addTo", { day: names[day]! })}
          </button>
        </div>
      </div>
    </form>
  );
}

function GenerateForm({ initial, level }: { initial: GeneratorInputs | null; level: keyof typeof LEVEL_DEFAULTS }) {
  const t = useTranslations("add");
  const te = useTranslations("errors");
  const locale = useLocale();
  const router = useRouter();
  const toast = useToast();
  const names = useMemo(() => dayNames(locale, "long").slice(0, 6), [locale]);
  const d = initial ?? { ...LEVEL_DEFAULTS[level], days: WEEKDAYS_ONLY, subjects: [] };

  const [text, setText] = useState(subjectsToText(d.subjects));
  const [days, setDays] = useState<boolean[]>(d.days);
  const [dayStart, setDayStart] = useState(d.dayStart);
  const [dayEnd, setDayEnd] = useState(d.dayEnd);
  const [session, setSession] = useState(String(d.sessionMinutes));
  const [brk, setBrk] = useState(String(d.breakMinutes));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const { subjects, badLine } = parseSubjects(text);
    if (badLine) return setError(te("badLine", { line: badLine }));
    if (!subjects.length) return setError(te("noSubjects"));
    if (!days.some(Boolean)) return setError(te("noDays"));
    if (toMinutes(dayEnd) <= toMinutes(dayStart)) return setError(te("endAfterStart"));
    setBusy(true);
    try {
      const r = await generateAndSave({ subjects, days, dayStart, dayEnd, sessionMinutes: Number(session), breakMinutes: Number(brk) });
      toast(r.dropped ? t("dropped", { count: r.dropped }) : t("generated", { count: r.count }));
      router.push("/week");
    } catch (err) {
      setError(err instanceof DayTooShortError ? te("dayTooShort") : te("invalid"));
      setBusy(false);
    }
  };

  const num = (label: string, value: string, set: (v: string) => void, id: string, type: "time" | "number") => (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[13px] font-semibold">
        {label}
      </label>
      <input
        id={id}
        type={type}
        inputMode={type === "number" ? "numeric" : undefined}
        min={type === "number" ? (id === "gen-break" ? 0 : 10) : undefined}
        max={type === "number" ? 240 : undefined}
        value={value}
        onChange={(e) => set(e.target.value)}
        className="h-12 w-full rounded-xl border border-line bg-surface px-3.5 text-[15px] font-medium"
      />
    </div>
  );

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-[18px]">
      <Field label={t("subjectsLabel")} hint={t("subjectsHint")} htmlFor="gen-list">
        <textarea
          id="gen-list"
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={5}
          placeholder={t("subjectsPlaceholder")}
          className="min-h-32 rounded-[14px] border border-line bg-surface px-4 py-3 text-[15px] font-medium leading-6"
        />
      </Field>
      <div className="flex flex-col gap-2">
        <p className="m-0 text-sm font-semibold">{t("studyDays")}</p>
        <DayChips labels={names} value={days} onChange={setDays} label={t("studyDays")} />
      </div>
      <div className="grid grid-cols-2 gap-2.5">
        {num(t("dayStarts"), dayStart, setDayStart, "gen-start", "time")}
        {num(t("dayEnds"), dayEnd, setDayEnd, "gen-end", "time")}
        {num(t("sessionMin"), session, setSession, "gen-session", "number")}
        {num(t("breakMin"), brk, setBrk, "gen-break", "number")}
      </div>
      <Note>{t("replaceWarning")}</Note>
      <ErrorText>{error}</ErrorText>
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-bg">
        <div className="pb-[calc(env(safe-area-inset-bottom)+24px)] mx-auto max-w-[720px] px-5 pt-4">
          <button type="submit" disabled={busy} className={cx(btn.primary, "w-full")}>
            {t("generate")}
          </button>
        </div>
      </div>
    </form>
  );
}

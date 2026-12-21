"use client";
/** Exam planner (P1): which exam → its topics → check them and see the plan change → save. */
import { Suspense, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { isLesson, localNow, MAX_TOPICS, type Class, type Comfort, type ExamSettings, type ExamTopic, type PlanInputs, type Profile, type Task } from "@timetable/core";
import type { ExamPlan } from "@/lib/db/db";
import { useClasses, useExamPlans, usePlanInputs, useProfile, useTasks } from "@/lib/db/hooks";
import { addTask, saveExamPlan } from "@/lib/db/repo";
import { fitExamPlan } from "@/lib/examPlan";
import { newId } from "@/lib/ids";
import { usePlan } from "@/lib/plan";
import { addDays, dayDate, timeOf, zonedToEpoch } from "@/lib/time";
import { IconPlus, IconX } from "@/components/icons";
import { useToast } from "@/components/Toaster";
import { btn, cx, ErrorText, Field, inputCls, Note, Segmented, Switch, TopBar } from "@/components/ui";

const FindTopics = dynamic(() => import("@/components/FindTopics").then((m) => m.FindTopics), {
  ssr: false,
  loading: () => <div className="h-72" aria-busy="true" />,
});

type Plan = ExamPlan & { exam: Task };
/** The exam to plan for: one from Deadlines, or a new one that is saved with the plan. */
interface Chosen {
  taskId: string | null;
  subject: string;
  dueAt: number;
}
const LENGTHS = [30, 45, 60, 90] as const;
const PER_DAY = [1, 2, 3] as const;
const LEVELS: Comfort[] = [3, 2, 1];

const asChosen = (x: Task): Chosen => ({ taskId: x.id, subject: x.subject || x.title.slice(0, 60), dueAt: x.dueAt });
const blank = (): ExamTopic => ({ id: newId(), name: "", covers: "", size: 2, level: 2 });

export default function NewExamPage() {
  return (
    <Suspense>
      <Load />
    </Suspense>
  );
}

function Load() {
  const tier = usePlan();
  const t = useTranslations("exam");
  const tn = useTranslations("nav");
  const params = useSearchParams();
  const plans = useExamPlans();
  const tasks = useTasks();
  const classes = useClasses();
  const profile = useProfile();
  const inputs = usePlanInputs();
  if (!plans || !tasks || !classes || !profile || inputs === undefined || !tier) return <div className="min-h-dvh" aria-busy="true" />;
  if (tier === "free") {
    return (
      <main className="mx-auto flex min-h-dvh w-full max-w-[720px] flex-col gap-4 px-5 pt-[calc(env(safe-area-inset-top)+16px)]">
        <TopBar title={t("title")} back="/plan" backLabel={tn("back")} />
        <Note tone="info">{t("plusSoon")}</Note>
        <Link href="/plus" className={cx(btn.primary, "no-underline")}>
          {t("seePlus")}
        </Link>
      </main>
    );
  }
  const edit = plans.find((p) => p.id === params.get("plan"));
  return <Wizard key={edit?.id ?? "new"} plans={plans} tasks={tasks} classes={classes} profile={profile} inputs={inputs} edit={edit} taskId={params.get("task")} />;
}

function Wizard({
  plans,
  tasks,
  classes,
  profile,
  inputs,
  edit,
  taskId,
}: {
  plans: Plan[];
  tasks: Task[];
  classes: Class[];
  profile: Profile;
  inputs: PlanInputs | null;
  edit: Plan | undefined;
  taskId: string | null;
}) {
  const t = useTranslations("exam");
  const tn = useTranslations("nav");
  const router = useRouter();
  const tz = profile.timeZone;
  const today = localNow(Date.now(), tz).date;
  /** Exams from tomorrow on that have no plan yet. */
  const exams = tasks
    .filter((x) => x.kind === "exam" && !x.done && localNow(x.dueAt, tz).date > today && !plans.some((p) => p.examTaskId === x.id))
    .sort((a, b) => a.dueAt - b.dueAt);

  const [exam, setExam] = useState<Chosen | null>(() => {
    if (edit) return { ...asChosen(edit.exam), subject: edit.subject };
    const asked = exams.find((x) => x.id === taskId);
    return asked ? asChosen(asked) : null;
  });
  const [topics, setTopics] = useState<ExamTopic[] | null>(() => edit?.topics ?? null);
  const step = !exam ? 1 : !topics ? 2 : 3;

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[720px] flex-col gap-5 px-5 pb-40 pt-[calc(env(safe-area-inset-top)+16px)]">
      <TopBar title={t("title")} back={edit ? `/exam?id=${edit.id}` : "/plan"} backLabel={tn("back")} />
      {!edit && <p className="m-0 -mb-2 text-[13px] text-muted">{t("step", { n: step, total: 3 })}</p>}
      {!exam ? (
        <PickExam exams={exams} subjects={[...new Set(classes.filter(isLesson).map((c) => c.name))]} timeZone={tz} today={today} onPick={setExam} />
      ) : !topics ? (
        <FindTopics
          subject={exam.subject}
          onTopics={(found) => setTopics(found.slice(0, MAX_TOPICS).map((x) => ({ ...x, id: newId(), level: 2 })))}
          onType={() => setTopics([blank(), blank(), blank()])}
        />
      ) : (
        <CheckTopics
          exam={exam}
          topics={topics}
          setTopics={setTopics}
          classes={classes}
          plans={plans}
          edit={edit}
          timeZone={tz}
          start={edit?.settings ?? { focus: inputs?.focus ?? "evening", weekends: inputs?.weekends ?? true, sessionMinutes: inputs?.sessionMinutes ?? 60, perDay: 1 }}
          onSaved={(id) => router.replace(`/exam?id=${id}`)}
        />
      )}
    </main>
  );
}

function PickExam({ exams, subjects, timeZone, today, onPick }: { exams: Task[]; subjects: string[]; timeZone: string; today: string; onPick: (x: Chosen) => void }) {
  const t = useTranslations("exam");
  const td = useTranslations("deadlines");
  const locale = useLocale();
  const [subject, setSubject] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("08:00");
  const [errors, setErrors] = useState<{ subject?: string; date?: string }>({});

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const next: typeof errors = {};
    if (!subject.trim()) next.subject = t("subjectRequired");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date <= today || date > addDays(today, 366)) next.date = t("dateRequired");
    setErrors(next);
    if (Object.keys(next).length) return;
    onPick({ taskId: null, subject: subject.trim(), dueAt: zonedToEpoch(date, /^\d\d:\d\d$/.test(time) ? time : "08:00", timeZone) });
  };

  return (
    <>
      <p className="m-0 text-[15px] leading-6">{t("intro")}</p>
      {exams.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="m-0 text-[15px] font-semibold">{t("whichExam")}</h2>
          {exams.map((x) => (
            <button key={x.id} type="button" onClick={() => onPick(asChosen(x))} className="flex min-h-14 items-center justify-between gap-3 rounded-2xl border border-line bg-surface px-4 py-2.5 text-left">
              <span className="min-w-0">
                <span className="block truncate text-[15px] font-semibold">{x.title}</span>
                {x.subject && <span className="block truncate text-[13px] text-muted">{x.subject}</span>}
              </span>
              <span className="shrink-0 text-[13px] font-semibold text-muted">
                {dayDate(x.dueAt, timeZone, locale)} {timeOf(x.dueAt, timeZone)}
              </span>
            </button>
          ))}
        </section>
      )}
      <form onSubmit={submit} noValidate className="flex flex-col gap-4 rounded-2xl border border-line bg-surface p-4">
        <h2 className="m-0 text-[15px] font-semibold">{exams.length > 0 ? t("otherExam") : t("yourExam")}</h2>
        <Field label={td("subject")} htmlFor="exam-subject" error={errors.subject}>
          <input
            id="exam-subject"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            maxLength={60}
            list="exam-subjects"
            autoComplete="off"
            aria-invalid={!!errors.subject}
            className={cx(inputCls, "bg-bg")}
          />
          <datalist id="exam-subjects">
            {subjects.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </Field>
        <div className="grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-2.5">
          <Field label={td("date")} htmlFor="exam-date">
            <input id="exam-date" type="date" min={addDays(today, 1)} value={date} onChange={(e) => setDate(e.target.value)} aria-invalid={!!errors.date} className={cx(inputCls, "bg-bg !px-3")} />
          </Field>
          <Field label={td("time")} htmlFor="exam-time">
            <input id="exam-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} className={cx(inputCls, "bg-bg !px-3")} />
          </Field>
        </div>
        <ErrorText>{errors.date}</ErrorText>
        <button type="submit" className={cx(btn.primary, "w-full")}>
          {t("continue")}
        </button>
      </form>
    </>
  );
}

function CheckTopics({
  exam,
  topics,
  setTopics,
  classes,
  plans,
  edit,
  timeZone,
  start,
  onSaved,
}: {
  exam: Chosen;
  topics: ExamTopic[];
  setTopics: (x: ExamTopic[]) => void;
  classes: Class[];
  plans: Plan[];
  edit: Plan | undefined;
  timeZone: string;
  start: ExamSettings;
  onSaved: (id: string) => void;
}) {
  const t = useTranslations("exam");
  const te = useTranslations("errors");
  const toast = useToast();
  const [settings, setSettings] = useState(start);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (id: string, patch: Partial<ExamTopic>) => setTopics(topics.map((x) => (x.id === id ? { ...x, ...patch } : x)));

  const draft = useMemo(() => {
    const named = topics.map((x) => ({ ...x, name: x.name.trim() })).filter((x) => x.name);
    const kept = new Set(named.map((x) => x.id));
    // A topic taken off the list leaves the sessions already done too.
    const sessions = (edit?.sessions ?? []).map((s) => ({ ...s, topicIds: s.topicIds.filter((id) => kept.has(id)) })).filter((s) => s.kind === "practice" || s.topicIds.length > 0);
    return { id: edit?.id, subject: exam.subject, date: localNow(exam.dueAt, timeZone).date, topics: named, settings, sessions };
  }, [topics, settings, exam, edit, timeZone]);
  // The real plan for these answers, so the student sees what each change does.
  const fit = useMemo(() => (draft.topics.length ? fitExamPlan(draft, classes, plans, { now: Date.now(), timeZone }) : null), [draft, classes, plans, timeZone]);
  const toDo = fit?.sessions.filter((s) => !s.done).length ?? 0;
  const left = draft.topics.filter((x) => fit?.left.includes(x.id));

  const save = async () => {
    if (!draft.topics.length) return setError(t("topicRequired"));
    setBusy(true);
    setError(null);
    try {
      const { sessions, left } = fitExamPlan(draft, classes, plans, { now: Date.now(), timeZone });
      const examTaskId = exam.taskId ?? (await addTask({ title: t("taskTitle", { subject: exam.subject }), kind: "exam", subject: exam.subject, dueAt: exam.dueAt })).id;
      const id = edit?.id ?? newId();
      await saveExamPlan({ ...draft, id, examTaskId, sessions, left });
      toast(t("saved"));
      onSaved(id);
    } catch (e) {
      console.error(e);
      setError(te("invalid"));
      setBusy(false);
    }
  };

  return (
    <>
      <section className="flex flex-col gap-2.5">
        <h2 className="m-0 font-display text-lg font-bold">{t("checkTitle", { subject: exam.subject })}</h2>
        <p className="m-0 text-sm leading-5 text-muted">{t("checkBody")}</p>
        <ol className="m-0 flex list-none flex-col gap-2 p-0">
          {topics.map((x, i) => (
            <li key={x.id} className="flex flex-col gap-2 rounded-2xl border border-line bg-surface p-3">
              <div className="flex items-center gap-1">
                <input
                  aria-label={t("topicN", { n: i + 1 })}
                  value={x.name}
                  onChange={(e) => set(x.id, { name: e.target.value })}
                  maxLength={60}
                  placeholder={t("topicPlaceholder")}
                  className={cx(inputCls, "min-w-0 flex-1 bg-bg")}
                />
                <button type="button" onClick={() => setTopics(topics.filter((y) => y.id !== x.id))} aria-label={t("removeTopic", { n: i + 1 })} className="-mr-1.5 flex h-11 w-11 shrink-0 items-center justify-center text-muted">
                  <IconX size={16} />
                </button>
              </div>
              {x.covers && <p className="m-0 px-1 text-[13px] leading-[18px] text-muted">{x.covers}</p>}
              <Segmented
                label={t("levelGroup", { name: x.name || t("topicN", { n: i + 1 }) })}
                value={x.level}
                onChange={(level) => set(x.id, { level })}
                options={LEVELS.map((l) => ({ value: l, label: t(`level.${l}`) }))}
              />
            </li>
          ))}
        </ol>
        {topics.length < MAX_TOPICS && (
          <button type="button" onClick={() => setTopics([...topics, blank()])} className="flex h-11 items-center justify-center gap-1.5 rounded-xl text-sm font-semibold text-accent-soft-ink">
            <IconPlus size={16} />
            {t("addTopic")}
          </button>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="m-0 font-display text-lg font-bold">{t("timeTitle")}</h2>
        <p className="m-0 text-sm font-semibold">{t("length")}</p>
        <Segmented
          label={t("length")}
          value={settings.sessionMinutes}
          onChange={(sessionMinutes) => setSettings({ ...settings, sessionMinutes })}
          options={LENGTHS.map((n) => ({ value: n, label: `${n} min` }))}
        />
        <p className="m-0 text-sm font-semibold">{t("perDay")}</p>
        <Segmented label={t("perDay")} value={settings.perDay} onChange={(perDay) => setSettings({ ...settings, perDay })} options={PER_DAY.map((n) => ({ value: n, label: n }))} />
        <Switch checked={settings.weekends} onChange={(weekends) => setSettings({ ...settings, weekends })}>
          {t("weekends")}
        </Switch>
      </section>

      <div role="status" className="flex flex-col gap-2">
        {toDo > 0 && <Note tone="info">{t("preview", { count: toDo })}</Note>}
        {toDo > 0 && left.length > 0 && <Note>{t("leftPreview", { count: left.length, topics: left.map((x) => x.name).join(", ") })}</Note>}
        {fit && toDo === 0 && left.length > 0 && <Note>{t("noTime")}</Note>}
      </div>
      <ErrorText>{error}</ErrorText>
      <button type="button" onClick={save} disabled={busy || fit?.sessions.length === 0} className={cx(btn.primary, "w-full")}>
        {edit ? t("update") : t("build")}
      </button>
    </>
  );
}

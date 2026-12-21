"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { isLesson, localNow, type Task } from "@timetable/core";
import { useClasses, useExamPlans, useProfile, useTasks } from "@/lib/db/hooks";
import { addTask, removeTask, restoreTask, setTaskDone } from "@/lib/db/repo";
import { usePlan } from "@/lib/plan";
import { addDays, dayDate, timeOf, zonedToEpoch } from "@/lib/time";
import { useNow } from "@/lib/useNow";
import { QuickAddBar } from "@/components/QuickAddBar";
import { useToast } from "@/components/Toaster";
import { IconBell, IconCheck, IconPlus, IconTrash } from "@/components/icons";
import { btn, cx, ErrorText, Field, inputCls, Segmented, Sheet, TwoTapButton } from "@/components/ui";

const HOUR = 3_600_000;

export default function DeadlinesPage() {
  const t = useTranslations("deadlines");
  const tasks = useTasks();
  const profile = useProfile();
  const classes = useClasses();
  const examPlans = useExamPlans();
  const now = useNow();
  const [adding, setAdding] = useState(false);

  if (!tasks || !profile || !classes) return <div className="min-h-dvh" aria-busy="true" />;

  const sorted = [...tasks].sort((a, b) => Number(a.done) - Number(b.done) || (a.done ? b.dueAt - a.dueAt : a.dueAt - b.dueAt));
  const pending = tasks.filter((x) => !x.done).length;
  const subjects = [...new Set(classes.filter(isLesson).map((c) => c.name))];

  return (
    <main className="pt-[calc(env(safe-area-inset-top)+16px)] mx-auto flex min-h-dvh w-full max-w-[720px] flex-col gap-4 px-5 pb-40">
      <div className="flex items-end justify-between gap-2">
        <div>
          <p className="m-0 text-[13px] text-muted">{t("pending", { count: pending })}</p>
          <h1 className="m-0 font-display text-[30px] font-bold leading-9 tracking-tight">{t("title")}</h1>
        </div>
        <button
          type="button"
          onClick={() => setAdding(true)}
          aria-haspopup="dialog"
          className="flex h-11 items-center gap-1.5 rounded-[14px] bg-accent px-4 text-sm font-semibold text-on-accent"
        >
          <IconPlus size={18} />
          {t("add")}
        </button>
      </div>

      <QuickAddBar />

      <Sheet open={adding} onClose={() => setAdding(false)} title={t("newTitle")} closeLabel={t("close")}>
        <NewTask subjects={subjects} timeZone={profile.timeZone} onDone={() => setAdding(false)} />
      </Sheet>

      {sorted.length === 0 && (
        <div className="flex flex-col gap-1.5 rounded-2xl border border-dashed border-line-strong p-5 text-center">
          <p className="m-0 font-semibold">{t("emptyTitle")}</p>
          <p className="m-0 text-sm leading-5 text-muted">{t("emptyBody")}</p>
        </div>
      )}

      <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
        {sorted.map((task) => (
          <TaskRow key={task.id} task={task} now={now} timeZone={profile.timeZone} examPlanId={examPlans?.find((p) => p.examTaskId === task.id)?.id} />
        ))}
      </ul>

      <div className="flex items-start gap-3 rounded-2xl bg-surface-2 px-4 py-3.5">
        <span className="mt-px shrink-0 text-muted">
          <IconBell />
        </span>
        <p className="m-0 text-[13px] leading-[19px]">{t("note")}</p>
      </div>
    </main>
  );
}

function TaskRow({ task, now, timeZone, examPlanId }: { task: Task; now: number; timeZone: string; examPlanId: string | undefined }) {
  const tier = usePlan();
  const te = useTranslations("exam");
  const t = useTranslations("deadlines");
  const tc = useTranslations("common");
  const locale = useLocale();
  const toast = useToast();
  const ms = task.dueAt - now;
  const warn = !task.done && ms <= 24 * HOUR;

  const due = task.done
    ? t("due.done")
    : ms <= 0
      ? t("due.overdue")
      : ms < HOUR
        ? t("due.minutes", { n: Math.max(1, Math.ceil(ms / 60_000)) })
        : ms < 24 * HOUR
          ? t("due.hours", { n: Math.floor(ms / HOUR) })
          : t("due.days", { n: Math.floor(ms / (24 * HOUR)) });

  const today = localNow(now, timeZone).date;
  const dueDate = localNow(task.dueAt, timeZone).date;
  const time = timeOf(task.dueAt, timeZone);
  const when =
    dueDate === today ? t("today", { time }) : dueDate === addDays(today, 1) ? t("tomorrow", { time }) : `${dayDate(task.dueAt, timeZone, locale)} ${time}`;

  return (
    <li className={cx("flex items-center gap-3 rounded-2xl border py-2 pl-2 pr-1", warn ? "border-warn-line bg-warn-bg" : "border-line bg-surface")}>
      <button
        type="button"
        role="checkbox"
        aria-checked={task.done}
        aria-label={task.done ? t("markNotDone", { title: task.title }) : t("markDone", { title: task.title })}
        onClick={() => void setTaskDone(task.id, !task.done)}
        className="flex h-11 w-11 shrink-0 items-center justify-center"
      >
        <span className={cx("flex h-6 w-6 items-center justify-center rounded-lg", task.done ? "bg-accent text-on-accent" : "border-2 border-subtle bg-surface")}>
          {task.done && <IconCheck />}
        </span>
      </button>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className={cx("m-0 truncate text-[15px] font-semibold", task.done && "text-muted line-through")}>{task.title}</p>
        <p className="m-0 flex flex-wrap items-center gap-1.5 text-[13px] text-muted">
          <span
            className={cx(
              "rounded-md px-1.5 py-0.5 text-[11px] font-bold uppercase tracking-wide",
              task.kind === "exam" ? "bg-ink text-surface" : "bg-accent-soft text-accent-soft-ink",
            )}
          >
            {t(task.kind)}
          </span>
          {task.subject && <span>{task.subject} ·</span>}
          <span>{when}</span>
        </p>
        {task.kind === "exam" && !task.done && dueDate > today && (examPlanId || tier === "plus") && (
          <Link
            href={examPlanId ? `/exam?id=${examPlanId}` : `/exam/new?task=${task.id}`}
            aria-label={`${te(examPlanId ? "deadlineOpen" : "deadlineNew")}: ${task.title}`}
            className="-mb-2 inline-flex h-11 items-center self-start text-[13px] font-semibold text-accent-soft-ink no-underline"
          >
            {te(examPlanId ? "deadlineOpen" : "deadlineNew")}
          </Link>
        )}
      </div>
      <p className={cx("m-0 shrink-0 text-right text-[13px] font-semibold", warn ? "text-warn-ink" : task.done ? "text-muted" : "text-ink")}>{due}</p>
      <TwoTapButton
        ariaLabel={t("deleteTask", { title: task.title })}
        confirmLabel={tc("confirmDelete")}
        onConfirm={async () => {
          await removeTask(task.id);
          toast(t("deleted", { title: task.title }), { action: { label: tc("undo"), onClick: () => void restoreTask(task.id) } });
        }}
        className="flex h-11 min-w-11 shrink-0 items-center justify-center rounded-xl px-1 text-xs font-semibold text-muted"
        armedClassName="bg-warn-bg text-warn-ink px-2"
      >
        <IconTrash />
      </TwoTapButton>
    </li>
  );
}

function NewTask({ subjects, timeZone, onDone }: { subjects: string[]; timeZone: string; onDone: () => void }) {
  const t = useTranslations("deadlines");
  const te = useTranslations("errors");
  const tc = useTranslations("common");
  const toast = useToast();
  const tomorrow = useMemo(() => addDays(localNow(Date.now(), timeZone).date, 1), [timeZone]);
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<Task["kind"]>("homework");
  const [subject, setSubject] = useState("");
  const [date, setDate] = useState(tomorrow);
  const [time, setTime] = useState("18:00");
  const [errors, setErrors] = useState<{ title?: string; date?: string }>({});

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const next: typeof errors = {};
    if (!title.trim()) next.title = te("titleRequired");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d\d:\d\d$/.test(time)) next.date = te("dateRequired");
    setErrors(next);
    if (Object.keys(next).length) return;
    await addTask({ title, kind, subject, dueAt: zonedToEpoch(date, time, timeZone) });
    toast(t("added", { title: title.trim() }));
    onDone();
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <Field label={t("what")} htmlFor="task-title" error={errors.title}>
        <input id="task-title" className={cx(inputCls, "bg-bg")} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder={t("whatPlaceholder")} aria-invalid={!!errors.title} enterKeyHint="next" />
      </Field>
      <div className="flex flex-col gap-2">
        <p className="m-0 text-sm font-semibold">{t("kind")}</p>
        <Segmented label={t("kind")} value={kind} onChange={setKind} options={[{ value: "homework", label: t("homework") }, { value: "exam", label: t("exam") }]} />
      </div>
      <Field label={t("subject")} optional={tc("optional")} htmlFor="task-subject">
        <input id="task-subject" className={cx(inputCls, "bg-bg")} value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={60} list="task-subjects" autoComplete="off" />
        <datalist id="task-subjects">
          {subjects.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      </Field>
      <div className="grid grid-cols-2 gap-2.5">
        <Field label={t("date")} htmlFor="task-date">
          <input id="task-date" type="date" className={cx(inputCls, "bg-bg")} value={date} onChange={(e) => setDate(e.target.value)} aria-invalid={!!errors.date} />
        </Field>
        <Field label={t("time")} htmlFor="task-time">
          <input id="task-time" type="time" className={cx(inputCls, "bg-bg")} value={time} onChange={(e) => setTime(e.target.value)} />
        </Field>
      </div>
      <ErrorText>{errors.date}</ErrorText>
      <button type="submit" className={cx(btn.primary, "w-full")}>
        {t("save")}
      </button>
    </form>
  );
}

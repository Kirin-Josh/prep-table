"use client";
import { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import {
  dayWindows,
  DAY_PARTS,
  freeTimeIn,
  windowsToParts,
  isCommitment,
  isLesson,
  isStudy,
  localNow,
  nextClass,
  replacedBy,
  sessionAdvice,
  sortClasses,
  STUDY_PREFIX,
  studyBlock,
  weekAsText,
  type Class,
  type Day,
  type DayPart,
  type PlanInputs,
} from "@timetable/core";
import { useClasses, useExamPlans, usePlanInputs, useProfile, useTasks } from "@/lib/db/hooks";
import { addClass, removeClass, restoreClass, setFreeParts } from "@/lib/db/repo";
import { cap, dayNames, shortDate, weekDates } from "@/lib/time";
import { useClassName } from "@/lib/useClassName";
import { useExamText } from "@/lib/useExamText";
import { useDuration, useNow } from "@/lib/useNow";
import { PlusEnding } from "@/components/PlusEnding";
import { QuickAddBar } from "@/components/QuickAddBar";
import { useToast } from "@/components/Toaster";
import { IconCopy, IconGear, IconPlus, IconTrash } from "@/components/icons";
import { btn, cx, subjectProps } from "@/components/ui";

export default function WeekPage() {
  return (
    <Suspense>
      <Week />
    </Suspense>
  );
}

function Week() {
  const t = useTranslations("week");
  const tr = useTranslations();
  const locale = useLocale();
  const params = useSearchParams();
  const router = useRouter();
  const toast = useToast();
  const duration = useDuration();
  const className = useClassName();
  const profile = useProfile();
  const classes = useClasses();
  const tasks = useTasks();
  const planInputs = usePlanInputs();
  const examPlans = useExamPlans();
  const examText = useExamText();
  const now = useNow();

  const tz = profile?.timeZone ?? "UTC";
  const here = localNow(now, tz);
  const param = params.get("day");
  const [picked, setPicked] = useState<Day | null>(param !== null && /^[0-6]$/.test(param) ? (Number(param) as Day) : null);
  const sel: Day = picked ?? here.day;

  const dates = useMemo(() => weekDates(tz, now), [tz, now]);
  const longNames = useMemo(() => dayNames(locale, "long"), [locale]);
  const shortNames = useMemo(() => dayNames(locale, "short"), [locale]);

  if (!profile || !classes || !tasks) return <div className="min-h-dvh" aria-busy="true" />;

  // Exam plans have dated sessions: this week's show among the classes, in place of the weekly ones for that subject.
  const exams = (examPlans ?? []).flatMap((p) =>
    p.sessions
      .filter((s) => s.date === dates[sel])
      .map((s) => {
        const c: Class = { id: s.id, userId: "", kind: "class", name: STUDY_PREFIX + p.subject, day: sel, start: s.start, end: s.end, room: "", color: "", planId: p.id, updatedAt: 0, deletedAt: null };
        return { s, p, c };
      }),
  );
  const list = sortClasses([...classes.filter((c) => c.day === sel && !exams.some((e) => replacedBy(c, e.p.subject, e.s))), ...exams.map((e) => e.c)]);
  const realCount = list.filter(isLesson).length;
  const studyCount = list.filter(isStudy).length;
  // The parts of this day the student said they're free (shared with the study plan), or all of it.
  const chosen = planInputs?.freeTime ?? null;
  const freeParts: DayPart[] = chosen ? windowsToParts(chosen[sel]) : [...DAY_PARTS];
  const gaps = freeTimeIn(list, chosen ? dayWindows(chosen[sel] ?? undefined) : null);
  const toggleFree = (p: DayPart) => void setFreeParts(sel, freeParts.includes(p) ? freeParts.filter((x) => x !== p) : [...freeParts, p]);
  const next = nextClass(classes, here);

  const copy = async () => {
    const text = weekAsText(classes.map((c) => ({ ...c, name: className(c.name) })), { dayNames: longNames.map(cap), title: t("copyTitle"), empty: t("copyEmpty") });
    try {
      await navigator.clipboard.writeText(text);
      toast(t("copied"));
    } catch {
      toast(t("copyFailed"));
    }
  };

  const remove = async (c: Class) => {
    await removeClass(c.id);
    toast(t("deleted", { name: className(c.name) }), { action: { label: tr("common.undo"), onClick: () => void restoreClass(c.id) } });
  };

  const addBlock = async (gap: (typeof gaps)[number]) => {
    const b = studyBlock(gap, tasks, now);
    await addClass({ name: b.name, day: sel, start: b.start, end: b.end, room: "" });
    toast(t("studyBlockAdded", { name: className(b.name), start: b.start }));
  };

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[720px] flex-col">
      {/* §8.7: app bar, banner and day tabs stay put; the day's list scrolls under them. */}
      <div className="sticky top-0 z-10 flex flex-col gap-4 bg-bg px-5 pb-1 pt-[calc(env(safe-area-inset-top)+16px)]">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="m-0 text-[13px] text-muted">{t("weekOf", { date: shortDate(dates[0]!, locale) })}</p>
            <h1 className="m-0 font-display text-[30px] font-bold leading-9 tracking-tight">{t("title")}</h1>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={copy} aria-label={t("copy")} className={btn.icon}>
              <IconCopy />
            </button>
            <Link href="/settings" data-tour="settings" aria-label={tr("nav.settings")} className={btn.icon}>
              <IconGear />
            </Link>
          </div>
        </div>

        <NextBanner next={next} names={longNames.map(cap)} duration={duration} />
        <PlusEnding now={now} />

        <div role="tablist" aria-label={t("dayTabs")} className="grid grid-cols-7 gap-1">
          {shortNames.map((n, i) => {
            const on = i === sel;
            const isToday = i === here.day;
            return (
              <button
                key={i}
                type="button"
                role="tab"
                id={`day-tab-${i}`}
                aria-selected={on}
                aria-controls="day-panel"
                aria-label={`${longNames[i]} ${shortDate(dates[i]!, locale)}${isToday ? `, ${t("today")}` : ""}`}
                onClick={() => {
                  setPicked(i as Day);
                  router.replace(`/week?day=${i}`, { scroll: false });
                }}
                className={cx(
                  "flex h-16 flex-col items-center justify-center gap-0.5 rounded-[14px] border p-0",
                  on ? "border-ink bg-ink text-surface" : "border-line bg-surface text-ink",
                )}
              >
                <span className="text-[11px] font-semibold uppercase tracking-wide">{n.replace(".", "").slice(0, 3)}</span>
                <span className="font-display text-base font-bold">{Number(dates[i]!.slice(8, 10))}</span>
                <span className={cx("h-[3px] w-3.5 rounded-sm", isToday ? "bg-highlight" : "bg-transparent")} />
              </button>
            );
          })}
        </div>
      </div>

      <section id="day-panel" role="tabpanel" aria-labelledby={`day-tab-${sel}`} className="flex flex-1 flex-col gap-2.5 px-5 pb-40 pt-4">
        <QuickAddBar />
        <div className="flex items-baseline justify-between">
          <h2 className="m-0 font-display text-lg font-bold">{t("dayHeading", { day: cap(longNames[sel]!), isToday: sel === here.day ? "yes" : "no" })}</h2>
          <p className="m-0 text-[13px] text-muted">{t("count", { classes: realCount, study: studyCount })}</p>
        </div>

        {list.length === 0 && (
          <div className="flex flex-col gap-1.5 rounded-2xl border border-dashed border-line-strong p-5 text-center">
            <p className="m-0 font-semibold">{t("emptyTitle")}</p>
            <p className="m-0 text-sm leading-5 text-muted">{t("emptyBody")}</p>
          </div>
        )}

        <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
          {list.map((c) => {
            const e = exams.find((x) => x.s.id === c.id);
            if (!e) return <ClassCard key={c.id} c={c} onDelete={() => remove(c)} advice={c.planId && planInputs ? { classes, inputs: planInputs, now, timeZone: tz } : null} />;
            const { label, title } = examText(e.s, e.p.topics);
            return (
              <li key={c.id}>
                <Link href={`/exam?id=${e.p.id}`} className="flex min-h-16 items-center gap-3 rounded-2xl border-[1.5px] border-dashed border-line-strong px-3.5 py-2.5 text-ink no-underline">
                  <div className="w-[52px] shrink-0 text-[13px] leading-[18px]">
                    <p className="m-0 font-semibold">{c.start}</p>
                    <p className="m-0 text-muted">{c.end}</p>
                  </div>
                  <span className="h-9 w-2.5 shrink-0 rounded-[5px] bg-highlight" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className={cx("m-0 truncate text-[15px] font-semibold", e.s.done && "text-muted line-through")}>{title}</p>
                    <p className="m-0 mt-0.5 truncate text-[13px] text-muted">
                      {e.p.subject} · {label}
                    </p>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>

        <div className="mt-2 flex flex-col gap-2">
          <h3 className="m-0 text-[13px] font-semibold uppercase tracking-wide text-muted">{t("freeTime")}</h3>
          <div role="group" aria-label={t("freeWhen", { day: longNames[sel]! })} className="grid grid-cols-3 gap-2">
            {DAY_PARTS.map((p) => (
              <button
                key={p}
                type="button"
                aria-pressed={freeParts.includes(p)}
                onClick={() => toggleFree(p)}
                className={cx(
                  "flex min-h-11 flex-col items-center justify-center rounded-xl border px-1 py-1.5 text-[13px] font-semibold",
                  freeParts.includes(p) ? "border-ink bg-ink text-surface" : "border-line bg-surface text-ink",
                )}
              >
                {tr(`planEdit.focus.${p}`)}
                <span className="text-[11px] font-medium opacity-80">{tr(`planEdit.focusHint.${p}`)}</span>
              </button>
            ))}
          </div>
          <p className="m-0 text-[13px] leading-[18px] text-muted">{chosen ? t("freeHint") : t("freeHintFirst")}</p>
          {gaps.length === 0 && freeParts.length > 0 && <p className="m-0 text-sm text-muted">{t("freeFull")}</p>}
          {gaps.map((g) => (
              <div key={g.start} className="flex items-center justify-between gap-3 rounded-[14px] bg-surface-2 py-1 pl-3.5 pr-1">
                <p className="m-0 text-sm">
                  <strong className="font-semibold">
                    {g.start}–{g.end}
                  </strong>{" "}
                  <span className="text-muted">· {duration(g.minutes)}</span>
                </p>
                <button
                  type="button"
                  onClick={() => addBlock(g)}
                  aria-label={t("addStudyBlockLabel", { start: g.start })}
                  className="h-11 shrink-0 rounded-xl bg-surface px-3 text-[13px] font-semibold text-accent-soft-ink"
                >
                  {t("addStudyBlock")}
                </button>
              </div>
          ))}
        </div>
      </section>

      <Link
        href={`/add?day=${sel}`}
        data-tour="add"
        aria-label={t("addClass")}
        className="fixed bottom-[92px] right-[max(20px,calc(50vw-340px))] z-20 flex h-14 w-14 items-center justify-center rounded-[18px] bg-accent text-on-accent"
      >
        <IconPlus />
      </Link>
    </main>
  );
}

function NextBanner({ next, names, duration }: { next: ReturnType<typeof nextClass>; names: string[]; duration: (m: number) => string }) {
  const t = useTranslations("week.next");
  const className = useClassName();
  if (!next) {
    return (
      <div className="flex items-center gap-3.5 rounded-[18px] bg-inverse px-4 py-3.5 text-on-inverse">
        <div className="min-w-0">
          <p className="m-0 text-[17px] font-semibold">{t("none")}</p>
          <p className="m-0 text-[13px] text-on-inverse-muted">{t("noneBody")}</p>
        </div>
      </div>
    );
  }
  const { cls, label, dayOffset, minutesUntil } = next;
  const when =
    label === "today"
      ? t("today", { time: cls.start })
      : label === "tomorrow"
        ? t("tomorrow", { time: cls.start })
        : t("weekday", { day: names[cls.day]!, time: cls.start });
  return (
    <Link href={`/week?day=${cls.day}`} className="flex items-center gap-3.5 rounded-[18px] bg-inverse px-4 py-3.5 text-on-inverse no-underline" aria-live="polite">
      <div className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-[14px] bg-highlight text-on-highlight">
        <span className="text-[10px] font-semibold tracking-wider">{t("badge")}</span>
        <span className="font-display text-[15px] font-bold">{cls.start}</span>
      </div>
      <div className="min-w-0">
        <p className="m-0 text-xs text-on-inverse-muted">
          {when}
          {dayOffset <= 1 && ` · ${t("in", { duration: duration(minutesUntil) })}`}
        </p>
        <p className="m-0 mt-0.5 truncate text-[17px] font-semibold">{className(cls.name)}</p>
        {cls.room && <p className="m-0 truncate text-[13px] text-on-inverse-muted">{cls.room}</p>}
      </div>
    </Link>
  );
}

interface AdviceInput {
  classes: Class[];
  inputs: PlanInputs;
  now: number;
  timeZone: string;
}

function ClassCard({ c, onDelete, advice }: { c: Class; onDelete: () => void; advice: AdviceInput | null }) {
  const t = useTranslations("week");
  const tp = useTranslations("plan");
  const name = useClassName()(c.name);
  const study = isStudy(c);
  const commitment = isCommitment(c);
  // Plan sessions say how to study (§9.5); everything else shows its room.
  const method = advice ? sessionAdvice(c, advice.classes, advice.inputs, advice).method : null;
  const sub = method
    ? tp(`methodShort.${method}`)
    : c.planId
      ? t("planSession")
      : study
        ? t("studySession")
        : commitment
          ? [t("commitment"), c.room].filter(Boolean).join(" · ")
          : c.room || t("noRoom");
  return (
    <li
      className={cx(
        "flex items-center gap-3 rounded-2xl py-1 pl-1 pr-1",
        study
          ? "border-[1.5px] border-dashed border-line-strong bg-transparent"
          : commitment
            ? "border border-line bg-surface-2"
            : "border border-line bg-surface",
      )}
    >
      <Link
        href={`/add?edit=${c.id}`}
        aria-label={t("editClass", { name, start: c.start, end: c.end })}
        className="flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-xl py-1.5 pl-2.5 text-ink no-underline"
      >
        <div className="w-[52px] shrink-0 text-[13px] leading-[18px]">
          <p className="m-0 font-semibold">{c.start}</p>
          <p className="m-0 text-muted">{c.end}</p>
        </div>
        <span className="h-9 w-2.5 shrink-0 rounded-[5px] bg-subject" {...subjectProps(c.color)} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="m-0 truncate text-[15px] font-semibold">{name}</p>
          <p className="m-0 mt-0.5 truncate text-[13px] text-muted">{sub}</p>
        </div>
      </Link>
      <button type="button" onClick={onDelete} aria-label={t("deleteClass", { name })} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-muted">
        <IconTrash />
      </button>
    </li>
  );
}

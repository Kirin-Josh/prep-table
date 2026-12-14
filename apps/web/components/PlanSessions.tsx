"use client";
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { localNow, sessionAdvice, sortClasses, toMinutes, type Class, type Day, type PlanInputs, type Reason } from "@timetable/core";
import { shortDate } from "@/lib/time";
import { IconChevronDown } from "./icons";
import { cx, subjectProps } from "./ui";

/**
 * The plan's sessions, one day at a time (§9.5). A day holds four at most, so this stays short
 * however big the plan is. Tap a session for how to use it and why it sits there.
 */
export function PlanSessions({
  sessions,
  classes,
  inputs,
  now,
  timeZone,
  shortNames,
  longNames,
}: {
  sessions: Class[];
  classes: Class[];
  inputs: PlanInputs;
  now: number;
  timeZone: string;
  shortNames: string[];
  longNames: string[];
}) {
  const t = useTranslations("plan");
  const locale = useLocale();
  const [picked, setPicked] = useState<Day | null>(null);
  const here = localNow(now, timeZone);
  const onDay = (d: number) => sessions.filter((s) => s.day === d);

  // Open on the next session still to come: later today, or the first day after that has one.
  const leftToday = onDay(here.day).some((s) => toMinutes(s.end) > here.minutes);
  const upcoming = [0, 1, 2, 3, 4, 5, 6].map((i) => (here.day + (leftToday ? 0 : 1) + i) % 7).find((d) => onDay(d).length > 0);
  // A rebuilt plan may have nothing on the day picked before.
  const day = picked !== null && onDay(picked).length > 0 ? picked : upcoming;
  if (day === undefined) return null;

  const reason = (r: Reason) => (r.kind === "exam" ? t("reason.exam", { date: shortDate(r.date, locale) }) : t(`reason.${r.kind}`));

  return (
    <section className="flex flex-col gap-2.5">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="m-0 font-display text-lg font-bold">{t("sessionsTitle")}</h2>
        <p className="m-0 text-[13px] text-muted">{t("sessionsHint")}</p>
      </div>
      <div className="flex flex-col gap-1 rounded-2xl border border-line bg-surface p-2">
        <div role="tablist" aria-label={t("sessionsDay")} className="grid grid-cols-7 gap-1">
          {shortNames.map((n, d) => {
            const count = onDay(d).length;
            const on = d === day;
            return (
              <button
                key={d}
                type="button"
                role="tab"
                id={`plan-day-${d}`}
                aria-selected={on}
                aria-controls="plan-day-panel"
                aria-label={t("sessionsOnDay", { day: longNames[d]!, count })}
                disabled={count === 0}
                onClick={() => setPicked(d as Day)}
                className={cx(
                  "flex h-13 min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl p-0",
                  on ? "bg-ink text-surface" : count ? "bg-surface-2 text-ink" : "text-subtle",
                )}
              >
                <span className="text-[11px] font-semibold uppercase tracking-wide">{n.replace(".", "").slice(0, 3)}</span>
                <span className="font-display text-sm font-bold leading-4">{count || "–"}</span>
              </button>
            );
          })}
        </div>

        <ul id="plan-day-panel" role="tabpanel" aria-labelledby={`plan-day-${day}`} className="m-0 flex list-none flex-col divide-y divide-line p-0">
          {sortClasses(onDay(day)).map((s) => {
            const a = sessionAdvice(s, classes, inputs, { now, timeZone });
            return (
              <li key={s.id}>
                {/* One name for all: opening a session closes the one before. */}
                <details name="plan-session" className="group">
                  <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-xl px-2 py-2 [&::-webkit-details-marker]:hidden">
                    <span className="w-11 shrink-0 text-[13px] leading-[18px]">
                      <span className="block font-semibold">{s.start}</span>
                      <span className="block text-muted">{s.end}</span>
                    </span>
                    <span className="h-9 w-2 shrink-0 rounded bg-subject" {...subjectProps(s.color)} aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-semibold">{a.subject}</span>
                      <span className="block truncate text-[13px] text-muted">{t(`methodShort.${a.method}`)}</span>
                    </span>
                    <span className="shrink-0 text-muted transition-transform group-open:rotate-180">
                      <IconChevronDown />
                    </span>
                  </summary>
                  <div className="flex flex-col gap-2 px-2 pb-3 pt-0.5">
                    <p className="m-0 text-sm leading-5">{t(`method.${a.method}`)}</p>
                    {a.split && <p className="m-0 text-[13px] leading-[18px] text-muted">{t("split")}</p>}
                    {a.reasons.length > 0 && (
                      <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
                        {a.reasons.map((r) => (
                          <li key={r.kind} className="rounded-full bg-accent-soft px-2.5 py-1 text-[12px] font-semibold text-accent-soft-ink">
                            {reason(r)}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </details>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

"use client";
import { useEffect, useState } from "react";
import { samplePlan, type Level } from "@/lib/samplePlan";
import type { Lang } from "@/lib/site";
import { textOf } from "@/lib/text";

const DAYS = [7, 14, 30];
const SHOWN = 8;
const LEVEL_CLASS = ["know", "ok", "hard"];
const KIND_CLASS = { learn: "k1", back: "k2", paper: "k3", last: "k4" };

export function PlannerDemo({ lang }: { lang: Lang }) {
  const t = textOf(lang);
  const p = t.planner;
  const [days, setDays] = useState(14);
  const [levels, setLevels] = useState<Level[]>([0, 1, 2, 2, 1]);
  const [moved, setMoved] = useState<number[]>([]);
  // The page is built ahead of time, so real dates come only once it's open.
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => setNow(new Date()), []);

  const date = (offset: number) =>
    now &&
    new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset).toLocaleDateString(lang === "fr" ? "fr-FR" : "en-GB", {
      weekday: "short",
      day: "numeric",
      month: "short",
    });
  const plan = samplePlan(days, levels)
    .map((s, id) => ({ ...s, id, day: s.day + (moved.includes(id) ? 1 : 0) }))
    .sort((a, b) => a.day - b.day);

  return (
    <div className="demo">
      <p style={{ fontWeight: 600 }} id="days-label">
        {p.daysLeft}
      </p>
      <div className="seg" role="group" aria-labelledby="days-label">
        {DAYS.map((n) => (
          <button
            key={n}
            type="button"
            aria-pressed={n === days}
            onClick={() => {
              setDays(n);
              setMoved([]);
            }}
          >
            {n}
          </button>
        ))}
      </div>
      <p style={{ fontWeight: 700, fontSize: 17 }}>{[p.exam, date(days), p.inDays(days)].filter(Boolean).join(" · ")}</p>
      <p style={{ fontSize: 13, color: "#5A5C78", marginTop: 6 }}>{p.hint}</p>
      <div className="topics">
        {t.topics.map((name, i) => (
          <button
            key={name}
            type="button"
            className={LEVEL_CLASS[levels[i]!]}
            onClick={() => {
              setLevels(levels.map((l, j) => (j === i ? (((l + 1) % 3) as Level) : l)));
              setMoved([]);
            }}
          >
            <b>{name}</b>
            {p.levels[levels[i]!]}
          </button>
        ))}
      </div>
      <div className="plan">
        {plan.slice(0, SHOWN).map((s) => (
          <div className={s.day === 0 ? "pr today" : "pr"} key={s.id}>
            <span className="d">{s.day === 0 ? <b>{t.today}</b> : (date(s.day) ?? p.inDays(s.day))}</span>
            <span>
              <span className={`k ${KIND_CLASS[s.kind]}`}>{t.kinds[s.kind]}</span>
              {s.topic !== null ? t.topics[s.topic] : s.kind === "paper" ? p.paper : p.formulas} <span style={{ whiteSpace: "nowrap" }}>· {s.minutes} min</span>
            </span>
            {s.kind !== "last" && (moved.includes(s.id) || s.day < days - 2) ? (
              <button className="mv" type="button" aria-pressed={moved.includes(s.id)} onClick={() => setMoved(moved.includes(s.id) ? moved.filter((m) => m !== s.id) : [...moved, s.id])}>
                {moved.includes(s.id) ? p.moved : p.missed}
              </button>
            ) : (
              <span />
            )}
          </div>
        ))}
        {plan.length > SHOWN && <p style={{ fontSize: 13, color: "#5A5C78", padding: "4px 2px" }}>{p.more(plan.length - SHOWN)}</p>}
      </div>
      <p style={{ fontSize: 12, color: "#5A5C78", marginTop: 10 }}>{p.sample}</p>
    </div>
  );
}

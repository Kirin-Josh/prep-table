"use client";
/** One question at a time: answer, see why, go on. Works offline: the quiz is on the device. */
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { db, type Quiz } from "@/lib/db/db";
import { IconCheck, IconX } from "./icons";
import { btn, cx, Note } from "./ui";

export const level = (score: number) => (score >= 80 ? "strong" : score >= 50 ? "ok" : "weak");

export function QuizPlay({ quiz, onClose }: { quiz: Quiz; onClose: () => void }) {
  const t = useTranslations("quiz");
  const [answers, setAnswers] = useState<number[]>([]);
  const [at, setAt] = useState(0);
  const [done, setDone] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);

  const total = quiz.questions.length;
  const right = quiz.questions.filter((x, i) => answers[i] === x.answer).length;
  // A new question starts at its top, also for screen readers and keyboards.
  useEffect(() => {
    title.current?.focus();
    scrollTo(0, 0);
  }, [at, done]);

  const next = async () => {
    if (at + 1 < total) return setAt(at + 1);
    await db.quizzes.update(quiz.id, { score: Math.round((right / total) * 100), takenAt: Date.now() });
    setDone(true);
  };
  const again = () => {
    setAnswers([]);
    setAt(0);
    setDone(false);
  };

  if (done) {
    const missed = quiz.questions.filter((x, i) => answers[i] !== x.answer);
    return (
      <>
        <section className="on-inverse flex flex-col gap-1.5 rounded-[20px] bg-inverse p-5 text-on-inverse">
          <p className="m-0 text-sm text-on-inverse-muted">{quiz.topic}</p>
          <h2 ref={title} tabIndex={-1} className="m-0 font-display text-[30px] font-bold outline-none">
            {t("score", { right, total })}
          </h2>
          <p className="m-0 text-sm leading-5">{t(`advice.${level((right / total) * 100)}`)}</p>
        </section>
        {missed.length > 0 && (
          <section className="flex flex-col gap-2.5">
            <h3 className="m-0 font-display text-lg font-bold">{t("review")}</h3>
            <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
              {missed.map((x) => (
                <li key={x.q} className="flex flex-col gap-1.5 rounded-2xl border border-line bg-surface p-4">
                  <p className="m-0 whitespace-pre-line text-[15px] font-semibold leading-[22px]">{x.q}</p>
                  <p className="m-0 text-sm leading-5">{t("rightIs", { answer: x.choices[x.answer]! })}</p>
                  <p className="m-0 text-sm leading-5 text-muted">{x.why}</p>
                </li>
              ))}
            </ul>
          </section>
        )}
        <button type="button" onClick={onClose} className={cx(btn.primary, "w-full")}>
          {t("finish")}
        </button>
        <button type="button" onClick={again} className={cx(btn.secondary, "w-full")}>
          {t("again")}
        </button>
      </>
    );
  }

  const x = quiz.questions[at]!;
  const given = answers[at];
  const answered = given !== undefined;
  return (
    <>
      <div className="flex flex-col gap-2">
        <p className="m-0 flex justify-between gap-2 text-[13px] text-muted">
          <span>{t("progress", { n: at + 1, total })}</span>
          <span>{t(`kind.${x.kind}`)}</span>
        </p>
        <span className="h-1.5 overflow-hidden rounded-full bg-surface-2" aria-hidden="true">
          <span className="block h-1.5 rounded-full bg-accent" style={{ width: `${((at + (answered ? 1 : 0)) / total) * 100}%` }} />
        </span>
      </div>
      {at === 0 && quiz.cut && <Note tone="info">{t("cut")}</Note>}
      <h2 ref={title} tabIndex={-1} id="quiz-question" className="m-0 whitespace-pre-line break-words font-display text-xl font-bold leading-7 outline-none">
        {x.q}
      </h2>
      <div role="group" aria-labelledby="quiz-question" className="flex flex-col gap-2.5">
        {x.choices.map((c, i) => {
          const good = answered && i === x.answer;
          const bad = answered && i === given && !good;
          return (
            <button
              key={i}
              type="button"
              aria-disabled={answered}
              onClick={() => !answered && setAnswers([...answers, i])}
              className={cx(
                "flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-left text-[15px] font-medium leading-[22px]",
                good ? "border-accent-soft-ink bg-accent-soft text-accent-soft-ink" : bad ? "border-warn-line bg-warn-bg text-warn-ink" : "border-line bg-surface text-ink",
                answered && !good && !bad && "text-muted",
              )}
            >
              <span className="min-w-0 break-words">{c}</span>
              {(good || bad) && (
                <span className="flex shrink-0 items-center gap-1 text-[13px] font-semibold">
                  {good ? <IconCheck size={16} /> : <IconX size={16} />}
                  {t(good ? "right" : "yours")}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div role="status">
        {answered && (
          <div className="flex flex-col gap-2 rounded-2xl border border-line bg-surface p-4">
            <p className="m-0 font-semibold">{t(given === x.answer ? "correct" : "notQuite")}</p>
            <p className="m-0 text-[15px] leading-[22px]">{x.why}</p>
            <p className="m-0 break-words text-[13px] leading-[18px] text-muted">{t("source", { quote: x.source })}</p>
          </div>
        )}
      </div>
      {answered && (
        <button type="button" onClick={next} className={cx(btn.primary, "w-full")}>
          {t(at + 1 < total ? "next" : "seeScore")}
        </button>
      )}
      <p className="m-0 text-center text-[13px] text-muted">{t("label")}</p>
    </>
  );
}

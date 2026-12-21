"use client";
/** A short tour on the first visit: lights up each button in turn and says what it does. Can be skipped at any point. */
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { usePlan } from "@/lib/plan";
import { btn, cx } from "./ui";

/** Each step points at the element with the same data-tour. Steps whose button isn't on this screen are left out. */
const STEPS = ["week", "add", "quickAdd", "plan", "notes", "deadlines", "profile", "settings"] as const;
type Step = (typeof STEPS)[number];

const target = (step: Step) => document.querySelector<HTMLElement>(`[data-tour="${step}"]`);
const GAP = 12;
const PAD = 4;

export function Intro({ onDone }: { onDone: () => void }) {
  const tier = usePlan();
  const t = useTranslations("intro");
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const [steps, setSteps] = useState<Step[]>([]);
  const [i, setI] = useState(0);
  const [box, setBox] = useState<DOMRect | null>(null);
  const step = steps[i];

  // Open once the screen has its content: the buttons come after the first read of the device's data.
  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.querySelector("main h1") || !target("week")) return;
      // Never on top of something the student has just opened.
      if (document.querySelector("dialog[open], [role=dialog]")) return;
      clearInterval(timer);
      setSteps(STEPS.filter((s) => target(s)));
      dialog.current?.showModal();
    }, 150);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!step) return;
    const place = () => setBox(target(step)?.getBoundingClientRect() ?? null);
    target(step)?.scrollIntoView({ block: "nearest" });
    place();
    title.current?.focus();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [step]);

  const last = i === steps.length - 1;
  const below = box !== null && box.top + box.height / 2 < window.innerHeight / 2;

  return (
    <dialog
      ref={dialog}
      aria-labelledby="intro-title"
      aria-describedby="intro-body"
      onCancel={(e) => {
        e.preventDefault();
        onDone();
      }}
      className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none overflow-hidden border-0 bg-transparent p-0 text-ink backdrop:bg-transparent"
    >
      {step && box && (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none fixed rounded-[18px] border-[3px] border-highlight shadow-[0_0_0_200vmax_rgb(16_17_37/0.72)] transition-all duration-200 motion-reduce:transition-none"
            style={{ left: box.left - PAD, top: box.top - PAD, width: box.width + PAD * 2, height: box.height + PAD * 2 }}
          />
          <div
            className="fixed inset-x-4 mx-auto flex max-w-[420px] flex-col gap-2 rounded-[20px] border border-line bg-surface p-5"
            style={below ? { top: box.bottom + PAD + GAP } : { bottom: window.innerHeight - box.top + PAD + GAP }}
          >
            <p className="m-0 text-[13px] font-semibold text-accent-soft-ink">{t("stepOf", { step: i + 1, total: steps.length })}</p>
            <h2 id="intro-title" ref={title} tabIndex={-1} className="m-0 font-display text-xl font-bold leading-7 outline-none">
              {t(`${step}.title`)}
            </h2>
            <p id="intro-body" className="m-0 text-[15px] leading-[22px] text-muted">
              {t(`${step}.body`)}
              {step === "plan" && tier === "plus" && ` ${t("plan.exam")}`}
            </p>
            <div className="mt-2 flex items-center justify-between gap-3">
              <button type="button" onClick={onDone} className={cx(btn.ghost, last && "invisible")}>
                {t("skip")}
              </button>
              <div className="flex gap-2">
                {i > 0 && (
                  <button type="button" onClick={() => setI(i - 1)} className={cx(btn.secondary, "h-11 px-4 text-[15px]")}>
                    {t("back")}
                  </button>
                )}
                <button type="button" onClick={() => (last ? onDone() : setI(i + 1))} className={cx(btn.primary, "h-11 px-5 text-[15px]")}>
                  {last ? t("finish") : t("next")}
                </button>
              </div>
            </div>
          </div>
        </>
      )}
    </dialog>
  );
}

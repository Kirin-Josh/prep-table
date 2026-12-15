"use client";
/** Why this plan? (F3, §11.2): the plan in plain words, plus one tip. */
import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { PlanFacts } from "@timetable/core";
import { AiError } from "@/lib/ai/gateway";
import { useAiAccess } from "@/lib/ai/useAiAccess";
import { askWhy, savedWhy, type Why } from "@/lib/ai/whyPlan";
import { SignIn } from "./AccountSection";
import { btn, cx, ErrorText, Note } from "./ui";
import { AgeCheck } from "./AgeCheck";

export function WhyPlan({ facts }: { facts: PlanFacts }) {
  const t = useTranslations("whyPlan");
  const locale = useLocale();
  const { blocked, userId } = useAiAccess("whyPlan");
  /** `undefined` while looking for a saved one. */
  const [why, setWhy] = useState<Why | null | undefined>(undefined);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  // The page hands over new but equal facts every minute; only a real change counts.
  const key = JSON.stringify(facts);
  useEffect(() => {
    let live = true;
    savedWhy(JSON.parse(key), locale).then(
      (w) => live && setWhy(w),
      () => live && setWhy(null),
    );
    return () => {
      live = false;
    };
  }, [key, locale]);

  const ask = async () => {
    setError(null);
    setAsking(true);
    abort.current = new AbortController();
    try {
      setWhy(await askWhy(facts, locale, abort.current.signal));
    } catch (x) {
      if (x instanceof DOMException && x.name === "AbortError") return;
      setError(t(`errors.${x instanceof AiError ? x.code : "failed"}`));
    } finally {
      setAsking(false);
    }
  };

  if (why === undefined) return <div className="h-56" aria-busy="true" />;

  if (why) {
    return (
      <div role="status" className="flex flex-col gap-3.5">
        <p className="m-0 text-[15px] leading-6">{why.explanation}</p>
        <div className="flex flex-col gap-1 rounded-2xl bg-accent-soft p-4 text-accent-soft-ink">
          <h3 className="m-0 text-[13px] font-semibold uppercase tracking-wide">{t("tip")}</h3>
          <p className="m-0 text-[15px] leading-6">{why.tip}</p>
        </div>
        <p className="m-0 text-[13px] leading-[18px] text-muted">{t("label")}</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="m-0 text-[15px] leading-6">{t("intro")}</p>
      {(blocked === "age" || blocked === "minor") && userId ? (
        <AgeCheck userId={userId} minor={blocked === "minor"} />
      ) : blocked === "offline" ? (
        <Note tone="info">{t("errors.offline")}</Note>
      ) : blocked === "signedOut" ? (
        <div className="flex flex-col gap-3 rounded-2xl border border-line p-4">
          <p className="m-0 text-sm leading-5">{t("needAccount")}</p>
          <SignIn />
        </div>
      ) : (
        <p className="m-0 text-[13px] leading-[18px] text-muted">{t("privacy")}</p>
      )}
      <ErrorText>{error}</ErrorText>
      <button type="button" onClick={ask} disabled={blocked !== null || asking} className={cx(btn.primary, "w-full")}>
        {asking ? t("asking") : error ? t("again") : t("ask")}
      </button>
    </div>
  );
}

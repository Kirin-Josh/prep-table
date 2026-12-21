"use client";
/** The topics of an exam from a syllabus (P1, §11.3): a photo, PDF or Word file, or text. Load with next/dynamic. */
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { askTopics, MAX_SYLLABUS, topicsIn, type FoundTopic } from "@/lib/ai/examTopics";
import { AiError } from "@/lib/ai/gateway";
import { useAiAccess } from "@/lib/ai/useAiAccess";
import { ACCEPT } from "@/lib/import/read";
import { SignIn } from "./AccountSection";
import { useToast } from "./Toaster";
import { btn, cx, ErrorText, Field, inputCls, Note } from "./ui";
import { AgeCheck } from "./AgeCheck";

/** Gemini's free tier may learn from inputs (§11.6.1). Set to "0" once the gateway runs on paid keys. */
const BETA_NOTICE = process.env.NEXT_PUBLIC_AI_BETA_NOTICE !== "0";

export function FindTopics({ subject, onTopics, onType }: { subject: string; onTopics: (t: FoundTopic[]) => void; onType: () => void }) {
  const t = useTranslations("exam");
  const toast = useToast();
  const { blocked, quota, setQuota, resets, userId } = useAiAccess("examTopics");
  const fileRef = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const find = async (source: File | string) => {
    setError(null);
    setBusy(true);
    const ctl = (abort.current = new AbortController());
    try {
      const r = await askTopics(source, subject, ctl.signal);
      if (r.quota) setQuota(r.quota);
      if (r.problem) return setError(t(`problem.${r.problem}`, { subject }));
      if (r.cut) toast(t("cut"));
      onTopics(r.topics);
    } catch (x) {
      if (ctl.signal.aborted) return;
      const err = x instanceof AiError ? x : new AiError("failed");
      if (err.quota) setQuota(err.quota);
      const some = topicsIn(err.partial);
      if (some.length) {
        toast(t("partial"));
        return onTopics(some);
      }
      // "limit" has its own note.
      if (err.code !== "limit") setError(t(`errors.${err.code}`));
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  if (busy) {
    return (
      <div role="status" aria-live="polite" className="flex flex-col items-center gap-3 px-4 py-12 text-center">
        <span className="h-8 w-8 animate-spin rounded-full border-[3px] border-line border-t-accent motion-reduce:animate-none" aria-hidden="true" />
        <p className="m-0 text-base font-semibold">{t("finding")}</p>
        <p className="m-0 text-[13px] text-muted">{t("findingHint")}</p>
        <button type="button" onClick={() => abort.current?.abort()} className={btn.ghost}>
          {t("cancel")}
        </button>
      </div>
    );
  }

  const off = blocked !== null;
  return (
    <form
      noValidate
      className="flex flex-col gap-3.5"
      onSubmit={(e) => {
        e.preventDefault();
        const list = text.trim();
        if (list.length > MAX_SYLLABUS) return setError(t("errors.tooLarge"));
        find(list);
      }}
    >
      <h2 className="m-0 font-display text-lg font-bold">{t("topicsTitle", { subject })}</h2>
      <p className="m-0 text-sm leading-5 text-muted">{t("topicsBody")}</p>
      {(blocked === "age" || blocked === "minor") && userId ? (
        <AgeCheck userId={userId} minor={blocked === "minor"} />
      ) : blocked === "offline" ? (
        <Note tone="info">{t("errors.offline")}</Note>
      ) : blocked === "noAccounts" ? (
        <Note tone="info">{t("noAccounts")}</Note>
      ) : blocked === "usedUp" ? (
        <Note tone="info">{t("errors.limit", { date: resets })}</Note>
      ) : blocked === "signedOut" ? (
        <div className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4">
          <p className="m-0 text-sm leading-5">{t("needAccount")}</p>
          <SignIn />
        </div>
      ) : null}
      <input
        ref={fileRef}
        type="file"
        accept={ACCEPT}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) find(file);
        }}
      />
      <button type="button" disabled={off} onClick={() => fileRef.current?.click()} className={cx(btn.primary, "w-full")}>
        {t("choose")}
      </button>
      <Field label={t("orPaste")} htmlFor="exam-text">
        <textarea
          id="exam-text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={4}
          placeholder={t("pastePlaceholder")}
          className={cx(inputCls, "h-auto resize-none py-3 leading-6")}
        />
      </Field>
      <ErrorText>{error}</ErrorText>
      <button type="submit" disabled={off || !text.trim()} className={cx(btn.secondary, "w-full")}>
        {t("fromText")}
      </button>
      <button type="button" onClick={onType} className="h-11 text-sm font-semibold text-accent-soft-ink">
        {t("typeThem")}
      </button>
      <p className="m-0 text-[13px] leading-[18px] text-muted">
        {t("privacy")}
        {BETA_NOTICE && ` ${t("betaNotice")}`}
        {quota && !off && ` ${t("quota", { left: quota.remaining, limit: quota.limit, date: resets })}`}
      </p>
    </form>
  );
}

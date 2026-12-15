"use client";
/** Notes → quiz (F5, §11.2): a photo, PDF or Word file, or typed text. Load with next/dynamic. */
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { AiError } from "@/lib/ai/gateway";
import { askQuiz, MAX_NOTES, MIN_NOTES, prepareNotes } from "@/lib/ai/quiz";
import { useAiAccess } from "@/lib/ai/useAiAccess";
import { ACCEPT } from "@/lib/import/read";
import { SignIn } from "./AccountSection";
import { btn, cx, ErrorText, Field, inputCls, Note } from "./ui";
import { AgeCheck } from "./AgeCheck";

/** Gemini's free tier may learn from inputs (§11.6.1). Set to "0" once the gateway runs on paid keys. */
const BETA_NOTICE = process.env.NEXT_PUBLIC_AI_BETA_NOTICE !== "0";

export function NewQuiz({ subjects, onMade }: { subjects: string[]; onMade: (id: string) => void }) {
  const t = useTranslations("quiz");
  const { blocked, quota, setQuota, resets, userId } = useAiAccess("quiz");
  const fileRef = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  const [subject, setSubject] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const make = async (notes: () => Promise<{ input: object; cut: boolean }>) => {
    setError(null);
    setBusy(true);
    const ctl = (abort.current = new AbortController());
    try {
      const r = await askQuiz(await notes(), subject, ctl.signal);
      if (r.quota) setQuota(r.quota);
      if (r.problem) return setError(t(`problem.${r.problem}`));
      onMade(r.quiz.id);
    } catch (x) {
      if (ctl.signal.aborted) return;
      const err = x instanceof AiError ? x : new AiError("failed");
      if (err.quota) setQuota(err.quota);
      // "limit" has its own note.
      if (err.code !== "limit") setError(t(`errors.${err.code}`));
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const fromText = (e: React.FormEvent) => {
    e.preventDefault();
    const notes = text.trim();
    if (notes.length < MIN_NOTES) return setError(t("tooShort"));
    if (notes.length > MAX_NOTES) return setError(t("errors.tooLarge"));
    make(async () => ({ input: { text: notes }, cut: false }));
  };

  if (busy) {
    return (
      <div role="status" aria-live="polite" className="flex flex-col items-center gap-3 px-4 py-8 text-center">
        <span className="h-8 w-8 animate-spin rounded-full border-[3px] border-line border-t-accent motion-reduce:animate-none" aria-hidden="true" />
        <p className="m-0 text-base font-semibold">{t("making")}</p>
        <p className="m-0 text-[13px] text-muted">{t("makingHint")}</p>
        <button type="button" onClick={() => abort.current?.abort()} className={btn.ghost}>
          {t("cancel")}
        </button>
      </div>
    );
  }

  const off = blocked !== null;
  return (
    <form onSubmit={fromText} noValidate className="flex flex-col gap-3.5">
      <p className="m-0 text-sm leading-5 text-muted">{t("newBody")}</p>
      {(blocked === "age" || blocked === "minor") && userId ? (
        <AgeCheck userId={userId} minor={blocked === "minor"} />
      ) : blocked === "offline" ? (
        <Note tone="info">{t("errors.offline")}</Note>
      ) : blocked === "usedUp" ? (
        <Note tone="info">{t("errors.limit", { date: resets })}</Note>
      ) : blocked === "signedOut" ? (
        <div className="flex flex-col gap-3 rounded-2xl border border-line p-4">
          <p className="m-0 text-sm leading-5">{t("needAccount")}</p>
          <SignIn />
        </div>
      ) : null}

      {subjects.length > 0 && (
        <Field label={t("subject")} optional={t("optional")} htmlFor="quiz-subject">
          <select id="quiz-subject" value={subject} onChange={(e) => setSubject(e.target.value)} className={inputCls}>
            <option value="">{t("anySubject")}</option>
            {subjects.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </Field>
      )}

      <input
        ref={fileRef}
        type="file"
        accept={ACCEPT}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) make(() => prepareNotes(file));
        }}
      />
      <button type="button" disabled={off} onClick={() => fileRef.current?.click()} className={cx(btn.primary, "w-full")}>
        {t("choose")}
      </button>

      <Field label={t("orType")} htmlFor="quiz-text">
        <textarea
          id="quiz-text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={4}
          placeholder={t("placeholder")}
          className={cx(inputCls, "h-auto resize-none bg-bg py-3 leading-6")}
        />
      </Field>
      <ErrorText>{error}</ErrorText>
      <button type="submit" disabled={off || !text.trim()} className={cx(btn.secondary, "w-full")}>
        {t("fromText")}
      </button>
      <p className="m-0 text-[13px] leading-[18px] text-muted">
        {t("privacy")}
        {BETA_NOTICE && ` ${t("betaNotice")}`}
        {quota && !off && ` ${t("quota", { left: quota.remaining, limit: quota.limit, date: resets })}`}
      </p>
    </form>
  );
}

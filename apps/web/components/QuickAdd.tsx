"use client";
/** Quick add in plain words (F2, §11.2): type or paste → check what was understood → save. */
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { isLesson, localNow } from "@timetable/core";
import { AiError, type AiErrorCode } from "@/lib/ai/gateway";
import { askQuickAdd, emptyDeadline, invalidDeadlines, MAX_TEXT, saveProposal, toProposal, type DeadlineRow, type Proposal } from "@/lib/ai/quickAdd";
import { useAiAccess } from "@/lib/ai/useAiAccess";
import { useClasses, useProfile } from "@/lib/db/hooks";
import { emptyRow, invalidRows, rowOverlaps, type Row } from "@/lib/import/save";
import { cap, addDays, dayNames } from "@/lib/time";
import { useClassName } from "@/lib/useClassName";
import { SignIn } from "./AccountSection";
import { CheckThis, RemoveButton, SlotRow } from "./SlotRow";
import { useToast } from "./Toaster";
import { btn, cx, ErrorText, inputCls, Note, Segmented } from "./ui";
import { AgeCheck } from "./AgeCheck";

/** The AI couldn't help, but the student can carry on by hand (§11.6). */
const BY_HAND: AiErrorCode[] = ["unreadable", "busy", "paused", "timeout", "failed"];

export function QuickAdd({ onDone }: { onDone: () => void }) {
  const t = useTranslations("quickAdd");
  const ti = useTranslations("import");
  const locale = useLocale();
  const className = useClassName();
  const toast = useToast();
  const classes = useClasses();
  const profile = useProfile();
  const { blocked, quota, setQuota, resets, userId } = useAiAccess("quickAdd");
  const names = useMemo(() => dayNames(locale, "long").map(cap), [locale]);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  const [text, setText] = useState("");
  const [asking, setAsking] = useState(false);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  if (!classes || !profile) return <div className="h-56" aria-busy="true" />;
  const { timeZone } = profile;

  const ask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return setError(t("empty"));
    setError(null);
    setNotice(null);
    setAsking(true);
    abort.current = new AbortController();
    try {
      const subjects = [...new Set(classes.filter(isLesson).map((c) => c.name))];
      const r = await askQuickAdd({ text: text.trim(), timeZone, subjects }, abort.current.signal);
      if (r.quota) setQuota(r.quota);
      if (r.proposal.classes.length + r.proposal.deadlines.length === 0) setNotice(t("nothing"));
      setProposal(r.proposal);
    } catch (x) {
      if (x instanceof DOMException && x.name === "AbortError") return;
      const err = x instanceof AiError ? x : new AiError("failed");
      if (err.quota) setQuota(err.quota);
      if (BY_HAND.includes(err.code)) {
        const saved = toProposal(err.partial);
        setNotice(t(saved.classes.length + saved.deadlines.length ? "errors.partial" : `errors.${err.code}`));
        setProposal(saved);
      } else if (err.code !== "limit") {
        // "limit" has its own note.
        setError(t(`errors.${err.code}`));
      }
    } finally {
      setAsking(false);
    }
  };

  // ---------- type or paste ----------

  if (!proposal) {
    return (
      <form onSubmit={ask} noValidate className="flex flex-col gap-3">
        <label htmlFor="quick-text" className="text-sm leading-5 text-muted">
          {t("hint")}
        </label>
        <textarea
          id="quick-text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={MAX_TEXT}
          rows={4}
          readOnly={asking}
          placeholder={t("placeholder")}
          className={cx(inputCls, "h-auto resize-none bg-bg py-3 leading-6")}
        />
        {(blocked === "age" || blocked === "minor") && userId ? (
          <AgeCheck userId={userId} minor={blocked === "minor"} />
        ) : blocked === "offline" ? (
          <Note tone="info">{t("offline")}</Note>
        ) : blocked === "usedUp" ? (
          <Note tone="info">{t("errors.limit", { date: resets })}</Note>
        ) : blocked === "signedOut" ? (
          <div className="flex flex-col gap-3 rounded-2xl border border-line p-4">
            <p className="m-0 text-sm leading-5">{t("needAccount")}</p>
            <SignIn />
          </div>
        ) : (
          <p className="m-0 text-[13px] leading-[18px] text-muted">
            {t("privacy")}
            {quota && ` ${t("quota", { left: quota.remaining, limit: quota.limit, date: resets })}`}
          </p>
        )}
        <ErrorText>{error}</ErrorText>
        <button type="submit" disabled={blocked !== null || asking} className={cx(btn.primary, "w-full")}>
          {asking ? t("asking") : t("ask")}
        </button>
        <p role="status" className="sr-only">
          {asking ? t("asking") : ""}
        </p>
      </form>
    );
  }

  // ---------- check and save ----------

  const { classes: slots, deadlines } = proposal;
  const badSlots = invalidRows(slots);
  const badDeadlines = invalidDeadlines(deadlines);
  const count = slots.length + deadlines.length;
  const setSlots = (next: Row[]) => setProposal({ classes: next, deadlines });
  const setDeadlines = (next: DeadlineRow[]) => setProposal({ classes: slots, deadlines: next });

  const addDeadline = () => {
    const tomorrow = addDays(localNow(Date.now(), timeZone).date, 1);
    // Nothing was understood: start from what the student wrote.
    const title = count === 0 ? text.trim().replace(/\s+/g, " ").slice(0, 120) : "";
    setDeadlines([...deadlines, emptyDeadline(tomorrow, title)]);
  };

  const save = async () => {
    if (badSlots.size || badDeadlines.size) return setError(t("errorsInRows"));
    setSaving(true);
    try {
      const n = await saveProposal(proposal, timeZone);
      toast(t("saved", { count: n }));
      onDone();
    } catch {
      setSaving(false);
      setError(ti("errors.save"));
    }
  };

  return (
    <div className="flex flex-col gap-3">
      {notice ? (
        <div role="status">
          <Note>{notice}</Note>
        </div>
      ) : (
        <p role="status" className="m-0 text-sm leading-5 text-muted">
          {t("check")}
        </p>
      )}

      {slots.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="m-0 text-[13px] font-semibold uppercase tracking-wide text-muted">{t("classes")}</h3>
          <ol className="m-0 flex list-none flex-col gap-2.5 p-0">
            {slots.map((r, i) => (
              <SlotRow
                key={r.key}
                row={r}
                n={i + 1}
                dayNames={names}
                invalid={badSlots.has(r.key)}
                overlaps={rowOverlaps(r, slots, classes, className)}
                onChange={(patch) => setSlots(slots.map((x) => (x.key === r.key ? { ...x, ...patch, low: false } : x)))}
                onRemove={() => setSlots(slots.filter((x) => x.key !== r.key))}
              />
            ))}
          </ol>
        </section>
      )}

      {deadlines.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="m-0 text-[13px] font-semibold uppercase tracking-wide text-muted">{t("deadlines")}</h3>
          <ol className="m-0 flex list-none flex-col gap-2.5 p-0">
            {deadlines.map((r, i) => (
              <DeadlineFields
                key={r.key}
                row={r}
                n={i + 1}
                invalid={badDeadlines.has(r.key)}
                onChange={(patch) => setDeadlines(deadlines.map((x) => (x.key === r.key ? { ...x, ...patch, low: false } : x)))}
                onRemove={() => setDeadlines(deadlines.filter((x) => x.key !== r.key))}
              />
            ))}
          </ol>
        </section>
      )}

      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={() => setSlots([...slots, emptyRow(localNow(Date.now(), timeZone).day)])} className={cx(btn.secondary, "h-11 border-dashed px-2 text-sm")}>
          {t("addClass")}
        </button>
        <button type="button" onClick={addDeadline} className={cx(btn.secondary, "h-11 border-dashed px-2 text-sm")}>
          {t("addDeadline")}
        </button>
      </div>

      <ErrorText>{error}</ErrorText>
      <button type="button" disabled={saving || count === 0} onClick={save} className={cx(btn.primary, "w-full")}>
        {t("save", { count })}
      </button>
      <button
        type="button"
        onClick={() => {
          setProposal(null);
          setNotice(null);
          setError(null);
        }}
        className={btn.ghost}
      >
        {t("back")}
      </button>
    </div>
  );
}

function DeadlineFields({
  row: r,
  n,
  invalid,
  onChange,
  onRemove,
}: {
  row: DeadlineRow;
  n: number;
  invalid: boolean;
  onChange: (patch: Partial<DeadlineRow>) => void;
  onRemove: () => void;
}) {
  const t = useTranslations("deadlines");
  const ti = useTranslations("import");
  const label = r.title.trim() || ti("rowN", { n });
  return (
    <li className={cx("flex flex-col gap-2 rounded-2xl border bg-surface p-3", r.low ? "border-warn-line" : "border-line")}>
      <div className="flex items-center gap-2">
        <input
          aria-label={`${t("what")} (${ti("rowN", { n })})`}
          aria-invalid={invalid && !r.title.trim()}
          value={r.title}
          maxLength={120}
          placeholder={t("whatPlaceholder")}
          onChange={(e) => onChange({ title: e.target.value })}
          className={cx(inputCls, "h-11 flex-1")}
        />
        {r.low && <CheckThis />}
        <RemoveButton label={ti("removeRow", { name: label })} onClick={onRemove} />
      </div>
      <Segmented
        label={`${label}: ${t("kind")}`}
        value={r.kind}
        onChange={(kind) => onChange({ kind })}
        options={[
          { value: "homework", label: t("homework") },
          { value: "exam", label: t("exam") },
        ]}
      />
      <div className="grid grid-cols-2 gap-2">
        <input
          type="date"
          aria-label={`${label}: ${t("date")}`}
          aria-invalid={invalid && !r.date}
          value={r.date}
          onChange={(e) => onChange({ date: e.target.value })}
          className={cx(inputCls, "h-11 px-2 text-[15px]")}
        />
        <input
          type="time"
          aria-label={`${label}: ${t("time")}`}
          aria-invalid={invalid && !r.time}
          value={r.time}
          onChange={(e) => onChange({ time: e.target.value })}
          className={cx(inputCls, "h-11 px-2 text-[15px]")}
        />
      </div>
      <input
        aria-label={`${label}: ${t("subject")}`}
        value={r.subject}
        maxLength={60}
        placeholder={t("subject")}
        onChange={(e) => onChange({ subject: e.target.value })}
        className={cx(inputCls, "h-11 text-[15px]")}
      />
    </li>
  );
}

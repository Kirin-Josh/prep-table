"use client";
/**
 * Snap your timetable (F1, §11.2): upload → read → check → save. Used by setup, Add and Settings.
 * Load it with next/dynamic: it pulls in the Appwrite SDK only when a file is sent.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { isLesson } from "@timetable/core";
import { AiError, type AiErrorCode } from "@/lib/ai/gateway";
import { useAiAccess } from "@/lib/ai/useAiAccess";
import { useClasses } from "@/lib/db/hooks";
import { ACCEPT, forGroup, groupsIn, parseResult, prepareFile, readUpload, type ImportEntry, type Target } from "@/lib/import/read";
import { emptyRow, invalidRows, rowOverlaps, saveRows, toRows, type Row } from "@/lib/import/save";
import { useFileDrop } from "@/lib/import/useFileDrop";
import { cap, dayNames } from "@/lib/time";
import { SignIn } from "./AccountSection";
import { SlotRow } from "./SlotRow";
import { btn, cx, ErrorText, Note, TwoTapButton } from "./ui";
import { AgeCheck } from "./AgeCheck";

/** Nothing was read, but the student can carry on by hand: open the form instead of sending them back (§11.6). */
const TYPE_INSTEAD: AiErrorCode[] = ["unreadable", "busy", "paused", "timeout", "failed"];
/** Gemini's free tier may learn from inputs (§11.6.1). Set to "0" once the gateway runs on paid keys. */
const BETA_NOTICE = process.env.NEXT_PUBLIC_AI_BETA_NOTICE !== "0";

type Phase = { kind: "choose" } | { kind: "reading" } | { kind: "pick" } | { kind: "review"; typed: boolean };

export function ImportFlow({
  target,
  onSaved,
  onBeforeSignIn,
}: {
  target: Target;
  onSaved: (count: number) => void;
  /** Runs before sign-in leaves the page (setup saves its progress here). */
  onBeforeSignIn?: () => Promise<void>;
}) {
  const t = useTranslations("import");
  const locale = useLocale();
  const { blocked, quota, setQuota, resets, userId } = useAiAccess("snap");
  const classes = useClasses();
  const names = useMemo(() => dayNames(locale, "long").map(cap), [locale]);
  const fileRef = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);

  const [phase, setPhase] = useState<Phase>({ kind: "choose" });
  const [rows, setRows] = useState<Row[]>([]);
  /** Everything read, kept so a student who picked the wrong class can pick again without another upload. */
  const [entries, setEntries] = useState<ImportEntry[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => () => abort.current?.abort(), []);

  const commitments = target === "commitments";
  const lessons = (classes ?? []).filter(isLesson);
  const groups = groupsIn(entries);

  /** Straight to the check screen, or first "Which class are you in?" when the file covers several. */
  const show = (read: ImportEntry[]) => {
    setEntries(read);
    if (groupsIn(read).length > 1) return setPhase({ kind: "pick" });
    setRows(read.length ? toRows(read) : [emptyRow()]);
    setPhase({ kind: "review", typed: false });
  };
  const pick = (group: string) => {
    setRows(toRows(forGroup(entries, group)));
    setPhase({ kind: "review", typed: false });
  };

  const fail = (e: unknown) => {
    const err = e instanceof AiError ? e : new AiError("failed");
    if (err.quota) setQuota(err.quota);
    if (TYPE_INSTEAD.includes(err.code)) {
      const saved = parseResult(err.partial).entries;
      setWarnings([]);
      setNotice(t(saved.length ? "errors.partial" : `errors.${err.code}`));
      if (saved.length) return show(saved);
      setEntries([]);
      setRows([emptyRow()]);
      return setPhase({ kind: "review", typed: true });
    }
    // "limit" has its own note under the button.
    if (err.code !== "limit") setError(t(`errors.${err.code}`));
    setPhase({ kind: "choose" });
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setNotice(null);
    setPhase({ kind: "reading" });
    abort.current = new AbortController();
    try {
      const prepared = await prepareFile(file);
      const r = await readUpload(target, prepared, locale, abort.current.signal);
      setWarnings(r.warnings);
      if (r.quota) setQuota(r.quota);
      show(r.entries);
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return setPhase({ kind: "choose" });
      fail(e);
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const dropping = useFileDrop(
    phase.kind === "choose" && blocked === null ? (files) => (files.length > 1 ? setError(t("oneFile")) : onFile(files[0])) : null,
  );

  const typeIt = () => {
    setError(null);
    setEntries([]);
    setRows([emptyRow()]);
    setWarnings([]);
    setNotice(null);
    setPhase({ kind: "review", typed: true });
  };

  // ---------- which class ----------

  if (phase.kind === "pick") {
    return (
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <h2 className="m-0 font-display text-xl font-bold">{t("groupTitle")}</h2>
          <p className="m-0 text-sm leading-5 text-muted">{t("groupBody", { count: groups.length })}</p>
        </div>
        {groups.map((g) => (
          <button key={g} type="button" onClick={() => pick(g)} className="flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl border border-line bg-surface px-5 py-2.5 text-left text-base font-semibold text-ink">
            <span className="min-w-0 break-words">{g}</span>
            <span className="shrink-0 text-[13px] font-medium text-muted">{t("groupCount", { count: forGroup(entries, g).length })}</span>
          </button>
        ))}
        <button type="button" onClick={() => setPhase({ kind: "choose" })} className={btn.ghost}>
          {t("startOver")}
        </button>
      </div>
    );
  }

  // ---------- choose / reading ----------

  if (phase.kind !== "review") {
    const reading = phase.kind === "reading";
    return (
      <div className="flex flex-col gap-3">
        {reading ? (
          <div role="status" aria-live="polite" className="flex flex-col items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-8 text-center">
            <span className="h-8 w-8 animate-spin rounded-full border-[3px] border-line border-t-accent motion-reduce:animate-none" aria-hidden="true" />
            <p className="m-0 text-base font-semibold">{t("reading")}</p>
            <p className="m-0 text-[13px] text-muted">{t("readingHint")}</p>
            <button type="button" onClick={() => abort.current?.abort()} className={btn.ghost}>
              {t("cancel")}
            </button>
          </div>
        ) : (
          <>
            <p className="m-0 text-[15px] leading-[22px] text-muted">{t("pickBody")}</p>
            {(blocked === "age" || blocked === "minor") && userId ? (
              <AgeCheck userId={userId} minor={blocked === "minor"} />
            ) : blocked === "noAccounts" ? (
              <Note tone="info">{t("noAccounts")}</Note>
            ) : blocked === "offline" ? (
              <Note tone="info">{t("offline")}</Note>
            ) : blocked === "signedOut" ? (
              <div className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4">
                <p className="m-0 text-sm leading-5">{t("needAccount")}</p>
                <SignIn onBeforeSignIn={onBeforeSignIn} />
              </div>
            ) : null}
            <input
              ref={fileRef}
              type="file"
              accept={ACCEPT}
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              onChange={(e) => onFile(e.target.files?.[0])}
            />
            <div
              className={cx(
                "flex flex-col gap-3 rounded-2xl border-2 border-dashed p-4 transition-colors motion-reduce:transition-none",
                dropping ? "border-accent-soft-ink bg-accent/10" : "border-line-strong",
              )}
            >
              <button type="button" disabled={blocked !== null} onClick={() => fileRef.current?.click()} className={cx(btn.primary, "w-full")}>
                {t("choose")}
              </button>
              {/* Only where there is a mouse: phones can't drag files in. */}
              {blocked === null && (
                <p className="m-0 hidden text-center text-sm [@media(pointer:fine)]:block">{t(dropping ? "dropNow" : "dropHint")}</p>
              )}
              <p className="m-0 text-center text-[13px] text-muted">{t("formats")}</p>
            </div>
            {blocked === null && quota && (
              <p className="m-0 text-center text-[13px] text-muted">{t("quota", { left: quota.remaining, limit: quota.limit, date: resets })}</p>
            )}
            {blocked === "usedUp" && <Note tone="info">{t("errors.limit", { date: resets })}</Note>}
            {blocked === null && BETA_NOTICE && <p className="m-0 text-[13px] leading-[18px] text-muted">{t("betaNotice")}</p>}
            <button type="button" onClick={typeIt} className={cx(btn.secondary, "w-full")}>
              {t("typeIt")}
            </button>
            <ErrorText>{error}</ErrorText>
          </>
        )}
      </div>
    );
  }

  // ---------- review ----------

  const bad = invalidRows(rows);
  const dropped = warnings.map((w) => /^#dropped:(\d+)$/.exec(w)).find(Boolean);
  const notes = warnings.filter((w) => !w.startsWith("#"));
  const replacing = !commitments && lessons.length > 0;

  const update = (key: string, patch: Partial<Row>) => setRows(rows.map((r) => (r.key === key ? { ...r, ...patch, low: false } : r)));

  const save = async () => {
    setError(null);
    if (rows.length === 0) return setError(t("empty"));
    if (bad.size) return setError(t("errorsInRows"));
    setBusy(true);
    try {
      onSaved(await saveRows(target, rows));
    } catch {
      setBusy(false);
      setError(t("errors.save"));
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h2 className="m-0 font-display text-xl font-bold">
          {phase.typed ? t(commitments ? "typeTitleCommitments" : "typeTitleClasses") : t("reviewTitle")}
        </h2>
        <p className="m-0 text-sm leading-5 text-muted">
          {phase.typed ? t("typeBody") : t(commitments ? "reviewBodyCommitments" : "reviewBodyClasses")}
        </p>
      </div>

      {notice && (
        <div role="status">
          <Note>{notice}</Note>
        </div>
      )}
      {!phase.typed && (
        <p role="status" className="m-0 text-sm font-semibold">
          {t("found", { count: rows.filter((r) => r.name).length })}
          {quota && <span className="font-normal text-muted"> {t("remaining", { left: quota.remaining, date: resets })}</span>}
        </p>
      )}
      {notes.map((w, i) => (
        <Note key={i}>{w}</Note>
      ))}
      {dropped && <Note>{t("dropped", { count: Number(dropped[1]) })}</Note>}

      <ol className="m-0 flex list-none flex-col gap-2.5 p-0">
        {rows.map((r, i) => {
          return (
            <SlotRow
              key={r.key}
              row={r}
              n={i + 1}
              dayNames={names}
              commitment={commitments}
              invalid={bad.has(r.key)}
              overlaps={rowOverlaps(r, rows, commitments ? lessons : [])}
              onChange={(patch) => update(r.key, patch)}
              onRemove={() => setRows(rows.filter((x) => x.key !== r.key))}
            />
          );
        })}
      </ol>

      <button type="button" onClick={() => setRows([...rows, emptyRow(rows.at(-1)?.day ?? 0)])} className={cx(btn.secondary, "h-12 border-dashed")}>
        {t("addRow")}
      </button>

      {replacing && <Note>{t("replaceNote")}</Note>}
      <ErrorText>{error}</ErrorText>

      {replacing ? (
        <TwoTapButton onConfirm={save} confirmLabel={t("replaceConfirm")} className={cx(btn.primary, "w-full")} armedClassName="bg-warn-ink">
          {t("save", { count: rows.length })}
        </TwoTapButton>
      ) : (
        <button type="button" disabled={busy} onClick={save} className={cx(btn.primary, "w-full")}>
          {t("save", { count: rows.length })}
        </button>
      )}
      {groups.length > 1 && (
        <button type="button" onClick={() => setPhase({ kind: "pick" })} className={btn.ghost}>
          {t("groupChange")}
        </button>
      )}
      <button type="button" onClick={() => setPhase({ kind: "choose" })} className={btn.ghost}>
        {t("startOver")}
      </button>
    </div>
  );
}

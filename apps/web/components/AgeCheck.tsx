"use client";
/** The AI features' age question (lib/age.ts), or the note for students under 18. */
import { useState } from "react";
import { useTranslations } from "next-intl";
import { setAdult, useAdult } from "@/lib/age";
import { btn, cx, ErrorText, Note, Switch } from "./ui";

export function AgeCheck({ userId, minor }: { userId: string; minor: boolean }) {
  const t = useTranslations("age");
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  if (minor) return <Note tone="info">{t("minor")}</Note>;

  const answer = async (adult: boolean) => {
    setSaving(true);
    setFailed(false);
    try {
      await setAdult(userId, adult);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="flex flex-col gap-2.5 rounded-2xl border border-line bg-surface p-3.5">
      <p className="m-0 text-[15px] leading-[21px]">{t("question")}</p>
      <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-2">
        <button type="button" disabled={saving} onClick={() => answer(true)} className={cx(btn.primary, "w-full")}>
          {t("yes")}
        </button>
        <button type="button" disabled={saving} onClick={() => answer(false)} className={cx(btn.secondary, "w-full")}>
          {t("no")}
        </button>
      </div>
      {failed && <ErrorText>{t("failed")}</ErrorText>}
    </div>
  );
}

/** Profile: the same answer, to change it. */
export function AgeSwitch({ userId }: { userId: string }) {
  const t = useTranslations("age");
  const adult = useAdult(userId);
  const [failed, setFailed] = useState(false);
  if (adult === undefined) return null;
  return (
    <>
      <Switch
        checked={adult === true}
        onChange={(v) => {
          setFailed(false);
          setAdult(userId, v).catch(() => setFailed(true));
        }}
      >
        {t("switch")}
      </Switch>
      {failed && <ErrorText>{t("failed")}</ErrorText>}
    </>
  );
}

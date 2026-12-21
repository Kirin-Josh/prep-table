"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import type { Profile } from "@timetable/core";
import { useProfile, useSyncStatus } from "@/lib/db/hooks";
import { disablePush, enablePush, pushSupported, usePushOn, type PushProblem } from "@/lib/reminders/push";
import { clearAll, updateProfile } from "@/lib/db/repo";
import { setIntroSeen } from "@/lib/intro";
import { beep, notificationState, requestNotifications, showSystemNotification, type NotifyState } from "@/lib/reminders/inPage";
import { resolveTheme } from "@/lib/theme";
import { useToast } from "@/components/Toaster";
import { LanguageSwitch } from "@/components/LanguageSwitch";
import { btn, cx, ErrorText, Section, Segmented, Switch, TopBar, TwoTapButton } from "@/components/ui";

const LEADS = [0, 5, 10, 15, 30] as const;
const THEMES = ["light", "dark"] as const;

export default function SettingsPage() {
  const profile = useProfile();
  if (!profile) return <div className="min-h-dvh" aria-busy="true" />;
  return <Settings profile={profile} />;
}

function Settings({ profile }: { profile: Profile }) {
  const t = useTranslations("settings");
  const tn = useTranslations("nav");
  const tl = useTranslations("lead");
  const router = useRouter();
  const toast = useToast();
  const [notify, setNotify] = useState<NotifyState>("default");
  const [ios, setIos] = useState(false);
  const [canPush, setCanPush] = useState(false);
  const userId = useSyncStatus()?.account?.userId;
  const pushOn = usePushOn(userId);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushProblem, setPushProblem] = useState<PushProblem | null>(null);

  useEffect(() => {
    setNotify(notificationState());
    setCanPush(pushSupported());
    setIos(/iPad|iPhone|iPod/.test(navigator.userAgent) && !(navigator as { standalone?: boolean }).standalone);
  }, []);

  const save = async (patch: Partial<Profile>) => {
    await updateProfile(patch);
  };

  const setPush = async (on: boolean) => {
    if (!userId) return;
    setPushBusy(true);
    setPushProblem(null);
    try {
      if (on) setPushProblem(await enablePush(userId));
      else await disablePush();
    } finally {
      setPushBusy(false);
      setNotify(notificationState());
    }
  };

  const testReminder = async () => {
    beep();
    toast(t("testBody"), { title: t("testTitle"), kind: "reminder", duration: 6000 });
    await showSystemNotification(t("testTitle"), t("testBody"), "test");
  };

  return (
    <main className="pt-[calc(env(safe-area-inset-top)+16px)] mx-auto flex min-h-dvh w-full max-w-[720px] flex-col gap-6 px-5 pb-40">
      <TopBar title={t("title")} back="/week" backLabel={tn("back")} />

      <Link href="/profile" className={cx(btn.secondary, "h-12 w-full text-[15px] no-underline")}>
        {t("profileLink")}
      </Link>

      <Section title={t("reminders")}>
        <div className="flex flex-col gap-2">
          <p className="m-0 text-sm font-semibold">{t("lead")}</p>
          <Segmented label={t("lead")} value={profile.leadMinutes} onChange={(v) => save({ leadMinutes: v })} options={LEADS.map((v) => ({ value: v, label: tl(String(v)) }))} />
        </div>
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="m-0 text-sm font-semibold">{t("notifications")}</p>
            <p className="m-0 text-[13px] text-muted">{t(`notifyStatus.${notify}`)}</p>
          </div>
          {notify === "default" && (
            <button type="button" onClick={async () => setNotify(await requestNotifications())} className={cx(btn.secondary, "h-11 px-4 text-sm")}>
              {t("notifyOn")}
            </button>
          )}
        </div>
        {canPush &&
          (userId ? (
            <div className="flex flex-col gap-1.5">
              <Switch checked={pushOn} onChange={(v) => !pushBusy && setPush(v)}>
                {t("push")}
              </Switch>
              {pushProblem && <ErrorText>{t(`pushProblem.${pushProblem}`)}</ErrorText>}
            </div>
          ) : (
            <p className="m-0 text-[13px] leading-[18px] text-muted">
              {t("pushSignIn")}{" "}
              <Link href="/profile" className="font-semibold text-accent-soft-ink">
                {t("pushSignInLink")}
              </Link>
            </p>
          ))}
        <button type="button" onClick={testReminder} className={cx(btn.secondary, "h-12 w-full text-[15px]")}>
          {t("test")}
        </button>
        <p className="m-0 text-[13px] leading-[18px] text-muted">{t("inPageNote")}</p>
        {ios && <p className="m-0 rounded-xl bg-warn-bg px-3 py-2.5 text-[13px] leading-[18px] text-warn-ink">{t("iosNote")}</p>}
      </Section>

      <Section title={t("appearance")}>
        <div className="flex flex-col gap-2">
          <p className="m-0 text-sm font-semibold">{t("theme.label")}</p>
          <Segmented label={t("theme.label")} value={resolveTheme(profile.theme)} onChange={(v) => save({ theme: v })} options={THEMES.map((v) => ({ value: v, label: t(`theme.${v}`) }))} />
        </div>
        <div className="flex flex-col gap-2">
          <p className="m-0 text-sm font-semibold">{t("language")}</p>
          <LanguageSwitch value={profile.locale} />
        </div>
      </Section>

      <Section title={t("data")}>
        <Link href="/add?tab=import&target=classes" className={cx(btn.secondary, "h-12 w-full text-[15px] no-underline")}>
          {t("importClasses")}
        </Link>
        <Link href="/add?tab=import&target=commitments" className={cx(btn.secondary, "h-12 w-full text-[15px] no-underline")}>
          {t("importCommitments")}
        </Link>
        <button type="button" disabled className={cx(btn.secondary, "h-12 w-full text-[15px]")}>
          {t("export")}
        </button>
        <button
          type="button"
          onClick={async () => {
            await save({ onboarded: false });
            router.push("/setup");
          }}
          className={cx(btn.secondary, "h-12 w-full text-[15px]")}
        >
          {t("rerun")}
        </button>
        <button
          type="button"
          onClick={() => {
            setIntroSeen(false);
            router.push("/week");
          }}
          className={cx(btn.secondary, "h-12 w-full text-[15px]")}
        >
          {t("intro")}
        </button>
        <TwoTapButton
          label={t("clear")}
          confirmLabel={t("clearConfirm")}
          onConfirm={async () => {
            await clearAll();
            setIntroSeen(false);
            toast(t("cleared"));
            router.replace("/setup");
          }}
          className="inline-flex h-12 w-full items-center justify-center rounded-2xl border border-warn-ink px-5 text-[15px] font-semibold text-warn-ink"
          armedClassName="bg-warn-bg"
        />
      </Section>
    </main>
  );
}

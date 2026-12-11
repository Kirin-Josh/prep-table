"use client";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import type { Profile } from "@timetable/core";
import { useProfile } from "@/lib/db/hooks";
import { clearAll, updateProfile } from "@/lib/db/repo";
import { beep, notificationState, requestNotifications, showSystemNotification, type NotifyState } from "@/lib/reminders/inPage";
import { useToast } from "@/components/Toaster";
import { btn, cx, Field, inputCls, Segmented, TopBar, TwoTapButton } from "@/components/ui";

const LEADS = [0, 5, 10, 15, 30] as const;
const THEMES = ["system", "light", "dark"] as const;

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="m-0 text-[13px] font-semibold uppercase tracking-wide text-muted">{title}</h2>
      <div className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4">{children}</div>
    </section>
  );
}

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
  const [name, setName] = useState(profile.name);
  const zones = useMemo(() => {
    try {
      const all = Intl.supportedValuesOf("timeZone");
      return all.includes(profile.timeZone) ? all : [profile.timeZone, ...all];
    } catch {
      return [profile.timeZone];
    }
  }, [profile.timeZone]);

  useEffect(() => {
    setNotify(notificationState());
    setIos(/iPad|iPhone|iPod/.test(navigator.userAgent) && !(navigator as { standalone?: boolean }).standalone);
  }, []);

  const save = async (patch: Partial<Profile>) => {
    await updateProfile(patch);
  };

  const testReminder = async () => {
    beep();
    toast(t("testBody"), { title: t("testTitle"), kind: "reminder", duration: 6000 });
    await showSystemNotification(t("testTitle"), t("testBody"), "test");
  };

  return (
    <main className="pt-[calc(env(safe-area-inset-top)+16px)] mx-auto flex min-h-dvh w-full max-w-[720px] flex-col gap-6 px-5 pb-16">
      <TopBar title={t("title")} back="/week" backLabel={tn("back")} />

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
        <button type="button" onClick={testReminder} className={cx(btn.secondary, "h-12 w-full text-[15px]")}>
          {t("test")}
        </button>
        <p className="m-0 text-[13px] leading-[18px] text-muted">{t("inPageNote")}</p>
        {ios && <p className="m-0 rounded-xl bg-warn-bg px-3 py-2.5 text-[13px] leading-[18px] text-warn-ink">{t("iosNote")}</p>}
      </Section>

      <Section title={t("account")}>
        <p className="m-0 text-sm leading-5">{t("accountBody")}</p>
        <p className="m-0 text-[13px] text-muted">{t("accountSoon")}</p>
      </Section>

      <Section title={t("profile")}>
        <Field label={t("name")} htmlFor="set-name">
          <input
            id="set-name"
            className={cx(inputCls, "bg-bg")}
            value={name}
            maxLength={60}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => name.trim() !== profile.name && void save({ name: name.trim() }).then(() => toast(t("saved")))}
          />
        </Field>
        <Field label={t("timeZone")} htmlFor="set-tz">
          <select id="set-tz" className={cx(inputCls, "bg-bg")} value={profile.timeZone} onChange={(e) => save({ timeZone: e.target.value })}>
            {zones.map((z) => (
              <option key={z} value={z}>
                {z.replaceAll("_", " ")}
              </option>
            ))}
          </select>
        </Field>
      </Section>

      <Section title={t("appearance")}>
        <div className="flex flex-col gap-2">
          <p className="m-0 text-sm font-semibold">{t("theme.label")}</p>
          <Segmented label={t("theme.label")} value={profile.theme} onChange={(v) => save({ theme: v })} options={THEMES.map((v) => ({ value: v, label: t(`theme.${v}`) }))} />
        </div>
        <Field label={t("language")} htmlFor="set-lang">
          <select id="set-lang" className={cx(inputCls, "bg-bg")} value={profile.locale} onChange={(e) => save({ locale: e.target.value as Profile["locale"] })}>
            <option value="en">{t("languages.en")}</option>
            <option value="fr" disabled>
              {t("languages.fr")}
            </option>
          </select>
        </Field>
      </Section>

      <Section title={t("data")}>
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
        <TwoTapButton
          label={t("clear")}
          confirmLabel={t("clearConfirm")}
          onConfirm={async () => {
            await clearAll();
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

"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { isLesson, workload, type Profile } from "@timetable/core";
import { useClasses, useProfile, useSyncStatus, useTasks } from "@/lib/db/hooks";
import { updateProfile } from "@/lib/db/repo";
import { PLUS_FOR_ALL, usePlusUntil } from "@/lib/plan";
import { dateLocale } from "@/lib/time";
import { AccountSection } from "@/components/AccountSection";
import { AgeSwitch } from "@/components/AgeCheck";
import { IconGear } from "@/components/icons";
import { TabBar } from "@/components/TabBar";
import { useToast } from "@/components/Toaster";
import { btn, cx, Field, inputCls, Section, Segmented } from "@/components/ui";

const LEVELS = ["secondary", "university", "self"] as const;

/** Outside the (app) group, so someone with an account can sign in on a new device before setting it up. */
export default function ProfilePage() {
  const profile = useProfile();
  return (
    <>
      {profile ? <ProfileScreen profile={profile} /> : <div className="min-h-dvh" aria-busy="true" />}
      <TabBar />
    </>
  );
}

function ProfileScreen({ profile }: { profile: Profile }) {
  const t = useTranslations("profile");
  const tn = useTranslations("nav");
  const tl = useTranslations("setup.levels");
  const locale = useLocale();
  const plusUntil = usePlusUntil();
  const toast = useToast();
  const account = useSyncStatus()?.account;
  const classes = useClasses();
  const tasks = useTasks();
  const [name, setName] = useState(profile.name);

  const zones = useMemo(() => {
    try {
      const all = Intl.supportedValuesOf("timeZone");
      return all.includes(profile.timeZone) ? all : [profile.timeZone, ...all];
    } catch {
      return [profile.timeZone];
    }
  }, [profile.timeZone]);

  const shown = profile.name || account?.name || "";
  const initials = shown
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => [...w][0]!.toLocaleUpperCase(locale))
    .join("");
  const studyHours = workload((classes ?? []).filter((c) => c.planId)).hours.reduce((a, b) => a + b, 0);
  const stats = [
    { label: t("classes"), value: String((classes ?? []).filter(isLesson).length) },
    { label: t("study"), value: `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(studyHours)} h` },
    { label: t("deadlines"), value: String((tasks ?? []).filter((x) => !x.done).length) },
  ];

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[720px] flex-col gap-6 px-5 pb-28 pt-[calc(env(safe-area-inset-top)+16px)]">
      <div className="flex items-center justify-between gap-2">
        <h1 className="m-0 font-display text-[30px] font-bold leading-9 tracking-tight">{t("title")}</h1>
        <Link href="/settings" aria-label={tn("settings")} className={btn.icon}>
          <IconGear />
        </Link>
      </div>

      <section aria-label={t("summary")} className="flex flex-col gap-4 rounded-[20px] bg-inverse p-[18px] text-on-inverse">
        <div className="flex items-center gap-3.5">
          <span aria-hidden="true" className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-highlight font-display text-2xl font-bold text-on-highlight">
            {initials || "?"}
          </span>
          <div className="min-w-0">
            <p className="m-0 truncate font-display text-xl font-bold">{shown || t("noName")}</p>
            <p className="m-0 text-[13px] text-on-inverse-muted">{tl(profile.level)}</p>
            <p className="m-0 truncate text-[13px] text-on-inverse-muted">{account ? account.email || account.name : t("noAccount")}</p>
          </div>
        </div>
        <dl className="m-0 grid grid-cols-3 gap-2">
          {stats.map((s) => (
            <div key={s.label} className="flex flex-col-reverse justify-end">
              <dt className="text-[13px] leading-[18px] text-on-inverse-muted">{s.label}</dt>
              <dd className="m-0 font-display text-2xl font-bold">{s.value}</dd>
            </div>
          ))}
        </dl>
      </section>

      <Section title={t("about")}>
        <Field label={t("name")} htmlFor="pro-name">
          <input
            id="pro-name"
            autoComplete="name"
            className={cx(inputCls, "bg-bg")}
            value={name}
            maxLength={60}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => name.trim() !== profile.name && void updateProfile({ name: name.trim() }).then(() => toast(t("saved")))}
          />
        </Field>
        <div className="flex flex-col gap-2">
          <p className="m-0 text-sm font-semibold">{t("level")}</p>
          <Segmented label={t("level")} value={profile.level} onChange={(level) => void updateProfile({ level })} options={LEVELS.map((v) => ({ value: v, label: tl(v) }))} />
        </div>
        <Field label={t("timeZone")} htmlFor="pro-tz">
          <select id="pro-tz" className={cx(inputCls, "bg-bg")} value={profile.timeZone} onChange={(e) => void updateProfile({ timeZone: e.target.value })}>
            {zones.map((z) => (
              <option key={z} value={z}>
                {z.replaceAll("_", " ")}
              </option>
            ))}
          </select>
        </Field>
      </Section>

      <Link href="/plus" className="flex min-h-14 items-center justify-between gap-3 rounded-[20px] border border-line bg-surface px-[18px] py-3 text-ink no-underline">
        <span className="font-display text-lg font-bold">{t("plus")}</span>
        <span className="text-sm text-muted">{plusUntil > Date.now() ? t("plusUntil", { date: new Intl.DateTimeFormat(dateLocale(locale), { day: "numeric", month: "long" }).format(plusUntil) }) : PLUS_FOR_ALL ? "" : t("plusFree")} ›</span>
      </Link>

      <Link href="/feedback" className="flex min-h-14 items-center justify-between gap-3 rounded-[20px] border border-line bg-surface px-[18px] py-3 text-ink no-underline">
        <span className="flex flex-col">
          <span className="font-display text-lg font-bold">{t("feedback")}</span>
          <span className="text-[13px] leading-[18px] text-muted">{t("feedbackHint")}</span>
        </span>
        <span aria-hidden="true" className="text-sm text-muted">›</span>
      </Link>

      <Section title={t("account")}>
        <AccountSection />
        {account && <AgeSwitch userId={account.userId} />}
      </Section>
    </main>
  );
}

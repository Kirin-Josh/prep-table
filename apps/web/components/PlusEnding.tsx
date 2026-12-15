"use client";
/** On the week screen: Plus ends within 2 days, or ended in the last 3. A link to renew. */
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { PLUS_FOR_ALL, usePlusUntil } from "@/lib/plan";
import { dateLocale } from "@/lib/time";

const DAY = 86_400_000;

export function PlusEnding({ now }: { now: number }) {
  const t = useTranslations("plusEnding");
  const locale = useLocale();
  const until = usePlusUntil();
  if (PLUS_FOR_ALL || !until || until < now - 3 * DAY || until > now + 2 * DAY) return null;
  const ended = until <= now;
  const date = new Intl.DateTimeFormat(dateLocale(locale), { weekday: "long", hour: "numeric", minute: "2-digit" }).format(until);
  return (
    <Link
      href="/plus"
      className="flex min-h-11 items-center justify-between gap-3 rounded-xl bg-warn-bg px-3 py-2 text-[13px] leading-[18px] text-warn-ink no-underline"
    >
      <span>{ended ? t("ended") : t("ends", { date })}</span>
      <span className="shrink-0 font-semibold">{t("renew")} ›</span>
    </Link>
  );
}

"use client";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";

/** Current time, refreshed every `everyMs` (default 30 s). */
export function useNow(everyMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), everyMs);
    const onVisible = () => document.visibilityState === "visible" && setNow(Date.now());
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [everyMs]);
  return now;
}

/** "1 h 20 min", "45 min", "2 h". */
export function useDuration() {
  const t = useTranslations("common");
  return (minutes: number) => {
    const h = Math.floor(minutes / 60);
    const m = Math.round(minutes % 60);
    return [h ? t("hours", { n: h }) : "", m || !h ? t("minutes", { n: m }) : ""].filter(Boolean).join(" ");
  };
}

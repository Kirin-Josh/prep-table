"use client";
import { useCallback, useEffect } from "react";
import { useTranslations } from "next-intl";
import type { DueReminder } from "@timetable/core";
import { useToast } from "./Toaster";
import { beep, CHECK_EVERY_MS, pruneSentLog, showSystemNotification, takeDueReminders, unlockAudio } from "@/lib/reminders/inPage";
import { getProfile } from "@/lib/db/repo";
import { timeOf } from "@/lib/time";
import { useClassName } from "@/lib/useClassName";

export function useReminderText() {
  const t = useTranslations("reminder");
  const className = useClassName();
  return useCallback((r: DueReminder, timeZone: string) => {
    if (r.kind === "class") {
      return {
        title: t("classTitle", { name: className(r.name), n: r.minutesUntil }),
        body: t("classBody", { time: String(r.at), room: r.room || "none" }),
        url: "/week",
      };
    }
    const time = timeOf(Number(r.at), timeZone);
    return {
      title: t(r.kind === "task24h" ? "task24hTitle" : "task1hTitle", { name: r.name }),
      body: t("taskBody", { time }),
      url: "/deadlines",
    };
  }, [t, className]);
}

/** §9.2.3 in-page fallback: every 20 s while the app is open, a toast and a short beep. */
export function ReminderRunner() {
  const toast = useToast();
  const text = useReminderText();

  useEffect(() => {
    const unlock = () => unlockAudio();
    window.addEventListener("pointerdown", unlock, { once: true });
    window.addEventListener("keydown", unlock, { once: true });

    let stopped = false;
    const tick = async () => {
      try {
        const due = await takeDueReminders();
        if (stopped || due.length === 0) return;
        const { timeZone } = await getProfile();
        beep();
        for (const r of due) {
          const m = text(r, timeZone);
          toast(m.body, { title: m.title, kind: "reminder" });
          if (document.visibilityState === "hidden") void showSystemNotification(m.title, m.body, r.refId, m.url);
        }
      } catch (e) {
        console.error("[reminders]", e);
      }
    };
    void pruneSentLog();
    void tick();
    const id = setInterval(tick, CHECK_EVERY_MS);
    const onVisible = () => document.visibilityState === "visible" && void tick();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, [toast, text]);

  return null;
}

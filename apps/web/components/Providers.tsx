"use client";
import { resolveTheme, THEME_KEY } from "@/lib/theme";
import { useEffect, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { FeedbackBubble } from "./FeedbackBubble";
import { ToastProvider } from "./Toaster";
import { ReminderRunner } from "./ReminderRunner";
import { useProfile } from "@/lib/db/hooks";
import { startSync } from "@/lib/sync";

function ThemeSync() {
  const profile = useProfile();
  const pref = profile?.theme;
  useEffect(() => {
    if (!pref) return;
    const theme = resolveTheme(pref);
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {}
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "dark" ? "#101125" : "#f2f2f5");
  }, [pref]);
  return null;
}

function OfflineBanner() {
  const t = useTranslations();
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    const update = () => setOffline(!navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  if (!offline) return null;
  return (
    <p role="status" className="m-0 bg-surface-2 px-5 pb-2 pt-[calc(env(safe-area-inset-top)+8px)] text-center text-[13px] text-ink">
      {t("offline")}
    </p>
  );
}

export function Providers({ children }: { children: ReactNode }) {
  useEffect(() => startSync(), []);
  return (
    <ToastProvider>
      <ThemeSync />
      <OfflineBanner />
      {children}
      <FeedbackBubble />
      <ReminderRunner />
    </ToastProvider>
  );
}

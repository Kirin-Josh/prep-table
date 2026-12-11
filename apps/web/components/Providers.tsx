"use client";
import { useEffect, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { ToastProvider } from "./Toaster";
import { ReminderRunner } from "./ReminderRunner";
import { useProfile } from "@/lib/db/hooks";
import { startSync } from "@/lib/sync";

export const THEME_KEY = "theme";

/** Runs before paint (inlined in <head>) so there is no flash of the wrong theme. */
export const themeBootScript = `(function(){try{var t=localStorage.getItem("${THEME_KEY}")||"system";var d=t==="dark"||(t==="system"&&matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.dataset.theme=d?"dark":"light"}catch(e){}})()`;

function applyTheme(pref: string) {
  const dark = pref === "dark" || (pref === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#0f1512" : "#f7f5ef");
}

function ThemeSync() {
  const profile = useProfile();
  const pref = profile?.theme;
  useEffect(() => {
    if (!pref) return;
    try {
      localStorage.setItem(THEME_KEY, pref);
    } catch {}
    applyTheme(pref);
    if (pref !== "system") return;
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const on = () => applyTheme("system");
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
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
      <ReminderRunner />
    </ToastProvider>
  );
}

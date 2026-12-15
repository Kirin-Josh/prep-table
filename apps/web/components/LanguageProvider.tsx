"use client";
/**
 * Pages are static and precached, so they are all built in English. A student who picked French gets the French
 * texts here, as one more precached file: it works offline, and weighs nothing for everyone else.
 */
import { useEffect, useState, type ReactNode } from "react";
import { NextIntlClientProvider, type AbstractIntlMessages } from "next-intl";
import { useProfile } from "@/lib/db/hooks";
import { deviceLanguage, rememberLanguage, WAIT_ATTRIBUTE, type Language } from "@/lib/language";

interface Shown {
  language: Language;
  /** undefined = the English texts of the page. */
  messages?: AbstractIntlMessages;
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const wanted = useProfile()?.locale;
  const [shown, setShown] = useState<Shown>({ language: "en" });
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let gone = false;
    if (wanted) rememberLanguage(wanted);
    const language = wanted ?? deviceLanguage();
    (async () => {
      try {
        const messages = language === "fr" ? ((await import("../messages/fr.json")).default as AbstractIntlMessages) : undefined;
        if (!gone) setShown({ language, messages });
      } catch (e) {
        console.error("[language]", e); // keep the one on screen
      } finally {
        if (!gone) setReady(true);
      }
    })();
    return () => {
      gone = true;
    };
  }, [wanted]);

  useEffect(() => {
    if (!ready) return;
    document.documentElement.lang = shown.language === "en" ? "en-GB" : shown.language;
    document.documentElement.removeAttribute(WAIT_ATTRIBUTE);
  }, [ready, shown.language]);

  return (
    <NextIntlClientProvider locale={shown.language} messages={shown.messages} timeZone="UTC">
      {children}
    </NextIntlClientProvider>
  );
}

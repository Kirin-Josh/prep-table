/** The app's language (M5). The choice lives in the profile; localStorage has a copy to read before first paint. */
import type { Profile } from "@timetable/core";

export type Language = Profile["locale"];
/** Each in its own language, so anyone can find theirs. */
export const LANGUAGES: { value: Language; label: string }[] = [
  { value: "en", label: "English" },
  { value: "fr", label: "Français" },
];

export const LANGUAGE_KEY = "language";
/** On <html> while a French page still shows the English it was built with (globals.css hides it). */
export const WAIT_ATTRIBUTE = "data-language-wait";

/** Last choice on this device, else the browser's language. */
export function deviceLanguage(): Language {
  try {
    const saved = localStorage.getItem(LANGUAGE_KEY);
    if (saved === "en" || saved === "fr") return saved;
  } catch {}
  return typeof navigator !== "undefined" && /^fr\b/i.test(navigator.language ?? "") ? "fr" : "en";
}

export function rememberLanguage(language: Language): void {
  try {
    localStorage.setItem(LANGUAGE_KEY, language);
  } catch {}
}

/** Same rule as deviceLanguage, inlined in <head>. */
export const languageBootScript = `(function(){var l=null;try{l=localStorage.getItem("${LANGUAGE_KEY}")}catch(e){}if(l!=="en"&&l!=="fr")l=/^fr\\b/i.test(navigator.language||"")?"fr":"en";if(l==="fr"){var h=document.documentElement;h.lang="fr";h.setAttribute("${WAIT_ATTRIBUTE}","")}})()`;

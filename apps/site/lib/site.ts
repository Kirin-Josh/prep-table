export const APP_URL = "https://preptable.appwrite.network";
/** Where this site itself is hosted; used in sharing images and language links. Set it when building for the web. */
export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3001";
/** Shown in the footer once it is filled in. */
export const CONTACT_EMAIL = "getpreptable@gmail.com";

/**
 * The website promises the 30-day free trial, not "free during launch". On unless NEXT_PUBLIC_TRIAL=0. The app's own
 * switch (also NEXT_PUBLIC_TRIAL) is separate and off until live payments; until then students get Plus free anyway.
 */
export const TRIAL = process.env.NEXT_PUBLIC_TRIAL !== "0";

export type Lang = "en" | "fr";
export const LANG_KEY = "pt-lang";
export const pathOf = (lang: Lang) => (lang === "fr" ? "/fr" : "/");

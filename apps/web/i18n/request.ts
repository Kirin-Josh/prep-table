import { getRequestConfig } from "next-intl/server";

/**
 * Pages are static so they can be precached for offline use, so the locale is fixed at build time.
 * French is swapped in on the client from profile.locale (components/LanguageProvider.tsx).
 */
export default getRequestConfig(async () => {
  const locale = "en";
  return { locale, messages: (await import(`../messages/${locale}.json`)).default, timeZone: "UTC" };
});

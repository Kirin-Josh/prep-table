import { getRequestConfig } from "next-intl/server";

/**
 * Pages are static so they can be precached for offline use, so the locale is fixed at build time.
 * M5 adds French: the client then switches messages from profile.locale (see components/Providers).
 */
export default getRequestConfig(async () => {
  const locale = "en";
  return { locale, messages: (await import(`../messages/${locale}.json`)).default, timeZone: "UTC" };
});

/**
 * Appwrite settings from the environment (§14). Reading them loads no SDK code,
 * so screens can ask "are accounts available?" for free.
 */
export const appwriteConfig = {
  endpoint: process.env.NEXT_PUBLIC_APPWRITE_ENDPOINT ?? "",
  projectId: process.env.NEXT_PUBLIC_APPWRITE_PROJECT_ID ?? "",
  databaseId: process.env.NEXT_PUBLIC_APPWRITE_DATABASE_ID || "timetable",
  appUrl: process.env.NEXT_PUBLIC_APP_URL ?? "",
};

/** False when the app is built without an Appwrite project: it then runs local-only. */
export const accountsEnabled = Boolean(appwriteConfig.endpoint && appwriteConfig.projectId);

/** Where sign-in links and Google return to. */
export function callbackUrl(): string {
  const base = typeof window !== "undefined" ? window.location.origin : appwriteConfig.appUrl;
  return `${base}/auth/callback`;
}

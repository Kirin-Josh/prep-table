/**
 * "Are you 18 or older?" Gemini's and Groq's terms only allow adult users, so the AI features ask once.
 * The answer is kept on the Appwrite account (preference `adult`, which the gateway checks too) and copied
 * to this device (meta "age"), so it follows the student to every device and works offline.
 */
import { useLiveQuery } from "dexie-react-hooks";
import { db } from "./db/db";

interface AgeCopy {
  userId: string;
  adult: boolean;
}

/** true, false, or null when not asked yet (or another account answered on this device). */
async function readAdult(userId: string | undefined): Promise<boolean | null> {
  const copy = (await db.meta.get("age"))?.value as AgeCopy | undefined;
  return userId && copy?.userId === userId ? copy.adult : null;
}

/** The answer for this account, live. undefined while it is being read. */
export function useAdult(userId: string | undefined): boolean | null | undefined {
  return useLiveQuery(() => readAdult(userId), [userId]);
}

async function saveCopy(userId: string, adult: boolean | null): Promise<void> {
  if (adult === null) await db.meta.delete("age");
  else await db.meta.put({ key: "age", value: { userId, adult } satisfies AgeCopy });
}

/** Saves the answer on the account, then on this device. Throws if the account can't be reached. */
export async function setAdult(userId: string, adult: boolean): Promise<void> {
  const { account } = await import("./appwrite/client");
  const { account: acc } = await account();
  // Preferences are replaced as a whole: keep the others.
  const prefs = await acc.getPrefs();
  await acc.updatePrefs({ prefs: { ...prefs, adult } });
  await saveCopy(userId, adult);
}

/** Reads the answer from the account, when it has one (answered on another device). Runs with each sync. */
export async function refreshAdult(userId: string): Promise<void> {
  const { account } = await import("./appwrite/client");
  const { account: acc } = await account();
  const adult = (await acc.getPrefs()).adult;
  if (typeof adult === "boolean") await saveCopy(userId, adult);
}

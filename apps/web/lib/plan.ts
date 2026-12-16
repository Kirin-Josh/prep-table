/**
 * Free or Plus. Plus is bought through the `billing` function (/plus), which writes the student's rows in
 * `entitlements`; this device keeps a copy of when it ends (meta "plus"), so the answer works offline.
 * NEXT_PUBLIC_PLUS_FOR_ALL=1 opens Plus to everyone (launch); the gateway has the last word either way.
 * NEXT_PUBLIC_TRIAL=1 (with PLUS_FOR_ALL off): each account asks `billing` once for its free trial.
 */
import { useLiveQuery } from "dexie-react-hooks";
import { plusUntil, type AiPlan } from "@timetable/core";
import { db } from "./db/db";

export const PLUS_FOR_ALL = process.env.NEXT_PUBLIC_PLUS_FOR_ALL === "1";
export const TRIAL = process.env.NEXT_PUBLIC_TRIAL === "1" && !PLUS_FOR_ALL;

interface PlusCopy {
  userId: string;
  until: number;
}

/** When this account's Plus ends (0 if none), as last seen on this device. */
async function readPlusUntil(): Promise<number> {
  const [account, plus] = await Promise.all([db.meta.get("account"), db.meta.get("plus")]);
  const userId = (account?.value as { userId?: string } | undefined)?.userId;
  const copy = plus?.value as PlusCopy | undefined;
  return userId && copy?.userId === userId ? copy.until : 0;
}

export async function currentPlan(now = Date.now()): Promise<AiPlan> {
  return PLUS_FOR_ALL || (await readPlusUntil()) > now ? "plus" : "free";
}

/** The plan, live. undefined while it is being read. */
export function usePlan(): AiPlan | undefined {
  const until = useLiveQuery(readPlusUntil, []);
  if (PLUS_FOR_ALL) return "plus";
  return until === undefined ? undefined : until > Date.now() ? "plus" : "free";
}

/** True while the signed-in student's Plus is their free trial (nothing bought on top), live. */
export function useOnTrial(): boolean {
  return useLiveQuery(
    async () => {
      const [account, trial] = await Promise.all([db.meta.get("account"), db.meta.get("trial")]);
      const userId = (account?.value as { userId?: string } | undefined)?.userId;
      const copy = trial?.value as { userId: string; until: number } | undefined;
      const until = await readPlusUntil();
      return Boolean(userId && copy?.userId === userId && until > Date.now() && until === copy.until);
    },
    [],
    false,
  );
}

/** When Plus ends for the signed-in student, live (0: none). */
export function usePlusUntil(): number {
  return useLiveQuery(readPlusUntil, [], 0);
}

export async function savePlusUntil(userId: string, until: number): Promise<void> {
  await db.meta.put({ key: "plus", value: { userId, until } satisfies PlusCopy });
}

/** Reads the student's entitlements from Appwrite (they can read their own). Runs with each sync. */
export async function refreshPlus(userId: string, now = Date.now()): Promise<void> {
  const { tables } = await import("./appwrite/client");
  const { appwriteConfig } = await import("./appwrite/config");
  const { mod, tables: t } = await tables();
  const res = await t.listRows({
    databaseId: appwriteConfig.databaseId,
    tableId: "entitlements",
    queries: [mod.Query.equal("userId", userId), mod.Query.greaterThan("expiresAt", now), mod.Query.limit(100)],
    total: false,
  });
  await savePlusUntil(userId, plusUntil(res.rows.map((r) => ({ startsAt: Number(r.startsAt), expiresAt: Number(r.expiresAt) })), now));
}

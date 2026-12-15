"use client";
/** Can this student use an AI feature right now, and how much of it is left? For AI screens only (they load on demand). */
import { useEffect, useState } from "react";
import { useLocale } from "next-intl";
import { AI_LIMITS, type AiFeature } from "@timetable/core";
import { accountsEnabled } from "../appwrite/config";
import { useAdult } from "../age";
import { usePlan } from "../plan";
import { useSyncStatus } from "../db/hooks";
import { shortDate } from "../time";
import { fetchQuota, type Quota } from "./gateway";

export function useAiAccess(feature: AiFeature) {
  const locale = useLocale();
  const status = useSyncStatus();
  const userId = status?.account?.userId;
  const [online, setOnline] = useState(true);
  const [quota, setQuota] = useState<Quota | null>(null);
  const plan = usePlan();
  const adult = useAdult(userId);

  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    addEventListener("online", update);
    addEventListener("offline", update);
    return () => {
      removeEventListener("online", update);
      removeEventListener("offline", update);
    };
  }, []);

  useEffect(() => {
    // Nothing to count for a feature without a monthly limit.
    if (!accountsEnabled || !userId || !online || !plan || adult !== true || AI_LIMITS[feature][plan] === Infinity) return;
    let live = true;
    fetchQuota(feature, userId).then((q) => live && q && setQuota(q));
    return () => {
      live = false;
    };
  }, [feature, userId, online, plan, adult]);

  const usedUp = quota?.remaining === 0;
  return {
    /** What stands in the way, if anything. "loading" while the account is being read. */
    blocked: !accountsEnabled
      ? ("noAccounts" as const)
      : !online
        ? ("offline" as const)
        : !status
          ? ("loading" as const)
          : !userId
            ? ("signedOut" as const)
            : adult === undefined
              ? ("loading" as const)
              : adult === null
                ? ("age" as const)
                : !adult
                  ? ("minor" as const)
                  : usedUp
                    ? ("usedUp" as const)
                    : null,
    /** For the age question. */
    userId,
    quota,
    setQuota,
    /** "1 Jan": when the allowance starts again. */
    resets: quota ? shortDate(quota.resetsOn, locale) : "",
  };
}

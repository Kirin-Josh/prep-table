"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { adoptLocalData, hasLocalData, replaceWithAccountData, type Account } from "@/lib/sync/engine";
import { runSync } from "@/lib/sync";
import { useToast } from "@/components/Toaster";
import { btn, cx } from "@/components/ui";

type Step = { kind: "working" } | { kind: "choose"; me: Account } | { kind: "error"; reason: "link" | "offline" | "google" };

/**
 * Magic link / Google return (§11). Turns the token into a session, then (§5) uploads this
 * device's data, asking once "Merge or use account data?" if the account already has some.
 */
export default function AuthCallback() {
  const t = useTranslations("account");
  const router = useRouter();
  const toast = useToast();
  const [step, setStep] = useState<Step>({ kind: "working" });
  const started = useRef(false);

  const finish = async (me: Account, choice: "merge" | "account") => {
    setStep({ kind: "working" });
    if (choice === "merge") await adoptLocalData(me.userId);
    else await replaceWithAccountData();
    await runSync(true);
    toast(t("signedInToast", { email: me.email || me.name }));
    router.replace("/week");
  };

  useEffect(() => {
    if (started.current) return; // StrictMode runs effects twice; a token works once
    started.current = true;
    const q = new URLSearchParams(window.location.search);
    const tokenId = q.get("tokenId") ?? q.get("userId");
    const secret = q.get("secret");
    if (q.get("error") || !tokenId || !secret) return setStep({ kind: "error", reason: q.get("error") ? "google" : "link" });
    // Keep the secret out of history and screenshots.
    window.history.replaceState(null, "", "/auth/callback");

    (async () => {
      try {
        const { finishSignIn, accountHasData } = await import("@/lib/appwrite/auth");
        const me = await finishSignIn(tokenId, secret);
        if ((await hasLocalData()) && (await accountHasData(me.userId))) setStep({ kind: "choose", me });
        else await finish(me, "merge");
      } catch {
        setStep({ kind: "error", reason: navigator.onLine ? "link" : "offline" });
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per visit
  }, []);

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[720px] flex-col justify-center gap-4 px-5 pb-[calc(env(safe-area-inset-bottom)+24px)] pt-[calc(env(safe-area-inset-top)+16px)]">
      {step.kind === "working" && (
        <p role="status" className="m-0 text-center text-[15px] text-muted">
          {t("signingIn")}
        </p>
      )}

      {step.kind === "choose" && (
        <>
          <h1 className="m-0 font-display text-[26px] font-bold leading-8 tracking-tight">{t("chooseTitle")}</h1>
          <p className="m-0 text-[15px] leading-[22px] text-muted">{t("chooseBody", { email: step.me.email || step.me.name })}</p>
          <button type="button" onClick={() => finish(step.me, "merge")} className={cx(btn.primary, "w-full")}>
            {t("merge")}
          </button>
          <p className="-mt-2 m-0 text-[13px] leading-[18px] text-muted">{t("mergeHint")}</p>
          <button type="button" onClick={() => finish(step.me, "account")} className={cx(btn.secondary, "w-full")}>
            {t("useAccount")}
          </button>
          <p className="-mt-2 m-0 text-[13px] leading-[18px] text-muted">{t("useAccountHint")}</p>
        </>
      )}

      {step.kind === "error" && (
        <>
          <h1 className="m-0 font-display text-[26px] font-bold leading-8 tracking-tight">{t("errorTitle")}</h1>
          <p role="alert" className="m-0 text-[15px] leading-[22px] text-muted">
            {t(`error.${step.reason}`)}
          </p>
          <Link href="/settings" className={cx(btn.primary, "w-full no-underline")}>
            {t("backToSettings")}
          </Link>
        </>
      )}
    </main>
  );
}

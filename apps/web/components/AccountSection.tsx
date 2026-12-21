"use client";
import { useEffect, useId, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { CodeFailure } from "@/lib/appwrite/auth";
import { useLocale, useTranslations } from "next-intl";
import { accountsEnabled } from "@/lib/appwrite/config";
import { useSyncStatus } from "@/lib/db/hooks";
import { runSync } from "@/lib/sync";
import { useToast } from "@/components/Toaster";
import { btn, cx, ErrorText, inputCls, TwoTapButton } from "@/components/ui";
import { dateLocale } from "@/lib/time";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Profile → Account (§11): optional sign-in, sync status, sign-out. */
export function AccountSection() {
  const t = useTranslations("account");
  const status = useSyncStatus();

  if (!accountsEnabled) {
    return (
      <>
        <p className="m-0 text-sm leading-5">{t("body")}</p>
        <p className="m-0 text-[13px] text-muted">{t("notSetUp")}</p>
      </>
    );
  }
  if (!status) return <div aria-busy="true" className="h-24" />;
  return status.account ? <SignedIn status={status} /> : <SignIn />;
}

export function SignIn({ onBeforeSignIn }: { onBeforeSignIn?: () => Promise<void> } = {}) {
  const t = useTranslations("account");
  const uid = useId(); // Profile and the feedback bubble can both show this
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const locale = useLocale();
  const router = useRouter();

  const explain = (e: unknown) => {
    const f = e as Partial<CodeFailure>;
    switch (f.code) {
      case "email":
        return t("badEmail");
      case "wait":
        return t("codeWait", { seconds: f.n ?? 60 });
      case "tooMany":
        return t("codeTooMany");
      case "busy":
        return t("codeBusy");
      case "wrong":
        return t("codeWrong", { left: f.n ?? 0 });
      case "expired":
        return t("codeExpired");
      default:
        return navigator.onLine ? t("failed") : t("offline");
    }
  };

  const google = async () => {
    setBusy(true);
    try {
      await onBeforeSignIn?.();
      const { startGoogleSignIn } = await import("@/lib/appwrite/auth");
      await startGoogleSignIn(); // leaves the page
    } catch {
      setError(navigator.onLine ? t("failed") : t("offline"));
      setBusy(false);
    }
  };

  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    const value = sentTo ?? email.trim();
    if (!EMAIL.test(value)) return setError(t("badEmail"));
    setBusy(true);
    setError(null);
    try {
      const { sendSignInCode } = await import("@/lib/appwrite/auth");
      await sendSignInCode(value, locale);
      setSentTo(value);
      setCode("");
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusy(false);
    }
  };

  const check = async (e: FormEvent) => {
    e.preventDefault();
    const digits = code.replace(/\D/g, "");
    if (digits.length !== 6 || !sentTo) return setError(t("codeSix"));
    setBusy(true);
    setError(null);
    try {
      const { checkSignInCode } = await import("@/lib/appwrite/auth");
      const { userId, secret } = await checkSignInCode(sentTo, digits);
      await onBeforeSignIn?.();
      // The same page Google returns to: makes the session, asks "merge or use account data?" if needed.
      router.push(`/auth/callback?userId=${encodeURIComponent(userId)}&secret=${encodeURIComponent(secret)}`);
    } catch (err) {
      setError(explain(err));
      setBusy(false);
    }
  };

  return (
    <>
      <p className="m-0 text-sm leading-5">{t("body")}</p>
      <button type="button" onClick={google} disabled={busy} className={cx(btn.secondary, "h-12 w-full gap-2.5 bg-bg text-[15px]")}>
        <GoogleMark />
        {t("google")}
      </button>
      <div className="flex items-center gap-3 text-[13px] text-muted" aria-hidden="true">
        <span className="h-px flex-1 bg-line" />
        {t("or")}
        <span className="h-px flex-1 bg-line" />
      </div>
      {sentTo ? (
        <form onSubmit={check} noValidate className="flex flex-col gap-2">
          <div role="status" className="flex flex-col gap-1 rounded-xl bg-accent-soft px-3.5 py-3 text-accent-soft-ink">
            <p className="m-0 text-sm font-semibold">{t("sentTitle")}</p>
            <p className="m-0 text-[13px] leading-[18px]">{t("sentBody", { email: sentTo })}</p>
          </div>
          <label htmlFor={`${uid}-code`} className="text-sm font-semibold">
            {t("code")}
          </label>
          <input
            id={`${uid}-code`}
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={7}
            className={cx(inputCls, "bg-bg text-center font-display text-xl tracking-[0.3em]")}
            placeholder="123456"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            aria-invalid={!!error}
            aria-describedby={error ? `${uid}-error` : undefined}
          />
          <button type="submit" disabled={busy} className={cx(btn.primary, "h-12 w-full text-[15px]")}>
            {t("signInWithCode")}
          </button>
          <div className="flex flex-wrap justify-between gap-2">
            <button type="button" disabled={busy} onClick={() => void send()} className="text-[13px] font-semibold text-accent-soft-ink underline underline-offset-2">
              {t("sendAgain")}
            </button>
            <button
              type="button"
              onClick={() => {
                setSentTo(null);
                setError(null);
              }}
              className="text-[13px] font-semibold text-muted underline underline-offset-2"
            >
              {t("useAnother")}
            </button>
          </div>
        </form>
      ) : (
        <form onSubmit={send} noValidate className="flex flex-col gap-2">
          <label htmlFor={`${uid}-email`} className="text-sm font-semibold">
            {t("email")}
          </label>
          <input
            id={`${uid}-email`}
            type="email"
            inputMode="email"
            autoComplete="email"
            className={cx(inputCls, "bg-bg")}
            placeholder={t("emailPlaceholder")}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-invalid={!!error}
            aria-describedby={error ? `${uid}-error` : undefined}
          />
          <button type="submit" disabled={busy} className={cx(btn.primary, "h-12 w-full text-[15px]")}>
            {t("sendCode")}
          </button>
        </form>
      )}
      <ErrorText id={`${uid}-error`}>{error}</ErrorText>
    </>
  );
}

function SignedIn({ status }: { status: NonNullable<ReturnType<typeof useSyncStatus>> }) {
  const t = useTranslations("account");
  const locale = useLocale();
  const router = useRouter();
  const toast = useToast();
  const [syncing, setSyncing] = useState(false);
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const on = () => setOnline(navigator.onLine);
    on();
    window.addEventListener("online", on);
    window.addEventListener("offline", on);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", on);
    };
  }, []);

  const a = status.account!;
  const when = status.lastSyncAt
    ? new Intl.DateTimeFormat(dateLocale(locale), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(status.lastSyncAt)
    : null;
  const line = !online
    ? t("statusOffline", { count: status.pending })
    : status.failing
      ? t("statusFailing", { count: status.pending })
      : status.pending
        ? t("statusPending", { count: status.pending })
        : when
          ? t("statusSynced", { when })
          : t("statusFirst");

  const out = async (removeData: boolean) => {
    const { signOut } = await import("@/lib/appwrite/auth");
    await signOut(removeData);
    toast(removeData ? t("signedOutRemoved") : t("signedOut"));
    if (removeData) router.replace("/setup");
  };

  return (
    <>
      <div>
        <p className="m-0 text-[13px] text-muted">{t("signedInAs")}</p>
        <p className="m-0 truncate text-[15px] font-semibold">{a.email || a.name}</p>
      </div>
      <p role="status" className={cx("m-0 text-[13px] leading-[18px]", online && status.failing ? "text-warn-ink" : "text-muted")}>
        {line}
      </p>
      <button
        type="button"
        disabled={syncing || !online}
        onClick={async () => {
          setSyncing(true);
          await runSync(true);
          setSyncing(false);
        }}
        className={cx(btn.secondary, "h-12 w-full bg-bg text-[15px]")}
      >
        {syncing ? t("syncing") : t("syncNow")}
      </button>
      <button type="button" onClick={() => out(false)} className={cx(btn.secondary, "h-12 w-full bg-bg text-[15px]")}>
        {t("signOut")}
      </button>
      <TwoTapButton
        label={t("signOutRemove")}
        confirmLabel={t("signOutRemoveConfirm")}
        onConfirm={() => void out(true)}
        className="inline-flex h-12 w-full items-center justify-center rounded-2xl border border-warn-ink px-5 text-[15px] font-semibold text-warn-ink"
        armedClassName="bg-warn-bg"
      />
      {status.pending > 0 && <p className="m-0 text-[13px] leading-[18px] text-muted">{t("removeWarning")}</p>}
    </>
  );
}

/** Google's "G" in its four colours, as Google's sign-in guidelines ask. */
function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.7 13.3l7.9 6.2C12.5 13.6 17.8 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.8c4.3-4 6.9-9.9 6.9-17.2z" />
      <path fill="#FBBC05" d="M10.5 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.2C1 16.6 0 20.2 0 24s1 7.4 2.7 10.7l7.8-6.1z" />
      <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.8c-2.1 1.4-4.8 2.3-8.5 2.3-6.2 0-11.5-4.1-13.4-9.8l-7.9 6.1C6.6 42.6 14.6 48 24 48z" />
    </svg>
  );
}

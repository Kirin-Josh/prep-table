"use client";
/** /plus (SPEC §11.5): what Plus adds, its prices, and Mobile Money checkout through the `billing` function. */
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import { guessOperator, normalisePhone, PRODUCTS, type Operator, type Product } from "@timetable/core";
import { accountsEnabled } from "@/lib/appwrite/config";
import { useSyncStatus } from "@/lib/db/hooks";
import { PLUS_FOR_ALL, TRIAL, useOnTrial, usePlusUntil } from "@/lib/plan";
import { dateLocale } from "@/lib/time";
import { SignIn } from "@/components/AccountSection";
import { btn, cx, Field, inputCls, Note, Section, Segmented, TopBar } from "@/components/ui";

const ORDER: Product[] = ["week", "month", "exam_pass"];
const CHECK_EVERY_MS = 4_000;
const WAIT_MS = 3 * 60_000;
const FEATURES = ["exam", "quizzes", "uploads", "quickAdds"] as const;

type Billing = typeof import("@/lib/billing");
type Stage = { kind: "choose" } | { kind: "waiting"; pending: import("@/lib/billing").Pending; slow: boolean } | { kind: "paid" } | { kind: "failed" };

export default function PlusPage() {
  const t = useTranslations("plus");
  const tn = useTranslations("nav");
  const locale = useLocale();
  const status = useSyncStatus();
  const until = usePlusUntil();
  const onTrial = useOnTrial();
  const userId = status?.account?.userId;
  // During launch, checkout is only shown for testing (/plus?test=1).
  const [testing, setTesting] = useState(false);
  useEffect(() => setTesting(new URLSearchParams(location.search).has("test")), []);

  const date = (ms: number) => new Intl.DateTimeFormat(dateLocale(locale), { day: "numeric", month: "long", year: "numeric" }).format(ms);
  const money = (n: number) => t("price", { amount: new Intl.NumberFormat(dateLocale(locale)).format(n) });

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[720px] flex-col gap-6 px-5 pb-40 pt-[calc(env(safe-area-inset-top)+16px)]">
      <TopBar title={t("title")} back="/profile" backLabel={tn("back")} />

      {until > Date.now() && <Note tone="info">{t(onTrial ? "trialActive" : "active", { date: date(until) })}</Note>}

      <Section title={t("what")}>
        <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
          {FEATURES.map((f) => (
            <li key={f} className="flex gap-2.5 text-[15px] leading-[22px]">
              <span aria-hidden="true" className="font-bold text-accent-soft-ink">
                ✓
              </span>
              {t(`features.${f}`)}
            </li>
          ))}
        </ul>
      </Section>

      {PLUS_FOR_ALL && !testing ? (
        <Note tone="info">{t("launch")}</Note>
      ) : !accountsEnabled ? (
        <Note>{t("errors.notSetUp")}</Note>
      ) : !status ? (
        <div aria-busy="true" className="h-40" />
      ) : !userId ? (
        <Section title={t(TRIAL ? "trialSignInTitle" : "signInTitle")}>
          <p className="m-0 text-sm leading-5">{t(TRIAL ? "trialSignIn" : "signIn")}</p>
          <SignIn />
        </Section>
      ) : (
        <Checkout userId={userId} money={money} date={date} />
      )}
    </main>
  );
}

function Checkout({ userId, money, date }: { userId: string; money: (n: number) => string; date: (ms: number) => string }) {
  const t = useTranslations("plus");
  const until = usePlusUntil();
  const [product, setProduct] = useState<Product>("month");
  const [operator, setOperator] = useState<Operator>("mtn");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState<Stage>({ kind: "choose" });
  const billing = useRef<Billing | null>(null);
  const load = async () => (billing.current ??= await import("@/lib/billing"));

  // Back on the page with a payment still waiting: carry on checking it.
  useEffect(() => {
    void load().then(async (b) => {
      const pending = await b.getPending();
      if (pending) setStage({ kind: "waiting", pending, slow: Date.now() - pending.startedAt > WAIT_MS });
    });
  }, []);

  const check = useCallback(
    async (reference: string) => {
      const b = await load();
      try {
        const r = await b.checkPayment(userId, reference);
        if (r === "paid") setStage({ kind: "paid" });
        if (r === "failed") setStage({ kind: "failed" });
        return r;
      } catch {
        return "pending" as const; // offline for a moment: try again on the next round
      }
    },
    [userId],
  );

  const waiting = stage.kind === "waiting" && !stage.slow ? stage.pending : null;
  useEffect(() => {
    if (!waiting) return;
    let live = true;
    const timer = setInterval(async () => {
      if (Date.now() - waiting.startedAt > WAIT_MS) {
        clearInterval(timer);
        if (live) setStage({ kind: "waiting", pending: waiting, slow: true });
        return;
      }
      if ((await check(waiting.reference)) !== "pending") clearInterval(timer);
    }, CHECK_EVERY_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [waiting, check]);

  const pay = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!normalisePhone(phone)) return setError(t("errors.phone"));
    setBusy(true);
    try {
      const pending = await (await load()).startPayment(product, operator, phone);
      setStage({ kind: "waiting", pending, slow: false });
    } catch (err) {
      const code = (err as { code?: string }).code ?? "failed";
      setError(t(`errors.${code}` as "errors.failed"));
    } finally {
      setBusy(false);
    }
  };

  const again = async () => {
    await (await load()).clearPending();
    setStage({ kind: "choose" });
  };

  if (stage.kind === "paid") {
    return (
      <section role="status" className="flex flex-col gap-3 rounded-[20px] bg-inverse p-5 text-on-inverse">
        <h2 className="m-0 font-display text-2xl font-bold">{t("paidTitle")}</h2>
        <p className="m-0 text-[15px] leading-[22px]">{t("paidBody", { date: date(until) })}</p>
      </section>
    );
  }

  if (stage.kind === "waiting") {
    const { pending, slow } = stage;
    return (
      <section role="status" aria-busy={!slow} className="flex flex-col gap-3 rounded-[20px] border border-line bg-surface p-5">
        <h2 className="m-0 font-display text-xl font-bold">{t("waitingTitle")}</h2>
        <p className="m-0 text-[15px] leading-[22px]">{t("waitingBody", { amount: money(PRODUCTS[pending.product].amount) })}</p>
        <p className="m-0 text-sm leading-5 text-muted">{t(`noPrompt.${pending.operator}`)}</p>
        {slow && <Note>{t("slow")}</Note>}
        <div className="flex flex-wrap gap-2">
          {slow && (
            <button type="button" className={cx(btn.primary, "h-12 text-[15px]")} onClick={() => void check(pending.reference)}>
              {t("checkAgain")}
            </button>
          )}
          <button type="button" className={btn.ghost} onClick={() => void again()}>
            {t("startOver")}
          </button>
        </div>
      </section>
    );
  }

  return (
    <form onSubmit={pay} noValidate className="flex flex-col gap-5">
      {stage.kind === "failed" && <Note>{t("failed")}</Note>}
      <div className="flex flex-col gap-2">
        <p className="m-0 text-sm font-semibold">{t("choose")}</p>
        <Segmented
          label={t("choose")}
          size="lg"
          value={product}
          onChange={setProduct}
          options={ORDER.map((p) => ({
            value: p,
            label: (
              <span className="flex flex-col gap-0.5">
                <span>{t(`products.${p}`)}</span>
                <span className="font-display text-base">{money(PRODUCTS[p].amount)}</span>
              </span>
            ),
          }))}
        />
        <p className="m-0 text-[13px] leading-[18px] text-muted">
          {product === "exam_pass" && `${t("examPassHint")} `}
          {product === "month" &&
            `${t("monthHint", {
              weeks: money(4 * PRODUCTS.week.amount),
              saved: money(4 * PRODUCTS.week.amount - PRODUCTS.month.amount),
            })} `}
          {until > Date.now() ? t("addsOn", { date: date(until) }) : t("noRenewal")}
        </p>
      </div>

      <Field label={t("phone")} htmlFor="pay-phone" hint={t("phoneHint")} error={error}>
        <input
          id="pay-phone"
          type="tel"
          inputMode="tel"
          autoComplete="tel-national"
          placeholder="6 70 00 00 00"
          className={inputCls}
          value={phone}
          aria-invalid={error === t("errors.phone")}
          onChange={(e) => {
            setPhone(e.target.value);
            setError(null);
            const guess = guessOperator(e.target.value);
            if (guess) setOperator(guess);
          }}
        />
      </Field>

      <div className="flex flex-col gap-2">
        <p className="m-0 text-sm font-semibold">{t("network")}</p>
        <Segmented label={t("network")} value={operator} onChange={setOperator} options={(["mtn", "orange"] as const).map((o) => ({ value: o, label: t(`operators.${o}`) }))} />
      </div>

      <button type="submit" disabled={busy} className={btn.primary}>
        {busy ? t("sending") : t("pay", { amount: money(PRODUCTS[product].amount) })}
      </button>
      <p className="m-0 text-[13px] leading-[18px] text-muted">{t("privacy")}</p>
    </form>
  );
}

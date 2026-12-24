/**
 * Payments for Plus (SPEC §11.5). These requests reach this function:
 * - `start` (signed in): records the payment, then Notch Pay sends an approval prompt to the student's phone.
 * - `check` (signed in): the app asks every few seconds whether the student has approved.
 * - Notch Pay's webhook (no account, signed with the webhook secret): tells us a payment changed.
 * - `trial` (signed in): the free Plus trial, once per account, while TRIAL=1 (and Plus isn't open to all).
 * - `plan` (signed in): the app synced a class, deadline or setting; the student's reminders are worked out again.
 * Whatever the request, the payment's status is read back from Notch Pay before Plus is given.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { isOperator, isProduct, normalisePhone, plusUntil, plusWindow, PRODUCTS, trialId, trialWindow } from "@timetable/core";
import { NotchPayError, type NotchPay, type Tx } from "./notchpay";
import type { Payment, Store } from "./store";
import type { PushSubscriptionRow } from "./reminders";

/** Devices a student turned reminders on for (`push_subscriptions`): only this function writes them. */
export interface Subscriptions {
  save(row: PushSubscriptionRow & { createdAt: number }): Promise<void>;
  /** Only the student's own. */
  remove(userId: string, id: string): Promise<void>;
}

export interface Deps {
  notch: NotchPay | null;
  subscriptions?: Subscriptions;
  /** Plans the student's reminders again (after their app synced a change). Absent: reminders aren't set up. */
  planReminders?: (userId: string) => Promise<void>;
  webhookSecret: string;
  store: Store;
  /** TRIAL=1 and PLUS_FOR_ALL empty: new students get the free trial. */
  trial?: boolean;
  now: () => number;
  log: (msg: string) => void;
}

export interface Request {
  userId: string | undefined;
  headers: Record<string, string | undefined>;
  bodyText: string;
}
export interface Answer {
  status: number;
  body: object;
}

const json = (status: number, body: object): Answer => ({ status, body });
const DESCRIPTION = { week: "Preptablo Plus, 1 week", month: "Preptablo Plus, 1 month", exam_pass: "Preptablo exam pass, 6 weeks" } as const;

export const newReference = () => `pt_${randomBytes(16).toString("hex")}`;

/**
 * The outside timer (cron-job.org on the free plan, whose own schedules can't run every minute) sends
 * the header x-cron-secret: CRON_SECRET. Compared in constant time; no secret set means no timer.
 */
export function cronOk(header: string | undefined, secret: string): boolean {
  if (!header || secret.length < 16) return false;
  const a = createHash("sha256").update(header).digest();
  const b = createHash("sha256").update(secret).digest();
  return timingSafeEqual(a, b);
}

export function signatureOk(bodyText: string, signature: string | undefined, secret: string): boolean {
  if (!signature || !secret) return false;
  const want = createHmac("sha256", secret).update(bodyText).digest();
  const got = Buffer.from(signature.trim(), "hex");
  return got.length === want.length && timingSafeEqual(got, want);
}

/** A device's id: from its push endpoint, so subscribing twice keeps one row. */
export const subscriptionId = (endpoint: string) => `ps_${createHash("sha256").update(endpoint).digest("hex").slice(0, 33)}`;

export async function handle(req: Request, d: Deps): Promise<Answer> {
  const signature = req.headers["x-notch-signature"];
  if (signature !== undefined) return webhook(req.bodyText, signature, d);
  if (!req.userId) return json(401, { error: "unauthorized" });

  let body: Record<string, unknown>;
  try {
    body = JSON.parse(req.bodyText) as Record<string, unknown>;
  } catch {
    return json(400, { error: "bad_request" });
  }
  if (body.action === "subscribe" || body.action === "unsubscribe") return subscription(req.userId, body, d);
  if (body.action === "trial") return trial(req.userId, d);
  if (body.action === "plan") {
    if (d.planReminders) await d.planReminders(req.userId);
    return json(200, { ok: true });
  }
  if (!d.notch) return json(503, { error: "not_set_up" });
  if (body.action === "start") return start(req.userId, body, d, d.notch);
  if (body.action === "check" && typeof body.reference === "string") return check(req.userId, body.reference, d, d.notch);
  return json(400, { error: "bad_request" });
}

/**
 * The free trial, from the first time the app asks after sign-in. Asking again changes nothing: the row id is
 * the student's (trialId), so each account gets one trial, ever. Answers when Plus ends either way.
 */
async function trial(userId: string, d: Deps): Promise<Answer> {
  if (!d.trial) return json(200, { trial: "off" });
  const now = d.now();
  if (await d.store.createEntitlement(trialId(userId), userId, { ...trialWindow(now), source: "trial" })) d.log(`trial started for ${userId}`);
  return json(200, { trial: "on", plusUntil: plusUntil(await d.store.entitlements(userId, now), now) });
}

async function subscription(userId: string, body: Record<string, unknown>, d: Deps): Promise<Answer> {
  if (!d.subscriptions) return json(503, { error: "not_set_up" });
  const s = body.subscription as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | undefined;
  const endpoint = s?.endpoint;
  if (typeof endpoint !== "string" || !/^https:\/\/[^\s]{10,1000}$/.test(endpoint)) return json(400, { error: "bad_request" });
  const id = subscriptionId(endpoint);
  if (body.action === "unsubscribe") {
    await d.subscriptions.remove(userId, id);
    return json(200, { ok: true });
  }
  const { p256dh, auth } = s?.keys ?? {};
  if (typeof p256dh !== "string" || typeof auth !== "string" || p256dh.length > 200 || auth.length > 64) return json(400, { error: "bad_request" });
  await d.subscriptions.save({ id, userId, endpoint, p256dh, auth, createdAt: d.now() });
  // The student's next reminders, without waiting for the hourly plan.
  await d.planReminders?.(userId).catch((e: unknown) => d.log(`plan failed for ${userId}: ${e instanceof Error ? e.message : String(e)}`));
  return json(200, { ok: true });
}

async function start(userId: string, body: Record<string, unknown>, d: Deps, notch: NotchPay): Promise<Answer> {
  const phone = typeof body.phone === "string" ? normalisePhone(body.phone) : null;
  if (!isProduct(body.product) || !isOperator(body.operator)) return json(400, { error: "bad_request" });
  if (!phone) return json(400, { error: "phone" });
  const product = body.product;
  const payment: Payment = {
    id: newReference(),
    userId,
    product,
    operator: body.operator,
    amount: PRODUCTS[product].amount,
    status: "pending",
    createdAt: d.now(),
    paidAt: null,
    providerRef: null,
  };
  await d.store.createPayment(payment);
  try {
    const providerRef = await notch.charge({ reference: payment.id, amount: payment.amount, phone, operator: payment.operator, description: DESCRIPTION[product] });
    await d.store.setPayment(payment.id, { providerRef });
  } catch (e) {
    await d.store.setPayment(payment.id, { status: "failed" });
    d.log(`charge failed for ${payment.id}: ${e instanceof Error ? e.message : String(e)}`);
    const problem = chargeProblem(e);
    return json(problem === "provider" ? 502 : 400, { error: problem });
  }
  return json(200, { reference: payment.id, status: "pending" });
}

/**
 * What to tell the student when Notch Pay won't start a payment. Only a number it rejects is the student's to
 * fix: "network" when it belongs to the other network ("Invalid CM Orange Money"), "number" when it isn't a
 * mobile money number at all. Anything else is ours or Notch Pay's: try again later.
 */
export function chargeProblem(e: unknown): "network" | "number" | "provider" {
  if (!(e instanceof NotchPayError) || e.status !== 422 || !e.fields.some((f) => /phone|customer/.test(f))) return "provider";
  return /invalid cm (mtn|orange)/i.test(e.message) ? "network" : "number";
}

async function check(userId: string, reference: string, d: Deps, notch: NotchPay): Promise<Answer> {
  const payment = await d.store.getPayment(reference);
  if (!payment || payment.userId !== userId) return json(404, { error: "not_found" });
  if (payment.status !== "pending") return json(200, await result(payment, d));
  if (!payment.providerRef) return json(200, { status: "pending" });
  let tx: Tx;
  try {
    tx = await notch.get(payment.providerRef);
  } catch (e) {
    d.log(`status check failed for ${reference}: ${e instanceof Error ? e.message : String(e)}`);
    return json(200, { status: "pending" });
  }
  return json(200, await result(await settle(payment, tx, d), d));
}

async function webhook(bodyText: string, signature: string, d: Deps): Promise<Answer> {
  if (!signatureOk(bodyText, signature, d.webhookSecret)) return json(401, { error: "signature" });
  let data: { reference?: unknown; merchant_reference?: unknown; trxref?: unknown } | undefined;
  try {
    data = (JSON.parse(bodyText) as { data?: typeof data }).data;
  } catch {
    return json(400, { error: "bad_request" });
  }
  // Ours is the merchant reference; Notch Pay's own ("trx.…") is in `reference`.
  const ours = [data?.merchant_reference, data?.trxref].find((r): r is string => typeof r === "string" && r.startsWith("pt_"));
  // Events about other things (transfers…) or other shops' payments: nothing to do, but say so politely.
  const payment = ours ? await d.store.getPayment(ours) : null;
  if (!payment || payment.status !== "pending" || !d.notch) return json(200, { ok: true });
  // Trust the API, not the message: ask Notch Pay what happened. A failure here is retried by Notch Pay.
  const theirs = payment.providerRef ?? (typeof data?.reference === "string" ? data.reference : null);
  if (!theirs) return json(200, { ok: true });
  await settle(payment, await d.notch.get(theirs), d);
  return json(200, { ok: true });
}

/** Applies Notch Pay's answer to a pending payment. Safe to run twice: the entitlement has the payment's id. */
export async function settle(payment: Payment, tx: Tx, d: Deps): Promise<Payment> {
  if (tx.status === "complete") {
    if ((tx.merchant_reference ?? tx.trxref) !== payment.id || tx.currency !== "XAF" || Number(tx.amount) < payment.amount) {
      d.log(`payment ${payment.id} doesn't match Notch Pay's: ${tx.amount} ${tx.currency}`);
      return payment;
    }
    const now = d.now();
    const window = plusWindow(payment.product, now, plusUntil(await d.store.entitlements(payment.userId, now), now));
    if (await d.store.createEntitlement(payment.id, payment.userId, { ...window, source: "purchase" })) {
      d.log(`payment ${payment.id} paid: ${payment.product}`);
    }
    await d.store.setPayment(payment.id, { status: "paid", paidAt: now });
    return { ...payment, status: "paid", paidAt: now };
  }
  if (tx.status === "failed" || tx.status === "canceled" || tx.status === "expired") {
    await d.store.setPayment(payment.id, { status: "failed" });
    return { ...payment, status: "failed" };
  }
  return payment;
}

async function result(payment: Payment, d: Deps) {
  if (payment.status !== "paid") return { status: payment.status };
  const now = d.now();
  return { status: "paid", plusUntil: plusUntil(await d.store.entitlements(payment.userId, now), now) };
}

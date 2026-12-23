import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { handle, signatureOk, type Deps } from "../src/handler";
import { NotchPayError, type NotchPay, type Tx } from "../src/notchpay";
import type { Entitlement, Payment, Store } from "../src/store";

const DAY = 86_400_000;
const NOW = 1_000 * DAY;
const SECRET = "hsk_test_secret";

function memoryStore() {
  const payments = new Map<string, Payment>();
  const ents = new Map<string, Entitlement & { userId: string; source: string }>();
  const store: Store = {
    async createPayment(p) {
      payments.set(p.id, { ...p });
    },
    async getPayment(id) {
      const p = payments.get(id);
      return p ? { ...p } : null;
    },
    async setPayment(id, patch) {
      Object.assign(payments.get(id)!, patch);
    },
    async entitlements(userId, now) {
      return [...ents.values()].filter((e) => e.userId === userId && e.expiresAt > now);
    },
    async createEntitlement(id, userId, e) {
      if (ents.has(id)) return false;
      ents.set(id, { userId, startsAt: e.startsAt, expiresAt: e.expiresAt, source: e.source });
      return true;
    },
  };
  return { store, payments, ents };
}

/** Like Notch Pay: it names each payment itself and finds it only by that name. */
const theirs = (ours: string) => `trx.test_${ours.slice(3)}`;

function fakeNotch() {
  const txs = new Map<string, Tx>();
  const charges: Parameters<NotchPay["charge"]>[0][] = [];
  let refuse: NotchPayError | null = null;
  const notch: NotchPay = {
    async charge(p) {
      if (refuse) throw refuse;
      charges.push(p);
      txs.set(theirs(p.reference), { reference: theirs(p.reference), merchant_reference: p.reference, trxref: p.reference, amount: p.amount, currency: "XAF", status: "processing" });
      return theirs(p.reference);
    },
    async get(ref) {
      const t = txs.get(ref);
      if (!t) throw new NotchPayError(404, "not found");
      return { ...t };
    },
  };
  return { notch, txs, charges, refuseWith: (e: NotchPayError) => (refuse = e) };
}

let mem: ReturnType<typeof memoryStore>;
let np: ReturnType<typeof fakeNotch>;
let d: Deps;
let now: number;
beforeEach(() => {
  mem = memoryStore();
  np = fakeNotch();
  now = NOW;
  d = { notch: np.notch, webhookSecret: SECRET, store: mem.store, now: () => now, log: () => {} };
});

const ask = (userId: string | undefined, body: object) => handle({ userId, headers: {}, bodyText: JSON.stringify(body) }, d);
const hook = (body: object, secret = SECRET) => {
  const text = JSON.stringify(body);
  return handle({ userId: undefined, headers: { "x-notch-signature": createHmac("sha256", secret).update(text).digest("hex") }, bodyText: text }, d);
};
const startWeek = async (user = "u1") => {
  const a = await ask(user, { action: "start", product: "week", operator: "mtn", phone: "6 70 00 00 00" });
  expect(a.status).toBe(200);
  return (a.body as { reference: string }).reference;
};
const complete = (ref: string) => np.txs.set(theirs(ref), { ...np.txs.get(theirs(ref))!, status: "complete" });

describe("billing", () => {
  it("starts a payment: the right amount and channel, the number as Notch Pay wants it", async () => {
    const ref = await startWeek();
    expect(np.charges).toEqual([{ reference: ref, amount: 700, phone: "+237670000000", operator: "mtn", description: "Preptablo Plus, 1 week" }]);
    expect(mem.payments.get(ref)).toMatchObject({ userId: "u1", product: "week", amount: 700, status: "pending", providerRef: `trx.test_${ref.slice(3)}` });
  });

  it("refuses strangers, bad numbers and unknown products", async () => {
    expect((await ask(undefined, { action: "start", product: "week", operator: "mtn", phone: "670000000" })).status).toBe(401);
    expect(await ask("u1", { action: "start", product: "week", operator: "mtn", phone: "1234" })).toEqual({ status: 400, body: { error: "phone" } });
    expect((await ask("u1", { action: "start", product: "year", operator: "mtn", phone: "670000000" })).status).toBe(400);
    expect((await ask("u1", { action: "start", product: "week", operator: "nexttel", phone: "670000000" })).status).toBe(400);
    expect(np.charges).toHaveLength(0);
  });

  it("says what was wrong when Notch Pay turns a payment down, and marks it failed", async () => {
    const start = () => ask("u1", { action: "start", product: "week", operator: "orange", phone: "670000000" });
    // As Notch Pay answers (sandbox, 2026-12-15).
    np.refuseWith(new NotchPayError(422, "Invalid CM Orange Money", ["phone"]));
    expect(await start()).toEqual({ status: 400, body: { error: "network" } });
    expect([...mem.payments.values()][0]!.status).toBe("failed");
    np.refuseWith(new NotchPayError(422, "The phone field must be a valid number. (and 1 more error)", ["customer", "customer.phone"]));
    expect(await start()).toEqual({ status: 400, body: { error: "number" } });
    // Not the student's to fix: our request, or Notch Pay down.
    np.refuseWith(new NotchPayError(404, "Payment Not Found"));
    expect(await start()).toEqual({ status: 502, body: { error: "provider" } });
    np.refuseWith(new NotchPayError(422, "The amount field is required.", ["amount"]));
    expect((await start()).body).toEqual({ error: "provider" });
    np.refuseWith(new NotchPayError(500, "down"));
    expect((await start()).body).toEqual({ error: "provider" });
  });

  it("gives Plus once the student approves, seen by the app's check", async () => {
    const ref = await startWeek();
    expect((await ask("u1", { action: "check", reference: ref })).body).toEqual({ status: "pending" });
    complete(ref);
    expect((await ask("u1", { action: "check", reference: ref })).body).toEqual({ status: "paid", plusUntil: NOW + 7 * DAY });
    // Asking again changes nothing.
    expect((await ask("u1", { action: "check", reference: ref })).body).toEqual({ status: "paid", plusUntil: NOW + 7 * DAY });
    expect(mem.ents.size).toBe(1);
  });

  it("a second purchase adds its time after the first", async () => {
    const a = await startWeek();
    complete(a);
    await ask("u1", { action: "check", reference: a });
    const b = (await ask("u1", { action: "start", product: "month", operator: "orange", phone: "690000000" })).body as { reference: string };
    complete(b.reference);
    now += DAY;
    expect((await ask("u1", { action: "check", reference: b.reference })).body).toEqual({ status: "paid", plusUntil: NOW + 37 * DAY });
  });

  it("only the student who paid can check a payment", async () => {
    const ref = await startWeek();
    expect((await ask("u2", { action: "check", reference: ref })).status).toBe(404);
  });

  it("a refused or abandoned payment gives nothing", async () => {
    const ref = await startWeek();
    np.txs.set(theirs(ref), { ...np.txs.get(theirs(ref))!, status: "canceled" });
    expect((await ask("u1", { action: "check", reference: ref })).body).toEqual({ status: "failed" });
    expect(mem.ents.size).toBe(0);
  });

  it("never gives Plus for less than the price", async () => {
    const ref = await startWeek();
    np.txs.set(theirs(ref), { reference: theirs(ref), merchant_reference: ref, amount: 100, currency: "XAF", status: "complete" });
    expect((await ask("u1", { action: "check", reference: ref })).body).toEqual({ status: "pending" });
    expect(mem.ents.size).toBe(0);
  });

  it("the webhook gives Plus, but only with Notch Pay's signature and its confirmation", async () => {
    const ref = await startWeek();
    const event = { id: "evt_1", type: "payment.complete", data: { reference: theirs(ref), merchant_reference: ref, trxref: ref, amount: 700, currency: "XAF", status: "complete" } };
    // A forged message: wrong signature.
    expect((await hook(event, "guess")).status).toBe(401);
    // Signed, but Notch Pay says it isn't complete: nothing.
    expect((await hook(event)).status).toBe(200);
    expect(mem.ents.size).toBe(0);
    complete(ref);
    expect((await hook(event)).status).toBe(200);
    expect(mem.payments.get(ref)!.status).toBe("paid");
    // Sent again (Notch Pay retries): still one.
    await hook(event);
    expect(mem.ents.size).toBe(1);
    // Someone else's reference: fine, nothing done.
    expect((await hook({ ...event, data: { reference: "trx.other", merchant_reference: "other" } })).status).toBe(200);
  });

  it("checks signatures as hex HMAC-SHA256 of the raw body", () => {
    const body = '{"a":1}';
    const sig = createHmac("sha256", "k").update(body).digest("hex");
    expect(signatureOk(body, sig, "k")).toBe(true);
    expect(signatureOk(body + " ", sig, "k")).toBe(false);
    expect(signatureOk(body, sig, "")).toBe(false);
    expect(signatureOk(body, "zz", "k")).toBe(false);
  });

  it("says so when Notch Pay keys aren't set", async () => {
    d.notch = null;
    expect((await ask("u1", { action: "start", product: "week", operator: "mtn", phone: "670000000" })).body).toEqual({ error: "not_set_up" });
  });
});

describe("free trial", () => {
  it("does nothing while the trial is switched off", async () => {
    expect(await ask("u1", { action: "trial" })).toEqual({ status: 200, body: { trial: "off" } });
    expect(mem.ents.size).toBe(0);
  });

  it("gives 30 days of Plus once per account, even when asked again later", async () => {
    d.trial = true;
    expect(await ask("u1", { action: "trial" })).toEqual({ status: 200, body: { trial: "on", plusUntil: NOW + 30 * DAY } });
    now = NOW + 5 * DAY;
    expect(await ask("u1", { action: "trial" })).toEqual({ status: 200, body: { trial: "on", plusUntil: NOW + 30 * DAY } });
    now = NOW + 40 * DAY;
    expect(await ask("u1", { action: "trial" })).toEqual({ status: 200, body: { trial: "on", plusUntil: 0 } });
    expect([...mem.ents.values()]).toEqual([{ userId: "u1", startsAt: NOW, expiresAt: NOW + 30 * DAY, source: "trial" }]);
  });

  it("needs an account, and works without payment keys", async () => {
    d.trial = true;
    d.notch = null;
    expect((await ask(undefined, { action: "trial" })).status).toBe(401);
    expect((await ask("u2", { action: "trial" })).status).toBe(200);
  });

  it("a purchase during the trial starts when the trial ends", async () => {
    d.trial = true;
    await ask("u1", { action: "trial" });
    const ref = await startWeek();
    complete(ref);
    expect(await ask("u1", { action: "check", reference: ref })).toEqual({ status: 200, body: { status: "paid", plusUntil: NOW + 37 * DAY } });
  });
});

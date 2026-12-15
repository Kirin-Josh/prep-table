/** The few Notch Pay calls we need (developer.notchpay.co/api-reference). Payment endpoints take the public key. */
import type { Operator } from "@timetable/core";

const API = "https://api.notchpay.co";

export type TxStatus = "pending" | "processing" | "complete" | "failed" | "canceled" | "expired";
export interface Tx {
  /** Notch Pay's own reference ("trx.…"): the only one its API finds a payment by. */
  reference: string;
  /** Ours (pt_…), given when the payment was created. */
  merchant_reference?: string;
  trxref?: string;
  amount: number;
  currency: string;
  status: TxStatus;
}

export interface NotchPay {
  /** Creates the payment, then asks the network to send the approval prompt to the phone. Returns Notch Pay's reference. */
  charge(p: { reference: string; amount: number; phone: string; operator: Operator; description: string }): Promise<string>;
  /** By Notch Pay's reference. */
  get(notchReference: string): Promise<Tx>;
}

export class NotchPayError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** The fields Notch Pay found wrong (422), e.g. "phone", "customer.phone". */
    readonly fields: string[] = [],
  ) {
    super(message);
    this.name = "NotchPayError";
  }
}

export function notchPay(publicKey: string, fetcher: typeof fetch = fetch, base = API): NotchPay {
  const call = async (method: string, path: string, body?: object) => {
    const res = await fetcher(`${base}${path}`, {
      method,
      headers: { Authorization: publicKey, "Content-Type": "application/json", Accept: "application/json" },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(12_000),
    });
    const json = (await res.json().catch(() => ({}))) as { message?: string; transaction?: Tx; errors?: Record<string, unknown> };
    if (!res.ok) throw new NotchPayError(res.status, json.message ?? `HTTP ${res.status}`, Object.keys(json.errors ?? {}));
    return json;
  };
  return {
    async charge({ reference, amount, phone, operator, description }) {
      const created = await call("POST", "/payments", { amount, currency: "XAF", customer: { phone }, reference, description });
      const theirs = created.transaction?.reference;
      if (!theirs) throw new NotchPayError(502, "no reference");
      await call("POST", `/payments/${encodeURIComponent(theirs)}`, { channel: `cm.${operator}`, data: { phone } });
      return theirs;
    },
    async get(reference) {
      const { transaction } = await call("GET", `/payments/${encodeURIComponent(reference)}`);
      if (!transaction) throw new NotchPayError(502, "no transaction");
      return transaction;
    },
  };
}

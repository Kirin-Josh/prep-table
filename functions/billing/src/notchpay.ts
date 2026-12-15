/** The few Notch Pay calls we need (developer.notchpay.co/api-reference). Payment endpoints take the public key. */
import type { Operator } from "@timetable/core";

const API = "https://api.notchpay.co";

export type TxStatus = "pending" | "processing" | "complete" | "failed" | "canceled" | "expired";
export interface Tx {
  reference: string;
  amount: number;
  currency: string;
  status: TxStatus;
}

export interface NotchPay {
  /** Creates the payment, then asks the network to send the approval prompt to the phone. */
  charge(p: { reference: string; amount: number; phone: string; operator: Operator; description: string }): Promise<void>;
  get(reference: string): Promise<Tx>;
}

export class NotchPayError extends Error {
  constructor(
    readonly status: number,
    message: string,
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
    const json = (await res.json().catch(() => ({}))) as { message?: string; transaction?: Tx };
    if (!res.ok) throw new NotchPayError(res.status, json.message ?? `HTTP ${res.status}`);
    return json;
  };
  return {
    async charge({ reference, amount, phone, operator, description }) {
      await call("POST", "/payments", { amount, currency: "XAF", customer: { phone }, reference, description });
      await call("POST", `/payments/${encodeURIComponent(reference)}`, { channel: `cm.${operator}`, data: { phone } });
    },
    async get(reference) {
      const { transaction } = await call("GET", `/payments/${encodeURIComponent(reference)}`);
      if (!transaction) throw new NotchPayError(502, "no transaction");
      return transaction;
    },
  };
}

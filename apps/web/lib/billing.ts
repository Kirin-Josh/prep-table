/**
 * The app's side of payments (SPEC §11.5): asks the `billing` function to start a Mobile Money payment,
 * then to check it until the student has approved it on their phone. Loaded only by /plus.
 */
import type { Operator, Product } from "@timetable/core";
import { appwrite, errorInfo } from "./appwrite/client";
import { db } from "./db/db";
import { savePlusUntil } from "./plan";

const FUNCTION_ID = "billing";

export type PayError = "phone" | "number" | "network" | "provider" | "notSignedIn" | "offline" | "notSetUp" | "failed";
export class PayFailure extends Error {
  constructor(readonly code: PayError) {
    super(code);
  }
}

const ERRORS: Record<string, PayError> = { phone: "phone", number: "number", network: "network", provider: "provider", unauthorized: "notSignedIn", not_set_up: "notSetUp" };

/** Asks the `billing` function (payments, and the devices reminders go to). */
export async function callBilling(body: object): Promise<Record<string, unknown>> {
  if (!navigator.onLine) throw new PayFailure("offline");
  const { mod, client } = await appwrite();
  let status: number;
  let text: string;
  try {
    const ex = await new mod.Functions(client).createExecution({
      functionId: FUNCTION_ID,
      body: JSON.stringify(body),
      async: false,
      method: mod.ExecutionMethod.POST,
      headers: { "content-type": "application/json" },
    });
    status = ex.responseStatusCode;
    text = ex.responseBody;
  } catch (e) {
    throw new PayFailure(errorInfo(e).code === 401 ? "notSignedIn" : navigator.onLine ? "provider" : "offline");
  }
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    // "failed" below
  }
  if (status !== 200) throw new PayFailure(ERRORS[String(json.error)] ?? "failed");
  return json;
}

/** A payment waiting for the student's approval, kept so leaving the page doesn't lose it. */
export interface Pending {
  reference: string;
  product: Product;
  operator: Operator;
  startedAt: number;
}

export const getPending = async () => ((await db.meta.get("payment"))?.value as Pending | undefined) ?? null;
export const clearPending = () => db.meta.delete("payment");

export async function startPayment(product: Product, operator: Operator, phone: string): Promise<Pending> {
  const { reference } = (await callBilling({ action: "start", product, operator, phone })) as { reference: string };
  const pending: Pending = { reference, product, operator, startedAt: Date.now() };
  await db.meta.put({ key: "payment", value: pending });
  return pending;
}

/** "pending" until the student approves (then "paid", and Plus is saved on this device) or it fails. */
export async function checkPayment(userId: string, reference: string): Promise<"pending" | "paid" | "failed"> {
  const r = (await callBilling({ action: "check", reference })) as { status: string; plusUntil?: number };
  if (r.status === "paid") {
    await savePlusUntil(userId, Number(r.plusUntil) || 0);
    await clearPending();
    return "paid";
  }
  if (r.status === "failed") {
    await clearPending();
    return "failed";
  }
  return "pending";
}

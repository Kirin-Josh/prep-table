import type { Operator, Product } from "@timetable/core";

export type PaymentStatus = "pending" | "paid" | "failed";
export interface Payment {
  id: string;
  userId: string;
  product: Product;
  operator: Operator;
  amount: number;
  status: PaymentStatus;
  createdAt: number;
  paidAt: number | null;
  /** Notch Pay's reference for it, once created there. */
  providerRef: string | null;
}
export interface Entitlement {
  startsAt: number;
  expiresAt: number;
}

/** Rows in `payments` and `entitlements`: the student reads their own, only this function writes. */
export interface Store {
  createPayment(p: Payment): Promise<void>;
  getPayment(id: string): Promise<Payment | null>;
  setPayment(id: string, patch: Partial<Pick<Payment, "status" | "paidAt" | "providerRef">>): Promise<void>;
  /** The student's entitlements that haven't ended. */
  entitlements(userId: string, now: number): Promise<Entitlement[]>;
  /**
   * One per payment, with the payment's id, or the trial's (trialId): false if it exists already (the payment
   * was settled twice, or the student had their trial).
   */
  createEntitlement(id: string, userId: string, e: Entitlement & { source: "purchase" | "trial" }): Promise<boolean>;
}

/** Plus products and payment rules (SPEC §11.5), shared by the app and the `billing` function. */
const DAY = 86_400_000;

export const PRODUCTS = {
  week: { amount: 700, days: 7 },
  month: { amount: 2000, days: 30 },
  exam_pass: { amount: 2500, days: 42 },
} as const;
export type Product = keyof typeof PRODUCTS;
export const isProduct = (p: unknown): p is Product => typeof p === "string" && Object.hasOwn(PRODUCTS, p);

/** The two Mobile Money networks taken. */
export type Operator = "mtn" | "orange";
export const isOperator = (o: unknown): o is Operator => o === "mtn" || o === "orange";

/**
 * A Cameroonian mobile number as "+2376XXXXXXXX", or null. Takes "6 70 00 00 00", "670000000",
 * "+237 670 000 000", "00237…" and "237…".
 */
export function normalisePhone(input: string): string | null {
  let digits = input.replace(/[\s.\-()]/g, "");
  if (digits.startsWith("+")) digits = digits.slice(1);
  else if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.length === 12 && digits.startsWith("237")) digits = digits.slice(3);
  return /^6\d{8}$/.test(digits) ? `+237${digits}` : null;
}

/**
 * The network a number most likely belongs to, to preselect it; the student can change it
 * (numbers move between networks). MTN: 67, 650–654, 680–684. Orange: 69, 655–659, 640, 685–689.
 */
export function guessOperator(phone: string): Operator | null {
  const n = normalisePhone(phone);
  if (!n) return null;
  const two = n.slice(4, 6);
  const three = Number(n.slice(4, 7));
  if (two === "67" || (three >= 650 && three <= 654) || (three >= 680 && three <= 684)) return "mtn";
  if (two === "69" || (three >= 655 && three <= 659) || three === 640 || (three >= 685 && three <= 689)) return "orange";
  return null;
}

/** A new purchase starts when the current Plus ends, so nothing already paid for is lost. */
export function plusWindow(product: Product, now: number, plusUntil: number): { startsAt: number; expiresAt: number } {
  const startsAt = Math.max(now, plusUntil);
  return { startsAt, expiresAt: startsAt + PRODUCTS[product].days * DAY };
}

/** The free Plus trial: once per account, from sign-up (or from the day it is switched on, for older accounts). */
export const TRIAL_DAYS = 30;
/** The trial's entitlement row id: one per student, so asking twice never gives two trials. */
export const trialId = (userId: string) => `trial_${userId}`;
export function trialWindow(now: number): { startsAt: number; expiresAt: number } {
  return { startsAt: now, expiresAt: now + TRIAL_DAYS * DAY };
}

/** The end of Plus from a student's entitlements (0 when none is current). Back-to-back ones count as one. */
export function plusUntil(entitlements: { startsAt: number; expiresAt: number }[], now: number): number {
  let until = 0;
  for (const e of [...entitlements].sort((a, b) => a.startsAt - b.startsAt)) {
    if (e.expiresAt <= now) continue;
    if (e.startsAt <= Math.max(now, until)) until = Math.max(until, e.expiresAt);
  }
  return until;
}

import { describe, expect, it } from "vitest";
import { guessOperator, isProduct, normalisePhone, plusUntil, plusWindow, PRODUCTS } from "../src/billing";

const DAY = 86_400_000;

describe("billing", () => {
  it("has the prices on the website", () => {
    expect(PRODUCTS).toEqual({ week: { amount: 700, days: 7 }, month: { amount: 2000, days: 30 }, exam_pass: { amount: 2500, days: 42 } });
    expect(isProduct("month")).toBe(true);
    expect(isProduct("toString")).toBe(false);
  });

  it("reads Cameroonian mobile numbers however they are typed", () => {
    for (const s of ["670000000", "6 70 00 00 00", "+237 670 000 000", "00237670000000", "237670000000", "670-00-00-00"]) expect(normalisePhone(s)).toBe("+237670000000");
    for (const s of ["", "67000000", "6700000000", "222000000", "+33612345678", "abc"]) expect(normalisePhone(s)).toBeNull();
  });

  it("guesses the network", () => {
    expect(guessOperator("670000000")).toBe("mtn");
    expect(guessOperator("652000000")).toBe("mtn");
    expect(guessOperator("681000000")).toBe("mtn");
    expect(guessOperator("690000000")).toBe("orange");
    expect(guessOperator("656000000")).toBe("orange");
    expect(guessOperator("640000000")).toBe("orange");
    expect(guessOperator("660000000")).toBeNull();
  });

  it("adds a purchase after the current Plus", () => {
    const now = 1_000 * DAY;
    expect(plusWindow("week", now, 0)).toEqual({ startsAt: now, expiresAt: now + 7 * DAY });
    expect(plusWindow("month", now, now + 3 * DAY)).toEqual({ startsAt: now + 3 * DAY, expiresAt: now + 33 * DAY });
    expect(plusWindow("exam_pass", now, now - DAY).expiresAt).toBe(now + 42 * DAY);
  });

  it("finds when Plus ends", () => {
    const now = 1_000 * DAY;
    expect(plusUntil([], now)).toBe(0);
    expect(plusUntil([{ startsAt: now - 10 * DAY, expiresAt: now - DAY }], now)).toBe(0);
    const a = { startsAt: now - DAY, expiresAt: now + 6 * DAY };
    const b = { startsAt: now + 6 * DAY, expiresAt: now + 36 * DAY };
    expect(plusUntil([b, a], now)).toBe(now + 36 * DAY);
    // Not started yet and not joined to a current one: not Plus now.
    expect(plusUntil([{ startsAt: now + DAY, expiresAt: now + 8 * DAY }], now)).toBe(0);
  });
});

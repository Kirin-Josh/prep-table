import { describe, expect, it } from "vitest";
import { aiPeriod, aiResetsOn } from "../src";

const at = (d: string) => Date.parse(`${d}Z`);

describe("AI allowance periods", () => {
  it("counts quizzes from Monday to Sunday, also across a new year", () => {
    expect(aiPeriod("quiz", at("2026-12-14T00:00:00"))).toBe("2026-12-14"); // a Monday
    expect(aiPeriod("quiz", at("2026-12-20T23:59:59"))).toBe("2026-12-14");
    expect(aiResetsOn("quiz", at("2026-12-20T23:59:59"))).toBe("2026-12-21");
    expect(aiPeriod("quiz", at("2027-01-01T12:00:00"))).toBe("2026-12-28");
    expect(aiResetsOn("quiz", at("2027-01-01T12:00:00"))).toBe("2027-01-04");
  });

  it("counts the others by the month", () => {
    expect(aiPeriod("snap", at("2026-12-31T23:59:59"))).toBe("2026-12");
    expect(aiResetsOn("snap", at("2026-12-31T23:59:59"))).toBe("2027-01-01");
  });
});

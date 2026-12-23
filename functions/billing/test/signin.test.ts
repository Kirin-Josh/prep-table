import { describe, expect, it } from "vitest";
import { codeRowId, CODES_PER_DAY, sendCode, verifyCode, type CodeRow, type SigninDeps } from "../src/signin";

function setup() {
  const rows = new Map<string, CodeRow>();
  const mails: { to: string; subject: string; text: string }[] = [];
  const users = new Map<string, string>();
  let now = Date.UTC(2026, 11, 18, 9);
  let code = "123456";
  let mailFails = false;
  const d: SigninDeps = {
    codes: { get: async (id) => (rows.has(id) ? { ...rows.get(id)! } : null), put: async (r) => void rows.set(r.id, { ...r }) },
    users: {
      findOrCreate: async (email) => {
        if (!users.has(email)) users.set(email, `u${users.size + 1}`);
        return users.get(email)!;
      },
      token: async (userId) => `secret-for-${userId}`,
    },
    mail: async (to, subject, text) => {
      if (mailFails) throw new Error("smtp down");
      mails.push({ to, subject, text });
    },
    now: () => now,
    log: () => {},
    newCode: () => code,
  };
  return {
    d,
    rows,
    mails,
    users,
    tick: (ms: number) => (now += ms),
    setCode: (c: string) => (code = c),
    failMail: (v: boolean) => (mailFails = v),
  };
}

describe("sign-in by emailed code", () => {
  it("emails a code, in French when asked, and the right code signs in once", async () => {
    const t = setup();
    expect((await sendCode({ email: " Ama@Example.com ", locale: "fr" }, t.d)).status).toBe(200);
    expect(t.mails[0]!.to).toBe("ama@example.com");
    expect(t.mails[0]!.subject).toBe("Ton code Preptablo : 123456");
    expect(t.mails[0]!.text).toContain("123456");
    // The code isn't stored as it is.
    expect(JSON.stringify([...t.rows.values()])).not.toContain("123456");

    const ok = await verifyCode({ email: "ama@example.com", code: "123 456" }, t.d);
    expect(ok).toEqual({ status: 200, body: { userId: "u1", secret: "secret-for-u1" } });
    expect((await verifyCode({ email: "ama@example.com", code: "123456" }, t.d)).body).toEqual({ error: "expired" });
  });

  it("refuses a bad address, and a wrong code 5 times at most", async () => {
    const t = setup();
    expect((await sendCode({ email: "nope" }, t.d)).body).toEqual({ error: "email" });
    await sendCode({ email: "a@b.co" }, t.d);
    for (let left = 4; left > 0; left--) expect((await verifyCode({ email: "a@b.co", code: "000000" }, t.d)).body).toEqual({ error: "wrong", left });
    expect((await verifyCode({ email: "a@b.co", code: "000000" }, t.d)).body).toEqual({ error: "expired" });
    // Even the right code is refused now.
    expect((await verifyCode({ email: "a@b.co", code: "123456" }, t.d)).body).toEqual({ error: "expired" });
  });

  it("a code lasts 10 minutes; a new one replaces it, after a minute's wait, 5 a day", async () => {
    const t = setup();
    await sendCode({ email: "a@b.co" }, t.d);
    expect((await sendCode({ email: "a@b.co" }, t.d)).body).toMatchObject({ error: "wait" });
    t.tick(11 * 60_000);
    expect((await verifyCode({ email: "a@b.co", code: "123456" }, t.d)).body).toEqual({ error: "expired" });

    t.setCode("654321");
    expect((await sendCode({ email: "a@b.co" }, t.d)).status).toBe(200);
    expect((await verifyCode({ email: "a@b.co", code: "123456" }, t.d)).body).toMatchObject({ error: "wrong" });
    expect((await verifyCode({ email: "a@b.co", code: "654321" }, t.d)).status).toBe(200);

    for (let i = 0; i < 3; i++) {
      t.tick(61_000);
      expect((await sendCode({ email: "a@b.co" }, t.d)).status).toBe(200);
    }
    t.tick(61_000);
    expect((await sendCode({ email: "a@b.co" }, t.d)).body).toEqual({ error: "tooMany" });
    t.tick(24 * 3600_000);
    expect((await sendCode({ email: "a@b.co" }, t.d)).status).toBe(200);
  });

  it("a mail that fails can be asked again at once; the day's total is capped", async () => {
    const t = setup();
    t.failMail(true);
    expect((await sendCode({ email: "a@b.co" }, t.d)).body).toEqual({ error: "mail" });
    t.failMail(false);
    expect((await sendCode({ email: "a@b.co" }, t.d)).status).toBe(200);

    const day = [...t.rows.values()].find((r) => r.id.startsWith("sc_day_"))!;
    t.rows.set(day.id, { ...day, sentToday: CODES_PER_DAY });
    expect((await sendCode({ email: "other@b.co" }, t.d)).body).toEqual({ error: "busy" });
    expect(codeRowId("a@b.co")).toMatch(/^sc_[0-9a-f]{33}$/);
  });
});

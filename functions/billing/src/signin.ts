/**
 * Sign-in by emailed code. Appwrite's own sign-in emails come from a shared server and often don't arrive, and
 * its custom sender needs a paid plan, so this function sends a 6-digit code from Preptable's Gmail instead.
 * - `sendCode` {email, locale}: emails a code that works for 10 minutes.
 * - `verifyCode` {email, code}: the right code gives a one-minute Appwrite token, which the app turns into a session.
 * Limits: one code a minute and 5 a day per address, CODES_PER_DAY for everyone, 5 tries per code.
 * Nobody signed in can call these, so nothing says whether an address has an account.
 */
import { createHash, randomInt, timingSafeEqual } from "node:crypto";

export const CODE_MINUTES = 10;
export const WAIT_SECONDS = 60;
export const PER_ADDRESS_A_DAY = 5;
export const CODES_PER_DAY = 400; // Gmail sends about 500 a day
export const TRIES = 5;

/** One row per address (`signin_codes`), and one per day for the count of all codes sent. */
export interface CodeRow {
  id: string;
  codeHash: string;
  expiresAt: number;
  tries: number;
  sentAt: number;
  day: string;
  sentToday: number;
}

export interface SigninDeps {
  codes: { get(id: string): Promise<CodeRow | null>; put(row: CodeRow): Promise<void> };
  users: {
    /** The account with this email, made the first time; marked verified, since the code proves the address. */
    findOrCreate(email: string): Promise<string>;
    /** A short-lived token's secret, for the app's createSession. */
    token(userId: string): Promise<string>;
  };
  mail(to: string, subject: string, text: string): Promise<void>;
  now(): number;
  log(msg: string): void;
  /** For tests. */
  newCode?(): string;
}

type Answer = { status: number; body: object };
const json = (status: number, body: object): Answer => ({ status, body });
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const codeRowId = (email: string) => `sc_${createHash("sha256").update(email).digest("hex").slice(0, 33)}`;
const hash = (id: string, code: string) => createHash("sha256").update(`${id}:${code}`).digest("hex");
const dayOf = (t: number) => new Date(t).toISOString().slice(0, 10).replaceAll("-", "");

function emailOf(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const e = v.trim().toLowerCase();
  return e.length <= 254 && EMAIL.test(e) ? e : null;
}

const TEXT = {
  en: (code: string) => ({
    subject: `Your Preptable code: ${code}`,
    text: `Your Preptable sign-in code is ${code}.\n\nType it in the app within ${CODE_MINUTES} minutes. If you didn't ask for it, ignore this email: nobody can sign in without the code.\n\nPreptable`,
  }),
  fr: (code: string) => ({
    subject: `Ton code Preptable : ${code}`,
    text: `Ton code de connexion Preptable est ${code}.\n\nSaisis-le dans l’app dans les ${CODE_MINUTES} minutes. Si tu ne l’as pas demandé, ignore cet e-mail : personne ne peut se connecter sans le code.\n\nPreptable`,
  }),
};

export async function sendCode(body: Record<string, unknown>, d: SigninDeps): Promise<Answer> {
  const email = emailOf(body.email);
  if (!email) return json(400, { error: "email" });
  const now = d.now();
  const day = dayOf(now);
  const id = codeRowId(email);
  const row = await d.codes.get(id);
  if (row && now - row.sentAt < WAIT_SECONDS * 1000) return json(429, { error: "wait", seconds: Math.ceil((row.sentAt + WAIT_SECONDS * 1000 - now) / 1000) });
  const sentToday = row?.day === day ? row.sentToday : 0;
  if (sentToday >= PER_ADDRESS_A_DAY) return json(429, { error: "tooMany" });
  const allId = `sc_day_${day}`;
  const all = await d.codes.get(allId);
  const allToday = all?.day === day ? all.sentToday : 0;
  if (allToday >= CODES_PER_DAY) {
    d.log(`sign-in codes: the daily limit of ${CODES_PER_DAY} is reached`);
    return json(503, { error: "busy" });
  }

  const code = d.newCode?.() ?? String(randomInt(0, 1_000_000)).padStart(6, "0");
  const next: CodeRow = { id, codeHash: hash(id, code), expiresAt: now + CODE_MINUTES * 60_000, tries: 0, sentAt: now, day, sentToday: sentToday + 1 };
  await d.codes.put(next);
  await d.codes.put({ id: allId, codeHash: "", expiresAt: 0, tries: 0, sentAt: now, day, sentToday: allToday + 1 });
  const { subject, text } = TEXT[body.locale === "fr" ? "fr" : "en"](code);
  try {
    await d.mail(email, subject, text);
  } catch (e) {
    d.log(`sign-in code not sent: ${e instanceof Error ? e.message : String(e)}`);
    await d.codes.put({ ...next, codeHash: "", sentAt: 0, sentToday }); // can ask again at once
    return json(502, { error: "mail" });
  }
  return json(200, { sent: true, minutes: CODE_MINUTES });
}

export async function verifyCode(body: Record<string, unknown>, d: SigninDeps): Promise<Answer> {
  const email = emailOf(body.email);
  const code = typeof body.code === "string" ? body.code.replace(/\s/g, "") : "";
  if (!email || !/^\d{6}$/.test(code)) return json(400, { error: "wrong", left: TRIES });
  const id = codeRowId(email);
  const row = await d.codes.get(id);
  if (!row || !row.codeHash || row.expiresAt < d.now() || row.tries >= TRIES) return json(400, { error: "expired" });
  const ok = timingSafeEqual(Buffer.from(hash(id, code), "hex"), Buffer.from(row.codeHash, "hex"));
  if (!ok) {
    const tries = row.tries + 1;
    await d.codes.put({ ...row, tries });
    return tries >= TRIES ? json(400, { error: "expired" }) : json(400, { error: "wrong", left: TRIES - tries });
  }
  await d.codes.put({ ...row, codeHash: "", tries: TRIES }); // works once
  const userId = await d.users.findOrCreate(email);
  return json(200, { userId, secret: await d.users.token(userId) });
}

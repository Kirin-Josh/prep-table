/**
 * Appwrite Function entry point: `billing` (SPEC §11.5). Variables: see .env.example.
 * Anyone may call it (Notch Pay's webhook has no account); start, check and (un)subscribe need a signed-in
 * student, the webhook needs Notch Pay's signature. The timer (every minute) sends reminders (§10.2).
 */
import { Client, TablesDB, Users } from "node-appwrite";
import nodemailer from "nodemailer";
import webpush from "web-push";
import { appwriteReminderStore, appwriteSubscriptions, queueId } from "./appwriteReminders";
import { appwriteCodes, appwriteUsers } from "./appwriteSignin";
import { appwriteStore } from "./appwriteStore";
import { cronOk, handle } from "./handler";
import { notchPay } from "./notchpay";
import { planReminders, reminderTick, type ReminderDeps } from "./reminders";
import { sendCode, verifyCode } from "./signin";

interface Ctx {
  req: { headers: Record<string, string | undefined>; bodyText?: string; method: string };
  res: { json(body: unknown, status?: number): unknown };
  log(msg: string): void;
  error(msg: string): void;
}

export default async ({ req, res, log, error }: Ctx) => {
  const client = new Client()
    .setEndpoint(process.env.APPWRITE_FUNCTION_API_ENDPOINT ?? "")
    .setProject(process.env.APPWRITE_FUNCTION_PROJECT_ID ?? "")
    .setKey(req.headers["x-appwrite-key"] ?? "");
  const db = new TablesDB(client);
  const databaseId = process.env.APPWRITE_DATABASE_ID || "timetable";

  // Appwrite's own schedule (paid plans), or the outside timer with its secret.
  const cron = req.headers["x-cron-secret"];
  if (cron !== undefined && !cronOk(cron.trim(), process.env.CRON_SECRET?.trim() ?? "")) {
    // Lengths only, never the values: enough to tell a missing variable, a short one or a typo apart.
    log(`timer refused: header ${cron.trim().length} characters, CRON_SECRET ${process.env.CRON_SECRET?.trim().length ?? 0} (16 or more needed)`);
    return res.json({ error: "cron_secret" }, 401);
  }
  if (req.headers["x-appwrite-trigger"] === "schedule" || cron !== undefined) {
    if (!vapidDetails()) return res.json({ skipped: "no VAPID keys" });
    try {
      const r = await reminderTick(reminderDeps(db, databaseId, log));
      if (r.sent || r.planned) log(`reminders: ${r.sent} sent${r.planned === undefined ? "" : `, ${r.planned} queued`}`);
      return res.json(r);
    } catch (e) {
      error(`reminders crashed: ${e instanceof Error ? (e.stack ?? e.message) : String(e)}`);
      return res.json({ error: "failed" }, 500);
    }
  }

  if (req.method !== "POST") return res.json({ error: "bad_request" }, 405);

  // Sign-in by emailed code: before sign-in, so no account is needed.
  const action = signinAction(req.bodyText ?? "");
  if (action) {
    const user = process.env.GMAIL_USER?.trim() || "getpreptable@gmail.com";
    const pass = process.env.GMAIL_APP_PASSWORD?.replace(/\s/g, "");
    if (!pass) return res.json({ error: "not_set_up" }, 503);
    try {
      const mailer = nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user, pass } });
      const deps = {
        codes: appwriteCodes(db, databaseId),
        users: appwriteUsers(new Users(client)),
        mail: async (to: string, subject: string, text: string) => {
          await mailer.sendMail({ from: `Preptablo <${user}>`, to, subject, text });
        },
        now: () => Date.now(),
        log,
      };
      const answer = await (action.action === "sendCode" ? sendCode : verifyCode)(action, deps);
      return res.json(answer.body, answer.status);
    } catch (e) {
      error(`sign-in crashed: ${e instanceof Error ? (e.stack ?? e.message) : String(e)}`);
      return res.json({ error: "failed" }, 500);
    }
  }

  const key = process.env.NOTCHPAY_PUBLIC_KEY?.trim();
  try {
    const answer = await handle(
      { userId: req.headers["x-appwrite-user-id"] || undefined, headers: req.headers, bodyText: req.bodyText ?? "" },
      {
        notch: key ? notchPay(key) : null,
        webhookSecret: process.env.NOTCHPAY_WEBHOOK_SECRET?.trim() ?? "",
        store: appwriteStore(db, databaseId),
        trial: process.env.TRIAL?.trim() === "1" && process.env.PLUS_FOR_ALL?.trim() !== "1",
        subscriptions: appwriteSubscriptions(db, databaseId),
        planReminders: vapidDetails() ? async (userId: string) => void (await planReminders(reminderDeps(db, databaseId, log), userId)) : undefined,
        now: () => Date.now(),
        log,
      },
    );
    return res.json(answer.body, answer.status);
  } catch (e) {
    error(`billing crashed: ${e instanceof Error ? (e.stack ?? e.message) : String(e)}`);
    return res.json({ error: "failed" }, 500);
  }
};

/** What planning and sending reminders need. */
function reminderDeps(db: TablesDB, databaseId: string, log: (msg: string) => void): ReminderDeps {
  const vapid = vapidDetails()!;
  return {
    store: appwriteReminderStore(db, databaseId),
    send: async (s, message) => {
      try {
        const sent = await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(message), {
          vapidDetails: vapid,
          TTL: 15 * 60, // a reminder 15 minutes late is no use
          timeout: 8_000,
        });
        return sent.statusCode;
      } catch (e) {
        const status = (e as { statusCode?: number }).statusCode;
        if (status) return status;
        throw e;
      }
    },
    now: () => Date.now(),
    log,
    plusForAll: process.env.PLUS_FOR_ALL?.trim() === "1",
    queueId,
  };
}

/** VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (a mailto: address). null until they are set. */
function vapidDetails(): { subject: string; publicKey: string; privateKey: string } | null {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject = process.env.VAPID_SUBJECT?.trim();
  return publicKey && privateKey && subject ? { subject, publicKey, privateKey } : null;
}

/** The body of a sign-in request (sendCode, verifyCode), or null for anything else. */
function signinAction(bodyText: string): Record<string, unknown> | null {
  if (!bodyText.includes("Code")) return null;
  try {
    const b = JSON.parse(bodyText) as Record<string, unknown>;
    return b && (b.action === "sendCode" || b.action === "verifyCode") ? b : null;
  } catch {
    return null;
  }
}

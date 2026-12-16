/**
 * Appwrite Function entry point: `billing` (SPEC §11.5). Variables: see .env.example.
 * Anyone may call it (Notch Pay's webhook has no account); start, check and (un)subscribe need a signed-in
 * student, the webhook needs Notch Pay's signature. Appwrite's schedule (every minute) sends reminders (§10.2).
 */
import { Client, TablesDB } from "node-appwrite";
import webpush from "web-push";
import { appwriteReminderStore, appwriteSubscriptions } from "./appwriteReminders";
import { appwriteStore } from "./appwriteStore";
import { cronOk, handle } from "./handler";
import { notchPay } from "./notchpay";
import { sendReminders } from "./reminders";

interface Ctx {
  req: { headers: Record<string, string | undefined>; bodyText?: string; method: string };
  res: { json(body: unknown, status?: number): unknown };
  log(msg: string): void;
  error(msg: string): void;
}

export default async ({ req, res, log, error }: Ctx) => {
  const db = new TablesDB(
    new Client()
      .setEndpoint(process.env.APPWRITE_FUNCTION_API_ENDPOINT ?? "")
      .setProject(process.env.APPWRITE_FUNCTION_PROJECT_ID ?? "")
      .setKey(req.headers["x-appwrite-key"] ?? ""),
  );
  const databaseId = process.env.APPWRITE_DATABASE_ID || "timetable";

  // Appwrite's own schedule (paid plans), or the outside timer with its secret.
  const cron = req.headers["x-cron-secret"];
  if (cron !== undefined && !cronOk(cron.trim(), process.env.CRON_SECRET?.trim() ?? "")) {
    // Lengths only, never the values: enough to tell a missing variable, a short one or a typo apart.
    log(`timer refused: header ${cron.trim().length} characters, CRON_SECRET ${process.env.CRON_SECRET?.trim().length ?? 0} (16 or more needed)`);
    return res.json({ error: "cron_secret" }, 401);
  }
  if (req.headers["x-appwrite-trigger"] === "schedule" || cron !== undefined) {
    const vapid = vapidDetails();
    if (!vapid) return res.json({ skipped: "no VAPID keys" });
    try {
      const r = await sendReminders({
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
      });
      if (r.sent) log(`reminders: ${r.sent} sent to ${r.students} students`);
      return res.json(r);
    } catch (e) {
      error(`reminders crashed: ${e instanceof Error ? (e.stack ?? e.message) : String(e)}`);
      return res.json({ error: "failed" }, 500);
    }
  }

  if (req.method !== "POST") return res.json({ error: "bad_request" }, 405);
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

/** VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (a mailto: address). null until they are set. */
function vapidDetails(): { subject: string; publicKey: string; privateKey: string } | null {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject = process.env.VAPID_SUBJECT?.trim();
  return publicKey && privateKey && subject ? { subject, publicKey, privateKey } : null;
}

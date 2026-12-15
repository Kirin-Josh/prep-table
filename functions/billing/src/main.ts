/**
 * Appwrite Function entry point: `billing` (SPEC §11.5). Variables: see .env.example.
 * Anyone may call it (Notch Pay's webhook has no account); start and check need a signed-in student,
 * the webhook needs Notch Pay's signature.
 */
import { Client, TablesDB } from "node-appwrite";
import { appwriteStore } from "./appwriteStore";
import { handle } from "./handler";
import { notchPay } from "./notchpay";

interface Ctx {
  req: { headers: Record<string, string | undefined>; bodyText?: string; method: string };
  res: { json(body: unknown, status?: number): unknown };
  log(msg: string): void;
  error(msg: string): void;
}

export default async ({ req, res, log, error }: Ctx) => {
  if (req.method !== "POST") return res.json({ error: "bad_request" }, 405);
  const db = new TablesDB(
    new Client()
      .setEndpoint(process.env.APPWRITE_FUNCTION_API_ENDPOINT ?? "")
      .setProject(process.env.APPWRITE_FUNCTION_PROJECT_ID ?? "")
      .setKey(req.headers["x-appwrite-key"] ?? ""),
  );
  const key = process.env.NOTCHPAY_PUBLIC_KEY?.trim();
  try {
    const answer = await handle(
      { userId: req.headers["x-appwrite-user-id"] || undefined, headers: req.headers, bodyText: req.bodyText ?? "" },
      {
        notch: key ? notchPay(key) : null,
        webhookSecret: process.env.NOTCHPAY_WEBHOOK_SECRET?.trim() ?? "",
        store: appwriteStore(db, process.env.APPWRITE_DATABASE_ID || "timetable"),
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

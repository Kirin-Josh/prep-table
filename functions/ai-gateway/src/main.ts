/**
 * Appwrite Function entry point: `ai-gateway` (SPEC §11.6). Variables: see .env.example.
 * The Appwrite key is the per-execution key (x-appwrite-key), scoped in appwrite.json to rows.read / rows.write
 * and users.read (the student's `adult` preference).
 */
import { Client, Query, TablesDB, Users } from "node-appwrite";
import { plusUntil } from "@timetable/core";
import { appwriteStore, isReplyId, sendReply } from "./appwriteStore";
import { readConfig } from "./config";
import { handle } from "./handler";

/** The function's timeout in appwrite.json is 120 s; leave room to answer. */
const TIME_MS = 110_000;

interface Ctx {
  req: { headers: Record<string, string | undefined>; bodyText?: string; method: string };
  res: { json(body: unknown, status?: number): unknown };
  log(msg: string): void;
  error(msg: string): void;
}

export default async ({ req, res, log, error }: Ctx) => {
  if (req.method !== "POST") return res.json({ error: "bad_request" }, 405);
  const userId = req.headers["x-appwrite-user-id"];
  const databaseId = process.env.APPWRITE_DATABASE_ID || "timetable";
  const client = new Client()
    .setEndpoint(process.env.APPWRITE_FUNCTION_API_ENDPOINT ?? "")
    .setProject(process.env.APPWRITE_FUNCTION_PROJECT_ID ?? "")
    .setKey(req.headers["x-appwrite-key"] ?? "");
  const db = new TablesDB(client);
  const crashed = (e: unknown) => error(`ai-gateway crashed: ${e instanceof Error ? (e.stack ?? e.message) : String(e)}`);

  let body: unknown = null;
  try {
    body = JSON.parse(req.bodyText ?? "");
  } catch {
    // handle() answers bad_request.
  }

  let answer: { status: number; body: object };
  try {
    const config = readConfig(process.env);
    answer = await handle(userId, body, {
      config,
      store: appwriteStore(db, databaseId, log),
      now: () => Date.now(),
      log,
      deadline: Date.now() + TIME_MS,
      wait: (ms) => new Promise((ok) => setTimeout(ok, ms)),
      // PLUS_FOR_ALL opens Plus to everyone (launch); otherwise an entitlement bought through `billing`.
      adult: async (who) => (await new Users(client).getPrefs({ userId: who })).adult === true,
      plan: async (who) => (config.plusForAll || (await hasPlus(db, databaseId, who, Date.now())) ? "plus" : "free"),
    });
  } catch (e) {
    crashed(e);
    answer = { status: 500, body: { error: "failed" } };
  }

  const replyId = (body as { replyId?: unknown } | null)?.replyId;
  if (userId && isReplyId(replyId)) {
    try {
      await sendReply(db, databaseId, userId, replyId, answer, Date.now());
    } catch (e) {
      crashed(e);
    }
  }
  return res.json(answer.body, answer.status);
};

/** Plus right now, from the student's rows in `entitlements` (written by the billing function). */
async function hasPlus(db: TablesDB, databaseId: string, userId: string, now: number): Promise<boolean> {
  // Unreadable (table missing, Appwrite busy): the free limits, rather than no answer at all.
  const res = await db
    .listRows({
      databaseId,
      tableId: "entitlements",
      queries: [Query.equal("userId", userId), Query.greaterThan("expiresAt", now), Query.limit(100)],
      total: false,
    })
    .catch(() => ({ rows: [] as Record<string, unknown>[] }));
  return plusUntil(res.rows.map((r) => ({ startsAt: Number(r.startsAt), expiresAt: Number(r.expiresAt) })), now) > now;
}

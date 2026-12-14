/**
 * Appwrite Function entry point: `ai-gateway` (SPEC §11.6). Variables: see .env.example.
 * The Appwrite key is the per-execution key (x-appwrite-key), scoped in appwrite.json to rows.read / rows.write.
 */
import { Client, TablesDB } from "node-appwrite";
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
  const db = new TablesDB(
    new Client()
      .setEndpoint(process.env.APPWRITE_FUNCTION_API_ENDPOINT ?? "")
      .setProject(process.env.APPWRITE_FUNCTION_PROJECT_ID ?? "")
      .setKey(req.headers["x-appwrite-key"] ?? ""),
  );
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
      // Entitlements arrive with M7; until then everyone is on the same plan.
      plan: async () => (config.plusForAll ? "plus" : "free"),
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

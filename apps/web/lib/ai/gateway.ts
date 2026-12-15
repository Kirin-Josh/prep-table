/**
 * The app's side of AI (§11.6): sends `{ feature, input }` to the `ai-gateway` function as an async
 * execution, waits for it to end, then fetches the answer. Loaded only by AI screens, so it never weighs on first load.
 */
import { AI_LIMITS, aiPeriod, aiResetsOn, type AiFeature } from "@timetable/core";
import { appwrite, errorInfo, tables } from "../appwrite/client";
import { appwriteConfig } from "../appwrite/config";
import { currentPlan } from "../plan";
import { db } from "../db/db";

export const FUNCTION_ID = "ai-gateway";
/** Text answers take a second or two, photos much longer: ask often at first, then slow down. */
const pollMs = (n: number) => Math.min(1500, 500 + n * 250);
const GIVE_UP_MS = 150_000;

export interface Quota {
  limit: number;
  remaining: number;
  /** "YYYY-MM-DD". */
  resetsOn: string;
}

export type AiErrorCode =
  | "badInput"
  | "tooLarge"
  /** An old .doc, or a Word file locked with a password (import only). */
  | "oldWord"
  | "notSignedIn"
  /** The account hasn't said it is 18 or older (lib/age.ts); the age question shows again. */
  | "age"
  | "offline"
  | "limit"
  | "dailyLimit"
  | "unreadable"
  | "busy"
  | "paused"
  | "timeout"
  | "failed";

export class AiError extends Error {
  constructor(
    readonly code: AiErrorCode,
    readonly quota: Quota | null = null,
    /** What could be saved from an unusable answer, to pre-fill the manual form. */
    readonly partial: unknown = null,
  ) {
    super(code);
    this.name = "AiError";
  }
}

const SERVER_ERRORS: Record<string, AiErrorCode> = {
  unauthorized: "notSignedIn",
  age: "age",
  bad_request: "badInput",
  too_large: "tooLarge",
  limit: "limit",
  daily_limit: "dailyLimit",
  unreadable: "unreadable",
  busy: "busy",
  paused: "paused",
};

/** Asks the gateway and waits. `signal` cancels the wait (the execution still finishes server-side). */
export async function callGateway(feature: AiFeature, input: object, signal?: AbortSignal): Promise<{ result: unknown; quota: Quota | null }> {
  if (!navigator.onLine) throw new AiError("offline");
  const { mod, client } = await appwrite();
  const functions = new mod.Functions(client);
  const replyId = mod.ID.unique();

  const guard = async <T>(call: () => Promise<T>): Promise<T> => {
    try {
      return await call();
    } catch (e) {
      throw toAiError(e);
    }
  };

  let execution = await guard(() =>
    functions.createExecution({
      functionId: FUNCTION_ID,
      body: JSON.stringify({ feature, input, replyId }),
      async: true,
      method: mod.ExecutionMethod.POST,
      headers: { "content-type": "application/json" },
    }),
  );

  const started = Date.now();
  for (let n = 0; execution.status === "waiting" || execution.status === "processing" || execution.status === "scheduled"; n++) {
    if (Date.now() - started > GIVE_UP_MS) throw new AiError("timeout");
    await sleep(pollMs(n), signal);
    execution = await guard(() => functions.getExecution({ functionId: FUNCTION_ID, executionId: execution.$id }));
  }
  // "failed" too: that is how Appwrite marks any 5xx answer, "busy" and "paused" included.
  return parseAnswer(...(await guard(() => fetchReply(replyId))));
}

/**
 * Appwrite doesn't keep the response of a background execution (its responseBody is always empty), so the
 * function leaves the answer in a row only this student can read. Read once, then deleted.
 */
async function fetchReply(replyId: string): Promise<[status: number, text: string]> {
  const { tables: db } = await tables();
  const at = { databaseId: appwriteConfig.databaseId, tableId: "ai_cache", rowId: `r_${replyId}` };
  const row = (await db.getRow(at)) as { result?: unknown };
  db.deleteRow(at).catch(() => {}); // the function clears old ones
  const answer = JSON.parse(String(row.result)) as { status: number; body: unknown };
  return [answer.status, JSON.stringify(answer.body)];
}

/** Turns the function's HTTP answer into a result, or throws an AiError. */
export function parseAnswer(status: number, text: string): { result: unknown; quota: Quota | null } {
  let body: { result?: unknown; quota?: unknown; error?: unknown; partial?: unknown } | null = null;
  try {
    body = JSON.parse(text || "null");
  } catch {
    // handled as "failed" below
  }
  const quota = parseQuota(body?.quota);
  const code = SERVER_ERRORS[String(body?.error)] ?? "failed";
  // The account's answer differs from this device's copy (changed elsewhere): ask again.
  if (code === "age") void db.meta.delete("age");
  if (status !== 200 || !body) throw new AiError(code, quota, body?.partial ?? null);
  return { result: body.result, quota };
}

function parseQuota(q: unknown): Quota | null {
  const x = q as Partial<Quota> | null | undefined;
  return x && typeof x.limit === "number" && typeof x.remaining === "number" && /^\d{4}-\d\d-\d\d$/.test(String(x.resetsOn)) ? (x as Quota) : null;
}

/** What's left this month (or week), before asking. The gateway has the last word; null when we can't tell. */
export async function fetchQuota(feature: AiFeature, userId: string, now = Date.now()): Promise<Quota | null> {
  try {
    const { mod, tables: db } = await tables();
    const Q = mod.Query;
    const res = await db.listRows({
      databaseId: appwriteConfig.databaseId,
      tableId: "ai_usage",
      queries: [Q.equal("userId", userId), Q.equal("feature", feature), Q.equal("period", aiPeriod(feature, now)), Q.limit(1)],
      total: false,
    });
    const used = Number((res.rows[0] as { count?: unknown } | undefined)?.count) || 0;
    const limit = AI_LIMITS[feature][await currentPlan()];
    return { limit, remaining: Math.max(0, limit - used), resetsOn: aiResetsOn(feature, now) };
  } catch {
    return null;
  }
}

function toAiError(e: unknown): AiError {
  const { code } = errorInfo(e);
  if (code === 401) return new AiError("notSignedIn");
  if (code === 413) return new AiError("tooLarge");
  if (code === 429) return new AiError("busy");
  if (!navigator.onLine) return new AiError("offline");
  return new AiError("failed");
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((ok, fail) => {
    if (signal?.aborted) return fail(new DOMException("aborted", "AbortError"));
    const t = setTimeout(ok, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(t);
      fail(new DOMException("aborted", "AbortError"));
    });
  });
}

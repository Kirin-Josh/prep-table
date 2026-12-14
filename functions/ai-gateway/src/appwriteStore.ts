import { createHash } from "node:crypto";
import { Permission, Query, Role, type TablesDB } from "node-appwrite";
import type { Store } from "./store";

const USAGE = "ai_usage";
const CACHE = "ai_cache";
/** Size of ai_cache.result in appwrite.json. */
const MAX_RESULT = 100_000;

/** Marks the rows of ai_cache that are answers on their way to a student, not cached results. */
const REPLY = "reply";
/** The app deletes an answer once it has read it; this is for apps closed before that. */
const REPLY_MS = 60 * 60 * 1000;

const code = (e: unknown) => (e as { code?: number }).code;

/** An id the app made up for its answer (Appwrite's ID.unique()). */
export const isReplyId = (id: unknown): id is string => typeof id === "string" && /^[a-z0-9]{16,34}$/i.test(id);

/**
 * Leaves the answer where the app can fetch it: Appwrite never keeps the response body of a background
 * execution. Only this student can read or delete the row. `create`, so an id can't overwrite another row;
 * cache rows have hex ids, so "r_" can't clash with one.
 */
export async function sendReply(db: TablesDB, databaseId: string, userId: string, id: string, answer: { status: number; body: object }, now: number) {
  await db.createRow({
    databaseId,
    tableId: CACHE,
    rowId: `r_${id}`,
    data: { hash: REPLY, feature: REPLY, result: JSON.stringify(answer), createdAt: now },
    permissions: [Permission.read(Role.user(userId)), Permission.delete(Role.user(userId))],
  });
  await db
    .deleteRows({ databaseId, tableId: CACHE, queries: [Query.equal("hash", REPLY), Query.lessThan("createdAt", now - REPLY_MS)] })
    .catch(() => {}); // the next request tries again
}

/** `ai_usage` and `ai_cache`. Students can read their own usage rows (to show what's left); only functions write. */
export function appwriteStore(db: TablesDB, databaseId: string, log: (msg: string) => void): Store {
  // Row IDs are at most 36 characters, too short for the parts themselves.
  const usageId = (...key: string[]) => createHash("sha256").update(key.join("|")).digest("hex").slice(0, 36);
  const count = (row: unknown) => Number((row as { count?: unknown }).count) || 0;

  return {
    async get(who, what, period) {
      try {
        return count(await db.getRow({ databaseId, tableId: USAGE, rowId: usageId(who, what, period) }));
      } catch (e) {
        if (code(e) === 404) return 0;
        throw e;
      }
    },

    async add(who, what, period, delta) {
      const at = { databaseId, tableId: USAGE, rowId: usageId(who, what, period) };
      const change = async () =>
        count(
          delta < 0
            ? await db.decrementRowColumn({ ...at, column: "count", value: -delta })
            : await db.incrementRowColumn({ ...at, column: "count", value: delta }),
        );
      try {
        return await change();
      } catch (e) {
        if (code(e) !== 404) throw e;
      }
      const first = Math.max(0, delta);
      try {
        await db.createRow({
          ...at,
          data: { userId: who, feature: what, period, count: first },
          permissions: who.startsWith("_") ? [] : [Permission.read(Role.user(who))],
        });
        return first;
      } catch (e) {
        // Another request created it first.
        if (code(e) !== 409) throw e;
        return change();
      }
    },

    // The cache is a saving, never a reason to fail.
    async cacheGet(hash) {
      try {
        const row = (await db.getRow({ databaseId, tableId: CACHE, rowId: hash.slice(0, 36) })) as { hash?: unknown; result?: unknown };
        return row.hash === hash && typeof row.result === "string" ? row.result : null;
      } catch (e) {
        if (code(e) !== 404) log(`cache read failed: ${code(e) ?? "?"}`);
        return null;
      }
    },

    async cacheSet(hash, feature, result) {
      if (result.length > MAX_RESULT) return;
      try {
        await db.upsertRow({ databaseId, tableId: CACHE, rowId: hash.slice(0, 36), data: { hash, feature, result, createdAt: Date.now() }, permissions: [] });
      } catch (e) {
        log(`cache write failed: ${code(e) ?? "?"}`);
      }
    },
  };
}

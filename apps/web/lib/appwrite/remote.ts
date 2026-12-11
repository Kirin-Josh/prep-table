/** The Appwrite `Remote` for the sync engine: rows in TablesDB, each readable only by its owner (§4.4). */
import { appwriteConfig } from "./config";
import { errorInfo, tables } from "./client";
import { RemoteError, type Failure, type Remote } from "../sync/engine";

/** Session gone → "auth"; server refused this row for good → "rejected"; anything else → "retry". */
export function classify(e: unknown): Failure {
  const { code, type } = errorInfo(e);
  if (code === 401 && type !== "user_unauthorized") return "auth";
  if (code >= 400 && code < 500 && code !== 408 && code !== 429) return "rejected";
  return "retry";
}

const wrap = async <T>(f: () => Promise<T>): Promise<T> => {
  try {
    return await f();
  } catch (e) {
    throw new RemoteError(classify(e), e instanceof Error ? e.message : String(e));
  }
};

export const appwriteRemote: Remote = {
  async upsert(table, id, data, userId) {
    const { mod, tables: db } = await tables();
    const me = mod.Role.user(userId);
    await wrap(() =>
      db.upsertRow({
        databaseId: appwriteConfig.databaseId,
        tableId: table,
        rowId: id,
        data,
        permissions: [mod.Permission.read(me), mod.Permission.update(me), mod.Permission.delete(me)],
      }),
    );
  },

  async list(table, userId, { since, after, limit }) {
    const { mod, tables: db } = await tables();
    const Q = mod.Query;
    const queries = [Q.equal("userId", userId), Q.orderAsc("$updatedAt"), Q.limit(limit)];
    if (since) queries.push(Q.greaterThanEqual("$updatedAt", since));
    if (after) queries.push(Q.cursorAfter(after));
    const res = await wrap(() => db.listRows({ databaseId: appwriteConfig.databaseId, tableId: table, queries, total: false }));
    return res.rows.map((r) => ({ id: r.$id, changedAt: r.$updatedAt, data: r as Record<string, unknown> }));
  },
};

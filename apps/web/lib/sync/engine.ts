/**
 * Sync engine (§5): pull what changed, then push the outbox. Last write wins on `updatedAt`.
 * It talks to a `Remote` (Appwrite in the app, an in-memory fake in tests) and to Dexie.
 */
import { db, type TableName } from "../db/db";
import { LOCAL_PROFILE_ID } from "../db/repo";
import { newId } from "../ids";
import { fromRow, REMOTE, SYNC_TABLES, toRow, type RemoteTable } from "./rows";

export interface RemoteRow {
  id: string;
  /** Server time of the last change (ISO), used as the pull cursor so device clocks don't matter. */
  changedAt: string;
  data: Record<string, unknown>;
}

export interface Remote {
  upsert(table: RemoteTable, id: string, data: Record<string, unknown>, userId: string): Promise<void>;
  /** Rows of `userId` changed at or after `since`, oldest first; `after` pages within the same run. */
  list(table: RemoteTable, userId: string, opts: { since?: string; after?: string; limit: number }): Promise<RemoteRow[]>;
}

/** Why a request failed, as far as sync cares. */
export type Failure = "auth" | "rejected" | "retry";

export class RemoteError extends Error {
  constructor(public kind: Failure, message: string = kind) {
    super(message);
  }
}

export interface Account {
  userId: string;
  email: string;
  name: string;
}

export interface SyncState {
  lastSyncAt: number | null;
  failures: number;
  retryAt: number;
  /** Changes the server refused (bad data or no permission); they stay on this device only. */
  dropped: number;
}

const PAGE = 100;

// ---------- meta ----------

async function getMeta<T>(key: string): Promise<T | undefined> {
  return (await db.meta.get(key))?.value as T | undefined;
}
const setMeta = (key: string, value: unknown) => db.meta.put({ key, value });

export const getAccount = () => getMeta<Account>("account");
export const setAccount = (a: Account | null) => (a ? setMeta("account", a) : db.meta.delete("account"));

export async function getSyncState(): Promise<SyncState> {
  return (await getMeta<SyncState>("sync")) ?? { lastSyncAt: null, failures: 0, retryAt: 0, dropped: 0 };
}
async function patchSyncState(p: Partial<SyncState>) {
  await setMeta("sync", { ...(await getSyncState()), ...p });
}

type PullCursor = { since: string };
const cursorKey = (t: TableName) => `pull:${t}`;

// ---------- push ----------

/** Uploads queued changes in order. Each record is sent once, in its latest state. */
export async function push(remote: Remote, userId: string): Promise<void> {
  const ops = await db.outbox.orderBy("seq").toArray();
  const groups = new Map<string, { table: TableName; id: string; seqs: number[] }>();
  for (const op of ops) {
    const key = `${op.table}:${op.recordId}`;
    const g = groups.get(key) ?? { table: op.table, id: op.recordId, seqs: [] };
    g.seqs.push(op.seq!);
    groups.set(key, g);
  }

  for (const g of groups.values()) {
    const rec = (await db.table(g.table).get(g.id)) as Record<string, unknown> | undefined;
    if (rec) {
      if (g.table !== "profile" && rec.userId !== userId) {
        // Stamp the owner locally too (no updatedAt change: it is not an edit).
        await db.table(g.table).update(g.id, { userId });
        rec.userId = userId;
      }
      const row = toRow(g.table, rec, userId);
      try {
        await remote.upsert(REMOTE[g.table], row.id, row.data, userId);
      } catch (e) {
        if (e instanceof RemoteError && e.kind === "rejected") {
          // The server will never take this one; keep it locally and let the queue move on.
          await patchSyncState({ dropped: (await getSyncState()).dropped + 1 });
        } else throw e;
      }
    }
    await db.outbox.bulkDelete(g.seqs);
  }
}

// ---------- pull ----------

/** Applies one remote record if it is newer than ours (last write wins). Returns true if applied. */
async function apply(table: TableName, row: RemoteRow): Promise<boolean> {
  const rec = fromRow(table, row.id, row.data);
  if (!rec) return false;
  const t = db.table(table);
  const localId = table === "profile" ? LOCAL_PROFILE_ID : row.id;
  const cur = (await t.get(localId)) as { updatedAt: number } | undefined;
  if (cur && cur.updatedAt >= (rec.updatedAt as number)) return false;
  await t.put(rec);
  return true;
}

/** Downloads everything that changed on the server since the last pull. */
export async function pull(remote: Remote, userId: string): Promise<number> {
  let applied = 0;
  for (const table of SYNC_TABLES) {
    const cursor = await getMeta<PullCursor>(cursorKey(table));
    let since = cursor?.since;
    let after: string | undefined;
    for (;;) {
      const rows = await remote.list(REMOTE[table], userId, { since: cursor?.since, after, limit: PAGE });
      await db.transaction("rw", db.table(table), async () => {
        for (const row of rows) if (await apply(table, row)) applied++;
      });
      for (const row of rows) if (!since || row.changedAt > since) since = row.changedAt;
      if (rows.length < PAGE) break;
      after = rows[rows.length - 1]!.id;
    }
    if (since) await setMeta(cursorKey(table), { since } satisfies PullCursor);
  }
  return applied;
}

// ---------- one full run ----------

const BACKOFF = [5_000, 15_000, 60_000, 120_000, 300_000];

/**
 * Pull then push. Network or server trouble: keep the queue, retry later with backoff.
 * Session gone: sign out locally (data stays) and report "auth".
 */
export async function syncOnce(remote: Remote, account: Account, now = Date.now()): Promise<"ok" | "auth" | "retry" | "waiting"> {
  const state = await getSyncState();
  if (state.retryAt > now) return "waiting";
  try {
    // Pull first: a newer change from another device then wins locally before we upload,
    // so a blind upsert never overwrites something newer (last write wins on updatedAt).
    await pull(remote, account.userId);
    await push(remote, account.userId);
    await patchSyncState({ lastSyncAt: Date.now(), failures: 0, retryAt: 0 });
    return "ok";
  } catch (e) {
    if (e instanceof RemoteError && e.kind === "auth") {
      await setAccount(null);
      return "auth";
    }
    const failures = state.failures + 1;
    await patchSyncState({ failures, retryAt: now + BACKOFF[Math.min(failures, BACKOFF.length) - 1]! });
    return "retry";
  }
}

// ---------- sign-in and sign-out ----------

/** True if this device has things worth keeping (classes, deadlines or a plan). */
export async function hasLocalData(): Promise<boolean> {
  const live = <T extends { deletedAt: number | null }>(x: T) => x.deletedAt === null;
  return (await db.classes.filter(live).count()) + (await db.tasks.filter(live).count()) > 0;
}

/**
 * "Merge" on first sign-in (§5): every local record joins the account and is queued for upload.
 * Records left by a *different* account get fresh ids, so they never collide with that account's rows.
 */
export async function adoptLocalData(userId: string): Promise<void> {
  await db.transaction("rw", [db.classes, db.tasks, db.plans, db.planInputs, db.profile, db.examPlans, db.outbox, db.meta], async () => {
    const now = Date.now();
    const remap = new Map<string, string>();
    const idFor = (owner: unknown, id: string) => {
      if (owner === "" || owner === userId) return id;
      if (!remap.has(id)) remap.set(id, newId());
      return remap.get(id)!;
    };

    const tables = ["planInputs", "plans", "classes", "tasks"] as const;
    for (const name of tables) {
      const t = db.table(name);
      const all = (await t.toArray()) as Record<string, unknown>[];
      const moved = all.map((r) => {
        const id = idFor(r.userId, r.id as string);
        const out: Record<string, unknown> = { ...r, id, userId };
        if (name === "plans" && typeof r.inputsId === "string") out.inputsId = remap.get(r.inputsId) ?? r.inputsId;
        if (name === "classes" && typeof r.planId === "string") out.planId = remap.get(r.planId) ?? r.planId;
        if (id !== r.id) out.updatedAt = now;
        return { old: r.id as string, rec: out };
      });
      const renamed = moved.filter((m) => m.old !== m.rec.id).map((m) => m.old);
      if (renamed.length) await t.bulkDelete(renamed);
      await t.bulkPut(moved.map((m) => m.rec));
      // Rows that already belonged to this account are on the server; everything else is queued.
      const queue = moved.filter((m) => all.find((r) => r.id === m.old)!.userId !== userId).map((m) => m.rec.id as string);
      if (queue.length) await db.outbox.bulkAdd(queue.map((recordId) => ({ table: name, recordId, at: now })));
    }
    await db.examPlans.toCollection().modify((p) => {
      p.examTaskId = remap.get(p.examTaskId) ?? p.examTaskId;
    });
    if (await db.profile.get(LOCAL_PROFILE_ID)) await db.outbox.add({ table: "profile", recordId: LOCAL_PROFILE_ID, at: now });
    // Old queue entries pointing at renamed ids are dead; drop them.
    await db.outbox.where("recordId").anyOf([...remap.keys()]).delete();
    await resetPullCursors();
  });
}

/** "Use account data": forget this device's records, keep its settings until the account's arrive. */
export async function replaceWithAccountData(): Promise<void> {
  await db.transaction("rw", [db.classes, db.tasks, db.plans, db.planInputs, db.profile, db.quizzes, db.examPlans, db.outbox, db.meta], async () => {
    await Promise.all([db.classes.clear(), db.tasks.clear(), db.plans.clear(), db.planInputs.clear(), db.quizzes.clear(), db.examPlans.clear(), db.outbox.clear()]);
    // The account's profile wins whenever it exists.
    await db.profile.where("id").equals(LOCAL_PROFILE_ID).modify({ updatedAt: 0 });
    await resetPullCursors();
  });
}

async function resetPullCursors() {
  await db.meta.bulkDelete(SYNC_TABLES.map(cursorKey));
}

/** Sign-out on this device. Data stays unless asked; then everything local goes. */
export async function signOutLocal(removeData: boolean): Promise<void> {
  await db.transaction("rw", [db.classes, db.tasks, db.plans, db.planInputs, db.profile, db.quizzes, db.examPlans, db.outbox, db.meta], async () => {
    if (removeData) {
      await Promise.all([db.classes.clear(), db.tasks.clear(), db.plans.clear(), db.planInputs.clear(), db.quizzes.clear(), db.examPlans.clear(), db.outbox.clear(), db.profile.clear(), db.meta.clear()]);
      return;
    }
    await db.meta.bulkDelete(["account", "sync", ...SYNC_TABLES.map(cursorKey)]);
  });
}

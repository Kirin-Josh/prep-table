/** `push_subscriptions` and `reminder_log`, and what a student's reminders need, in Appwrite (SPEC §10.2). */
import { createHash } from "node:crypto";
import { Permission, Query, Role, type TablesDB } from "node-appwrite";
import { classSchema, profileSchema, taskSchema, type Class, type Task } from "@timetable/core";
import type { Subscriptions } from "./handler";
import type { PushSubscriptionRow, ReminderStore } from "./reminders";

const SUBS = "push_subscriptions";
const LOG = "reminder_log";
const code = (e: unknown) => (e as { code?: number }).code;
const PAGE = 500;

type Row = Record<string, unknown> & { $id: string };

async function all(db: TablesDB, databaseId: string, tableId: string, queries: string[]): Promise<Row[]> {
  const out: Row[] = [];
  for (let cursor: string | null = null; ; ) {
    const res: { rows: unknown[] } = await db.listRows({
      databaseId,
      tableId,
      queries: [...queries, Query.limit(PAGE), ...(cursor ? [Query.cursorAfter(cursor)] : [])],
      total: false,
    });
    out.push(...(res.rows as unknown as Row[]));
    if (res.rows.length < PAGE) return out;
    cursor = (res.rows[res.rows.length - 1] as Row).$id;
  }
}

const fields = (r: Row) => Object.fromEntries(Object.entries(r).filter(([k]) => !k.startsWith("$")));

export function appwriteSubscriptions(db: TablesDB, databaseId: string): Subscriptions {
  return {
    async save(row) {
      const { id, ...data } = row;
      try {
        await db.createRow({ databaseId, tableId: SUBS, rowId: id, data, permissions: [Permission.read(Role.user(row.userId))] });
      } catch (e) {
        if (code(e) !== 409) throw e;
        // The same device again (or now another account on it): keep one row, for whoever subscribed last.
        await db.updateRow({ databaseId, tableId: SUBS, rowId: id, data, permissions: [Permission.read(Role.user(row.userId))] });
      }
    },
    async remove(userId, id) {
      try {
        const r = (await db.getRow({ databaseId, tableId: SUBS, rowId: id })) as unknown as Row;
        if (r.userId === userId) await db.deleteRow({ databaseId, tableId: SUBS, rowId: id });
      } catch (e) {
        if (code(e) !== 404) throw e;
      }
    },
  };
}

export function appwriteReminderStore(db: TablesDB, databaseId: string): ReminderStore {
  return {
    async subscriptions() {
      return (await all(db, databaseId, SUBS, [])).map((r) => ({
        id: r.$id,
        userId: String(r.userId),
        endpoint: String(r.endpoint),
        p256dh: String(r.p256dh),
        auth: String(r.auth),
      })) satisfies PushSubscriptionRow[];
    },
    async student(userId, now) {
      let profileRow: Row;
      try {
        profileRow = (await db.getRow({ databaseId, tableId: "profiles", rowId: userId })) as unknown as Row;
      } catch (e) {
        if (code(e) === 404) return null;
        throw e;
      }
      const { userId: _drop, ...p } = fields(profileRow);
      const profile = profileSchema.safeParse({ ...p, id: "me", generator: typeof p.generator === "string" && p.generator ? JSON.parse(p.generator) : null });
      if (!profile.success) return null;
      const mine = [Query.equal("userId", userId), Query.isNull("deletedAt")];
      const [classRows, taskRows, ents] = await Promise.all([
        all(db, databaseId, "classes", mine),
        all(db, databaseId, "tasks", [...mine, Query.equal("done", false), Query.greaterThan("dueAt", now)]),
        all(db, databaseId, "entitlements", [Query.equal("userId", userId), Query.greaterThan("expiresAt", now)]),
      ]);
      const parse = <T>(schema: { safeParse: (v: unknown) => { success: boolean; data?: T } }, rows: Row[]) =>
        rows.flatMap((r) => {
          const x = schema.safeParse({ ...fields(r), id: r.$id });
          return x.success ? [x.data!] : [];
        });
      return {
        timeZone: profile.data.timeZone,
        leadMinutes: profile.data.leadMinutes,
        locale: profile.data.locale,
        classes: parse<Class>(classSchema, classRows),
        tasks: parse<Task>(taskSchema, taskRows),
        entitlements: ents.map((r) => ({ startsAt: Number(r.startsAt), expiresAt: Number(r.expiresAt) })),
      };
    },
    async logOnce(userId, key, now) {
      // One row per reminder; its id comes from the reminder, so a second try is a 409.
      const rowId = `rl_${createHash("sha256").update(`${userId}|${key}`).digest("hex").slice(0, 33)}`;
      try {
        // The key is "kind:refId:occurrence" (reminderKey), or "plusEnd:<when Plus ends>".
        const [kind = "", refId = "", ...rest] = key.split(":");
        const data = { userId, kind: kind.slice(0, 10), refId: (rest.length ? refId : "plus").slice(0, 36), occurrence: (rest.length ? rest.join(":") : refId).slice(0, 30), sentAt: now };
        await db.createRow({ databaseId, tableId: LOG, rowId, data, permissions: [Permission.read(Role.user(userId))] });
        return true;
      } catch (e) {
        if (code(e) === 409) return false;
        throw e;
      }
    },
    async pruneLog(before) {
      for (const r of await all(db, databaseId, LOG, [Query.lessThan("sentAt", before)])) {
        await db.deleteRow({ databaseId, tableId: LOG, rowId: r.$id }).catch(() => {});
      }
    },
    async deleteSubscription(id) {
      await db.deleteRow({ databaseId, tableId: SUBS, rowId: id }).catch((e: unknown) => {
        if (code(e) !== 404) throw e;
      });
    },
  };
}

import { Permission, Query, Role, type TablesDB } from "node-appwrite";
import type { Payment, Store } from "./store";

const PAYMENTS = "payments";
const ENTITLEMENTS = "entitlements";
const code = (e: unknown) => (e as { code?: number }).code;

export function appwriteStore(db: TablesDB, databaseId: string): Store {
  return {
    async createPayment(p) {
      const { id, ...data } = p;
      await db.createRow({
        databaseId,
        tableId: PAYMENTS,
        rowId: id,
        data: { ...data, provider: "notchpay", currency: "XAF" },
        permissions: [Permission.read(Role.user(p.userId))],
      });
    },
    async getPayment(id) {
      try {
        const r = (await db.getRow({ databaseId, tableId: PAYMENTS, rowId: id })) as unknown as Payment & { $id: string };
        return { id: r.$id, userId: r.userId, product: r.product, operator: r.operator, amount: r.amount, status: r.status, createdAt: r.createdAt, paidAt: r.paidAt ?? null, providerRef: r.providerRef ?? null };
      } catch (e) {
        if (code(e) === 404) return null;
        throw e;
      }
    },
    async setPayment(id, patch) {
      await db.updateRow({ databaseId, tableId: PAYMENTS, rowId: id, data: patch });
    },
    async entitlements(userId, now) {
      const res = await db.listRows({
        databaseId,
        tableId: ENTITLEMENTS,
        queries: [Query.equal("userId", userId), Query.greaterThan("expiresAt", now), Query.limit(100)],
        total: false,
      });
      return res.rows.map((r) => ({ startsAt: Number(r.startsAt), expiresAt: Number(r.expiresAt) }));
    },
    async createEntitlement(id, userId, e) {
      try {
        await db.createRow({
          databaseId,
          tableId: ENTITLEMENTS,
          rowId: id,
          data: { userId, plan: "plus", ...e },
          permissions: [Permission.read(Role.user(userId))],
        });
        return true;
      } catch (err) {
        if (code(err) === 409) return false;
        throw err;
      }
    },
  };
}

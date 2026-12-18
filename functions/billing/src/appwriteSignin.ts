import { ID, Query, type TablesDB, type Users } from "node-appwrite";
import type { CodeRow, SigninDeps } from "./signin";

const TABLE = "signin_codes";
const code = (e: unknown) => (e as { code?: number }).code;

export function appwriteCodes(db: TablesDB, databaseId: string): SigninDeps["codes"] {
  return {
    async get(id) {
      try {
        const r = (await db.getRow({ databaseId, tableId: TABLE, rowId: id })) as unknown as CodeRow & { $id: string };
        return { id: r.$id, codeHash: r.codeHash ?? "", expiresAt: Number(r.expiresAt), tries: Number(r.tries), sentAt: Number(r.sentAt), day: r.day, sentToday: Number(r.sentToday) };
      } catch (e) {
        if (code(e) === 404) return null;
        throw e;
      }
    },
    async put({ id, ...data }) {
      await db.upsertRow({ databaseId, tableId: TABLE, rowId: id, data, permissions: [] });
    },
  };
}

export function appwriteUsers(users: Users): SigninDeps["users"] {
  const find = async (email: string) => (await users.list({ queries: [Query.equal("email", [email]), Query.limit(1)] })).users[0];
  return {
    async findOrCreate(email) {
      let u = await find(email);
      if (!u) {
        try {
          u = await users.create({ userId: ID.unique(), email });
        } catch (e) {
          if (code(e) !== 409) throw e;
          u = await find(email); // made at the same moment by another request
          if (!u) throw e;
        }
      }
      if (!u.emailVerification) await users.updateEmailVerification({ userId: u.$id, emailVerification: true });
      return u.$id;
    },
    async token(userId) {
      return (await users.createToken({ userId, length: 64, expire: 60 })).secret;
    },
  };
}

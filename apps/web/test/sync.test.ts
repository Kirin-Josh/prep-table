import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db/db";
import { addClass, addTask, getProfile, removeClass, savePlan, updateClass, updateProfile } from "@/lib/db/repo";
import {
  adoptLocalData,
  getAccount,
  getSyncState,
  hasLocalData,
  RemoteError,
  setAccount,
  signOutLocal,
  syncOnce,
  replaceWithAccountData,
  type Account,
  type Remote,
  type RemoteRow,
} from "@/lib/sync/engine";
import { fromRow, toRow } from "@/lib/sync/rows";
import { classify } from "@/lib/appwrite/remote";

/** In-memory Appwrite stand-in: rows keyed per table, owned by one user, server-side change time. */
class FakeServer implements Remote {
  rows = new Map<string, Map<string, { owner: string; changedAt: string; data: Record<string, unknown> }>>();
  clock = 0;
  fail: RemoteError | null = null;
  calls = 0;

  private table(t: string) {
    if (!this.rows.has(t)) this.rows.set(t, new Map());
    return this.rows.get(t)!;
  }
  async upsert(t: string, id: string, data: Record<string, unknown>, userId: string) {
    this.calls++;
    if (this.fail) throw this.fail;
    const cur = this.table(t).get(id);
    if (cur && cur.owner !== userId) throw new RemoteError("rejected", "not your row");
    this.table(t).set(id, { owner: userId, changedAt: new Date(Date.UTC(2026, 0, 1) + ++this.clock * 1000).toISOString(), data: structuredClone(data) });
  }
  async list(t: string, userId: string, { since, after, limit }: { since?: string; after?: string; limit: number }): Promise<RemoteRow[]> {
    if (this.fail) throw this.fail;
    let rows = [...this.table(t).entries()]
      .filter(([, r]) => r.owner === userId && (!since || r.changedAt >= since))
      .sort((a, b) => a[1].changedAt.localeCompare(b[1].changedAt) || a[0].localeCompare(b[0]))
      .map(([id, r]) => ({ id, changedAt: r.changedAt, data: structuredClone(r.data) }));
    if (after) rows = rows.slice(rows.findIndex((r) => r.id === after) + 1);
    return rows.slice(0, limit);
  }
  get(t: string, id: string) {
    return this.table(t).get(id);
  }
}

const A: Account = { userId: "user-a", email: "a@example.com", name: "A" };
const B: Account = { userId: "user-b", email: "b@example.com", name: "B" };

type Snapshot = Record<string, unknown[]>;
const TABLES = ["profile", "classes", "tasks", "planInputs", "plans", "outbox", "meta"] as const;

/** One "device" = the whole local database; save it, wipe it, bring it back later. */
async function saveDevice(): Promise<Snapshot> {
  const s: Snapshot = {};
  for (const t of TABLES) s[t] = await db.table(t).toArray();
  return s;
}
async function freshDevice() {
  await db.delete();
  await db.open();
}
async function loadDevice(s: Snapshot) {
  await freshDevice();
  for (const t of TABLES) await db.table(t).bulkPut(s[t]!);
}

const live = () => db.classes.filter((c) => c.deletedAt === null).toArray();
let now = Date.UTC(2026, 11, 11, 9);
const tick = (ms = 1000) => vi.setSystemTime((now += ms));

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  tick();
  await freshDevice();
});
afterEach(() => vi.useRealTimers());

describe("rows", () => {
  it("round-trips nested values and keeps the profile local", async () => {
    await updateProfile({ name: "Ada", onboarded: true, generator: { subjects: [{ name: "Maths", perWeek: 2 }], days: [true, true, true, true, true, false], dayStart: "08:00", dayEnd: "15:00", sessionMinutes: 55, breakMinutes: 10 } });
    const p = await getProfile();
    const row = toRow("profile", p as never, "user-a");
    expect(row.id).toBe("user-a");
    expect(typeof row.data.generator).toBe("string");
    expect(fromRow("profile", "user-a", { ...row.data, $id: "user-a", $updatedAt: "x" })).toEqual(p);
  });

  it("skips rows that fail validation", () => {
    expect(fromRow("classes", "x", { name: "", day: 9 })).toBeNull();
  });

  it("classifies Appwrite errors", () => {
    expect(classify({ code: 401, type: "general_unauthorized_scope" })).toBe("auth");
    expect(classify({ code: 401, type: "user_unauthorized" })).toBe("rejected");
    expect(classify({ code: 400, type: "row_invalid_structure" })).toBe("rejected");
    expect(classify({ code: 429, type: "general_rate_limit_exceeded" })).toBe("retry");
    expect(classify({ code: 503 })).toBe("retry");
    expect(classify(new TypeError("Failed to fetch"))).toBe("retry");
  });
});

describe("sync", () => {
  it("edits on the phone appear on the laptop within one sync, both ways", async () => {
    const server = new FakeServer();
    // Phone
    await setAccount(A);
    const c = await addClass({ name: "Physics", day: 2, start: "13:00", end: "14:30", room: "A1" });
    await addTask({ title: "Problem set", kind: "homework", subject: "Physics", dueAt: now + 86_400_000 });
    await updateProfile({ name: "Ada", onboarded: true });
    expect(await syncOnce(server, A)).toBe("ok");
    expect(await db.outbox.count()).toBe(0);
    expect(server.get("classes", c.id)?.data.userId).toBe("user-a");
    expect(server.get("profiles", "user-a")?.data.name).toBe("Ada");
    const phone = await saveDevice();

    // Laptop: new device, same account
    await freshDevice();
    await setAccount(A);
    expect(await syncOnce(server, A)).toBe("ok");
    expect((await live()).map((x) => x.name)).toEqual(["Physics"]);
    expect((await db.tasks.toArray()).map((x) => x.title)).toEqual(["Problem set"]);
    expect((await getProfile()).name).toBe("Ada");
    tick();
    await updateClass(c.id, { room: "B2" });
    await syncOnce(server, A);

    // Back on the phone
    await loadDevice(phone);
    await syncOnce(server, A);
    expect((await db.classes.get(c.id))?.room).toBe("B2");
  });

  it("last write wins per record, and deletes sync as updates", async () => {
    const server = new FakeServer();
    await setAccount(A);
    const c = await addClass({ name: "Physics", day: 2, start: "13:00", end: "14:30", room: "A1" });
    await syncOnce(server, A);
    const phone = await saveDevice();

    await freshDevice();
    await setAccount(A);
    await syncOnce(server, A);
    tick();
    await updateClass(c.id, { room: "Laptop room" }); // older edit, synced first
    const laptop = await saveDevice();

    await loadDevice(phone);
    tick();
    await updateClass(c.id, { room: "Phone room" }); // newer edit
    await syncOnce(server, A);

    await loadDevice(laptop);
    await syncOnce(server, A); // pulls the newer phone edit before pushing its own
    expect((await db.classes.get(c.id))?.room).toBe("Phone room");
    expect(server.get("classes", c.id)?.data.room).toBe("Phone room");

    tick();
    await removeClass(c.id);
    await syncOnce(server, A);
    expect(server.get("classes", c.id)?.data.deletedAt).toBe(now);
  });

  it("offline edits stay queued and upload when back online", async () => {
    const server = new FakeServer();
    await setAccount(A);
    await addClass({ name: "Physics", day: 2, start: "13:00", end: "14:30", room: "" });
    server.fail = new RemoteError("retry", "Failed to fetch");
    expect(await syncOnce(server, A)).toBe("retry");
    expect(await db.outbox.count()).toBe(1);
    const s = await getSyncState();
    expect(s.failures).toBe(1);
    expect(s.retryAt).toBeGreaterThan(now);
    expect(await syncOnce(server, A)).toBe("waiting"); // backoff

    server.fail = null;
    tick(10_000);
    expect(await syncOnce(server, A)).toBe("ok");
    expect(await db.outbox.count()).toBe(0);
    expect((await getSyncState()).failures).toBe(0);
  });

  it("an expired session signs out locally and keeps the queue", async () => {
    const server = new FakeServer();
    await setAccount(A);
    await addClass({ name: "Physics", day: 2, start: "13:00", end: "14:30", room: "" });
    server.fail = new RemoteError("auth");
    expect(await syncOnce(server, A)).toBe("auth");
    expect(await getAccount()).toBeUndefined();
    expect(await db.outbox.count()).toBe(1);
    expect(await live()).toHaveLength(1);
  });

  it("one user cannot read or overwrite another user's records", async () => {
    const server = new FakeServer();
    await setAccount(A);
    const c = await addClass({ name: "A's class", day: 0, start: "08:00", end: "09:00", room: "" });
    await syncOnce(server, A);

    await freshDevice();
    await setAccount(B);
    await syncOnce(server, B);
    expect(await live()).toHaveLength(0);

    // A record with A's id pushed as B is refused, counted, and the queue moves on.
    await db.classes.put({ ...c, userId: "user-b", room: "hijack", updatedAt: now + 5 });
    await db.outbox.add({ table: "classes", recordId: c.id, at: now });
    await addTask({ title: "B's task", kind: "exam", subject: "", dueAt: now + 1000 });
    expect(await syncOnce(server, B)).toBe("ok");
    expect(server.get("classes", c.id)?.data.room).toBe("");
    expect((await getSyncState()).dropped).toBe(1);
    expect(await db.outbox.count()).toBe(0);
  });

  it("pulls in pages", async () => {
    const server = new FakeServer();
    for (let i = 0; i < 230; i++) {
      await server.upsert("tasks", `t-${String(i).padStart(3, "0")}`, { userId: "user-a", title: `T${i}`, kind: "homework", subject: "", dueAt: now, done: false, updatedAt: now, deletedAt: null }, "user-a");
    }
    await setAccount(A);
    await syncOnce(server, A);
    expect(await db.tasks.count()).toBe(230);
  });
});

describe("first sign-in", () => {
  it("merge: local records join the account and upload, keeping plan links", async () => {
    await addClass({ name: "Physics", day: 2, start: "13:00", end: "14:30", room: "" });
    await savePlan(
      { id: "pi-1", userId: "", levels: { Physics: 3 }, exams: { Physics: "" }, focus: "evening", hoursPerWeek: 2, weekends: false, sessionMinutes: 60, updatedAt: 0 },
      { id: "plan-1", inputsId: "pi-1", summary: "s", sessionCount: 1, minutes: 60, unplaced: [], createdAt: now },
      [{ id: "sess-1", userId: "", name: "Study: Physics", kind: "class", day: 3, start: "17:00", end: "18:00", room: "", color: "#2563EB", planId: "plan-1", updatedAt: 0, deletedAt: null }],
    );
    expect(await hasLocalData()).toBe(true);

    const server = new FakeServer();
    await setAccount(A);
    await adoptLocalData(A.userId);
    expect((await db.classes.toArray()).every((c) => c.userId === "user-a")).toBe(true);
    await syncOnce(server, A);
    expect(server.get("classes", "sess-1")?.data.planId).toBe("plan-1");
    expect(server.get("plans", "plan-1")?.data.inputsId).toBe("pi-1");
    expect(server.get("plan_inputs", "pi-1")?.data.levels).toBe('{"Physics":3}');
  });

  it("merge after another account used this device: records get new ids and links follow", async () => {
    const server = new FakeServer();
    await setAccount(A);
    await savePlan(
      { id: "pi-1", userId: "", levels: { Physics: 3 }, exams: {}, focus: "evening", hoursPerWeek: 2, weekends: false, sessionMinutes: 60, updatedAt: 0 },
      { id: "plan-1", inputsId: "pi-1", summary: "s", sessionCount: 1, minutes: 60, unplaced: [], createdAt: now },
      [{ id: "sess-1", userId: "", name: "Study: Physics", kind: "class", day: 3, start: "17:00", end: "18:00", room: "", color: "#2563EB", planId: "plan-1", updatedAt: 0, deletedAt: null }],
    );
    await syncOnce(server, A);
    await signOutLocal(false);

    await setAccount(B);
    await adoptLocalData(B.userId);
    const [sess] = await db.classes.toArray();
    const [plan] = await db.plans.toArray();
    expect(sess!.id).not.toBe("sess-1");
    expect(sess!.planId).toBe(plan!.id);
    expect(plan!.id).not.toBe("plan-1");
    expect(plan!.inputsId).toBe((await db.planInputs.toArray())[0]!.id);
    expect(await syncOnce(server, B)).toBe("ok");
    expect((await getSyncState()).dropped).toBe(0);
    expect(server.get("classes", "sess-1")?.owner).toBe("user-a");
  });

  it("use account data: local records go, the account's arrive", async () => {
    const server = new FakeServer();
    await setAccount(A);
    await addClass({ name: "Account class", day: 0, start: "08:00", end: "09:00", room: "" });
    await updateProfile({ name: "From account", onboarded: true });
    await syncOnce(server, A);

    await freshDevice();
    tick();
    await updateProfile({ name: "Local", onboarded: true }); // newer, but the user chose the account
    await addClass({ name: "Local class", day: 1, start: "08:00", end: "09:00", room: "" });
    await setAccount(A);
    await replaceWithAccountData();
    await syncOnce(server, A);
    expect((await live()).map((c) => c.name)).toEqual(["Account class"]);
    expect((await getProfile()).name).toBe("From account");
  });

  it("sign-out keeps data unless asked to remove it", async () => {
    await setAccount(A);
    await addClass({ name: "Physics", day: 2, start: "13:00", end: "14:30", room: "" });
    await signOutLocal(false);
    expect(await getAccount()).toBeUndefined();
    expect(await live()).toHaveLength(1);
    await signOutLocal(true);
    expect(await db.classes.count()).toBe(0);
    expect(await db.outbox.count()).toBe(0);
  });
});

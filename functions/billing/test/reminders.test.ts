import { describe, expect, it } from "vitest";
import type { Class, PushMessage, Task } from "@timetable/core";
import { handle, subscriptionId, type Subscriptions } from "../src/handler";
import { sendReminders, type PushSubscriptionRow, type ReminderDeps, type StudentData } from "../src/reminders";

// Wednesday 9 Dec 2026, 07:52 in Douala (06:52 UTC).
const NOW = Date.UTC(2026, 11, 9, 6, 52);
const HOUR = 3_600_000;

const cls = (over: Partial<Class>): Class =>
  ({ id: "c1", userId: "u1", name: "Maths", day: 2, start: "08:00", end: "10:00", room: "A12", color: "#2563EB", kind: "class", planId: null, updatedAt: 0, deletedAt: null, ...over }) as Class;
const task = (over: Partial<Task>): Task => ({ id: "t1", userId: "u1", title: "Lab report", dueAt: NOW + 30 * 60_000, done: false, updatedAt: 0, deletedAt: null, ...over }) as Task;
const sub = (id: string, userId = "u1"): PushSubscriptionRow => ({ id, userId, endpoint: `https://push.example/${id}`, p256dh: "k", auth: "a" });

function setup(students: Record<string, StudentData | null | Error>, subs: PushSubscriptionRow[], statusFor: (s: PushSubscriptionRow) => number = () => 201) {
  const logged = new Set<string>();
  const deleted: string[] = [];
  const pushes: { to: string; m: PushMessage }[] = [];
  const d: ReminderDeps = {
    store: {
      subscriptions: async () => subs.filter((s) => !deleted.includes(s.id)),
      student: async (u) => {
        const s = students[u];
        if (s instanceof Error) throw s;
        return s ?? null;
      },
      logOnce: async (u, key) => (logged.has(`${u}|${key}`) ? false : (logged.add(`${u}|${key}`), true)),
      deleteSubscription: async (id) => void deleted.push(id),
      pruneLog: async () => {},
    },
    send: async (s, m) => (pushes.push({ to: s.id, m }), statusFor(s)),
    now: () => NOW,
    log: () => {},
    plusForAll: false,
  };
  return { d, pushes, deleted };
}

const student = (over: Partial<StudentData> = {}): StudentData => ({
  timeZone: "Africa/Douala",
  leadMinutes: 10,
  locale: "en",
  classes: [cls({})],
  tasks: [],
  entitlements: [],
  ...over,
});

describe("sendReminders", () => {
  it("sends what is due to every device the student turned on, once", async () => {
    const { d, pushes } = setup({ u1: student({ tasks: [task({})] }) }, [sub("phone"), sub("laptop")]);
    expect(await sendReminders(d)).toEqual({ sent: 4, students: 1 });
    expect(pushes.filter((p) => p.to === "phone").map((p) => p.m)).toEqual([
      { title: "Maths in 8 min", body: "Starts at 08:00 · A12", url: "/week", tag: `class:c1:2026-12-09` },
      { title: "Due within the hour: Lab report", body: "Due at 08:22", url: "/deadlines", tag: `task1h:t1:${NOW + 30 * 60_000}` },
    ]);
    // The next minute: already sent.
    expect(await sendReminders(d)).toEqual({ sent: 0, students: 1 });
  });

  it("writes in the student's language, and says nothing when nothing is due", async () => {
    const { d, pushes } = setup({ u1: student({ locale: "fr" }), u2: student({ classes: [cls({ start: "11:00" })] }) }, [sub("a"), sub("b", "u2")]);
    await sendReminders(d);
    expect(pushes.map((p) => p.m.title)).toEqual(["Maths dans 8 min"]);
  });

  it("forgets devices that unsubscribed, and keeps going past a student whose data fails", async () => {
    const { d, deleted, pushes } = setup({ u0: new Error("bad row"), u1: student() }, [sub("x", "u0"), sub("gone"), sub("ok")], (s) => (s.id === "gone" ? 410 : 201));
    expect((await sendReminders(d)).sent).toBe(1);
    expect(deleted).toEqual(["gone"]);
    expect(pushes.map((p) => p.to)).toEqual(["gone", "ok"]);
  });

  it("says the day before that Plus ends, unless Plus is open to everyone", async () => {
    const ends = { entitlements: [{ startsAt: NOW - 6 * 24 * HOUR, expiresAt: NOW + 20 * HOUR }], classes: [] };
    const { d, pushes } = setup({ u1: student(ends) }, [sub("a")]);
    await sendReminders(d);
    expect(pushes.map((p) => p.m)).toEqual([{ title: "Your Plus ends tomorrow", body: expect.any(String), url: "/plus", tag: `plusEnd:${NOW + 20 * HOUR}` }]);
    const open = setup({ u1: student(ends) }, [sub("a")]);
    await sendReminders({ ...open.d, plusForAll: true });
    expect(open.pushes).toEqual([]);
    const later = setup({ u1: student({ ...ends, entitlements: [{ startsAt: NOW, expiresAt: NOW + 3 * 24 * HOUR }] }) }, [sub("a")]);
    await sendReminders(later.d);
    expect(later.pushes).toEqual([]);
  });
});

describe("turning reminders on", () => {
  const saved = new Map<string, unknown>();
  const subscriptions: Subscriptions = {
    save: async (row) => void saved.set(row.id, row),
    remove: async (userId, id) => void ((saved.get(id) as { userId?: string } | undefined)?.userId === userId && saved.delete(id)),
  };
  const ask = (userId: string | undefined, body: object) => handle({ userId, headers: {}, bodyText: JSON.stringify(body) }, { notch: null, subscriptions, webhookSecret: "", store: null as never, now: () => NOW, log: () => {} });
  const device = { endpoint: "https://fcm.googleapis.com/fcm/send/abc123", keys: { p256dh: "BPk", auth: "x1" } };

  it("keeps one row per device, for the signed-in student only; works before payments are set up", async () => {
    expect((await ask(undefined, { action: "subscribe", subscription: device })).status).toBe(401);
    expect(await ask("u1", { action: "subscribe", subscription: device })).toEqual({ status: 200, body: { ok: true } });
    await ask("u1", { action: "subscribe", subscription: device });
    expect([...saved.values()]).toEqual([{ id: subscriptionId(device.endpoint), userId: "u1", endpoint: device.endpoint, p256dh: "BPk", auth: "x1", createdAt: NOW }]);
    expect(subscriptionId(device.endpoint)).toMatch(/^ps_[0-9a-f]{33}$/);
    // Someone else can't remove it.
    await ask("u2", { action: "unsubscribe", subscription: { endpoint: device.endpoint } });
    expect(saved.size).toBe(1);
    await ask("u1", { action: "unsubscribe", subscription: { endpoint: device.endpoint } });
    expect(saved.size).toBe(0);
  });

  it("refuses what isn't a push subscription", async () => {
    expect((await ask("u1", { action: "subscribe", subscription: { endpoint: "http://insecure.example/x", keys: device.keys } })).status).toBe(400);
    expect((await ask("u1", { action: "subscribe", subscription: { endpoint: device.endpoint } })).status).toBe(400);
  });
});

describe("the outside timer", () => {
  it("is let in only with the right secret, and never without one set", async () => {
    const { cronOk } = await import("../src/handler");
    const secret = "a-long-timer-secret-123";
    expect(cronOk(secret, secret)).toBe(true);
    expect(cronOk("a-long-timer-secret-124", secret)).toBe(false);
    expect(cronOk(undefined, secret)).toBe(false);
    expect(cronOk("", "")).toBe(false);
    expect(cronOk("short", "short")).toBe(false);
  });
});

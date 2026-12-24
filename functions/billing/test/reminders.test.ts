import { describe, expect, it } from "vitest";
import type { Class, PushMessage, Task } from "@timetable/core";
import { handle, subscriptionId, type Subscriptions } from "../src/handler";
import { planReminders, reminderTick, sendDue, type PushSubscriptionRow, type QueuedReminder, type ReminderDeps, type StudentData } from "../src/reminders";

// Wednesday 9 Dec 2026, 07:52 in Douala (06:52 UTC).
const NOW = Date.UTC(2026, 11, 9, 6, 52);
const HOUR = 3_600_000;
const MIN = 60_000;

const cls = (over: Partial<Class>): Class =>
  ({ id: "c1", userId: "u1", name: "Maths", day: 2, start: "08:00", end: "10:00", room: "A12", color: "#2563EB", kind: "class", planId: null, updatedAt: 0, deletedAt: null, ...over }) as Class;
const task = (over: Partial<Task>): Task => ({ id: "t1", userId: "u1", title: "Lab report", dueAt: NOW + 30 * 60_000, done: false, updatedAt: 0, deletedAt: null, ...over }) as Task;
const sub = (id: string, userId = "u1"): PushSubscriptionRow => ({ id, userId, endpoint: `https://push.example/${id}`, p256dh: "k", auth: "a" });

function setup(students: Record<string, StudentData | null | Error>, subs: PushSubscriptionRow[], statusFor: (s: PushSubscriptionRow) => number = () => 201) {
  const logged = new Set<string>();
  const deleted: string[] = [];
  const pushes: { to: string; m: PushMessage }[] = [];
  const queue = new Map<string, QueuedReminder>();
  const calls = { reads: 0, puts: 0 };
  let now = NOW;
  const d: ReminderDeps = {
    store: {
      subscriptions: async (u) => (calls.reads++, subs.filter((s) => !deleted.includes(s.id) && (!u || s.userId === u))),
      student: async (u) => {
        calls.reads++;
        const s = students[u];
        if (s instanceof Error) throw s;
        return s ?? null;
      },
      sent: async (u, tags) => (calls.reads++, new Set(tags.filter((t) => logged.has(`${u}|${t}`)))),
      logOnce: async (u, key) => (logged.has(`${u}|${key}`) ? false : (logged.add(`${u}|${key}`), true)),
      deleteSubscription: async (id) => void deleted.push(id),
      pruneLog: async () => {},
      queued: async (u) => (calls.reads++, [...queue.values()].filter((q) => !u || q.userId === u)),
      due: async (until) => (calls.reads++, [...queue.values()].filter((q) => q.sendAt <= until).sort((a, b) => a.sendAt - b.sendAt)),
      putQueued: async (q) => void (calls.puts++, queue.set(q.id, q)),
      deleteQueued: async (id) => void queue.delete(id),
    },
    send: async (s, m) => (pushes.push({ to: s.id, m }), statusFor(s)),
    now: () => now,
    log: () => {},
    plusForAll: false,
    queueId: (u, tag) => `${u}|${tag}`,
  };
  const at = (t: number) => (now = t);
  return { d, pushes, deleted, queue, calls, at, students };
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

describe("reminders", () => {
  it("sends what is due to every device the student turned on, once", async () => {
    const { d, pushes } = setup({ u1: student({ tasks: [task({})] }) }, [sub("phone"), sub("laptop")]);
    await planReminders(d);
    expect(await sendDue(d)).toEqual({ sent: 4 });
    expect(pushes.filter((p) => p.to === "phone").map((p) => p.m)).toEqual([
      { title: "Maths in 8 min", body: "Starts at 08:00 · A12", url: "/week", tag: `class:c1:2026-12-09` },
      { title: "Due within the hour: Lab report", body: "Due at 08:22", url: "/deadlines", tag: `task1h:t1:${NOW + 30 * 60_000}` },
    ]);
    // Planned again: already sent, so nothing comes back.
    await planReminders(d);
    expect(await sendDue(d)).toEqual({ sent: 0 });
  });

  it("queues later reminders at their minute, with their wording then", async () => {
    const { d, pushes, queue, at } = setup({ u1: student({ classes: [cls({ start: "09:00" })] }) }, [sub("a")]);
    expect(await planReminders(d)).toEqual({ students: 1, queued: 1 });
    expect([...queue.values()].map((q) => [q.sendAt, q.title])).toEqual([[NOW + 58 * MIN, "Maths in 10 min"]]);
    expect(await sendDue(d)).toEqual({ sent: 0 });
    at(NOW + 58 * MIN + 2_000);
    expect(await sendDue(d)).toEqual({ sent: 1 });
    expect(queue.size).toBe(0);
    expect(pushes.map((p) => p.m.title)).toEqual(["Maths in 10 min"]);
  });

  it("costs one read a minute when nothing is due, and plans only two hours ahead", async () => {
    const { d, calls, queue } = setup({ u1: student({ locale: "fr", classes: [cls({ start: "11:00" })] }) }, [sub("a")]);
    await planReminders(d);
    expect(queue.size).toBe(0);
    calls.reads = 0;
    await sendDue(d);
    expect(calls.reads).toBe(1);
  });

  it("writes in the student's language", async () => {
    const { d, pushes } = setup({ u1: student({ locale: "fr" }), u2: student({ classes: [cls({ start: "11:00" })] }) }, [sub("a"), sub("b", "u2")]);
    await planReminders(d);
    await sendDue(d);
    expect(pushes.map((p) => p.m.title)).toEqual(["Maths dans 8 min"]);
  });

  it("forgets devices that unsubscribed, and keeps going past a student whose data fails", async () => {
    const { d, deleted, pushes } = setup({ u0: new Error("bad row"), u1: student() }, [sub("x", "u0"), sub("gone"), sub("ok")], (s) => (s.id === "gone" ? 410 : 201));
    await planReminders(d);
    expect((await sendDue(d)).sent).toBe(1);
    expect(deleted).toEqual(["gone"]);
    expect(pushes.map((p) => p.to)).toEqual(["gone", "ok"]);
  });

  it("drops what no longer applies, rewrites only what changed, and skips what is too late", async () => {
    const { d, queue, calls, students, at, pushes } = setup({ u1: student({ classes: [cls({ start: "09:00" }), cls({ id: "c2", name: "Physics", start: "08:30" })] }) }, [sub("a")]);
    await planReminders(d);
    expect(queue.size).toBe(2);
    calls.puts = 0;
    await planReminders(d);
    expect(calls.puts).toBe(0);
    (students.u1 as StudentData).classes = [cls({ start: "09:00" })]; // Physics deleted
    await planReminders(d);
    expect([...queue.values()].map((q) => q.title)).toEqual(["Maths in 10 min"]);
    at(NOW + 2 * HOUR); // the timer was down: an hour late is no use
    expect(await sendDue(d)).toEqual({ sent: 0 });
    expect(queue.size).toBe(0);
    expect(pushes).toEqual([]);
  });

  it("plans on the hour, then sends", async () => {
    const { d, at, queue } = setup({ u1: student({ classes: [cls({ start: "09:00" })] }) }, [sub("a")]);
    expect(await reminderTick(d)).toEqual({ sent: 0 });
    expect(queue.size).toBe(0);
    at(Date.UTC(2026, 11, 9, 7, 0));
    expect(await reminderTick(d)).toEqual({ sent: 0, planned: 1 });
  });

  it("says the day before that Plus ends, unless Plus is open to everyone", async () => {
    const ends = { entitlements: [{ startsAt: NOW - 6 * 24 * HOUR, expiresAt: NOW + 20 * HOUR }], classes: [] };
    const { d, pushes } = setup({ u1: student(ends) }, [sub("a")]);
    await planReminders(d);
    await sendDue(d);
    expect(pushes.map((p) => p.m)).toEqual([{ title: "Your Plus ends tomorrow", body: expect.any(String), url: "/plus", tag: `plusEnd:${NOW + 20 * HOUR}` }]);
    const open = setup({ u1: student(ends) }, [sub("a")]);
    await planReminders({ ...open.d, plusForAll: true });
    await sendDue(open.d);
    expect(open.pushes).toEqual([]);
    const later = setup({ u1: student({ ...ends, entitlements: [{ startsAt: NOW, expiresAt: NOW + 3 * 24 * HOUR }] }) }, [sub("a")]);
    await planReminders(later.d);
    await sendDue(later.d);
    expect(later.pushes).toEqual([]);
  });
});

describe("turning reminders on", () => {
  const saved = new Map<string, unknown>();
  const subscriptions: Subscriptions = {
    save: async (row) => void saved.set(row.id, row),
    remove: async (userId, id) => void ((saved.get(id) as { userId?: string } | undefined)?.userId === userId && saved.delete(id)),
  };
  const planned: string[] = [];
  const ask = (userId: string | undefined, body: object) =>
    handle({ userId, headers: {}, bodyText: JSON.stringify(body) }, { notch: null, subscriptions, planReminders: async (u) => void planned.push(u), webhookSecret: "", store: null as never, now: () => NOW, log: () => {} });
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

  it("plans the student's reminders when they subscribe, and when their app asks after a sync", async () => {
    planned.length = 0;
    await ask("u1", { action: "subscribe", subscription: device });
    expect(await ask("u1", { action: "plan" })).toEqual({ status: 200, body: { ok: true } });
    expect((await ask(undefined, { action: "plan" })).status).toBe(401);
    expect(planned).toEqual(["u1", "u1"]);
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

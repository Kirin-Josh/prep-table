/**
 * Repositories: the only way the UI changes data.
 * Every write: validate with Zod → write Dexie → append to the outbox (§5), in one transaction.
 */
import {
  ALL_PARTS,
  classSchema,
  DAY_PARTS,
  partsToWindows,
  windowsToParts,
  pickColor,
  planInputsSchema,
  planSchema,
  profileSchema,
  taskSchema,
  type Class,
  type DayPart,
  type Plan,
  type PlanInputs,
  type Profile,
  type Task,
} from "@timetable/core";
import { db, type ExamPlan, type TableName } from "./db";

/** Commitments share one neutral colour so they read as "busy", not as a subject (§9.4). */
export const COMMITMENT_COLOR = "#475569";
import { newId } from "../ids";
import { deviceLanguage } from "../language";

export const LOCAL_PROFILE_ID = "local";

export function defaultProfile(): Profile {
  let timeZone = "UTC";
  try {
    timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {}
  return {
    id: LOCAL_PROFILE_ID,
    name: "",
    level: "secondary",
    timeZone,
    leadMinutes: 10,
    locale: deviceLanguage(),
    theme: "system",
    onboarded: false,
    generator: null,
    updatedAt: 0,
  };
}

const enqueue = (table: TableName, ids: string[], at: number) =>
  ids.length ? db.outbox.bulkAdd(ids.map((recordId) => ({ table, recordId, at }))) : Promise.resolve();

/** userId stamped on new records: the signed-in account (meta "account"), empty when signed out. */
async function currentUserId(): Promise<string> {
  const a = (await db.meta.get("account"))?.value as { userId?: string } | undefined;
  return a?.userId ?? "";
}

// ---------- Profile ----------

export async function getProfile(): Promise<Profile> {
  return (await db.profile.get(LOCAL_PROFILE_ID)) ?? defaultProfile();
}

export async function updateProfile(patch: Partial<Omit<Profile, "id" | "updatedAt">>): Promise<Profile> {
  return db.transaction("rw", db.profile, db.outbox, async () => {
    const now = Date.now();
    const next = profileSchema.parse({ ...(await getProfile()), ...patch, updatedAt: now });
    await db.profile.put(next);
    await enqueue("profile", [next.id], now);
    return next;
  });
}

// ---------- Classes ----------

export type ClassInput = Pick<Class, "name" | "day" | "start" | "end" | "room"> & Partial<Pick<Class, "color" | "planId" | "kind">>;

export const liveClasses = () => db.classes.filter((c) => c.deletedAt === null).toArray();

export async function addClass(input: ClassInput): Promise<Class> {
  return db.transaction("rw", db.classes, db.outbox, db.profile, db.meta, async () => {
    const now = Date.now();
    const existing = (await liveClasses()).filter((c) => c.planId === null && c.kind !== "commitment");
    const record = classSchema.parse({
      id: newId(),
      userId: await currentUserId(),
      planId: null,
      kind: "class",
      ...input,
      name: input.name.trim(),
      room: input.room.trim(),
      color: input.color ?? pickColor(input.name, existing),
      updatedAt: now,
      deletedAt: null,
    });
    await db.classes.add(record);
    await enqueue("classes", [record.id], now);
    return record;
  });
}

export async function updateClass(id: string, patch: Partial<ClassInput>): Promise<Class> {
  return db.transaction("rw", db.classes, db.outbox, async () => {
    const cur = await db.classes.get(id);
    if (!cur) throw new Error("not found");
    const now = Date.now();
    let color = patch.color ?? cur.color;
    if (patch.name !== undefined && patch.name.trim() !== cur.name && patch.color === undefined) {
      const others = (await liveClasses()).filter((c) => c.id !== id && c.planId === null);
      color = pickColor(patch.name, others);
    }
    const record = classSchema.parse({
      ...cur,
      ...patch,
      name: (patch.name ?? cur.name).trim(),
      room: (patch.room ?? cur.room).trim(),
      color,
      updatedAt: now,
    });
    await db.classes.put(record);
    await enqueue("classes", [id], now);
    return record;
  });
}

async function setDeleted(table: "classes" | "tasks", ids: string[], deletedAt: number | null) {
  const now = Date.now();
  const t = db.table(table);
  await t.where("id").anyOf(ids).modify({ deletedAt, updatedAt: now });
  await enqueue(table, ids, now);
}

export const removeClass = (id: string) => db.transaction("rw", db.classes, db.outbox, () => setDeleted("classes", [id], Date.now()));
export const restoreClass = (id: string) => db.transaction("rw", db.classes, db.outbox, () => setDeleted("classes", [id], null));

/**
 * Generator or class-import result: replaces every lesson and study-plan session (§8.1 step 7).
 * Commitments are kept (§9.4).
 */
export async function replaceAllClasses(classes: Class[]): Promise<void> {
  await db.transaction("rw", [db.classes, db.plans, db.outbox, db.profile, db.meta], async () => {
    const now = Date.now();
    const userId = await currentUserId();
    const old = (await liveClasses()).filter((c) => c.kind !== "commitment").map((c) => c.id);
    if (old.length) await setDeleted("classes", old, now);
    const fresh = classes.map((c) => classSchema.parse({ ...c, userId, updatedAt: now }));
    await db.classes.bulkAdd(fresh);
    await enqueue("classes", fresh.map((c) => c.id), now);
    // The old plan's sessions are gone, so the plan record goes too.
    const plans = await db.plans.filter((p) => p.deletedAt === null).toArray();
    if (plans.length) {
      await db.plans.bulkPut(plans.map((p) => ({ ...p, deletedAt: now, updatedAt: now })));
      await enqueue("plans", plans.map((p) => p.id), now);
    }
  });
}

/** Commitments import: adds the rows as commitments, leaving lessons and existing commitments alone. */
export async function addCommitments(rows: ClassInput[]): Promise<void> {
  await db.transaction("rw", [db.classes, db.outbox, db.profile, db.meta], async () => {
    const now = Date.now();
    const userId = await currentUserId();
    const fresh = rows.map((r) =>
      classSchema.parse({
        id: newId(),
        userId,
        planId: null,
        ...r,
        kind: "commitment",
        name: r.name.trim(),
        room: r.room.trim(),
        color: r.color ?? COMMITMENT_COLOR,
        updatedAt: now,
        deletedAt: null,
      }),
    );
    await db.classes.bulkAdd(fresh);
    await enqueue("classes", fresh.map((c) => c.id), now);
  });
}

// ---------- Tasks ----------

export type TaskInput = Pick<Task, "title" | "kind" | "subject" | "dueAt">;

export async function addTask(input: TaskInput): Promise<Task> {
  return db.transaction("rw", db.tasks, db.outbox, db.profile, db.meta, async () => {
    const now = Date.now();
    const record = taskSchema.parse({
      id: newId(),
      userId: await currentUserId(),
      ...input,
      title: input.title.trim(),
      subject: input.subject.trim(),
      done: false,
      updatedAt: now,
      deletedAt: null,
    });
    await db.tasks.add(record);
    await enqueue("tasks", [record.id], now);
    return record;
  });
}

export async function setTaskDone(id: string, done: boolean): Promise<void> {
  await db.transaction("rw", db.tasks, db.outbox, async () => {
    const now = Date.now();
    await db.tasks.update(id, { done, updatedAt: now });
    await enqueue("tasks", [id], now);
  });
}

export const removeTask = (id: string) => db.transaction("rw", db.tasks, db.outbox, () => setDeleted("tasks", [id], Date.now()));
export const restoreTask = (id: string) => db.transaction("rw", db.tasks, db.outbox, () => setDeleted("tasks", [id], null));

// ---------- Study plan ----------

/** Saves the answers, the plan and its sessions; deletes only the previous plan's sessions (§8.2). */
export async function savePlan(inputs: PlanInputs, plan: Omit<Plan, "userId" | "updatedAt" | "deletedAt">, sessions: Class[]) {
  await db.transaction("rw", [db.classes, db.plans, db.planInputs, db.outbox, db.profile, db.meta], async () => {
    const now = Date.now();
    const userId = await currentUserId();

    const oldSessions = (await liveClasses()).filter((c) => c.planId !== null).map((c) => c.id);
    if (oldSessions.length) await setDeleted("classes", oldSessions, now);
    const oldPlans = await db.plans.filter((p) => p.deletedAt === null).toArray();
    if (oldPlans.length) {
      await db.plans.bulkPut(oldPlans.map((p) => ({ ...p, deletedAt: now, updatedAt: now })));
      await enqueue("plans", oldPlans.map((p) => p.id), now);
    }

    const pi = planInputsSchema.parse({ ...inputs, userId, updatedAt: now });
    await db.planInputs.put(pi);
    await enqueue("planInputs", [pi.id], now);

    const p = planSchema.parse({ ...plan, userId, updatedAt: now, deletedAt: null });
    await db.plans.put(p);
    await enqueue("plans", [p.id], now);

    const fresh = sessions.map((s) => classSchema.parse({ ...s, userId, updatedAt: now }));
    await db.classes.bulkAdd(fresh);
    await enqueue("classes", fresh.map((c) => c.id), now);
  });
}

/**
 * The parts of each day the student is usually free (Week → Free time), kept with the study plan's answers so
 * the plan uses them next time it is built. The first time, the other days start with every part chosen.
 */
export async function setFreeParts(day: number, parts: DayPart[]): Promise<void> {
  await db.transaction("rw", [db.planInputs, db.outbox, db.profile, db.meta], async () => {
    const now = Date.now();
    const userId = await currentUserId();
    const saved = await db.planInputs.orderBy("updatedAt").last();
    const all = saved?.freeTime ? saved.freeTime.map(windowsToParts) : ALL_PARTS();
    all[day] = DAY_PARTS.filter((p) => parts.includes(p));
    const base: PlanInputs = saved ?? { id: newId(), userId, levels: {}, exams: {}, focus: "evening", hoursPerWeek: 6, weekends: false, sessionMinutes: 60, updatedAt: now };
    const pi = planInputsSchema.parse({ ...base, userId, freeTime: all.map(partsToWindows), updatedAt: now });
    await db.planInputs.put(pi);
    await enqueue("planInputs", [pi.id], now);
  });
}

// ---------- Exam plans (P1): this device only, so nothing goes to the outbox ----------

/** One plan per exam: saving again replaces the old one. */
export async function saveExamPlan(plan: Omit<ExamPlan, "createdAt" | "updatedAt">): Promise<void> {
  await db.transaction("rw", db.examPlans, async () => {
    const now = Date.now();
    const old = await db.examPlans.where("examTaskId").equals(plan.examTaskId).toArray();
    await db.examPlans.bulkDelete(old.map((p) => p.id));
    await db.examPlans.add({ ...plan, createdAt: old[0]?.createdAt ?? now, updatedAt: now });
  });
}

export async function setExamSessionDone(planId: string, sessionId: string, done: boolean): Promise<void> {
  await db.examPlans
    .where("id")
    .equals(planId)
    .modify((p) => {
      p.sessions = p.sessions.map((s) => (s.id === sessionId ? { ...s, done } : s));
      p.updatedAt = Date.now();
    });
}

export const removeExamPlan = (id: string) => db.examPlans.delete(id);

// ---------- Reset ----------

/** "Clear all": soft-deletes every record (so sync removes them too) and resets onboarding. */
export async function clearAll(): Promise<void> {
  await db.transaction("rw", [db.classes, db.tasks, db.plans, db.planInputs, db.profile, db.quizzes, db.examPlans, db.outbox, db.meta], async () => {
    const now = Date.now();
    await db.quizzes.clear();
    await db.examPlans.clear();
    const cls = (await liveClasses()).map((c) => c.id);
    if (cls.length) await setDeleted("classes", cls, now);
    const tasks = (await db.tasks.filter((t) => t.deletedAt === null).toArray()).map((t) => t.id);
    if (tasks.length) await setDeleted("tasks", tasks, now);
    const plans = await db.plans.filter((p) => p.deletedAt === null).toArray();
    if (plans.length) {
      await db.plans.bulkPut(plans.map((p) => ({ ...p, deletedAt: now, updatedAt: now })));
      await enqueue("plans", plans.map((p) => p.id), now);
    }
    const cur = await getProfile();
    const reset = profileSchema.parse({ ...defaultProfile(), id: cur.id, theme: cur.theme, locale: cur.locale, updatedAt: now });
    await db.profile.put(reset);
    await enqueue("profile", [reset.id], now);
    await db.meta.where("key").startsWith("sent:").delete();
  });
}

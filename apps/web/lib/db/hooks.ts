"use client";
import { useLiveQuery } from "dexie-react-hooks";
import { sortClasses, type Class, type Plan, type PlanInputs, type Profile, type Task } from "@timetable/core";
import { db, type ExamPlan } from "./db";
import { defaultProfile, LOCAL_PROFILE_ID } from "./repo";

/** `undefined` while loading. */
export function useProfile(): Profile | undefined {
  return useLiveQuery(async () => (await db.profile.get(LOCAL_PROFILE_ID)) ?? defaultProfile(), []);
}

export function useClasses(): Class[] | undefined {
  return useLiveQuery(async () => sortClasses(await db.classes.filter((c) => c.deletedAt === null).toArray()), []);
}

export function useTasks(): Task[] | undefined {
  return useLiveQuery(() => db.tasks.filter((t) => t.deletedAt === null).toArray(), []);
}

/** The current (latest, not deleted) plan, or null. */
export function usePlan(): Plan | null | undefined {
  return useLiveQuery(async () => {
    const plans = await db.plans.filter((p) => p.deletedAt === null).toArray();
    return plans.sort((a, b) => b.createdAt - a.createdAt)[0] ?? null;
  }, []);
}

export function usePlanInputs(): PlanInputs | null | undefined {
  return useLiveQuery(async () => (await db.planInputs.orderBy("updatedAt").last()) ?? null, []);
}

/** Exam plans, nearest exam first, with the exam each is for. Plans of deleted exams are left out. */
export function useExamPlans(): (ExamPlan & { exam: Task })[] | undefined {
  return useLiveQuery(async () => {
    const plans = await db.examPlans.toArray();
    const exams = await db.tasks.bulkGet(plans.map((p) => p.examTaskId));
    return plans.flatMap((p, i) => (exams[i] && exams[i].deletedAt === null ? [{ ...p, exam: exams[i] }] : [])).sort((a, b) => a.date.localeCompare(b.date));
  }, []);
}

/** Sync status for Profile: who is signed in, pending changes, last sync. `undefined` while loading. */
export function useSyncStatus() {
  return useLiveQuery(async () => {
    const [account, sync, pending] = await Promise.all([db.meta.get("account"), db.meta.get("sync"), db.outbox.count()]);
    return {
      account: (account?.value as { userId: string; email: string; name: string } | undefined) ?? null,
      lastSyncAt: (sync?.value as { lastSyncAt?: number | null } | undefined)?.lastSyncAt ?? null,
      failing: ((sync?.value as { failures?: number } | undefined)?.failures ?? 0) > 0,
      pending,
    };
  }, []);
}

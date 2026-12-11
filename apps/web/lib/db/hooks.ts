"use client";
import { useLiveQuery } from "dexie-react-hooks";
import { sortClasses, type Class, type Plan, type PlanInputs, type Profile, type Task } from "@timetable/core";
import { db } from "./db";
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

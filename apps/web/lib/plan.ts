import type { AiPlan } from "@timetable/core";

/** Everyone is on the free plan until Plus can be bought (M7). NEXT_PUBLIC_PLUS_FOR_ALL=1 opens it for testing. */
export const PLAN: AiPlan = process.env.NEXT_PUBLIC_PLUS_FOR_ALL === "1" ? "plus" : "free";

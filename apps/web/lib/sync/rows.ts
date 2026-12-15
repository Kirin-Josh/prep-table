/**
 * Local record ⇄ Appwrite row (§4.2, §4.4). Pure functions, no SDK.
 * Nested values (generator answers, plan levels/exams) travel as JSON text columns.
 * Every incoming row is validated with the same Zod schema the repositories use.
 */
import { classSchema, planInputsSchema, planSchema, profileSchema, taskSchema } from "@timetable/core";
import type { TableName } from "../db/db";
import { LOCAL_PROFILE_ID } from "../db/repo";

export type RemoteTable = "profiles" | "classes" | "tasks" | "plan_inputs" | "plans";

export const REMOTE: Record<TableName, RemoteTable> = {
  profile: "profiles",
  classes: "classes",
  tasks: "tasks",
  planInputs: "plan_inputs",
  plans: "plans",
};

/** The local profile row is always LOCAL_PROFILE_ID; in Appwrite its row id is the user id. */
export const SYNC_TABLES = Object.keys(REMOTE) as TableName[];

type Rec = Record<string, unknown>;

const json = (v: unknown) => JSON.stringify(v ?? null);
const unjson = (v: unknown) => (typeof v === "string" && v ? JSON.parse(v) : null);

/** The row id and column values for a local record. */
export function toRow(table: TableName, rec: Rec, userId: string): { id: string; data: Rec } {
  const { id, ...rest } = rec;
  switch (table) {
    case "profile":
      return { id: userId, data: { ...rest, userId, generator: json(rec.generator) } };
    case "planInputs":
      return { id: String(id), data: { ...rest, userId, levels: json(rec.levels), exams: json(rec.exams), freeTime: json(rec.freeTime) } };
    default:
      return { id: String(id), data: { ...rest, userId } };
  }
}

/** A local record from a row, or null if it fails validation (bad rows are skipped, never applied). */
export function fromRow(table: TableName, id: string, row: Rec): Rec | null {
  const data: Rec = {};
  for (const [k, v] of Object.entries(row)) if (!k.startsWith("$")) data[k] = v;
  try {
    switch (table) {
      case "profile": {
        const { userId: _drop, ...p } = data;
        return parse(profileSchema, { ...p, id: LOCAL_PROFILE_ID, generator: unjson(p.generator) });
      }
      case "classes":
        return parse(classSchema, { ...data, id });
      case "tasks":
        return parse(taskSchema, { ...data, id });
      case "planInputs":
        return parse(planInputsSchema, { ...data, id, levels: unjson(data.levels) ?? {}, exams: unjson(data.exams) ?? {}, freeTime: unjson(data.freeTime) });
      case "plans":
        return parse(planSchema, { ...data, id, unplaced: data.unplaced ?? [] });
    }
  } catch {
    return null;
  }
}

function parse(schema: { safeParse: (v: unknown) => { success: boolean; data?: unknown } }, v: unknown): Rec | null {
  const r = schema.safeParse(v);
  return r.success ? (r.data as Rec) : null;
}

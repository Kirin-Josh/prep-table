/** Quick add in plain words (F2, §11.2): the student's text → proposed classes and deadlines → saved once confirmed. */
import type { Task } from "@timetable/core";
import { db } from "../db/db";
import { addClass, addTask } from "../db/repo";
import { newId } from "../ids";
import { toRows, type Row } from "../import/save";
import type { ImportEntry } from "../import/read";
import { zonedToEpoch } from "../time";
import { callGateway, type Quota } from "./gateway";

/** Same limit as the gateway. */
export const MAX_TEXT = 1000;

/** One editable deadline on the confirm screen. `low` = the reader wasn't sure, or no time was given. */
export interface DeadlineRow {
  key: string;
  title: string;
  kind: Task["kind"];
  subject: string;
  date: string;
  time: string;
  low: boolean;
}

export interface Proposal {
  classes: Row[];
  deadlines: DeadlineRow[];
}

interface Deadline extends Omit<DeadlineRow, "key" | "low"> {
  confidence: "high" | "low";
}

/** Same default as the deadline form. */
const DEFAULT_TIME = "18:00";

export const emptyDeadline = (date: string, title = ""): DeadlineRow => ({ key: newId(), title, kind: "homework", subject: "", date, time: DEFAULT_TIME, low: false });

/** The gateway already checked every row; this guards the shape and makes the rows editable. */
export function toProposal(body: unknown): Proposal {
  const b = (body ?? {}) as { classes?: unknown; deadlines?: unknown };
  const deadlines = (Array.isArray(b.deadlines) ? b.deadlines : []) as Deadline[];
  return {
    classes: toRows((Array.isArray(b.classes) ? b.classes : []) as ImportEntry[]),
    deadlines: deadlines.map(({ confidence, ...d }) => ({ ...d, key: newId(), time: d.time || DEFAULT_TIME, low: confidence === "low" || !d.time })),
  };
}

export async function askQuickAdd(
  input: { text: string; timeZone: string; subjects: string[] },
  signal?: AbortSignal,
): Promise<{ proposal: Proposal; quota: Quota | null }> {
  const { result, quota } = await callGateway("quickAdd", input, signal);
  return { proposal: toProposal(result), quota };
}

/** Keys of the deadlines that can't be saved yet. */
export const invalidDeadlines = (rows: DeadlineRow[]): Set<string> =>
  new Set(rows.filter((r) => !r.title.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(r.date) || !/^\d\d:\d\d$/.test(r.time)).map((r) => r.key));

/** Adds everything, or nothing if one row fails. Existing classes and deadlines stay as they are. */
export async function saveProposal({ classes, deadlines }: Proposal, timeZone: string): Promise<number> {
  await db.transaction("rw", [db.classes, db.tasks, db.outbox, db.profile, db.meta], async () => {
    // One by one: each new class picks its colour from the ones already there.
    for (const c of classes) await addClass({ name: c.name, day: c.day, start: c.start, end: c.end, room: c.room });
    for (const d of deadlines) await addTask({ title: d.title, kind: d.kind, subject: d.subject, dueAt: zonedToEpoch(d.date, d.time, timeZone) });
  });
  return classes.length + deadlines.length;
}

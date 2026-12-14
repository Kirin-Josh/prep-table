/** Turning checked import rows into records. */
import { colorFor, findOverlaps, toMinutes, type Class } from "@timetable/core";
import { addCommitments, replaceAllClasses } from "../db/repo";
import { newId } from "../ids";
import type { ImportEntry, Target } from "./read";

/** One editable row on the review screen. `low` = the reader wasn't sure; cleared once edited. */
export interface Row {
  key: string;
  name: string;
  day: number;
  start: string;
  end: string;
  room: string;
  low: boolean;
}

export const emptyRow = (day = 0): Row => ({ key: newId(), name: "", day, start: "08:00", end: "09:00", room: "", low: false });

export const toRows = (entries: ImportEntry[]): Row[] =>
  entries.map((e) => ({ key: newId(), name: e.name, day: e.day, start: e.start, end: e.end, room: e.room, low: e.confidence === "low" }));

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Problems that block saving: empty name, bad times. Keys of the rows at fault. */
export function invalidRows(rows: Row[]): Set<string> {
  return new Set(rows.filter((r) => !r.name.trim() || !TIME.test(r.start) || !TIME.test(r.end) || toMinutes(r.end) <= toMinutes(r.start)).map((r) => r.key));
}

/** Overlaps with other rows, and (for commitments) with existing lessons. Warnings only. */
export function rowOverlaps(row: Row, rows: Row[], existing: Class[], show = (name: string) => name): string[] {
  if (!TIME.test(row.start) || !TIME.test(row.end) || toMinutes(row.end) <= toMinutes(row.start)) return [];
  const asClasses = rows.filter((r) => r.key !== row.key && r.name.trim()).map((r) => fakeClass(r));
  return findOverlaps([...asClasses, ...existing], { id: row.key, day: row.day, start: row.start, end: row.end }).map(
    (c) => `${show(c.name)} ${c.start}–${c.end}`,
  );
}

const fakeClass = (r: Row): Class => ({
  id: r.key,
  userId: "",
  name: r.name.trim(),
  kind: "class",
  day: r.day,
  start: r.start,
  end: r.end,
  room: r.room,
  color: "#000000",
  planId: null,
  updatedAt: 0,
  deletedAt: null,
});

/** Classes replace every lesson and plan session; commitments are added. Returns how many were saved. */
export async function saveRows(target: Target, rows: Row[]): Promise<number> {
  const clean = rows.map((r) => ({ ...r, name: r.name.trim(), room: r.room.trim() }));
  if (target === "commitments") {
    await addCommitments(clean.map(({ name, day, start, end, room }) => ({ name, day, start, end, room })));
    return clean.length;
  }
  // One colour per subject, in order of first appearance (same rule as the generator).
  const order = [...new Set(clean.map((r) => r.name.toLowerCase()))];
  const now = Date.now();
  await replaceAllClasses(
    clean.map((r) => ({
      ...fakeClass(r),
      id: newId(),
      color: colorFor(order.indexOf(r.name.toLowerCase())),
      updatedAt: now,
    })),
  );
  return clean.length;
}

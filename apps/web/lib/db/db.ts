import Dexie, { type EntityTable } from "dexie";
import type { Class, Plan, PlanInputs, Profile, Task } from "@timetable/core";

export type TableName = "profile" | "classes" | "tasks" | "planInputs" | "plans";

/** A pending sync operation. The record itself is read from its table at push time (latest wins). */
export interface OutboxOp {
  seq?: number;
  table: TableName;
  recordId: string;
  at: number;
}

/** F5. On this device only: not synced, so not in the outbox. */
export interface Quiz {
  id: string;
  /** One of the student's subjects, or "". */
  subject: string;
  topic: string;
  questions: QuizQuestion[];
  /** Made from the start of a long file only. */
  cut: boolean;
  /** 0..100, the last time it was taken. */
  score: number | null;
  takenAt: number | null;
  createdAt: number;
}

export interface QuizQuestion {
  kind: "recall" | "understand" | "apply" | "mistake";
  q: string;
  choices: string[];
  answer: number;
  why: string;
  /** The words of the notes it rests on. */
  source: string;
}

export interface Meta {
  key: string;
  value: unknown;
}

export class TimetableDB extends Dexie {
  profile!: EntityTable<Profile, "id">;
  classes!: EntityTable<Class, "id">;
  tasks!: EntityTable<Task, "id">;
  planInputs!: EntityTable<PlanInputs, "id">;
  plans!: EntityTable<Plan, "id">;
  quizzes!: EntityTable<Quiz, "id">;
  outbox!: EntityTable<OutboxOp, "seq">;
  meta!: EntityTable<Meta, "key">;

  constructor(name = "timetable") {
    super(name);
    // §4.3 — keep in step with the spec. Bump the version for any change.
    this.version(1).stores({
      profile: "id",
      classes: "id, day, planId, updatedAt, deletedAt",
      tasks: "id, dueAt, done, updatedAt, deletedAt",
      planInputs: "id, updatedAt",
      plans: "id, updatedAt, deletedAt",
      outbox: "++seq, table, recordId",
      meta: "key",
    });
    // v2 (§9.4): classes gain `kind`. Same indexes; existing rows are lessons.
    this.version(2)
      .stores({})
      .upgrade((tx) =>
        tx
          .table("classes")
          .toCollection()
          .modify((c: Partial<Class>) => {
            if (c.kind === undefined) c.kind = "class";
          }),
      );
    // v3 (F5): quizzes made from the student's notes.
    this.version(3).stores({ quizzes: "id, createdAt" });
  }
}

export const db = new TimetableDB();

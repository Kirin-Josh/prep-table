import Dexie, { type EntityTable } from "dexie";
import type { Class, ExamSession, ExamSettings, ExamTopic, Plan, PlanInputs, Profile, Task } from "@timetable/core";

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
  /** "recall" and "understand" are only in quizzes made before 2026-12-19. */
  kind: "recall" | "understand" | "apply" | "multiStep" | "analyse" | "evaluate" | "mistake";
  q: string;
  choices: string[];
  answer: number;
  why: string;
  /** The words of the notes it rests on. */
  source: string;
}

/** P1. On this device only, like quizzes. Its sessions have dates, so they are kept here and not as weekly classes. */
export interface ExamPlan {
  id: string;
  /** The exam in Deadlines. While that one is deleted, the plan is hidden. */
  examTaskId: string;
  subject: string;
  /** "YYYY-MM-DD" of the exam in the student's zone. */
  date: string;
  /** In the order to learn them. */
  topics: ExamTopic[];
  settings: ExamSettings;
  sessions: ExamSession[];
  /** Ids of topics that found no time. */
  left: string[];
  createdAt: number;
  updatedAt: number;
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
  examPlans!: EntityTable<ExamPlan, "id">;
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
    // v4 (P1): exam plans.
    this.version(4).stores({ examPlans: "id, examTaskId" });
  }
}

export const db = new TimetableDB();

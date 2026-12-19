/** Quiz taster (F5, §11.2): the student's notes → five questions, kept on this device. */
import { db, type Quiz, type QuizQuestion } from "../db/db";
import { getProfile } from "../db/repo";
import { newId } from "../ids";
import { prepareFile } from "../import/read";
import { AiError, callGateway, type Quota } from "./gateway";

/** Same limits as the gateway (features/quiz.ts). */
export const MAX_NOTES = 12_000;
export const MIN_NOTES = 120;

/** Why these notes gave no quiz. */
export type QuizProblem = "thin" | "notNotes" | "assignment";

/** A photo, PDF or Word file as the gateway takes it. Long Word files are cut, as the gateway cuts long PDFs. */
export async function prepareNotes(file: File): Promise<{ input: object; cut: boolean }> {
  const f = await prepareFile(file);
  if (!("text" in f)) return { input: f, cut: false };
  return { input: { text: f.text.slice(0, MAX_NOTES) }, cut: f.text.length > MAX_NOTES };
}

export async function askQuiz(
  notes: { input: object; cut: boolean },
  subject: string,
  signal?: AbortSignal,
): Promise<{ quiz: Quiz; problem: null; quota: Quota | null } | { quiz: null; problem: QuizProblem; quota: Quota | null }> {
  const { result, quota } = await callGateway("quiz", { ...notes.input, subject, level: (await getProfile()).level }, signal);
  const r = (result ?? {}) as { problem?: string; topic?: unknown; questions?: unknown; cut?: unknown };
  if (r.problem === "thin" || r.problem === "notNotes" || r.problem === "assignment") return { quiz: null, problem: r.problem, quota };
  const questions = (Array.isArray(r.questions) ? r.questions : []) as QuizQuestion[];
  if (questions.length === 0 || typeof r.topic !== "string") throw new AiError("unreadable", quota);
  const now = Date.now();
  const quiz: Quiz = { id: newId(), subject, topic: r.topic, questions, cut: notes.cut || r.cut === true, score: null, takenAt: null, createdAt: now };
  await db.quizzes.add(quiz);
  return { quiz, problem: null, quota };
}

/** Exam planner (P1, §11.3): a syllabus, contents page or typed list → the topics to revise. */
import { prepareFile } from "../import/read";
import { AiError, callGateway, type Quota } from "./gateway";

/** Same limit as the gateway (features/examTopics.ts). */
export const MAX_SYLLABUS = 12_000;

export interface FoundTopic {
  name: string;
  covers: string;
  size: 1 | 2 | 3;
}
export type TopicsProblem = "noTopics" | "otherSubject";

/** The server checked every topic; this only guards the shape. */
export const topicsIn = (v: unknown): FoundTopic[] => {
  const list = (v as { topics?: unknown } | null)?.topics;
  return Array.isArray(list) ? (list as FoundTopic[]).filter((t) => typeof t?.name === "string" && t.name) : [];
};

export async function askTopics(
  source: File | string,
  subject: string,
  signal?: AbortSignal,
): Promise<{ topics: FoundTopic[]; problem: TopicsProblem | null; cut: boolean; quota: Quota | null }> {
  const input = typeof source === "string" ? { text: source } : await prepareFile(source);
  const cut = "text" in input && input.text.length > MAX_SYLLABUS;
  const { result, quota } = await callGateway("examTopics", { ...("text" in input ? { text: input.text.slice(0, MAX_SYLLABUS) } : input), subject }, signal);
  const { problem } = (result ?? {}) as { problem?: string };
  if (problem === "noTopics" || problem === "otherSubject") return { topics: [], problem, cut, quota };
  const topics = topicsIn(result);
  if (topics.length === 0) throw new AiError("unreadable", quota);
  return { topics, problem: null, cut, quota };
}

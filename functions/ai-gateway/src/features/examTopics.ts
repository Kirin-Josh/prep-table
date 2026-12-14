/**
 * P1 Exam countdown planner: a syllabus, contents page or typed list becomes the topics to revise. The
 * student checks them, then the app fits the sessions in by itself (packages/core/src/exam.ts).
 */
import { z } from "zod";
import { MAX_TOPICS } from "@timetable/core";
import system from "../../prompts/examTopics.md";
import type { InputFile, MediaType } from "../providers/types";
import { redact } from "./redact";
import { flatObjects, MAX_BASE64, MEDIA, str } from "./snap";
import { InputError, type Feature } from "./types";

/** Groq's free tier takes 8,000 tokens a minute. Same limit in apps/web/lib/ai/examTopics.ts. */
export const MAX_SYLLABUS = 12_000;

const PROBLEMS = ["none", "noTopics", "otherSubject"] as const;

export interface ExamTopicsInput {
  subject: string;
  source: { file: InputFile } | { text: string };
}

export interface FoundTopic {
  name: string;
  covers: string;
  size: 1 | 2 | 3;
}

export interface ExamTopicsResult {
  problem: (typeof PROBLEMS)[number];
  topics: FoundTopic[];
}

const wire = z.object({
  problem: z.enum(PROBLEMS),
  topics: z.array(z.object({ name: z.string(), covers: z.string(), size: z.int().describe("1, 2 or 3.") })),
});
const { $schema: _, ...schema } = z.toJSONSchema(wire) as Record<string, unknown>;

const bare = (s: string) => s.normalize("NFKD").toLowerCase().replace(/\p{M}/gu, "");
const words = (s: string) => bare(s).match(/[\p{L}\p{N}]+/gu) ?? [];

/** Whether the text mentions the topic at all: the first letters of one real word of it are enough (plurals, endings). */
const mentioned = (topic: FoundTopic, text: string) => {
  const long = words(topic.name).filter((w) => w.length > 3);
  return (long.length ? long : words(topic.name)).some((w) => text.includes(w.slice(0, 5)));
};

/** Too long: end at the last whole point, or else the last whole word. */
function cutAt(s: string, max: number): string {
  if (s.length <= max) return s;
  const start = s.slice(0, max + 1);
  const point = Math.max(start.lastIndexOf(","), start.lastIndexOf(";"));
  return s.slice(0, point > 0 ? point : Math.max(start.lastIndexOf(" "), 0) || max).trim();
}

function clean(list: unknown[], { source }: ExamTopicsInput): FoundTopic[] {
  const text = "text" in source ? bare(source.text) : null;
  const seen = new Set<string>();
  const out: FoundTopic[] = [];
  for (const t of list) {
    const x = (t ?? {}) as Record<string, unknown>;
    const name = redact(cutAt(str(x.name, 300).replace(/^(?:chapter|chapitre|unit|unité|topic|module|leçon|lesson)\s+[\divx]+\s*[:.–-]\s*/i, ""), 60));
    const topic: FoundTopic = { name, covers: redact(cutAt(str(x.covers, 600), 160)), size: x.size === 1 || x.size === 3 ? x.size : 2 };
    const key = words(name).join(" ");
    // Models fill this in with the name again.
    if (words(topic.covers).join(" ") === key) topic.covers = "";
    if (!key || seen.has(key) || (text !== null && !mentioned(topic, text))) continue;
    seen.add(key);
    out.push(topic);
  }
  return out.slice(0, MAX_TOPICS);
}

export const examTopics: Feature<ExamTopicsInput, ExamTopicsResult> = {
  // Naming what a file lists is closer to copying than to thinking, so the small, fast reader does it.
  tier: ({ source }) => ("file" in source ? "read" : "reasoning"),
  system,
  schema,

  parseInput(raw) {
    const b = (raw ?? {}) as Record<string, unknown>;
    const subject = redact(str(b.subject, 60));
    if (typeof b.text === "string") {
      const text = b.text.trim();
      if (text.length > MAX_SYLLABUS) throw new InputError("too_large");
      if (!text) throw new InputError("bad_request");
      return { subject, source: { text: redact(text) } };
    }
    if (!MEDIA.includes(b.mediaType as MediaType) || typeof b.data !== "string" || !b.data) throw new InputError("bad_request");
    if (b.data.length > MAX_BASE64) throw new InputError("too_large");
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(b.data)) throw new InputError("bad_request");
    return { subject, source: { file: { mediaType: b.mediaType as MediaType, data: b.data } } };
  },

  prompt({ subject, source }) {
    const about = subject ? `Subject of the exam, named by the student: ${JSON.stringify(subject)}` : "The student didn't name a subject.";
    return "file" in source ? { input: about, files: [source.file] } : { input: `${about}\n\nWhat the student has to revise, between the lines:\n-----\n${source.text}\n-----` };
  },

  parseOutput(raw, input) {
    const r = wire.safeParse(raw);
    if (!r.success) return null;
    if (r.data.problem !== "none") return { problem: r.data.problem, topics: [] };
    const topics = clean(r.data.topics, input);
    return topics.length ? { problem: "none", topics } : null;
  },

  // A long syllabus can be cut off; the complete topics before the cut are still right.
  salvage: (text, input) => ({ problem: "none", topics: clean(flatObjects(text), input) }),

  worthCounting: (out) => out.topics.length > 0,

  // A class shares one syllabus.
  cacheable: () => true,
};

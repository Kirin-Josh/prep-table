/**
 * F5 Quiz taster: the student's own notes become five multiple-choice questions. A photo or PDF is first
 * copied out as text by a fast model (prompts/readNotes.md), so every quiz is written from text. What makes a question good
 * is in prompts/quiz.md; here the code checks what it can, and a second call solves the quiz blind
 * (prompts/quizCheck.md): a question it answers differently is dropped.
 */
import { z } from "zod";
import system from "../../prompts/quiz.md";
import readSystem from "../../prompts/readNotes.md";
import checkSystem from "../../prompts/quizCheck.md";
import { redact } from "./redact";
import { MAX_BASE64, MEDIA, str } from "./snap";
import { InputError, type Feature } from "./types";
import type { InputFile, MediaType } from "../providers/types";

/** Asked for one more than shown, so one can be dropped. */
export const QUESTIONS = 5;
/** Fewer than this isn't a quiz. */
const MIN_QUESTIONS = 3;
/** About three sentences: less can't give five questions. */
export const MIN_NOTES = 120;
/** About four pages. Groq's free tier takes 8,000 tokens a minute, questions and checks included. Same limit in apps/web/lib/ai/quiz.ts. */
export const MAX_NOTES = 12_000;

/** What a question makes the student do. None is plain recall: every question has to need thinking. */
const KINDS = ["apply", "multiStep", "analyse", "evaluate", "mistake"] as const;
/** The student's level as the prompt names it. Self-taught students have none: it is judged from the notes. */
const LEVELS: Record<string, string> = { secondary: "secondary school", university: "university" };
const PROBLEMS = ["none", "thin", "notNotes", "assignment"] as const;

export interface QuizInput {
  /** The subject the student chose, or "". */
  subject: string;
  /** From LEVELS, or "" when it isn't known. */
  level: string;
  source: { file: InputFile } | { text: string };
  /** The notes were longer than MAX_NOTES: only the start is used. */
  cut: boolean;
}

export interface QuizQuestion {
  kind: (typeof KINDS)[number];
  q: string;
  choices: string[];
  /** Index of the right choice. */
  answer: number;
  why: string;
  /** The words of the notes it rests on. */
  source: string;
}

export interface QuizResult {
  problem: (typeof PROBLEMS)[number];
  topic: string;
  questions: QuizQuestion[];
  /** The quiz covers only the start of a long file. */
  cut: boolean;
}

const wire = z.object({
  problem: z.enum(PROBLEMS),
  topic: z.string(),
  questions: z.array(
    z.object({
      kind: z.enum(KINDS),
      question: z.string(),
      answer: z.string().describe("The correct choice."),
      // The mistake comes first, so each wrong choice follows from one. It isn't shown or kept.
      wrong: z.array(z.object({ mistake: z.string(), choice: z.string() })).describe("Exactly 3 wrong choices, each with the mistake that leads to it."),
      why: z.string(),
      source: z.array(z.string()).describe("1 or 2 pieces, each copied exactly from the notes."),
    }),
  ),
});
const { $schema: _, ...schema } = z.toJSONSchema(wire) as Record<string, unknown>;

const readWire = z.object({ text: z.string() });
const { $schema: ___, ...readSchema } = z.toJSONSchema(readWire) as Record<string, unknown>;

const checkWire = z.object({ answers: z.array(z.object({ n: z.int(), correct: z.array(z.enum(["A", "B", "C", "D"])) })) });
const { $schema: __, ...checkSchema } = z.toJSONSchema(checkWire) as Record<string, unknown>;

/** Only letters and digits (× counts as x), so quotes, dashes, line breaks and accents typed differently don't matter. */
const bare = (s: string) => s.replace(/×/g, "x").normalize("NFKD").toLowerCase().replace(/\p{M}/gu, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Each part of a quote shortened with "…" must be in the notes. */
const quoted = (source: string, notes: string) => {
  const parts = source.split(/…|\.\.\./).map(bare).filter(Boolean);
  return parts.length > 0 && parts.every((p) => notes.includes(p));
};

const LAZY = /^(?:all|none|both|any) of (?:the above|these)|^both [a-d] and [a-d]\b|^(?:toutes?|aucune?)\b.*(?:ci-dessus|réponses)/i;

/** A number and its unit, with the sign kept: -3 and 3 are different choices, though `bare` can't tell. */
const same = (s: string) => s.toLowerCase().replace(/\s+/g, "");

function cleanQuestions(list: z.infer<typeof wire>["questions"], notes: string): QuizQuestion[] {
  const seen = new Set<string>();
  return list.flatMap((x) => {
    const q = str(x.question, 800);
    const right = str(x.answer, 200);
    const wrong = x.wrong.map((w) => str(w.choice, 200));
    const why = str(x.why, 900);
    // A piece that isn't in the notes is left out; without any, the question has nothing to rest on.
    const source = x.source.slice(0, 2).map((s) => str(s, 250)).filter((s) => quoted(s, notes)).join(" … ");
    const choices = [right, ...wrong];
    const ok =
      q && why && source && choices.length === 4 && choices.every((c) => c && !LAZY.test(c)) && new Set(choices.map(same)).size === 4 && !seen.has(same(q));
    if (!ok) return [];
    seen.add(same(q));
    // Models like to put the right answer first; the shuffle is ours.
    const order = [0, 1, 2, 3];
    for (let i = 3; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [order[i], order[j]] = [order[j]!, order[i]!];
    }
    return [{ kind: x.kind, q, choices: order.map((i) => choices[i]!), answer: order.indexOf(0), why, source }];
  });
}

/** How much longer the right choice is than the longest wrong one: a hint that gives the answer away. */
const tell = (x: QuizQuestion) => x.choices[x.answer]!.length / Math.max(...x.choices.filter((_, i) => i !== x.answer).map((c) => c.length));

/** Leaves out the spare questions: first from a kind there is enough of, then the one whose answer stands out most. */
function best(list: QuizQuestion[]): QuizQuestion[] {
  const kept = [...list];
  while (kept.length > QUESTIONS) {
    const twice = kept.filter((x) => kept.filter((y) => y.kind === x.kind).length > 1);
    const worst = (twice.length ? twice : kept).reduce((a, b) => (tell(b) > tell(a) ? b : a));
    kept.splice(kept.indexOf(worst), 1);
  }
  return kept;
}

const LETTERS = ["A", "B", "C", "D"] as const;

export const quiz: Feature<QuizInput, QuizResult> = {
  tier: () => "quiz",
  system,
  schema,

  parseInput(raw) {
    const b = (raw ?? {}) as Record<string, unknown>;
    const subject = redact(str(b.subject, 60));
    const level = typeof b.level === "string" && Object.hasOwn(LEVELS, b.level) ? LEVELS[b.level]! : "";
    if (typeof b.text === "string") {
      const text = b.text.trim();
      if (text.length > MAX_NOTES) throw new InputError("too_large");
      if (text.length < MIN_NOTES) throw new InputError("bad_request");
      return { subject, level, source: { text: redact(text) }, cut: false };
    }
    if (!MEDIA.includes(b.mediaType as MediaType) || typeof b.data !== "string" || !b.data) throw new InputError("bad_request");
    if (b.data.length > MAX_BASE64) throw new InputError("too_large");
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(b.data)) throw new InputError("bad_request");
    return { subject, level, source: { file: { mediaType: b.mediaType as MediaType, data: b.data } }, cut: false };
  },

  prepare: {
    tier: "read",
    system: readSystem,
    schema: readSchema,
    prompt: ({ source }) => ("file" in source ? { input: "Copy out the notes in this file.", files: [source.file] } : null),
    apply(raw, input) {
      const text = redact(readWire.parse(raw).text.trim());
      return { ...input, source: { text: text.slice(0, MAX_NOTES) }, cut: text.length > MAX_NOTES };
    },
  },

  shortcut: ({ source }) => ("text" in source && source.text.length < MIN_NOTES ? { problem: "thin", topic: "", questions: [], cut: false } : null),

  prompt({ subject, level, source }) {
    const about = subject ? `Subject, chosen by the student: ${JSON.stringify(subject)}` : "The student didn't name a subject.";
    return { input: `${about}\nLevel: ${level || "not given"}.\n\nThe student's notes, between the lines:\n-----\n${"text" in source ? source.text : ""}\n-----\n\nWrite every question, choice and explanation in the language of these notes.` };
  },

  parseOutput(raw, { source, cut }) {
    const r = wire.safeParse(raw);
    if (!r.success) return null;
    const { problem } = r.data;
    const topic = redact(str(r.data.topic, 60));
    if (problem !== "none") return { problem, topic, questions: [], cut };
    const questions = cleanQuestions(r.data.questions, "text" in source ? bare(source.text) : "");
    return topic && questions.length >= MIN_QUESTIONS ? { problem, topic, questions, cut } : null;
  },

  check: {
    // Not the writer's model: writing hard questions uses up most of its tokens a minute at Groq, which counts per model.
    tier: "fast",
    system: checkSystem,
    schema: checkSchema,
    prompt: (out) =>
      out.questions.length === 0
        ? null
        : out.questions
            .map((x, i) => `Question ${i + 1}\nFrom the lesson: ${x.source}\n${x.q}\n${x.choices.map((c, j) => `${LETTERS[j]}. ${c}`).join("\n")}`)
            .join("\n\n"),
    apply(raw, out) {
      const r = checkWire.safeParse(raw);
      if (!r.success) return out;
      const said = new Map(r.data.answers.map((a) => [a.n, [...new Set(a.correct)].join()]));
      // Exactly the one answer: a second choice that would also do is as bad as a wrong one.
      const questions = out.questions.filter((x, i) => said.get(i + 1) === LETTERS[x.answer]);
      return questions.length >= MIN_QUESTIONS ? { ...out, questions } : null;
    },
  },

  finish: (out) => ({ ...out, questions: best(out.questions) }),

  // A broken quiz has nothing to pre-fill.
  salvage: () => ({ problem: "none", topic: "", questions: [], cut: false }),

  worthCounting: (out) => out.questions.length > 0,

  // Notes are personal.
  cacheable: () => false,
};

/**
 * F1 Snap your timetable: a photo, PDF or Word file becomes weekly slots. Every row is checked against the same
 * rules as the app, and the student reviews them all before anything is saved.
 */
import { hhmm, toMinutes } from "@timetable/core";
import { z } from "zod";
import system from "../../prompts/snap.md";
import type { InputFile, MediaType } from "../providers/types";
import { DAYS } from "./dates";
import { redact } from "./redact";
import { InputError, type Feature, type Locale } from "./types";

export type Target = "classes" | "commitments";

export interface SnapInput {
  target: Target;
  /** A picture or PDF, or the text of a Word file (the app unpacks those: no model reads them). */
  source: { file: InputFile } | { text: string };
  locale: Locale;
}

export interface SnapEntry {
  name: string;
  /** 0 = Monday … 6 = Sunday. */
  day: number;
  start: string;
  end: string;
  room: string;
  confidence: "high" | "low";
  /** The class or stream it is for, when the file covers several; the student then picks theirs. */
  group?: string;
}

export interface SnapResult {
  entries: SnapEntry[];
  /** Short notes in the student's language, plus "#dropped:N" when rows had to be left out. */
  warnings: string[];
}

/** 5 MB file as base64, plus a little slack. */
export const MAX_BASE64 = Math.ceil((5 * 1024 * 1024 * 4) / 3) + 16;
/** Keep in step with MAX_WORD_TEXT in apps/web/lib/import/docx.ts. */
export const MAX_FILE_TEXT = 20_000;
export const MEDIA: MediaType[] = ["image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf"];

/** The shape the model must answer in. Ranges and formats are checked per row in `clean`, so one bad row doesn't sink the rest. */
const wire = z.object({
  entries: z.array(
    z.object({
      name: z.string(),
      day: z.enum(DAYS),
      start: z.string().describe('24-hour "HH:MM".'),
      end: z.string().describe('24-hour "HH:MM", after start.'),
      room: z.string(),
      group: z.string().describe('The class or stream this slot is for, or "" when the timetable covers only one.'),
      confidence: z.enum(["high", "low"]),
    }),
  ),
  warnings: z.array(z.string()),
});
const { $schema: _, ...schema } = z.toJSONSchema(wire) as Record<string, unknown>;

const HINT: Record<Target, string> = {
  classes: "This is the student's CLASS timetable: lessons, lectures, labs, tutorials.",
  commitments:
    "This is the student's timetable of OTHER COMMITMENTS (not lessons): work shifts, chores, church, sport, music, travel, family time. Use short activity names.",
};
const LANGUAGE: Record<Locale, string> = { en: "English", fr: "French" };

export const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Keeps only rows the app would accept; counts the rest so the student hears about them. */
export function clean(raw: { entries: unknown[]; warnings: unknown[] }): SnapResult {
  const entries: SnapEntry[] = [];
  let dropped = 0;
  for (const e of raw.entries) {
    const x = (e ?? {}) as Record<string, unknown>;
    const name = str(x.name, 60);
    const start = str(x.start, 5).padStart(5, "0");
    const end = str(x.end, 5).padStart(5, "0");
    const day = (DAYS as readonly unknown[]).indexOf(x.day);
    if (!name || day < 0 || !hhmm.safeParse(start).success || !hhmm.safeParse(end).success || toMinutes(end) <= toMinutes(start)) {
      dropped++;
      continue;
    }
    const group = str(x.group, 60);
    entries.push({ name, day, start, end, room: str(x.room, 40), confidence: x.confidence === "high" ? "high" : "low", ...(group && { group }) });
  }
  entries.sort((a, b) => a.day - b.day || toMinutes(a.start) - toMinutes(b.start));
  const warnings = raw.warnings
    .map((w) => str(w, 200))
    .filter((w) => w && !w.startsWith("#"))
    .slice(0, 5);
  return { entries, warnings: dropped ? [...warnings, `#dropped:${dropped}`] : warnings };
}

/** The complete flat objects in a cut-off or malformed JSON answer. */
export function flatObjects(text: string): object[] {
  return (text.match(/\{[^{}]*\}/g) ?? []).flatMap((m) => {
    try {
      return [JSON.parse(m) as object];
    } catch {
      return [];
    }
  });
}

export const snap: Feature<SnapInput, SnapResult> = {
  // A Word file is only text, so it can use the text provider, with the vision one as its fallback.
  tier: ({ source }) => ("file" in source ? "vision" : "reasoning"),
  system,
  schema,

  parseInput(raw) {
    const b = (raw ?? {}) as Record<string, unknown>;
    const { target, mediaType, data, text } = b;
    if (target !== "classes" && target !== "commitments") throw new InputError("bad_request");
    const locale = b.locale === "fr" ? "fr" : "en";
    if (typeof text === "string" && text.trim()) {
      if (text.length > MAX_FILE_TEXT) throw new InputError("too_large");
      return { target, source: { text: redact(text.trim()) }, locale };
    }
    if (!MEDIA.includes(mediaType as MediaType) || typeof data !== "string" || !data) {
      throw new InputError("bad_request");
    }
    if (data.length > MAX_BASE64) throw new InputError("too_large");
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(data)) throw new InputError("bad_request");
    return { target, source: { file: { mediaType: mediaType as MediaType, data } }, locale };
  },

  prompt({ target, source, locale }) {
    const input = `${HINT[target]}\nWrite warnings in ${LANGUAGE[locale]}.`;
    return "file" in source
      ? { input, files: [source.file] }
      : { input: `${input}\n\nThe text of the student's Word file, between the lines:\n-----\n${source.text}\n-----` };
  },

  parseOutput(raw) {
    const r = wire.safeParse(raw);
    return r.success ? clean(r.data) : null;
  },

  salvage(text) {
    const { entries } = clean({ entries: flatObjects(text), warnings: [] });
    return { entries: entries.map((e) => ({ ...e, confidence: "low" as const })), warnings: [] };
  },

  worthCounting: (out) => out.entries.length > 0,

  // Classmates often send the same picture of a class timetable. Commitments are personal: never kept.
  cacheable: ({ target }) => target === "classes",
};

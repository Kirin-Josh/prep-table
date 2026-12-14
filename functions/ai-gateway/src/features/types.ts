import type { Tier } from "../config";
import type { InputFile } from "../providers/types";

export type Locale = "en" | "fr";

export class InputError extends Error {
  constructor(readonly code: "bad_request" | "too_large") {
    super(code);
    this.name = "InputError";
  }
}

/** One AI feature (F1, F2, …): what it accepts, what it asks, and how its answer is checked. */
export interface Feature<In, Out extends object> {
  /** Checks what the browser sent. Throws InputError. */
  parseInput(raw: unknown, now: number): In;
  tier(input: In): Tier;
  system: string;
  schema: Record<string, unknown>;
  prompt(input: In): { input: string; files?: InputFile[] };
  /** Checks the model's JSON. Null = not usable: ask once more. */
  parseOutput(raw: unknown, input: In): Out | null;
  /** The best that can be saved from a broken answer, to pre-fill the manual form. */
  salvage(text: string, input: In): Out;
  /** False when the student got nothing out of it, so it isn't counted. */
  worthCounting(out: Out): boolean;
  /** Whether an identical request may be answered from the cache, for any student. */
  cacheable(input: In): boolean;
}

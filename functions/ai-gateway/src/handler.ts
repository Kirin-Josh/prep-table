/**
 * Every AI request (§11.6): sign-in → input → allowance → budget → cache → model → check the answer
 * (ask once more if it's unusable) → count it. No Appwrite or network objects here, so it can be tested.
 */
import { createHash } from "node:crypto";
import { AI_LIMITS, aiMonth, aiPeriod, aiResetsOn, type AiFeature, type AiPlan } from "@timetable/core";
import { ask, PausedError, REROUTE_AT, type AskDeps } from "./ask";
import { examTopics } from "./features/examTopics";
import { quickAdd } from "./features/quickAdd";
import { quiz } from "./features/quiz";
import { snap } from "./features/snap";
import { whyPlan } from "./features/whyPlan";
import { InputError, type Feature } from "./features/types";
import { ProviderError } from "./providers/types";
import { BUDGET } from "./store";

/** Attempts a day per user across all features, failed ones included: stops someone looping on bad photos. */
export const DAILY_ATTEMPTS = 40;

const FEATURES: Record<AiFeature, Feature<any, any>> = { snap, quickAdd, whyPlan, quiz, examTopics };

export interface Quota {
  /** Infinity (null once it is JSON) when the feature has no monthly limit. */
  limit: number;
  remaining: number;
  resetsOn: string;
}

export type ErrorCode = "unauthorized" | "age" | "bad_request" | "too_large" | "limit" | "daily_limit" | "unreadable" | "busy" | "paused" | "failed";

export interface Answer {
  status: number;
  body: { result: object; quota: Quota } | { error: ErrorCode; quota?: Quota; partial?: object };
}

export interface Deps extends AskDeps {
  plan: (userId: string) => Promise<AiPlan>;
  /** The student said they are 18 or older (account preference `adult`). Gemini's and Groq's terms require it. */
  adult: (userId: string) => Promise<boolean>;
}

const fail = (status: number, error: ErrorCode, more: { quota?: Quota; partial?: object } = {}): Answer => ({ status, body: { error, ...more } });

/** The model answered, but not with anything usable. */
class UnusableError extends Error {
  constructor(readonly text: string) {
    super("unusable answer");
  }
}

export async function handle(userId: string | undefined, body: unknown, d: Deps): Promise<Answer> {
  if (!userId) return fail(401, "unauthorized");
  const b = (body ?? {}) as { feature?: unknown; input?: unknown };
  if (typeof b.feature !== "string" || !Object.hasOwn(FEATURES, b.feature)) return fail(400, "bad_request");
  const name = b.feature as AiFeature;
  const feature = FEATURES[name];
  if (!(await d.adult(userId))) return fail(403, "age");

  const now = d.now();
  let input: unknown;
  try {
    input = feature.parseInput(b.input, now);
  } catch (e) {
    if (e instanceof InputError) return fail(e.code === "too_large" ? 413 : 400, e.code);
    throw e;
  }

  const period = aiPeriod(name, now);
  const plan = await d.plan(userId);
  const limit = AI_LIMITS[name][plan];
  const quota = (used: number): Quota => ({ limit, remaining: Math.max(0, limit - used), resetsOn: aiResetsOn(name, now) });

  if ((await d.store.add(userId, "attempts", new Date(now).toISOString().slice(0, 10), 1)) > DAILY_ATTEMPTS) return fail(429, "daily_limit");

  // Take one use up front (atomic, so parallel requests can't slip past the limit) and give it back unless it helped.
  const used = await d.store.add(userId, name, period, 1);
  let counted = false;
  try {
    if (used > limit) return fail(429, "limit", { quota: quota(limit) });

    if (plan === "free" && d.config.monthlyBudget) {
      const spent = (await d.store.get(BUDGET, "all", aiMonth(now))) / 1e6;
      if (spent >= d.config.monthlyBudget * REROUTE_AT) throw new PausedError("monthly budget");
    }

    const hash = feature.cacheable(input)
      ? createHash("sha256")
          .update(JSON.stringify([name, feature.system, feature.schema, input]))
          .digest("hex")
      : null;
    const hit = hash && (await d.store.cacheGet(hash));
    if (hit) return { status: 200, body: { result: JSON.parse(hit), quota: quota(used - 1) } };

    const result = await run(name, feature, input, d);
    counted = feature.worthCounting(result);
    if (hash && counted) await d.store.cacheSet(hash, name, JSON.stringify(result));
    return { status: 200, body: { result, quota: quota(counted ? used : used - 1) } };
  } catch (e) {
    const more = { quota: quota(used - 1) };
    if (e instanceof UnusableError) return fail(422, "unreadable", { ...more, partial: feature.salvage(e.text, input) });
    if (e instanceof PausedError) {
      d.log(e.message);
      return fail(503, "paused", more);
    }
    if (e instanceof ProviderError) {
      if (e.kind === "input") return fail(422, "unreadable", more);
      if (e.kind !== "config") return fail(503, "busy", more);
      d.log(`configuration problem: ${e.message}`);
    } else {
      d.log(`failed: ${e instanceof Error ? e.message : String(e)}`);
    }
    return fail(500, "failed", more);
  } finally {
    if (!counted) await d.store.add(userId, name, period, -1);
  }
}

/** Enough for a check, and to answer the student in time if it fails. */
const CHECK_MS = 25_000;

async function checked(name: AiFeature, feature: Feature<any, any>, out: object, d: Deps): Promise<object | null> {
  const input = feature.check?.prompt(out);
  if (!feature.check || !input) return out;
  const { tier, system, schema, apply } = feature.check;
  try {
    const r = await ask({ feature: `${name}Check`, tier, system, schema, input }, { ...d, deadline: Math.min(d.deadline, d.now() + CHECK_MS) });
    return apply(JSON.parse(r.text), out);
  } catch {
    // The check is an extra: when it can't run, the answer has still passed the code's own checks.
    d.log(`${name}: not checked`);
    return out;
  }
}

async function prepared(name: AiFeature, { prepare }: Feature<any, any>, input: unknown, d: Deps): Promise<unknown> {
  const q = prepare?.prompt(input);
  if (!prepare || !q) return input;
  const r = await ask({ feature: `${name}Read`, tier: prepare.tier, system: prepare.system, schema: prepare.schema, ...q }, d);
  try {
    return prepare.apply(JSON.parse(r.text), input);
  } catch {
    throw new UnusableError(""); // cut off or declined
  }
}

async function run(name: AiFeature, feature: Feature<any, any>, asked: unknown, d: Deps): Promise<object> {
  const input = await prepared(name, feature, asked, d);
  const ready = feature.shortcut?.(input);
  if (ready) return ready;
  let text = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const r = await ask({ feature: name, tier: feature.tier(input), system: feature.system, schema: feature.schema, ...feature.prompt(input) }, d);
    text = r.text;
    // Asking again would only be cut off or declined again.
    if (r.stop !== "done") break;
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      continue;
    }
    const out = feature.parseOutput(raw, input);
    const good = out && (await checked(name, feature, out, d));
    if (good) return feature.finish?.(good) ?? good;
  }
  throw new UnusableError(text);
}

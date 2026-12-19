/**
 * One question to a model: picks the provider, watches the free caps, falls back, logs tokens and
 * cost (§11.6.1, §11.7). Logs never contain what the student sent or what came back.
 */
import { aiMonth } from "@timetable/core";
import type { Config, Target, Tier } from "./config";
import { ProviderError, type Completion, type CompleteRequest } from "./providers/types";
import { BUDGET, PROVIDER, type Store } from "./store";

export const REROUTE_AT = 0.8;
export const PAUSE_AT = 0.95;
/** Leaves time for the other provider. With no other provider, a call may use all the time there is. */
const CALL_MS = 50_000;
/** Waits before asking an overloaded provider again, when there is no other one to ask. */
const AGAIN_MS = [2_000, 6_000];
/** Before asking a rate-limited provider once more, when the other one failed too: its tokens a minute come back quickly. */
const AFTER_RATE_MS = 10_000;
/** Not worth asking again with less time than this. */
const MIN_LEFT_MS = 25_000;

/** Free AI is paused: a provider is nearly at its daily cap, or the month's budget is nearly spent. */
export class PausedError extends Error {
  constructor(readonly why: string) {
    super(`paused: ${why}`);
    this.name = "PausedError";
  }
}

export interface AskDeps {
  config: Config;
  store: Store;
  now: () => number;
  log: (msg: string) => void;
  /** Epoch ms by which the whole request must be over. */
  deadline: number;
  wait: (ms: number) => Promise<void>;
}

export type Question = Omit<CompleteRequest, "model" | "signal"> & { feature: string; tier: Tier };

/** Gemini's daily quota restarts at midnight Pacific time; others are counted by UTC day. */
export function providerDay(provider: string, now: number): string {
  const timeZone = provider === "gemini" ? "America/Los_Angeles" : "UTC";
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** Share of the provider's daily cap already used, 0 when the cap isn't watched. */
async function load(provider: string, d: AskDeps): Promise<number> {
  const cap = d.config.dailyCap(provider);
  return cap ? (await d.store.get(PROVIDER, provider, providerDay(provider, d.now()))) / cap : 0;
}

/**
 * Who answers when the first is overloaded, or null. Text goes to the other provider. Photos and PDFs stay
 * with providers that read them: another model, which has its own capacity.
 */
function fallbackFor(q: Question, primary: Target, d: AskDeps): Target | null {
  if (q.files?.length) return d.config.filesFallback().find((t) => t.provider !== primary.provider || t.model !== primary.model) ?? null;
  try {
    const f = d.config.target("fallback");
    return f.provider === primary.provider ? null : f;
  } catch {
    return null; // not set up
  }
}

export async function ask(q: Question, d: AskDeps): Promise<Completion> {
  const primary = d.config.target(q.tier);
  const other = fallbackFor(q, primary, d);
  const primaryLoad = await load(primary.provider, d);
  const otherLoad = other ? await load(other.provider, d) : 1;

  if (other && primaryLoad >= REROUTE_AT && otherLoad < REROUTE_AT) return call(other, q, d);
  if (primaryLoad >= PAUSE_AT) throw new PausedError(`${primary.provider} daily cap`);

  const backup = other && otherLoad < PAUSE_AT ? other : null;
  for (let n = 0; ; n++) {
    try {
      return await call(primary, q, d, backup ? CALL_MS : Infinity);
    } catch (e) {
      const kind = e instanceof ProviderError ? e.kind : null;
      if (backup && (kind === "rate" || kind === "server")) {
        try {
          return await call(backup, q, d);
        } catch (e2) {
          const down = e2 instanceof ProviderError && (e2.kind === "rate" || e2.kind === "server");
          if (kind !== "rate" || !down || d.deadline - d.now() - AFTER_RATE_MS < MIN_LEFT_MS) throw e2;
          await d.wait(AFTER_RATE_MS);
          return call(primary, q, d);
        }
      }
      const pause = AGAIN_MS[n];
      if (kind !== "server" || pause === undefined || d.deadline - d.now() - pause < MIN_LEFT_MS) throw e;
      await d.wait(pause);
    }
  }
}

async function call(t: Target, q: Question, d: AskDeps, maxMs = CALL_MS): Promise<Completion> {
  const started = d.now();
  const left = d.deadline - started;
  if (left < 1000) throw new ProviderError("server", "out of time");
  await d.store.add(PROVIDER, t.provider, providerDay(t.provider, started), 1);

  const entry = { feature: q.feature, provider: t.provider, model: t.model };
  let r: Completion;
  try {
    r = await t.complete({
      model: t.model,
      system: q.system,
      input: q.input,
      files: q.files,
      schema: q.schema,
      signal: AbortSignal.timeout(Math.min(maxMs, left)),
    });
  } catch (e) {
    d.log(JSON.stringify({ ai: "error", ...entry, ms: d.now() - started, error: e instanceof Error ? e.message : String(e) }));
    throw e;
  }

  const price = d.config.prices[t.model];
  const costUsd = price ? (r.inputTokens * price.in + r.outputTokens * price.out) / 1e6 : 0;
  d.log(
    JSON.stringify({
      ai: "ok",
      ...entry,
      ms: d.now() - started,
      stop: r.stop,
      inputTokens: r.inputTokens,
      outputTokens: r.outputTokens,
      costUsd,
      ...(price ? {} : { unpriced: true }),
    }),
  );
  // Kept in millionths of a dollar, so the counter stays a whole number.
  if (costUsd > 0) await d.store.add(BUDGET, "all", aiMonth(started), Math.ceil(costUsd * 1e6));
  return r;
}

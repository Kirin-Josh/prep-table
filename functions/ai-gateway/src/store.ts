/** Counters and cache the gateway needs, so the logic can be tested without Appwrite. */
export interface Store {
  /** Adds to a counter (atomically) and returns the new value. A negative delta gives a use back. */
  add(who: string, what: string, period: string, delta: number): Promise<number>;
  get(who: string, what: string, period: string): Promise<number>;
  cacheGet(hash: string): Promise<string | null>;
  cacheSet(hash: string, feature: string, result: string): Promise<void>;
}

/** Owners of the rows that belong to no student. Appwrite user IDs can't start with "_". */
export const PROVIDER = "_provider";
export const BUDGET = "_budget";

/** In memory: for tests and `pnpm try`. */
export function memoryStore(): Store & { counts: Map<string, number>; cache: Map<string, string> } {
  const counts = new Map<string, number>();
  const cache = new Map<string, string>();
  const k = (...parts: string[]) => parts.join("|");
  return {
    counts,
    cache,
    get: async (who, what, period) => counts.get(k(who, what, period)) ?? 0,
    add: async (who, what, period, delta) => {
      const n = (counts.get(k(who, what, period)) ?? 0) + delta;
      counts.set(k(who, what, period), n);
      return n;
    },
    cacheGet: async (hash) => cache.get(hash) ?? null,
    cacheSet: async (hash, _feature, result) => void cache.set(hash, result),
  };
}

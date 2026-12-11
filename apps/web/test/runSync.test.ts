import { beforeEach, describe, expect, it, vi } from "vitest";

const calls: string[] = [];
let account: { userId: string } | undefined;
let release: (() => void) | null = null;

vi.mock("@/lib/appwrite/config", () => ({ accountsEnabled: true }));
vi.mock("@/lib/appwrite/remote", () => ({ appwriteRemote: {} }));
vi.mock("@/lib/sync/engine", () => ({
  getAccount: async () => account,
  getSyncState: async () => ({ lastSyncAt: null, failures: 0, retryAt: 0, dropped: 0 }),
  syncOnce: async () => {
    calls.push("sync");
    // Hold the run open until the test releases it.
    await new Promise<void>((r) => (release = r));
    return "ok";
  },
}));

vi.stubGlobal("navigator", { onLine: true });
const { runSync } = await import("@/lib/sync");
const settle = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  calls.length = 0;
  account = undefined;
  release = null;
});

describe("runSync", () => {
  it("a run with nothing to do neither loops nor blocks later runs", async () => {
    // Signed out: each run returns at once. Many calls must all settle (no endless chain).
    await Promise.all(Array.from({ length: 20 }, () => runSync()));
    expect(calls).toEqual([]);
    // Signing in later still syncs.
    account = { userId: "u" };
    const p = runSync();
    await vi.waitFor(() => expect(calls).toEqual(["sync"]));
    release!();
    await p;
  });

  it("calls during a run share one queued follow-up run", async () => {
    account = { userId: "u" };
    const first = runSync();
    await vi.waitFor(() => expect(calls).toHaveLength(1)); // running, held open
    const later = [runSync(), runSync(true), runSync()];
    expect(later[0]).toBe(later[1]);
    expect(later[1]).toBe(later[2]);
    release!();
    await first;
    await vi.waitFor(() => expect(calls).toHaveLength(2)); // the follow-up started
    await settle();
    expect(calls).toHaveLength(2); // and only one
    release!();
    await Promise.all(later);
    expect(calls).toHaveLength(2);
  });
});

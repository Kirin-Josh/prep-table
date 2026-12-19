import { afterEach, describe, expect, it, vi } from "vitest";
import { ask, PausedError, providerDay, type Question } from "../src/ask";
import { readConfig, type Config, type Target } from "../src/config";
import { clean, MAX_BASE64, MAX_FILE_TEXT, snap } from "../src/features/snap";
import { DAILY_ATTEMPTS, handle, type Deps } from "../src/handler";
import { anthropic } from "../src/providers/anthropic";
import { gemini } from "../src/providers/gemini";
import { openaiCompatible } from "../src/providers/openaiCompatible";
import { kindOf, ProviderError, type Complete, type Completion } from "../src/providers/types";
import { isReplyId, sendReply } from "../src/appwriteStore";
import { memoryStore } from "../src/store";

const NOW = Date.UTC(2026, 11, 12, 9);
const MATHS = { name: "Maths", day: 0, start: "08:00", end: "10:00", room: "B12", confidence: "high" };
/** As the model writes it: days by name. */
const SENT = { ...MATHS, day: "Monday", group: "" };
const good = JSON.stringify({ entries: [SENT], warnings: [] });
const done = (text: string, over: Partial<Completion> = {}): Completion => ({ text, stop: "done", inputTokens: 1000, outputTokens: 500, ...over });

const body = (over: object = {}) => ({ feature: "snap", input: { target: "classes", mediaType: "image/png", data: "iVBORw0KGgo=", locale: "fr", ...over } });

/** `gem` answers for gemini (photos, and the text fallback), `groq` for groq. */
function setup(gem: Complete, opts: { groq?: Complete; lite?: Complete; caps?: Record<string, number>; budget?: number; prices?: Config["prices"] } = {}) {
  const store = memoryStore();
  const log = vi.fn();
  const g: Target = { provider: "gemini", model: "gem", complete: gem };
  const q: Target = { provider: "groq", model: "gpt", complete: opts.groq ?? gem };
  const d: Deps = {
    config: {
      target: (t) => (t === "vision" || t === "fallback" ? g : q),
      filesFallback: () => (opts.lite ? [g, { provider: "gemini", model: "lite", complete: opts.lite }] : []),
      dailyCap: (p) => opts.caps?.[p] ?? null,
      monthlyBudget: opts.budget ?? null,
      prices: opts.prices ?? {},
      plusForAll: false,
    },
    store,
    now: () => NOW,
    log,
    deadline: NOW + 100_000,
    wait: async () => {},
    plan: async () => "free",
    adult: async () => true,
  };
  return { d, store, log, uses: () => store.counts.get("u1|snap|2026-12") ?? 0 };
}

describe("handle", () => {
  it("answers only students who said they are 18 or older, before any model is asked", async () => {
    const model = vi.fn<Complete>(async () => done(good));
    const { d } = setup(model);
    expect(await handle("u1", body(), { ...d, adult: async () => false })).toEqual({ status: 403, body: { error: "age" } });
    expect(model).not.toHaveBeenCalled();
    expect((await handle("u1", body(), d)).status).toBe(200);
  });

  it("needs a signed-in user and a known feature", async () => {
    const { d } = setup(async () => done(good));
    expect((await handle(undefined, body(), d)).status).toBe(401);
    expect((await handle("u1", { feature: "toString", input: {} }, d)).status).toBe(400);
    expect((await handle("u1", null, d)).status).toBe(400);
  });

  it("rejects bad input without calling a model or using the allowance", async () => {
    const model = vi.fn(async () => done(good));
    const { d, uses } = setup(model);
    expect((await handle("u1", body({ target: "x" }), d)).status).toBe(400);
    expect((await handle("u1", body({ mediaType: "image/heic" }), d)).status).toBe(400);
    expect((await handle("u1", body({ data: "not base64!" }), d)).status).toBe(400);
    expect((await handle("u1", body({ data: "A".repeat(MAX_BASE64 + 4) }), d)).status).toBe(413);
    expect(model).not.toHaveBeenCalled();
    expect(uses()).toBe(0);
  });

  it("reads a photo, counts it and says what is left and when it resets", async () => {
    const { d, uses } = setup(async () => done(good));
    expect(await handle("u1", body(), d)).toEqual({
      status: 200,
      body: { result: { entries: [MATHS], warnings: [] }, quota: { limit: 3, remaining: 2, resetsOn: "2027-01-01" } },
    });
    expect(uses()).toBe(1);
  });

  it("reads the text of a Word file, with phone numbers taken out and no file attached", async () => {
    const model = vi.fn<Complete>(async () => done(good));
    const gem = vi.fn<Complete>(async () => done(good));
    const { d, uses } = setup(gem, { groq: model });
    const word = (text: string) => ({ feature: "snap", input: { target: "classes", locale: "en", text } });
    expect((await handle("u1", word("Monday | 8h-10h Maths, 677123456"), d)).status).toBe(200);
    const sent = model.mock.calls[0]![0];
    expect(sent.files).toBeUndefined();
    expect(sent.input).toContain("Monday | 8h-10h Maths, [phone]");
    expect(uses()).toBe(1);
    expect(gem).not.toHaveBeenCalled();
    model.mockRejectedValueOnce(new ProviderError("rate", "x"));
    expect((await handle("u1", word("Tuesday | 8h-10h Maths"), d)).status).toBe(200);
    expect(gem).toHaveBeenCalledTimes(1);
    expect((await handle("u1", word("x".repeat(MAX_FILE_TEXT + 1)), d)).status).toBe(413);
    expect((await handle("u1", word("  "), d)).status).toBe(400);
  });

  it("keeps which class a lesson is for, and leaves it out when there is only one", async () => {
    const entries = [{ ...SENT, group: " Form 5 Arts " }, { ...SENT, group: "" }];
    const { d } = setup(async () => done(JSON.stringify({ entries, warnings: [] })));
    expect((await handle("u1", body(), d)).body).toMatchObject({ result: { entries: [{ ...MATHS, group: "Form 5 Arts" }, MATHS] } });
  });

  it("stops at the monthly limit and starts again next month", async () => {
    const model = vi.fn(async () => done(good));
    const { d, store, uses } = setup(model);
    store.counts.set("u1|snap|2026-12", 3);
    expect(await handle("u1", body(), d)).toEqual({ status: 429, body: { error: "limit", quota: { limit: 3, remaining: 0, resetsOn: "2027-01-01" } } });
    expect(model).not.toHaveBeenCalled();
    expect(uses()).toBe(3);
    const january = Date.UTC(2027, 0, 1);
    expect((await handle("u1", body(), { ...d, now: () => january, deadline: january + 100_000 })).status).toBe(200);
  });

  it("parallel requests can't slip past the limit", async () => {
    const { d, uses } = setup(async () => done(good));
    const all = await Promise.all(["A", "B", "C", "D", "E"].map((x) => handle("u1", body({ data: x.repeat(8) }), d)));
    expect(all.filter((a) => a.status === 200)).toHaveLength(3);
    expect(uses()).toBe(3);
  });

  it("asks again once when the answer is unusable", async () => {
    const model = vi.fn<Complete>().mockResolvedValueOnce(done("{oops")).mockResolvedValueOnce(done(good));
    const { d, uses } = setup(model);
    expect((await handle("u1", body(), d)).status).toBe(200);
    expect(model).toHaveBeenCalledTimes(2);
    expect(uses()).toBe(1);
  });

  it("after two unusable answers, returns the rows it could save and doesn't count it", async () => {
    const model = vi.fn(async () => done(`{"entries": [${JSON.stringify(SENT)}, {"name": "Phy`));
    const { d, uses } = setup(model);
    const a = await handle("u1", body(), d);
    expect(a.status).toBe(422);
    expect(a.body).toMatchObject({ error: "unreadable", partial: { entries: [{ name: "Maths", confidence: "low" }] }, quota: { remaining: 3 } });
    expect(model).toHaveBeenCalledTimes(2);
    expect(uses()).toBe(0);
  });

  it("doesn't repeat a refused or cut-off answer", async () => {
    for (const stop of ["refused", "truncated"] as const) {
      const model = vi.fn(async () => done("", { stop }));
      expect((await handle("u1", body(), setup(model).d)).status).toBe(422);
      expect(model).toHaveBeenCalledTimes(1);
    }
  });

  it("doesn't count a picture with nothing to read", async () => {
    const { d, uses } = setup(async () => done(JSON.stringify({ entries: [], warnings: ["Ce n'est pas un emploi du temps."] })));
    const a = await handle("u1", body(), d);
    expect(a).toMatchObject({ status: 200, body: { quota: { remaining: 3 } } });
    expect(uses()).toBe(0);
  });

  it("maps provider trouble to clear codes, gives the use back, and never sends a photo to the text provider", async () => {
    const groq = vi.fn(async () => done(good));
    for (const [kind, status, error] of [
      ["rate", 503, "busy"],
      ["server", 503, "busy"],
      ["input", 422, "unreadable"],
      ["config", 500, "failed"],
    ] as const) {
      const { d, uses } = setup(async () => Promise.reject(new ProviderError(kind, "x")), { groq });
      expect(await handle("u1", body(), d)).toMatchObject({ status, body: { error } });
      expect(uses()).toBe(0);
    }
    expect(groq).not.toHaveBeenCalled();
  });

  it("answers the same class timetable from the cache for free, but never keeps commitments", async () => {
    const model = vi.fn(async () => done(good));
    const { d, store } = setup(model);
    await handle("u1", body(), d);
    expect(await handle("u2", body(), d)).toMatchObject({ status: 200, body: { result: { entries: [MATHS] }, quota: { remaining: 3 } } });
    expect(model).toHaveBeenCalledTimes(1);
    await handle("u1", body({ target: "commitments" }), d);
    expect(store.cache.size).toBe(1);
  });

  it("limits attempts per day, failed ones included", async () => {
    const { d, store } = setup(async () => done(good));
    store.counts.set("u1|attempts|2026-12-12", DAILY_ATTEMPTS);
    expect(await handle("u1", body(), d)).toEqual({ status: 429, body: { error: "daily_limit" } });
  });

  it("logs tokens and cost without content, and pauses free AI at 80 % of the budget", async () => {
    const { d, log } = setup(async () => done(good), { budget: 0.01, prices: { gem: { in: 2, out: 12 } } });
    await handle("u1", body(), d);
    const line = log.mock.calls[0]![0] as string;
    expect(JSON.parse(line)).toMatchObject({ feature: "snap", provider: "gemini", model: "gem", inputTokens: 1000, outputTokens: 500, costUsd: 0.008 });
    expect(line).not.toContain("Maths");
    expect(await handle("u1", body({ data: "AAAA" }), d)).toMatchObject({ status: 503, body: { error: "paused" } });
  });
});

describe("sendReply", () => {
  it("leaves the answer in a new row that only this student can read and delete", async () => {
    const db = { createRow: vi.fn(async (_: any) => ({})), deleteRows: vi.fn(async (_: any) => Promise.reject(new Error("down"))) };
    await sendReply(db as any, "timetable", "u1", "abcdef0123456789abcd", { status: 503, body: { error: "busy" } }, NOW);
    expect(db.createRow.mock.calls[0]![0]).toMatchObject({
      tableId: "ai_cache",
      rowId: "r_abcdef0123456789abcd",
      data: { hash: "reply", result: '{"status":503,"body":{"error":"busy"}}', createdAt: NOW },
      permissions: ['read("user:u1")', 'delete("user:u1")'],
    });
    expect(db.deleteRows).toHaveBeenCalledTimes(1);
  });

  it("only takes plain ids", () => {
    expect([isReplyId("abcdef0123456789abcd"), isReplyId("short"), isReplyId("../x/abcdef0123456789"), isReplyId("a".repeat(35)), isReplyId(5)]).toEqual([true, false, false, false, false]);
  });
});

describe("ask: routing between providers", () => {
  const q: Question = { feature: "t", tier: "fast", system: "s", input: "i", schema: {} };

  it("falls back once on a rate limit or server error, not on other errors", async () => {
    const gem = vi.fn(async () => done("gem"));
    const failing = (kind: "rate" | "server" | "input") => setup(gem, { groq: async () => Promise.reject(new ProviderError(kind, "x")) }).d;
    expect((await ask(q, failing("rate"))).text).toBe("gem");
    expect((await ask(q, failing("server"))).text).toBe("gem");
    await expect(ask(q, failing("input"))).rejects.toThrow(ProviderError);
    expect(gem).toHaveBeenCalledTimes(2);
  });

  it("asks a rate-limited provider once more when the other one fails too, if there is time", async () => {
    const gem = vi.fn<Complete>(async () => Promise.reject(new ProviderError("server", "x")));
    const groq = () => vi.fn<Complete>().mockRejectedValueOnce(new ProviderError("rate", "x")).mockResolvedValueOnce(done("groq"));
    const again = groq();
    expect((await ask(q, setup(gem, { groq: again }).d)).text).toBe("groq");
    expect(again).toHaveBeenCalledTimes(2);
    const late = groq();
    await expect(ask(q, { ...setup(gem, { groq: late }).d, deadline: NOW + 30_000 })).rejects.toThrow(ProviderError);
    expect(late).toHaveBeenCalledTimes(1);
  });

  it("asks an overloaded provider again when there is no other, but not a rate-limited one or with little time left", async () => {
    const overloaded = new ProviderError("server", "x");
    const model = vi.fn<Complete>().mockRejectedValueOnce(overloaded).mockRejectedValueOnce(overloaded).mockResolvedValueOnce(done(good));
    const { d, uses } = setup(model);
    expect((await handle("u1", body(), d)).status).toBe(200);
    expect(model).toHaveBeenCalledTimes(3);
    expect(uses()).toBe(1);

    const down = vi.fn<Complete>(async () => Promise.reject(overloaded));
    await handle("u1", body(), { ...setup(down).d, deadline: NOW + 20_000 });
    expect(down).toHaveBeenCalledTimes(1);
    const limited = vi.fn<Complete>(async () => Promise.reject(new ProviderError("rate", "x")));
    await handle("u1", body(), setup(limited).d);
    expect(limited).toHaveBeenCalledTimes(1);
  });

  it("at 80 % of the daily cap moves text to the other provider; at 95 % pauses when neither is free", async () => {
    const { d, store } = setup(async () => done("gem"), { groq: async () => done("groq"), caps: { groq: 100, gemini: 100 } });
    const groqKey = `_provider|groq|${providerDay("groq", NOW)}`;
    const gemKey = `_provider|gemini|${providerDay("gemini", NOW)}`;
    store.counts.set(groqKey, 79);
    expect((await ask(q, d)).text).toBe("groq");
    expect((await ask(q, d)).text).toBe("gem");
    store.counts.set(gemKey, 80);
    expect((await ask(q, d)).text).toBe("groq");
    store.counts.set(groqKey, 95);
    await expect(ask(q, d)).rejects.toThrow(PausedError);
  });

  it("a photo goes to another model when the first is overloaded, never to a provider that can't read it", async () => {
    const groq = vi.fn<Complete>(async () => done("groq"));
    const lite = vi.fn<Complete>(async () => done(good));
    const overloaded = vi.fn<Complete>(async () => Promise.reject(new ProviderError("server", "high demand")));
    const { d, log } = setup(overloaded, { groq, lite });
    const r = await handle("u1", body(), d);
    expect(r.status).toBe(200);
    expect(overloaded).toHaveBeenCalledTimes(1);
    expect(lite).toHaveBeenCalledTimes(1);
    expect(lite.mock.calls[0]![0]).toMatchObject({ model: "lite", files: [expect.anything()] });
    expect(groq).not.toHaveBeenCalled();
    expect(log.mock.calls.map((c) => JSON.parse(c[0]).model)).toEqual(["gem", "lite"]);
  });

  it("photos pause at 95 % of the vision provider's cap", async () => {
    const { d, store } = setup(async () => done(good), { caps: { gemini: 100 } });
    store.counts.set(`_provider|gemini|${providerDay("gemini", NOW)}`, 95);
    expect((await handle("u1", body(), d)).body).toMatchObject({ error: "paused" });
  });

  it("counts Gemini's day in Pacific time", () => {
    expect(providerDay("gemini", Date.UTC(2026, 11, 12, 5))).toBe("2026-12-11");
    expect(providerDay("groq", Date.UTC(2026, 11, 12, 5))).toBe("2026-12-12");
  });
});

describe("snap", () => {
  it("keeps valid rows, pads times, sorts, and counts dropped rows", () => {
    const r = clean({
      entries: [
        { name: " Physics ", day: "Wednesday", start: "9:00", end: "10:30", room: "Lab", confidence: "low" },
        SENT,
        { ...SENT, start: "11:00" },
        { ...SENT, name: "" },
        { ...SENT, day: "Someday" },
        null,
      ],
      warnings: ["Week B ignored", "#dropped:99"],
    });
    expect(r.entries.map((e) => [e.name, e.day, e.start])).toEqual([
      ["Maths", 0, "08:00"],
      ["Physics", 2, "09:00"],
    ]);
    expect(r.warnings).toEqual(["Week B ignored", "#dropped:4"]);
  });

  it("has a schema every provider's strict mode accepts", () => {
    const check = (s: any) => {
      if (s.type === "object") {
        expect(s.additionalProperties).toBe(false);
        expect([...s.required].sort()).toEqual(Object.keys(s.properties).sort());
        Object.values(s.properties).forEach(check);
      }
      if (s.type === "array") check(s.items);
    };
    check(snap.schema);
  });
});

describe("providers", () => {
  afterEach(() => vi.unstubAllGlobals());
  const reply = (json: unknown, status = 200) => {
    const f = vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify(json), { status }));
    vi.stubGlobal("fetch", f);
    return () => ({ url: f.mock.calls[0]![0], headers: f.mock.calls[0]![1].headers as Record<string, string>, body: JSON.parse(f.mock.calls[0]![1].body as string) });
  };
  const req = { model: "m", system: "sys", input: "in", schema: { type: "object" }, signal: new AbortController().signal };
  const pdf = { mediaType: "application/pdf" as const, data: "JVBE" };

  it("gemini: sends the file inline with the schema, skips thoughts, and reads usage", async () => {
    const sent = reply({
      candidates: [{ finishReason: "STOP", content: { parts: [{ text: "hmm", thought: true }, { text: "{}" }] } }],
      usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, thoughtsTokenCount: 3 },
    });
    expect(await gemini("KEY")({ ...req, files: [pdf] })).toEqual({ text: "{}", stop: "done", inputTokens: 10, outputTokens: 8 });
    const { url, headers, body } = sent();
    expect(url).toMatch(/\/v1beta\/models\/m:generateContent$/);
    expect(headers["x-goog-api-key"]).toBe("KEY");
    expect(body.contents[0].parts[0]).toEqual({ inlineData: { mimeType: "application/pdf", data: "JVBE" } });
    expect(body.generationConfig).toMatchObject({ responseMimeType: "application/json", responseJsonSchema: { type: "object" } });
  });

  it("gemini: a blocked prompt is a refusal", async () => {
    reply({ promptFeedback: { blockReason: "SAFETY" } });
    expect((await gemini("KEY")(req)).stop).toBe("refused");
  });

  it("groq: strict JSON schema, and refuses files", async () => {
    const sent = reply({ choices: [{ finish_reason: "stop", message: { content: "{}" } }], usage: { prompt_tokens: 7, completion_tokens: 2 } });
    const groq = openaiCompatible("groq", "https://x/v1", "KEY");
    expect(await groq(req)).toEqual({ text: "{}", stop: "done", inputTokens: 7, outputTokens: 2 });
    expect(sent().url).toBe("https://x/v1/chat/completions");
    expect(sent().body.response_format).toMatchObject({ type: "json_schema", json_schema: { strict: true } });
    await expect(groq({ ...req, files: [pdf] })).rejects.toThrow(ProviderError);
  });

  it("claude: sends a PDF as a document with the schema and fallbacks", async () => {
    const create = vi.fn(async (_args: any) => ({ stop_reason: "end_turn", content: [{ type: "text", text: "{}" }], usage: { input_tokens: 4, output_tokens: 1 } }));
    const r = await anthropic({ beta: { messages: { create } } } as any)({ ...req, files: [pdf] });
    expect(r).toEqual({ text: "{}", stop: "done", inputTokens: 4, outputTokens: 1 });
    const args = create.mock.calls[0]![0];
    expect(args).toMatchObject({ model: "m", fallbacks: "default", output_config: { format: { type: "json_schema" } } });
    expect(args.messages[0].content[0].type).toBe("document");
  });

  it("turns HTTP failures into kinds and keeps the key out of messages", async () => {
    expect([429, 500, 503, 401, 404, 400, 413].map((s) => kindOf(s))).toEqual(["rate", "server", "server", "config", "config", "input", "input"]);
    reply({ error: { message: "API key not valid" } }, 400);
    const e = (await gemini("SECRET")(req).catch((x) => x)) as ProviderError;
    expect(e.kind).toBe("config");
    expect(e.message).not.toContain("SECRET");
  });
});

describe("readConfig", () => {
  it("picks provider and model per tier, so moving to Claude is a config change", () => {
    const c = readConfig({ AI_PROVIDER_VISION: "gemini", AI_MODEL_VISION: "flash", GEMINI_API_KEY: "k", AI_DAILY_CAP_GEMINI: "250", AI_MONTHLY_BUDGET: "" });
    expect(c.target("vision")).toMatchObject({ provider: "gemini", model: "flash" });
    expect(c.dailyCap("gemini")).toBe(250);
    expect(c.dailyCap("groq")).toBeNull();
    expect(c.monthlyBudget).toBeNull();
    expect(readConfig({ AI_PROVIDER_VISION: "anthropic", AI_MODEL_VISION: "claude-opus-5-5", ANTHROPIC_API_KEY: "k" }).target("vision").provider).toBe("anthropic");
  });

  it("reads the models for photos when the first is overloaded, and none when not set up", () => {
    const c = readConfig({ GEMINI_API_KEY: "k", AI_PROVIDER_FILES_FALLBACK: "gemini", AI_MODEL_FILES_FALLBACK: " lite , flash " });
    expect(c.filesFallback().map((t) => [t.provider, t.model])).toEqual([["gemini", "lite"], ["gemini", "flash"]]);
    expect(readConfig({ GEMINI_API_KEY: "k" }).filesFallback()).toEqual([]);
    expect(readConfig({ AI_PROVIDER_FILES_FALLBACK: "gemini", AI_MODEL_FILES_FALLBACK: "lite" }).filesFallback()).toEqual([]);
  });

  it("names what is missing", () => {
    expect(() => readConfig({}).target("fast")).toThrow("AI_PROVIDER_FAST is not set");
    expect(() => readConfig({ AI_PROVIDER_FAST: "groq", AI_MODEL_FAST: "x" }).target("fast")).toThrow("GROQ_API_KEY is not set");
  });
});

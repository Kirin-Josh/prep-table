import Anthropic from "@anthropic-ai/sdk";
import { kindOf, MAX_OUTPUT_TOKENS, ProviderError, type Complete } from "./types";

/** Claude, for phase 2 (§11.6.1). `client` is passed in so tests can fake it. */
export const anthropic =
  (client: Anthropic): Complete =>
  async ({ model, system, input, files = [], schema, signal }) => {
    const sources = files.map(
      (f): Anthropic.Beta.BetaContentBlockParam =>
        f.mediaType === "application/pdf"
          ? { type: "document", source: { type: "base64", media_type: "application/pdf", data: f.data } }
          : { type: "image", source: { type: "base64", media_type: f.mediaType, data: f.data } },
    );
    try {
      const r = await client.beta.messages.create(
        {
          model,
          max_tokens: MAX_OUTPUT_TOKENS,
          // On a safety decline, the API retries on a fallback model it picks; no list to maintain.
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
          system,
          output_config: { effort: "medium", format: { type: "json_schema", schema } },
          messages: [{ role: "user", content: [...sources, { type: "text", text: input }] }],
        },
        { signal },
      );
      return {
        text: r.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join(""),
        stop: r.stop_reason === "refusal" ? "refused" : r.stop_reason === "max_tokens" ? "truncated" : "done",
        inputTokens: r.usage.input_tokens,
        outputTokens: r.usage.output_tokens,
      };
    } catch (e) {
      if (e instanceof Anthropic.APIError && typeof e.status === "number") throw new ProviderError(kindOf(e.status), `anthropic: HTTP ${e.status} ${e.message}`);
      // Timeouts, aborts and network errors have no status.
      throw new ProviderError("server", `anthropic: ${e instanceof Error ? e.name : "network error"}`);
    }
  };

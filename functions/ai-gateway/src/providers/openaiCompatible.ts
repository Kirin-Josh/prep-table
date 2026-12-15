import { MAX_OUTPUT_TOKENS, postJson, ProviderError, type Complete } from "./types";

/** Any OpenAI-style chat completions endpoint; today that is Groq. Text only. */
export const openaiCompatible =
  (name: string, baseUrl: string, apiKey: string): Complete =>
  async ({ model, system, input, files = [], schema, signal }) => {
    // §11.6.1: never send images to a text-only model.
    if (files.length) throw new ProviderError("config", `${name}: files are not supported`);
    const r = await postJson(
      name,
      `${baseUrl}/chat/completions`,
      { authorization: `Bearer ${apiKey}` },
      {
        model,
        max_completion_tokens: MAX_OUTPUT_TOKENS,
        messages: [
          { role: "system", content: system },
          { role: "user", content: input },
        ],
        response_format: { type: "json_schema", json_schema: { name: "answer", strict: true, schema } },
      },
      signal,
    );
    const c = r?.choices?.[0];
    return {
      text: typeof c?.message?.content === "string" ? c.message.content : "",
      stop: c?.finish_reason === "length" ? "truncated" : c?.finish_reason === "content_filter" ? "refused" : "done",
      inputTokens: Number(r?.usage?.prompt_tokens) || 0,
      outputTokens: Number(r?.usage?.completion_tokens) || 0,
    };
  };

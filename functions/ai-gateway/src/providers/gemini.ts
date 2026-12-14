import { MAX_OUTPUT_TOKENS, postJson, type Complete } from "./types";

/** Gemini generateContent: photos, PDFs and text. */
export const gemini =
  (apiKey: string): Complete =>
  async ({ model, system, input, files = [], schema, signal }) => {
    const r = await postJson(
      "gemini",
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      { "x-goog-api-key": apiKey },
      {
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [...files.map((f) => ({ inlineData: { mimeType: f.mediaType, data: f.data } })), { text: input }] }],
        generationConfig: { responseMimeType: "application/json", responseJsonSchema: schema, maxOutputTokens: MAX_OUTPUT_TOKENS },
      },
      signal,
    );
    const c = r?.candidates?.[0];
    const finish = c?.finishReason;
    const parts: { text?: unknown; thought?: boolean }[] = Array.isArray(c?.content?.parts) ? c.content.parts : [];
    const u = r?.usageMetadata ?? {};
    return {
      text: parts.flatMap((p) => (typeof p.text === "string" && !p.thought ? [p.text] : [])).join(""),
      // No candidate at all means the prompt was blocked.
      stop: finish === "STOP" ? "done" : finish === "MAX_TOKENS" ? "truncated" : "refused",
      inputTokens: Number(u.promptTokenCount) || 0,
      outputTokens: (Number(u.candidatesTokenCount) || 0) + (Number(u.thoughtsTokenCount) || 0),
    };
  };

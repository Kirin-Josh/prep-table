/** The one interface every provider adapter implements (§11.6). Swapping provider = changing env vars. */

export type MediaType = "image/jpeg" | "image/png" | "image/webp" | "image/gif" | "application/pdf";

export interface InputFile {
  mediaType: MediaType;
  /** Base64, no data: prefix. */
  data: string;
}

export interface CompleteRequest {
  model: string;
  system: string;
  input: string;
  files?: InputFile[];
  /** JSON Schema the answer must follow: every property required, no extras. */
  schema: Record<string, unknown>;
  signal: AbortSignal;
}

export interface Completion {
  text: string;
  /** "truncated" = ran out of output tokens; "refused" = the provider declined. */
  stop: "done" | "truncated" | "refused";
  inputTokens: number;
  outputTokens: number;
}

export type Complete = (req: CompleteRequest) => Promise<Completion>;

/**
 * rate: over a limit · server: provider trouble or timeout (both worth another provider)
 * input: the provider rejects this file or request · config: bad key, model or settings (ours to fix)
 */
export type ProviderErrorKind = "rate" | "server" | "input" | "config";

export class ProviderError extends Error {
  constructor(
    readonly kind: ProviderErrorKind,
    message: string,
  ) {
    super(message);
    this.name = "ProviderError";
  }
}

export const MAX_OUTPUT_TOKENS = 16_000;

export function kindOf(status: number, body = ""): ProviderErrorKind {
  if (status === 429 || status === 498) return "rate";
  if (status >= 500 || status === 408) return "server";
  // Gemini answers 400 for a bad key.
  if (status === 401 || status === 403 || status === 404 || /api.?key/i.test(body)) return "config";
  // Groq: more tokens than its free tier takes in a minute. Another provider may take it.
  if (status === 413 && /rate_limit/i.test(body)) return "rate";
  return "input";
}

/** POST JSON, turning every failure into a ProviderError. Never puts the request (or the key) in a message. */
export async function postJson(name: string, url: string, headers: Record<string, string>, body: unknown, signal: AbortSignal): Promise<any> {
  let res: Response;
  let text: string;
  try {
    res = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body), signal });
    text = await res.text();
  } catch (e) {
    throw new ProviderError("server", `${name}: ${e instanceof Error ? e.name : "network error"}`);
  }
  if (!res.ok) throw new ProviderError(kindOf(res.status, text), `${name}: HTTP ${res.status} ${text.slice(0, 300)}`);
  try {
    return JSON.parse(text);
  } catch {
    throw new ProviderError("server", `${name}: answer was not JSON`);
  }
}

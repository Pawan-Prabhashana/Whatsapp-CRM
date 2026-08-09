import Anthropic from "@anthropic-ai/sdk";

/**
 * Minimal Anthropic client for the assignment parser.
 *
 * This is the ONLY place the app calls a model, and every call logs token
 * usage so spend on the (low) credit balance is visible. The assignment parse
 * is a tiny classification task, so we use the cheapest suitable model — Haiku —
 * with a small max_tokens and temperature 0. Do NOT swap this for Opus/Sonnet.
 *
 * Degrades gracefully: if ANTHROPIC_API_KEY is unset, `chat()` throws a typed,
 * catchable error so the parser can fall back to intent:"unknown" — meaning
 * mock dev never depends on a key or on WhatsApp.
 */

// Cheapest suitable model — Haiku. Kept as a constant so it's not overridable to
// a pricier model by accident; PARSE_MODEL may pin a specific Haiku snapshot.
export const PARSE_MODEL = process.env.PARSE_MODEL || "claude-haiku-4-5-20251001";

export class MissingApiKeyError extends Error {
  constructor() {
    super("ANTHROPIC_API_KEY is not set");
    this.name = "MissingApiKeyError";
  }
}

export interface ChatOptions {
  system: string;
  user: string;
  maxTokens?: number;
  temperature?: number;
}

export interface ChatResult {
  content: string;
  model: string;
  usage: { input: number; output: number; total: number };
}

export function isConfigured(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

export async function chat(opts: ChatOptions): Promise<ChatResult> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new MissingApiKeyError();

  const client = new Anthropic({ apiKey });

  // Haiku 4.5 has no adaptive thinking; a plain create with temperature 0 is
  // the cheapest, most deterministic option for this classification task.
  const response = await client.messages.create({
    model: PARSE_MODEL,
    max_tokens: opts.maxTokens ?? 300,
    temperature: opts.temperature ?? 0,
    system: opts.system,
    messages: [{ role: "user", content: opts.user }],
  });

  const usage = {
    input: response.usage.input_tokens,
    output: response.usage.output_tokens,
    total: response.usage.input_tokens + response.usage.output_tokens,
  };

  // Log token usage for every model call, so spend stays visible.
  console.log(
    `[anthropic] model=${response.model} tokens: input=${usage.input} output=${usage.output} total=${usage.total}`,
  );

  // Concatenate any text blocks (Haiku returns a single text block here).
  const content = response.content
    .filter((b) => b.type === "text")
    .map((b) => (b.type === "text" ? b.text : ""))
    .join("");

  return { content, model: response.model, usage };
}

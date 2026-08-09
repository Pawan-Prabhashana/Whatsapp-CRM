import { chat, isConfigured, MissingApiKeyError } from "@/lib/ai/anthropic";

/**
 * AI assignment parser.
 *
 * Turns a free-text message (eventually a WhatsApp message from Sachin, but for
 * now anything typed into the dev simulator) into a structured instruction.
 *
 * Guarantees:
 *   - ONE Haiku call, temperature 0.
 *   - Model returns ONLY JSON; we strip code fences and safe-parse.
 *   - Absent fields are null. Never invent values.
 *   - intent "unknown" whenever the text isn't an instruction (or on any error,
 *     including no API key) — so mock dev works with zero WhatsApp / zero key.
 */

export type Intent = "assign" | "update" | "unknown";

export interface ParsedAssignment {
  intent: Intent;
  /** A fragment identifying WHICH job (customer, product, id-ish) — or null. */
  jobHint: string | null;
  /** Who to assign it to — or null. */
  assignee: string | null;
  /** A monetary value mentioned — or null. */
  value: number | null;
  /** ISO 4217 currency if one was clearly indicated — or null. */
  currency: string | null;
  /** A deadline phrase as written (e.g. "Friday", "tomorrow 5pm") — or null. */
  deadline: string | null;
  /** The original message, always echoed back. */
  raw: string;
}

const SYSTEM_PROMPT = `You extract a work instruction from a short message sent by a print-shop owner about a job on his board.

Return ONLY a JSON object, no prose, no markdown fences, with exactly these keys:
{
  "intent": "assign" | "update" | "unknown",
  "jobHint": string | null,   // words identifying WHICH job: a customer name, company, or product (e.g. "Farah business cards"). null if none.
  "assignee": string | null,  // the person to assign/hand the job to (first name is fine). null if none.
  "value": number | null,     // a quoted amount as a number only (no currency symbol, no commas). null if none.
  "currency": string | null,  // ISO 4217 code IF a currency is clearly indicated (RM->MYR, Rs->LKR, AED->AED, $->USD). null if unclear.
  "deadline": string | null   // a deadline exactly as written (e.g. "Friday", "tomorrow"). null if none.
}

Rules:
- "intent":"assign" when the message tells someone to take/handle a job or assigns an owner.
- "intent":"update" when it changes a job (new price, new deadline, stage change) without assigning a person.
- "intent":"unknown" when it is not an instruction about a specific job (greetings, questions, chit-chat, unclear).
- NEVER invent a name, value, or job that isn't in the message. If unsure, use null.
- Output JSON only.`;

/** Strip ```json fences / stray prose and return the JSON substring. */
function extractJson(text: string): string {
  let t = text.trim();
  // Remove code fences if present.
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) t = fence[1].trim();
  // Fall back to the first {...} block.
  const first = t.indexOf("{");
  const last = t.lastIndexOf("}");
  if (first !== -1 && last !== -1 && last > first) return t.slice(first, last + 1);
  return t;
}

function unknown(raw: string): ParsedAssignment {
  return {
    intent: "unknown",
    jobHint: null,
    assignee: null,
    value: null,
    currency: null,
    deadline: null,
    raw,
  };
}

function coerce(obj: Record<string, unknown>, raw: string): ParsedAssignment {
  const intent: Intent =
    obj.intent === "assign" || obj.intent === "update" ? obj.intent : "unknown";

  const str = (v: unknown): string | null =>
    typeof v === "string" && v.trim() !== "" ? v.trim() : null;

  let value: number | null = null;
  if (typeof obj.value === "number" && Number.isFinite(obj.value)) value = obj.value;
  else if (typeof obj.value === "string") {
    const n = Number(obj.value.replace(/[^0-9.]/g, ""));
    value = Number.isFinite(n) && obj.value.trim() !== "" ? n : null;
  }

  return {
    intent,
    jobHint: str(obj.jobHint),
    assignee: str(obj.assignee),
    value,
    currency: str(obj.currency)?.toUpperCase() ?? null,
    deadline: str(obj.deadline),
    raw,
  };
}

export async function parseAssignment(message: string): Promise<ParsedAssignment> {
  const raw = message ?? "";
  if (!raw.trim()) return unknown(raw);

  // No key configured → graceful fallback (mock dev needs no Anthropic key).
  if (!isConfigured()) return unknown(raw);

  try {
    const { content } = await chat({
      temperature: 0,
      system: SYSTEM_PROMPT,
      user: raw,
    });
    const json = extractJson(content);
    const parsed = JSON.parse(json) as Record<string, unknown>;
    return coerce(parsed, raw);
  } catch (err) {
    if (err instanceof MissingApiKeyError) return unknown(raw);
    // Any model / parse failure → safe unknown, never throw at the caller.
    console.error("[parseAssignment] falling back to unknown:", err);
    return unknown(raw);
  }
}

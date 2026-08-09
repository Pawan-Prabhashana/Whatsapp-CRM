import { NextResponse } from "next/server";
import { getGHLClient } from "@/lib/ghl";
import { getGhlConfig } from "@/lib/ghl/env";
import { resolveUserId } from "@/lib/ghl/users";
import { sendWhatsAppMessage } from "@/lib/ghl/messages";
import { chat, isConfigured, MissingApiKeyError } from "@/lib/ai/anthropic";
import type { Job } from "@/lib/ghl/types";

/**
 * POST /api/agent  { message: string, contactId?: string }
 *
 * The conversational seam: a raw WhatsApp message arrives (via the GHL webhook)
 * and this endpoint classifies it into ONE of three v1 intents and acts —
 * reusing the exact same GHL client, user resolution, and write gate as
 * /api/assign. /api/assign is untouched; this is a separate, additive endpoint.
 *
 *   1. LIST_UNASSIGNED — read-only: open jobs with no owner.
 *   2. ASSIGN          — match job + resolve staff, then updateJob(assignee).
 *   3. MOVE_STAGE      — match job + match stage, then updateJob(stage).
 *
 * Safety mirrors /api/assign exactly: ambiguous / no match → DON'T act, surface
 * what was found; live writes stay HARD-gated by GHL_ALLOW_WRITES. Intent
 * detection is one Haiku call; with no ANTHROPIC_API_KEY it degrades to a
 * help reply instead of crashing.
 *
 * OUTBOUND REPLY: after building `reply`, if a `contactId` is present AND writes
 * are enabled, it sends `reply` straight back into the contact's WhatsApp
 * conversation via GHL's Conversations API (sendWhatsAppMessage). No contactId
 * (the dev simulator) or writes off → the send is skipped and `reply` is only
 * returned in JSON, so testing never messages a real customer. A send failure
 * is logged and swallowed — the JSON response is always returned.
 *
 * Always returns { intent, reply, data, mode, allowWrites, send, writeSkippedReason? }.
 */

export const dynamic = "force-dynamic";

type Intent = "LIST_UNASSIGNED" | "ASSIGN" | "MOVE_STAGE" | "UNKNOWN";

interface Classification {
  intent: Intent;
  job_hint: string | null;
  assignee_name: string | null;
  target_stage: string | null;
}

const HELP =
  "I can help with three things:\n" +
  '• "show me unassigned leads"\n' +
  '• "assign the Frosted glass vinyl job to Mei"\n' +
  '• "move Frosted glass vinyl to In Production"';

const SYSTEM_PROMPT = `You route a short WhatsApp message from a print-shop owner into ONE action on his job board.

Return ONLY a JSON object, no prose, no markdown fences, with exactly these keys:
{
  "intent": "LIST_UNASSIGNED" | "ASSIGN" | "MOVE_STAGE" | "UNKNOWN",
  "job_hint": string | null,      // words identifying WHICH job (customer, company, or product). null if none.
  "assignee_name": string | null, // for ASSIGN: the person to assign it to (first name is fine). null otherwise.
  "target_stage": string | null   // for MOVE_STAGE: the destination stage as written (e.g. "production", "Quoting"). null otherwise.
}

Intents:
- "LIST_UNASSIGNED": asking to see leads/jobs that aren't assigned yet (e.g. "show me unassigned leads", "what's not assigned", "any new leads").
- "ASSIGN": handing a specific job to a person (e.g. "assign the Farah job to Mei", "give business cards to Ravi").
- "MOVE_STAGE": moving a specific job to a pipeline stage (e.g. "move the Paz job to production", "put business cards in Quoting").
- "UNKNOWN": anything else (greetings, questions, chit-chat, unclear, or an instruction that isn't one of the three above).

Rules:
- NEVER invent a job, name, or stage that isn't in the message. If unsure, use null.
- Only fill fields relevant to the chosen intent; leave the rest null.
- Output JSON only.`;

/** Strip ```json fences / stray prose and return the JSON substring. */
function extractJson(text: string): string {
  let t = text.trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) t = fence[1].trim();
  const first = t.indexOf("{");
  const last = t.lastIndexOf("}");
  if (first !== -1 && last !== -1 && last > first) return t.slice(first, last + 1);
  return t;
}

const str = (v: unknown): string | null =>
  typeof v === "string" && v.trim() !== "" ? v.trim() : null;

function coerce(obj: Record<string, unknown>): Classification {
  const intent: Intent =
    obj.intent === "LIST_UNASSIGNED" ||
    obj.intent === "ASSIGN" ||
    obj.intent === "MOVE_STAGE"
      ? obj.intent
      : "UNKNOWN";
  return {
    intent,
    job_hint: str(obj.job_hint),
    assignee_name: str(obj.assignee_name),
    target_stage: str(obj.target_stage),
  };
}

/** One Haiku call → classification. Degrades to UNKNOWN on missing key / any error. */
async function classify(message: string): Promise<Classification> {
  const raw = (message ?? "").trim();
  const empty: Classification = {
    intent: "UNKNOWN",
    job_hint: null,
    assignee_name: null,
    target_stage: null,
  };
  if (!raw) return empty;
  if (!isConfigured()) return empty; // no key → help reply, never crash

  try {
    const { content } = await chat({ temperature: 0, system: SYSTEM_PROMPT, user: raw });
    return coerce(JSON.parse(extractJson(content)) as Record<string, unknown>);
  } catch (err) {
    if (err instanceof MissingApiKeyError) return empty;
    console.error("[agent] classification failed, falling back to UNKNOWN:", err);
    return empty;
  }
}

// ── fuzzy matching (same approach as /api/assign) ────────────────────────────

/** Every whitespace token of the hint appears in "title + contactName". */
function jobMatches(job: Job, hint: string): boolean {
  const hay = `${job.title} ${job.contactName}`.toLowerCase();
  const tokens = hint.toLowerCase().split(/\s+/).filter(Boolean);
  if (!tokens.length) return false;
  return tokens.every((t) => hay.includes(t));
}

function jobScore(job: Job, hint: string): number {
  const hay = `${job.title} ${job.contactName}`.toLowerCase();
  const tokens = hint.toLowerCase().split(/\s+/).filter(Boolean);
  return tokens.reduce((n, t) => (hay.includes(t) ? n + 1 : n), 0);
}

interface JobMatch {
  matched: Job | null;
  candidates: { id: string; title: string; contactName: string }[];
}

function matchJob(jobs: Job[], hint: string): JobMatch {
  const exact = jobs.filter((j) => jobMatches(j, hint));
  const candidates = jobs
    .map((j) => ({ job: j, score: jobScore(j, hint) }))
    .filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
    .map((c) => ({ id: c.job.id, title: c.job.title, contactName: c.job.contactName }));
  return { matched: exact.length === 1 ? exact[0] : null, candidates };
}

/** Fuzzy stage match: "production" → "In Production". */
function matchStage(stages: string[], target: string): { matched: string | null; candidates: string[] } {
  const t = target.toLowerCase().trim();
  const exact = stages.filter((s) => s.toLowerCase() === t);
  if (exact.length === 1) return { matched: exact[0], candidates: [] };

  const contains = stages.filter(
    (s) => s.toLowerCase().includes(t) || t.includes(s.toLowerCase()),
  );
  if (contains.length === 1) return { matched: contains[0], candidates: [] };
  if (contains.length > 1) return { matched: null, candidates: contains };

  const tokens = t.split(/\s+/).filter(Boolean);
  const scored = stages
    .map((s) => ({ s, score: tokens.reduce((n, tok) => (s.toLowerCase().includes(tok) ? n + 1 : n), 0) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  if (scored.length === 1) return { matched: scored[0].s, candidates: [] };
  return { matched: null, candidates: scored.map((x) => x.s) };
}

// ── response helper ──────────────────────────────────────────────────────────

interface AgentResult {
  intent: Intent;
  reply: string;
  data: unknown;
  writeSkippedReason?: string;
}

export async function POST(req: Request) {
  let message = "";
  let contactId = "";
  try {
    const body = await req.json();
    message = typeof body?.message === "string" ? body.message : "";
    // The GHL webhook now includes the contact so we can reply into their
    // open conversation. Absent (e.g. the dev simulator) → we just return JSON.
    contactId = typeof body?.contactId === "string" ? body.contactId.trim() : "";
  } catch {
    return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });
  }

  const { mode, allowWrites } = getGhlConfig();
  const client = getGHLClient();

  const cls = await classify(message);
  let out: AgentResult;

  switch (cls.intent) {
    case "LIST_UNASSIGNED":
      out = await handleListUnassigned(client);
      break;
    case "ASSIGN":
      out = await handleAssign(client, cls, mode, allowWrites);
      break;
    case "MOVE_STAGE":
      out = await handleMoveStage(client, cls, mode, allowWrites);
      break;
    default:
      out = {
        intent: "UNKNOWN",
        reply: `Sorry, I didn't catch that. ${HELP}`,
        data: null,
      };
  }

  // Send the reply back into the contact's WhatsApp conversation — but ONLY
  // when we have a contact AND live writes are enabled. No contactId (the dev
  // simulator) or writes off → skip the send and just return JSON, so testing
  // never messages a real customer. Failures are logged, never thrown: the JSON
  // response is always returned so the simulator and logs keep working.
  let send: {
    attempted: boolean;
    sent: boolean;
    skippedReason?: string;
    messageId?: string;
    error?: string;
  } = { attempted: false, sent: false };

  if (contactId && allowWrites) {
    try {
      const res = await sendWhatsAppMessage(contactId, out.reply);
      send = { attempted: true, sent: true, messageId: res.messageId };
    } catch (err) {
      const error = String(err instanceof Error ? err.message : err);
      console.error("[agent] WhatsApp reply send failed:", error);
      send = { attempted: true, sent: false, error };
    }
  } else if (contactId && !allowWrites) {
    send = {
      attempted: false,
      sent: false,
      skippedReason: 'live writes disabled (GHL_ALLOW_WRITES !== "true")',
    };
  } else {
    send = { attempted: false, sent: false, skippedReason: "no contactId — reply returned in JSON only" };
  }

  return NextResponse.json({
    intent: out.intent,
    reply: out.reply,
    data: out.data,
    mode,
    allowWrites,
    send,
    ...(out.writeSkippedReason ? { writeSkippedReason: out.writeSkippedReason } : {}),
  });
}

// ── intent handlers ──────────────────────────────────────────────────────────

async function handleListUnassigned(
  client: ReturnType<typeof getGHLClient>,
): Promise<AgentResult> {
  const jobs = await client.listJobs();
  const unassigned = jobs.filter(
    (j) => j.status === "open" && (!j.assignee || j.assignee.trim() === ""),
  );

  const data = unassigned.map((j) => ({
    id: j.id,
    title: j.title,
    contactName: j.contactName,
    value: j.value,
    currency: j.currency,
    stage: j.stage,
  }));

  if (data.length === 0) {
    return {
      intent: "LIST_UNASSIGNED",
      reply: "No unassigned leads right now — everything open has an owner. 🎉",
      data,
    };
  }

  const lines = data
    .map(
      (j, i) =>
        `${i + 1}) ${j.title} — ${j.contactName} (${j.value} ${j.currency}, ${j.stage})`,
    )
    .join("\n");
  const noun = data.length === 1 ? "unassigned lead" : "unassigned leads";
  return {
    intent: "LIST_UNASSIGNED",
    reply: `You have ${data.length} ${noun}:\n${lines}`,
    data,
  };
}

async function handleAssign(
  client: ReturnType<typeof getGHLClient>,
  cls: Classification,
  mode: string,
  allowWrites: boolean,
): Promise<AgentResult> {
  if (!cls.job_hint) {
    return { intent: "ASSIGN", reply: `Which job should I assign? ${HELP}`, data: null };
  }
  if (!cls.assignee_name) {
    return {
      intent: "ASSIGN",
      reply: `Who should I assign "${cls.job_hint}" to?`,
      data: null,
    };
  }

  const jobs = await client.listJobs();
  const { matched, candidates } = matchJob(jobs, cls.job_hint);

  if (!matched) {
    const reply =
      candidates.length > 0
        ? `I couldn't pin down which job "${cls.job_hint}" means. Did you mean: ` +
          candidates.map((c) => `${c.title} (${c.contactName})`).join("; ") + "?"
        : `No job matches "${cls.job_hint}".`;
    return { intent: "ASSIGN", reply, data: { candidates } };
  }

  // Resolve WHAT to write as the owner (mirrors /api/assign):
  //   - mock: owners are plain names, used directly.
  //   - live: convert name → GHL user id first (read-only); no unique match → don't assign.
  let assigneeValue: string | null = cls.assignee_name;
  let assigneeDisplay = cls.assignee_name;

  if (mode === "live") {
    const res = await resolveUserId(cls.assignee_name);
    if (res.status === "matched") {
      assigneeValue = res.user.id;
      assigneeDisplay = res.user.name;
    } else {
      const candidatesList = res.status === "ambiguous" ? res.candidates : [];
      const reply =
        res.status === "ambiguous"
          ? `Which "${cls.assignee_name}"? ` +
            candidatesList.map((u) => u.name).join(", ")
          : `I couldn't find a staff member matching "${cls.assignee_name}".`;
      return {
        intent: "ASSIGN",
        reply,
        data: { matchedJobId: matched.id, staffCandidates: candidatesList },
        writeSkippedReason:
          res.status === "ambiguous"
            ? `ambiguous staff name "${cls.assignee_name}" — ${candidatesList.length} candidates`
            : `no staff match for "${cls.assignee_name}"`,
      };
    }
  }

  // We have a value. Now the write gate — same as /api/assign.
  if (mode === "live" && !allowWrites) {
    return {
      intent: "ASSIGN",
      reply:
        `Found "${matched.title}" and matched ${assigneeDisplay}, but live writes are ` +
        `off — nothing was changed.`,
      data: { matchedJobId: matched.id, assigneeId: assigneeValue },
      writeSkippedReason: 'live writes disabled (GHL_ALLOW_WRITES !== "true")',
    };
  }

  try {
    await client.updateJob(matched.id, { assignee: assigneeValue! });
    return {
      intent: "ASSIGN",
      reply: `Done — assigned "${matched.title}" to ${assigneeDisplay}.`,
      data: {
        matchedJobId: matched.id,
        assignee: assigneeDisplay,
        ...(mode === "live" ? { assigneeId: assigneeValue } : {}),
      },
    };
  } catch (err) {
    const reason = String(err instanceof Error ? err.message : err);
    return {
      intent: "ASSIGN",
      reply: `Couldn't assign "${matched.title}" — ${reason}`,
      data: { matchedJobId: matched.id },
      writeSkippedReason: reason,
    };
  }
}

async function handleMoveStage(
  client: ReturnType<typeof getGHLClient>,
  cls: Classification,
  mode: string,
  allowWrites: boolean,
): Promise<AgentResult> {
  if (!cls.job_hint) {
    return { intent: "MOVE_STAGE", reply: `Which job should I move? ${HELP}`, data: null };
  }
  if (!cls.target_stage) {
    return {
      intent: "MOVE_STAGE",
      reply: `Which stage should I move "${cls.job_hint}" to?`,
      data: null,
    };
  }

  const [jobs, stages] = await Promise.all([client.listJobs(), client.listStages()]);
  const { matched, candidates } = matchJob(jobs, cls.job_hint);

  if (!matched) {
    const reply =
      candidates.length > 0
        ? `I couldn't pin down which job "${cls.job_hint}" means. Did you mean: ` +
          candidates.map((c) => `${c.title} (${c.contactName})`).join("; ") + "?"
        : `No job matches "${cls.job_hint}".`;
    return { intent: "MOVE_STAGE", reply, data: { candidates } };
  }

  const stageMatch = matchStage(stages, cls.target_stage);
  if (!stageMatch.matched) {
    const reply =
      stageMatch.candidates.length > 0
        ? `Which stage — ${stageMatch.candidates.join(", ")}?`
        : `I don't have a stage matching "${cls.target_stage}". Stages are: ${stages.join(", ")}.`;
    return {
      intent: "MOVE_STAGE",
      reply,
      data: { matchedJobId: matched.id, stageCandidates: stageMatch.candidates, stages },
      writeSkippedReason: `no unique stage match for "${cls.target_stage}"`,
    };
  }

  const stageName = stageMatch.matched;

  // Write gate — same as /api/assign.
  if (mode === "live" && !allowWrites) {
    return {
      intent: "MOVE_STAGE",
      reply:
        `Found "${matched.title}" and matched stage "${stageName}", but live writes are ` +
        `off — nothing was changed.`,
      data: { matchedJobId: matched.id, stage: stageName },
      writeSkippedReason: 'live writes disabled (GHL_ALLOW_WRITES !== "true")',
    };
  }

  try {
    await client.updateJob(matched.id, { stage: stageName });
    return {
      intent: "MOVE_STAGE",
      reply: `Done — moved "${matched.title}" to ${stageName}.`,
      data: { matchedJobId: matched.id, stage: stageName },
    };
  } catch (err) {
    const reason = String(err instanceof Error ? err.message : err);
    return {
      intent: "MOVE_STAGE",
      reply: `Couldn't move "${matched.title}" — ${reason}`,
      data: { matchedJobId: matched.id },
      writeSkippedReason: reason,
    };
  }
}

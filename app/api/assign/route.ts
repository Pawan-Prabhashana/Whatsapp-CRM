import { NextResponse } from "next/server";
import { getGHLClient } from "@/lib/ghl";
import { getGhlConfig } from "@/lib/ghl/env";
import { resolveUserId, type UserRef } from "@/lib/ghl/users";
import type { Job } from "@/lib/ghl/types";

/**
 * POST /api/assign  { job_name: string, assignee_name?: string, value?, deadline? }
 *
 * The seam WhatsApp plugs into. Parsing now happens UPSTREAM in GHL's native
 * "AI Extract Data" workflow action, which sends us already-structured values —
 * so there is no Anthropic call in this path anymore. Flow:
 *   1. Read structured fields directly (job_name → jobHint, assignee_name →
 *      assignee). `job_name` is required; a missing one is a 400.
 *   2. Fuzzy-match job_name against listJobs() (contains on title/contactName).
 *   3. If matched + an assignee is present: resolve the assignee.
 *      - LIVE: convert the NAME → a GHL user id (read-only). No unique match →
 *        do NOT assign; surface staffCandidates instead.
 *      - MOCK: owners are names, used as-is.
 *   4. If resolved, updateJob() — MOCK mutates fixtures; LIVE stays HARD-gated
 *      by GHL_ALLOW_WRITES inside the client.
 *   Returns { parsed, matchedJobId, candidates, applied, assigneeResolution,
 *   staffCandidates, writeSkippedReason, mode, allowWrites, board }.
 */

export const dynamic = "force-dynamic";

/** The structured instruction, mirroring the old parser's output shape so the
 *  downstream logic and the simulator's "Parsed" card stay unchanged. */
interface Parsed {
  intent: "assign" | "update" | "unknown";
  jobHint: string | null;
  assignee: string | null;
  value: number | null;
  currency: string | null;
  deadline: string | null;
  raw: string;
}

/** Fuzzy match: every whitespace token of the hint appears in the haystack. */
function matches(job: Job, hint: string): boolean {
  const hay = `${job.title} ${job.contactName}`.toLowerCase();
  const tokens = hint.toLowerCase().split(/\s+/).filter(Boolean);
  if (!tokens.length) return false;
  return tokens.every((t) => hay.includes(t));
}

/** Looser fallback: ANY token appears (for ranking candidates). */
function scoreCandidate(job: Job, hint: string): number {
  const hay = `${job.title} ${job.contactName}`.toLowerCase();
  const tokens = hint.toLowerCase().split(/\s+/).filter(Boolean);
  return tokens.reduce((n, t) => (hay.includes(t) ? n + 1 : n), 0);
}

export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });
  }

  // GHL's AI Extract Data action sends structured fields. A GHL *webhook*
  // nests them under `customData`; the dev simulator posts them at the top
  // level. Prefer customData, fall back to the top level, for each field.
  const str = (v: unknown): string | null =>
    typeof v === "string" && v.trim() !== "" ? v.trim() : null;

  const custom =
    body?.customData && typeof body.customData === "object"
      ? (body.customData as Record<string, unknown>)
      : {};
  const field = (key: string): unknown => custom[key] ?? body?.[key];

  const jobName = str(field("job_name"));
  if (jobName === null) {
    return NextResponse.json({ error: "job_name is required" }, { status: 400 });
  }
  const assigneeName = str(field("assignee_name"));

  // Optional numeric value (accept number or numeric string).
  const rawValue = field("value");
  let value: number | null = null;
  if (typeof rawValue === "number" && Number.isFinite(rawValue)) {
    value = rawValue;
  } else if (typeof rawValue === "string" && rawValue.trim() !== "") {
    const n = Number(rawValue.replace(/[^0-9.]/g, ""));
    value = Number.isFinite(n) ? n : null;
  }

  // Build the same structured shape the old parser produced, so the resolve/
  // assign logic below (and the simulator UI) stay behaviourally identical.
  const parsed: Parsed = {
    intent: "assign",
    jobHint: jobName,
    assignee: assigneeName,
    value,
    currency: null,
    deadline: str(field("deadline")),
    raw: jobName,
  };

  const client = getGHLClient();
  const { mode, allowWrites } = getGhlConfig();
  const jobs = await client.listJobs();

  // Match against the hint (fall back to raw message if no hint extracted).
  const hint = parsed.jobHint ?? parsed.raw;

  const exact = jobs.filter((j) => matches(j, hint));
  const candidates = jobs
    .map((j) => ({ job: j, score: scoreCandidate(j, hint) }))
    .filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
    .map((c) => ({ id: c.job.id, title: c.job.title, contactName: c.job.contactName }));

  const matchedJobId = exact.length === 1 ? exact[0].id : null;

  // Decide whether to apply the assignment.
  let applied: { field: string; value: string; assigneeId?: string } | null = null;
  let writeSkippedReason: string | null = null;
  // How the assignee NAME resolved to a GHL user (live only), for the report.
  let assigneeResolution: { query: string; id: string; name: string } | null = null;
  let staffCandidates: UserRef[] | null = null;

  const hasAssignInstruction =
    (parsed.intent === "assign" || parsed.intent === "update") && parsed.assignee !== null;

  if (matchedJobId !== null && hasAssignInstruction) {
    // Decide WHAT to write as the assignee.
    //   - mock: owners are plain names, so the name is used directly.
    //   - live: convert the name → a GHL user id FIRST (read-only). If it can't
    //     be matched uniquely, DO NOT assign — surface candidates instead of
    //     silently assigning the wrong person.
    let assigneeValue: string | null = parsed.assignee; // mock default
    let assigneeDisplay: string = parsed.assignee!;

    if (mode === "live") {
      const res = await resolveUserId(parsed.assignee!);
      if (res.status === "matched") {
        assigneeValue = res.user.id;
        assigneeDisplay = res.user.name;
        assigneeResolution = { query: parsed.assignee!, id: res.user.id, name: res.user.name };
      } else {
        assigneeValue = null; // block the write — no confident match
        staffCandidates = res.status === "ambiguous" ? res.candidates : [];
        writeSkippedReason =
          res.status === "ambiguous"
            ? `couldn't match a staff member to "${parsed.assignee}" — ${res.candidates.length} candidates, disambiguate`
            : `couldn't match a staff member to "${parsed.assignee}"`;
      }
    }

    if (assigneeValue !== null) {
      // We have a value. Now the write gate. In mock the client mutates
      // in-memory; in live the client HARD-gates on GHL_ALLOW_WRITES.
      if (mode === "live" && !allowWrites) {
        writeSkippedReason =
          `resolved "${parsed.assignee}" → ${assigneeDisplay} (${assigneeValue}), but ` +
          'live writes disabled (GHL_ALLOW_WRITES !== "true") — nothing was changed';
      } else {
        try {
          await client.updateJob(matchedJobId, { assignee: assigneeValue });
          applied = {
            field: "assignee",
            value: assigneeDisplay,
            ...(mode === "live" ? { assigneeId: assigneeValue } : {}),
          };
        } catch (err) {
          writeSkippedReason = String(err instanceof Error ? err.message : err);
        }
      }
    }
  } else if (matchedJobId === null && exact.length > 1) {
    writeSkippedReason = "ambiguous — multiple jobs matched";
  } else if (parsed.assignee === null && parsed.intent !== "unknown") {
    writeSkippedReason = "no assignee in message";
  }

  // Return the (possibly updated) board so the simulator can re-render it.
  const board = await client.listJobs();

  return NextResponse.json({
    parsed,
    matchedJobId,
    candidates,
    applied,
    assigneeResolution,
    staffCandidates,
    writeSkippedReason,
    mode,
    allowWrites,
    board,
  });
}

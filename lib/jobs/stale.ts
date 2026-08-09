import type { Job } from "@/lib/ghl/types";

/**
 * Stale detection — the SINGLE source of truth for the board's attention state.
 * Pure and unit-testable: `classify(job)` depends only on `job.ageDays`,
 * `job.stage`, and `job.status`. The dashboard tiles, the card colours, and any
 * future WhatsApp nudge all read from here so they can never disagree.
 *
 *   "ok"            → healthy (rendered with no colour)
 *   "needs_chasing" → job has gone quiet — chase it (amber)
 *   "escalated"     → idle past escalation, needs action now (red)
 *
 * Stages are the REAL "Print Jobs" pipeline (id ht8kR3NlnINSTos4FMAI), confirmed
 * via the GHL smoke test. Any stage NOT in this pipeline (e.g. leftover Cold
 * Outreach / Sales Pipeline stages) is unknown → always "ok" (safe fallback).
 */

export type StaleStatus = "ok" | "needs_chasing" | "escalated";

/**
 * Canonical Print Jobs stage NAME → stageId. Single source of truth for the
 * pipeline, so we can later match by id if the client stops resolving names.
 * The app currently resolves stageId → name, so `classify()` keys off the name.
 */
export const STAGE_IDS = {
  "New Enquiry": "aae9cae2-5a0a-49e7-81ec-973616cbcac0",
  Quoting: "cab8baf6-ca47-4e4b-9029-0ae33a1f68c2",
  "Waiting on Client": "9c85d15a-8acd-417a-84d4-42eb29e36870",
  "In Production": "9ad3a888-7027-4704-96fa-66fa7c8dd2d7",
  Delivered: "e70afb3b-c314-4dfe-bebb-543d864d695c",
} as const;

interface StageRule {
  /** ageDays STRICTLY GREATER than this → needs_chasing. */
  needsChasingDays: number;
  /** ageDays STRICTLY GREATER than this → escalated. */
  escalatedDays: number;
  /** Terminal stage: always "ok", never stale. */
  terminal?: boolean;
}

/**
 * Per-stage staleness thresholds (days since `updatedAt`), keyed by stage NAME.
 * Tunable. The stageId for each is in the trailing comment (see STAGE_IDS).
 * Thresholds are ">Nd" — i.e. STRICTLY greater than N whole days.
 */
export const STAGE_RULES: Record<string, StageRule> = {
  // Fresh leads go cold fast.
  "New Enquiry": { needsChasingDays: 2, escalatedDays: 4 }, // aae9cae2-5a0a-49e7-81ec-973616cbcac0
  Quoting: { needsChasingDays: 3, escalatedDays: 6 }, //         cab8baf6-ca47-4e4b-9029-0ae33a1f68c2
  // Waiting on THEM — longer leash.
  "Waiting on Client": { needsChasingDays: 5, escalatedDays: 10 }, // 9c85d15a-8acd-417a-84d4-42eb29e36870
  "In Production": { needsChasingDays: 7, escalatedDays: 14 }, //   9ad3a888-7027-4704-96fa-66fa7c8dd2d7
  // Done — terminal, never stale.
  Delivered: { needsChasingDays: Infinity, escalatedDays: Infinity, terminal: true }, // e70afb3b-c314-4dfe-bebb-543d864d695c
};

/** Case-insensitive index of STAGE_RULES so real GHL casing always resolves. */
const RULES_BY_LOWER: Record<string, StageRule> = Object.fromEntries(
  Object.entries(STAGE_RULES).map(([name, rule]) => [name.toLowerCase(), rule]),
);

/**
 * Classify a job's attention state from its age and stage. Pure — no clock, no
 * I/O (age is already baked into `job.ageDays` by the client).
 *
 * Precedence: terminal status (won/lost/abandoned) → unknown stage → per-stage
 * thresholds. Unknown stages and terminal jobs are always "ok".
 */
export function classify(job: Job): StaleStatus {
  // Closed deals are never stale, whatever stage they sit in.
  if (job.status === "won" || job.status === "lost" || job.status === "abandoned") {
    return "ok";
  }

  const rule = RULES_BY_LOWER[job.stage.toLowerCase()];

  // Unknown stage (not in the Print Jobs pipeline) or a terminal stage → ok.
  if (!rule || rule.terminal) return "ok";

  if (job.ageDays > rule.escalatedDays) return "escalated";
  if (job.ageDays > rule.needsChasingDays) return "needs_chasing";
  return "ok";
}

/** Rank so the worst offenders sort first. */
const RANK: Record<StaleStatus, number> = {
  escalated: 0,
  needs_chasing: 1,
  ok: 2,
};

/** New array sorted worst-first: escalated → needs_chasing → ok, then oldest. */
export function sortByStale(jobs: Job[]): Job[] {
  return [...jobs].sort((a, b) => {
    const d = RANK[classify(a)] - RANK[classify(b)];
    return d !== 0 ? d : b.ageDays - a.ageDays;
  });
}

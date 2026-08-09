import type { Job } from "@/lib/ghl/types";
import { classify } from "@/lib/jobs/stale";

/**
 * Board-level summary metrics for the top tiles.
 *
 * Derived from the SAME `classify()` the cards use, so tile counts can never
 * disagree with the coloured cards: `escalated` === red cards,
 * `needsChasing` === amber cards.
 */
export interface BoardMetrics {
  /** Count of active (non-terminal) jobs — the live work. */
  activeJobs: number;
  /** Sum of value across active jobs — money in flight. */
  totalPipeline: number;
  /** Currency of the pipeline total (from the jobs; falls back to ""). */
  currency: string;
  /** Count of amber jobs — customers/jobs gone quiet. */
  needsChasing: number;
  /** Count of red jobs — idle past escalation. */
  escalated: number;
}

/** A job is "active" unless it's won/lost/abandoned. */
function isActive(job: Job): boolean {
  return job.status === "open";
}

export function computeMetrics(jobs: Job[]): BoardMetrics {
  let activeJobs = 0;
  let totalPipeline = 0;
  let needsChasing = 0;
  let escalated = 0;
  let currency = "";

  for (const job of jobs) {
    if (isActive(job)) {
      activeJobs += 1;
      totalPipeline += job.value;
      if (!currency) currency = job.currency;
    }

    const status = classify(job);
    if (status === "needs_chasing") needsChasing += 1;
    else if (status === "escalated") escalated += 1;
  }

  return { activeJobs, totalPipeline, currency, needsChasing, escalated };
}

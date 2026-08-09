import type { Job } from "@/lib/ghl/types";

/**
 * Grouping jobs into board columns by stage.
 *
 * The stage ORDER (and which empty columns still show) comes from the client's
 * `listStages()` — never hardcoded here — so live uses Sachin's REAL pipeline
 * stages and mock uses its placeholder list. Any job whose stage isn't in the
 * provided order (e.g. an archived stage) still gets its own trailing column so
 * nothing silently disappears.
 */
export interface StageGroup {
  stage: string;
  jobs: Job[];
  count: number;
  /** Sum of `value` across the jobs in this stage (single currency assumed). */
  total: number;
  /** Currency code for this column's total (from its jobs; falls back to ""). */
  currency: string;
}

export function groupByStage(jobs: Job[], stageOrder: string[]): StageGroup[] {
  const byStage = new Map<string, Job[]>();
  for (const stage of stageOrder) byStage.set(stage, []);

  for (const job of jobs) {
    if (!byStage.has(job.stage)) byStage.set(job.stage, []); // unknown stage → trailing column
    byStage.get(job.stage)!.push(job);
  }

  return [...byStage.entries()].map(([stage, group]) => ({
    stage,
    jobs: group,
    count: group.length,
    total: group.reduce((sum, j) => sum + j.value, 0),
    currency: group[0]?.currency ?? "",
  }));
}

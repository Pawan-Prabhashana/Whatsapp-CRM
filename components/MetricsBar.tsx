import type { Job } from "@/lib/ghl/types";
import { computeMetrics } from "@/lib/metrics";
import { formatMoney } from "@/lib/format";
import MetricTile from "./MetricTile";

/**
 * The summary strip above the board: four tiles, left to right.
 *
 * Tiles 1 & 2 (Active jobs, Total pipeline value) are context — always neutral.
 * Tiles 3 & 4 (Needs chasing, Escalated) are problem metrics — coloured ONLY
 * when their count is > 0, so the loud things stay the actionable things.
 */
export default function MetricsBar({ jobs }: { jobs: Job[] }) {
  const { activeJobs, totalPipeline, currency, needsChasing, escalated } =
    computeMetrics(jobs);

  return (
    // Phone: 2x2 grid. lg+ (laptop/TV): a single row of four.
    <div className="grid grid-cols-2 gap-4 lg:flex lg:gap-6">
      <MetricTile value={activeJobs} label="Active jobs" />
      <MetricTile
        value={formatMoney(totalPipeline, currency || "MYR")}
        label="Total pipeline value"
      />
      <MetricTile
        value={needsChasing}
        label="Needs chasing"
        tone={needsChasing > 0 ? "amber" : "neutral"}
      />
      <MetricTile
        value={escalated}
        label="Escalated"
        tone={escalated > 0 ? "red" : "neutral"}
      />
    </div>
  );
}

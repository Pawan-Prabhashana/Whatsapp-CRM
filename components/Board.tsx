import type { Job } from "@/lib/ghl/types";
import { groupByStage } from "@/lib/grouping";
import Column from "./Column";

/**
 * The pipeline board: one column per stage, left-to-right in the order given by
 * `stageOrder` (which comes from the GHL client's `listStages()` — never
 * hardcoded here, so live uses Sachin's real pipeline stages).
 *
 * Phone: stacked top-to-bottom. lg+ (laptop/TV): columns side by side.
 */
export default function Board({
  jobs,
  stageOrder,
}: {
  jobs: Job[];
  stageOrder: string[];
}) {
  const groups = groupByStage(jobs, stageOrder);

  return (
    <div className="flex flex-col gap-10 lg:flex-row lg:gap-8 xl:gap-10">
      {groups.map((group) => (
        <Column key={group.stage} group={group} />
      ))}
    </div>
  );
}

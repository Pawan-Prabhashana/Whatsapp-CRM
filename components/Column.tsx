import type { StageGroup } from "@/lib/grouping";
import { formatMoney } from "@/lib/format";
import { sortByStale } from "@/lib/jobs/stale";
import JobCard from "./JobCard";

/**
 * A single pipeline column: a header (stage name + the all-important value
 * total) followed by the stacked job cards.
 *
 * The column total is the headline element of the whole board — deliberately
 * the largest, boldest number here. Currency comes from the jobs, never "RM".
 */
export default function Column({ group }: { group: StageGroup }) {
  const { stage, jobs, count, total, currency } = group;

  // Worst offenders (escalated, then needs_chasing, then oldest) rise to top.
  const sorted = sortByStale(jobs);

  return (
    <section className="flex min-w-0 flex-1 flex-col">
      <header className="mb-4 border-b border-neutral-200 pb-3 dark:border-neutral-700">
        <h2 className="text-sm font-medium uppercase tracking-wide text-neutral-500 dark:text-neutral-400">
          {stage}
        </h2>

        {/* The single most important element on the board — scales up at TV
            breakpoints so it reads across a room. */}
        <p className="mt-1 text-3xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100 xl:text-4xl 2xl:text-5xl">
          {formatMoney(total, currency || "MYR")}
        </p>
        <p className="mt-0.5 text-sm text-neutral-500 dark:text-neutral-400 2xl:text-base">
          {count} {count === 1 ? "job" : "jobs"}
        </p>
      </header>

      <div className="flex flex-col gap-3">
        {sorted.map((job) => (
          <JobCard key={job.id} job={job} />
        ))}
      </div>
    </section>
  );
}

import type { Job } from "@/lib/ghl/types";
import { classify, type StaleStatus } from "@/lib/jobs/stale";
import { formatMoney } from "@/lib/format";
import { formatRelative } from "@/lib/time";
import NudgeButton from "./NudgeButton";

/**
 * Visual mapping for each stale status. The thresholds that DECIDE the status
 * live in `lib/jobs/stale.ts`; this only decides how a decided status looks.
 * "ok" keeps the plain monochrome card — healthy is the ABSENCE of colour.
 *
 * Colour appears ONLY to signal attention — never for owner, stage, or value.
 */
const STATUS_STYLES: Record<StaleStatus, { card: string; time: string }> = {
  ok: {
    card: "border-neutral-200 bg-white dark:border-neutral-700 dark:bg-neutral-800",
    time: "text-neutral-400 dark:text-neutral-500",
  },
  needs_chasing: {
    card: "border-neutral-200 border-l-4 border-l-amber-500 bg-amber-50 dark:border-neutral-700 dark:border-l-amber-500 dark:bg-amber-950/40",
    time: "text-amber-700 font-medium dark:text-amber-400",
  },
  escalated: {
    card: "border-neutral-200 border-l-4 border-l-red-600 bg-red-50 dark:border-neutral-700 dark:border-l-red-500 dark:bg-red-950/40",
    time: "text-red-700 font-medium dark:text-red-400",
  },
};

export default function JobCard({ job }: { job: Job }) {
  const { title, contactName, value, currency, assignee, updatedAt } = job;
  const status = classify(job);
  const styles = STATUS_STYLES[status];

  return (
    <article className={`rounded-lg border p-4 shadow-sm ${styles.card}`}>
      <h3 className="text-lg font-semibold leading-snug text-neutral-900 dark:text-neutral-100">
        {title}
      </h3>

      <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
        {contactName}
      </p>

      <div className="mt-3 flex items-baseline justify-between gap-3">
        <span className="text-base font-medium text-neutral-700 dark:text-neutral-300">
          {formatMoney(value, currency)}
        </span>
        <span className="text-sm text-neutral-500 dark:text-neutral-400">
          {assignee ?? "Unassigned"}
        </span>
      </div>

      <p className={`mt-2 text-xs ${styles.time}`}>{formatRelative(updatedAt)}</p>

      {status !== "ok" && <NudgeButton jobTitle={title} />}
    </article>
  );
}

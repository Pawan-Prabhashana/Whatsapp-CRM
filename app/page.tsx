import { getGHLClient } from "@/lib/ghl";
import { getGhlConfig } from "@/lib/ghl/env";
import MetricsBar from "@/components/MetricsBar";
import Board from "@/components/Board";

// Always render fresh (mock writes / live data change between requests).
export const dynamic = "force-dynamic";

/**
 * Job board home page.
 *
 * Data comes ONLY through the GHL client boundary (`getGHLClient()`), which is
 * mock by default and live only when GHL_MODE=live. Both stage order and jobs
 * come from the client, so nothing about the pipeline is hardcoded here.
 */
export default async function Home() {
  const client = getGHLClient();
  const { mode, allowWrites } = getGhlConfig();
  const [jobs, stageOrder] = await Promise.all([
    client.listJobs(),
    client.listStages(),
  ]);

  return (
    <main className="min-h-screen bg-neutral-50 px-4 py-6 dark:bg-neutral-950 sm:px-6 lg:px-8 lg:py-8 2xl:px-12 2xl:py-10">
      <div className="mb-6 flex items-center justify-between gap-4 lg:mb-8">
        <h1 className="text-2xl font-semibold text-neutral-900 dark:text-neutral-100 2xl:text-3xl">
          Job Board
        </h1>
        <ModeBadge mode={mode} allowWrites={allowWrites} />
      </div>

      <MetricsBar jobs={jobs} />
      <div className="mt-10 border-t border-neutral-200 pt-8 dark:border-neutral-800">
        <Board jobs={jobs} stageOrder={stageOrder} />
      </div>
    </main>
  );
}

/** Small badge so it's always obvious whether the board is on mock or live. */
function ModeBadge({ mode, allowWrites }: { mode: string; allowWrites: boolean }) {
  const isLive = mode === "live";
  return (
    <span
      className={`rounded-full border px-3 py-1 text-xs font-medium ${
        isLive
          ? "border-red-500 bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-400"
          : "border-neutral-300 bg-white text-neutral-600 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300"
      }`}
      title={`GHL_MODE=${mode} · writes ${allowWrites ? "ENABLED" : "disabled"}`}
    >
      {isLive ? "LIVE" : "MOCK"} · writes {allowWrites ? "on" : "off"}
    </span>
  );
}

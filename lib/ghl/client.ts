import type { Job, JobPatch, JobCreate } from "./types";

/**
 * The data-access boundary for the job board.
 *
 * Every consumer (UI, API routes, parser) talks to GHL ONLY through this
 * interface via `getGHLClient()` (see `./index.ts`). Mock and live clients both
 * implement it, so mock↔live is a single env flip with zero downstream changes.
 *
 * WRITE methods (`updateJob`, `createJob`) are hard-gated:
 *   - live client: no-ops (throws) unless GHL_ALLOW_WRITES === "true".
 *   - mock client: mutates in-memory fixtures so the UI reacts during dev.
 */
export interface GHLClient {
  /** All jobs on the board, newest-updated-ish first. */
  listJobs(): Promise<Job[]>;

  /** A single job by id, or null if not found. */
  getJob(id: string): Promise<Job | null>;

  /** Patch a job. ⚠️ live: gated by GHL_ALLOW_WRITES. Returns updated job. */
  updateJob(id: string, patch: JobPatch): Promise<Job>;

  /** Create a job. ⚠️ live: gated by GHL_ALLOW_WRITES. Returns created job. */
  createJob(data: JobCreate): Promise<Job>;

  /**
   * Canonical, ordered stage NAMES for the board's columns — so empty stages
   * still render and column order is stable. Live: from GHL pipelines. Mock:
   * a fixed Sachin-like list.
   *
   * NOTE: this is an extension beyond the four CRUD methods in the brief; the
   * board needs a stage ORDER (incl. empty columns) and CRUD-from-jobs can't
   * provide that. Live derives it from the real pipeline, so nothing is guessed.
   */
  listStages(): Promise<string[]>;
}

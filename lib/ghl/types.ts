/**
 * Types for the GHL-backed job board.
 *
 * `Job` is OUR normalized shape — the ONLY opportunity shape the UI, parser,
 * and stale logic ever see. Both the mock and live clients emit `Job`s, so
 * swapping mock↔live changes nothing downstream.
 *
 * The `Ghl*` types describe the raw GHL API payloads and exist only inside the
 * live client's mapping layer.
 */

/** GHL opportunity status values (open pipeline = "open"). */
export type JobStatus = "open" | "won" | "lost" | "abandoned";

/**
 * A single job on the board (a normalized GHL opportunity).
 *
 * `stage` is the human-readable stage NAME (resolved from the pipeline), never
 * a raw stage id. `currency` is an ISO 4217 code (e.g. "MYR", "LKR", "AED") so
 * money renders correctly per sub-account — NEVER assume Ringgit.
 * `ageDays` is derived from `updatedAt` at map time (whole days idle).
 */
export interface Job {
  id: string;
  title: string; // the job description, e.g. "500 business cards"
  contactName: string; // the customer
  value: number; // monetary value in `currency`
  currency: string; // ISO 4217, e.g. "MYR"
  stage: string; // human-readable pipeline stage NAME
  assignee: string | null; // staff member / GHL user id resolved to a name, or null
  ageDays: number; // whole days since `updatedAt`
  updatedAt: string; // ISO timestamp of last update/activity
  status: JobStatus;
}

/** Patch shape for updates — every field optional. */
export type JobPatch = Partial<
  Pick<Job, "title" | "value" | "currency" | "stage" | "assignee" | "status">
>;

/** Shape for creating a new job. */
export interface JobCreate {
  title: string;
  contactName?: string;
  contactId?: string; // GHL requires a contactId to create an opportunity
  value?: number;
  currency?: string;
  stage?: string; // stage NAME; live client resolves → pipelineStageId
  assignee?: string | null;
  status?: JobStatus;
}

// ─────────────────────────────────────────────────────────────────────────────
// Raw GHL payload shapes (live client internal only).
// ─────────────────────────────────────────────────────────────────────────────

export interface GhlStage {
  id: string;
  name: string;
  position?: number;
}

export interface GhlPipeline {
  id: string;
  name: string;
  stages: GhlStage[];
}

export interface GhlContact {
  id?: string;
  name?: string;
  firstName?: string;
  lastName?: string;
  companyName?: string;
  email?: string;
  phone?: string;
}

/** A raw GHL opportunity as returned by /opportunities/search & /:id. */
export interface GhlOpportunity {
  id: string;
  name?: string;
  monetaryValue?: number;
  pipelineId?: string;
  pipelineStageId?: string;
  assignedTo?: string | null;
  status?: string;
  updatedAt?: string;
  createdAt?: string;
  contact?: GhlContact;
  contactName?: string;
  [key: string]: unknown;
}

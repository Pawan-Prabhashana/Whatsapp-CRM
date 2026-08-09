/**
 * Centralized GHL config read from the environment. One place so the mode /
 * write-gate rules can never drift.
 *
 * Defaults are SAFE: mode "mock", writes disabled. You have to explicitly opt
 * into live reads (GHL_MODE=live) and, separately and additionally, into live
 * writes (GHL_ALLOW_WRITES=true).
 */

export type GhlMode = "mock" | "live";

export interface GhlConfig {
  mode: GhlMode;
  allowWrites: boolean;
  apiBase: string;
  apiVersion: string;
  token: string | undefined;
  locationId: string | undefined;
  /** Restrict the board to a single pipeline (the "Print Jobs" pipeline). */
  pipelineId: string | undefined;
}

function bool(v: string | undefined): boolean {
  return String(v).trim().toLowerCase() === "true";
}

export function getGhlConfig(): GhlConfig {
  const mode: GhlMode =
    (process.env.GHL_MODE ?? "").trim().toLowerCase() === "live"
      ? "live"
      : "mock"; // default mock — anything that isn't exactly "live" stays mock

  return {
    mode,
    // HARD gate: writes require the flag to be exactly "true".
    allowWrites: bool(process.env.GHL_ALLOW_WRITES),
    apiBase: (
      process.env.GHL_API_BASE ?? "https://services.leadconnectorhq.com"
    ).replace(/\/+$/, ""),
    apiVersion: process.env.GHL_API_VERSION ?? "2021-07-28",
    token: process.env.GHL_API_TOKEN,
    locationId: process.env.GHL_LOCATION_ID,
    pipelineId: process.env.GHL_PIPELINE_ID,
  };
}

/** The three headers GHL requires on EVERY request. */
export function ghlHeaders(cfg: Pick<GhlConfig, "token" | "apiVersion">): HeadersInit {
  return {
    // Private Integration Token, sent WITH the "Bearer " prefix. GHL requires
    // it despite one of their PIT docs omitting it (a raw token → 401 "Invalid
    // JWT"). The smoke test can A/B this vs. the raw form if 401s persist.
    Authorization: `Bearer ${cfg.token ?? ""}`,
    "Content-Type": "application/json",
    Version: cfg.apiVersion,
  };
}

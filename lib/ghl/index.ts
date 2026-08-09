import type { GHLClient } from "./client";
import { getGhlConfig } from "./env";
import { MockGHLClient } from "./mockClient";
import { LiveGHLClient } from "./liveClient";

export type { GHLClient } from "./client";
export type { Job, JobPatch, JobCreate, JobStatus } from "./types";

/**
 * THE data-access boundary. Every consumer calls `getGHLClient()` and nothing
 * else — never `MockGHLClient`/`LiveGHLClient` directly.
 *
 * Picks mock vs live purely from GHL_MODE (default mock). The mock client is a
 * singleton so its in-memory writes persist across requests within a running
 * dev server (the assign simulator can see the board change).
 */
let mockSingleton: MockGHLClient | null = null;

export function getGHLClient(): GHLClient {
  const { mode } = getGhlConfig();
  if (mode === "live") {
    return new LiveGHLClient();
  }
  if (!mockSingleton) mockSingleton = new MockGHLClient();
  return mockSingleton;
}

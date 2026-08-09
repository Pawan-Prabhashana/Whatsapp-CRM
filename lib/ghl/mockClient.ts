import type { GHLClient } from "./client";
import type { Job, JobCreate, JobPatch } from "./types";

/**
 * In-memory mock GHL client — the DEFAULT for all dev/testing.
 *
 * The fixtures mimic Sachin's print/signage board: MYR values, a spread of
 * stages, and several deliberately stale jobs so stale-detection and the
 * dashboard have something to show. Writes mutate the in-memory array so the
 * board visibly reacts (e.g. the assign simulator changes an assignee).
 *
 * ⚠️ Stage names here are PLACEHOLDERS that mimic Sachin's board. The live
 *    client derives the REAL stage names from GHL pipelines — the smoke test
 *    prints them, and those become canonical for live. Nothing downstream
 *    hardcodes these; the board renders whatever `listStages()` returns.
 */

const MOCK_CURRENCY = "MYR";

/** Mock stage order (placeholder — mirrors a typical print-shop pipeline). */
const MOCK_STAGES = [
  "New enquiry",
  "Quoting",
  "Waiting on client",
  "In production",
  "Delivered",
] as const;

/** ISO timestamp `days` (and optional `hours`) before now. */
function ago(days: number, hours = 0): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  d.setHours(d.getHours() - hours);
  return d.toISOString();
}

const MS_PER_DAY = 1000 * 60 * 60 * 24;
function ageDaysOf(iso: string): number {
  const diff = Date.now() - new Date(iso).getTime();
  return diff < 0 ? 0 : Math.floor(diff / MS_PER_DAY);
}

/** Build a Job, deriving ageDays from updatedAt so the two never disagree. */
function job(
  j: Omit<Job, "ageDays" | "currency"> & { currency?: string },
): Job {
  return {
    ...j,
    currency: j.currency ?? MOCK_CURRENCY,
    ageDays: ageDaysOf(j.updatedAt),
  };
}

function seed(): Job[] {
  return [
    // ── New enquiry ──────────────────────────────────────────────────────────
    job({ id: "opp-001", title: "500 business cards, matte lamination", contactName: "Farah Aziz", value: 180, stage: "New enquiry", assignee: "Mei", updatedAt: ago(0, 2), status: "open" }),
    job({ id: "opp-002", title: "3m x 1m PVC banner, restaurant opening", contactName: "Kedai Makan Selera", value: 320, stage: "New enquiry", assignee: "Ravi", updatedAt: ago(1, 6), status: "open" }),
    job({ id: "opp-003", title: "A5 double-sided flyers x 1000", contactName: "Lim Chee Keong", value: 260, stage: "New enquiry", assignee: null, updatedAt: ago(5), status: "open" }), // stale, unassigned

    // ── Quoting ──────────────────────────────────────────────────────────────
    job({ id: "opp-004", title: "Shop signboard, 6ft aluminium composite", contactName: "Restoran Nasi Kandar Ali", value: 2400, stage: "Quoting", assignee: "Sachin", updatedAt: ago(1), status: "open" }),
    job({ id: "opp-005", title: "Roll-up bunting stand x 4", contactName: "TechNova Sdn Bhd", value: 640, stage: "Quoting", assignee: "Mei", updatedAt: ago(2), status: "open" }),
    job({ id: "opp-006", title: "Wedding invitation cards x 300, gold foil", contactName: "Nurul & Hafiz", value: 1350, stage: "Quoting", assignee: "Ravi", updatedAt: ago(6), status: "open" }), // stale quote

    // ── Waiting on client ────────────────────────────────────────────────────
    job({ id: "opp-007", title: "A2 poster series x 5 designs", contactName: "Petaling Arts Festival", value: 480, stage: "Waiting on client", assignee: "Mei", updatedAt: ago(3), status: "open" }), // amber
    job({ id: "opp-008", title: "Outdoor billboard flex, 20ft x 10ft", contactName: "Bandar Utama Property", value: 3800, stage: "Waiting on client", assignee: "Ravi", updatedAt: ago(7), status: "open" }), // amber
    job({ id: "opp-009", title: "Frosted glass vinyl, office partition", contactName: "Chandran & Co", value: 1750, stage: "Waiting on client", assignee: "Sachin", updatedAt: ago(12), status: "open" }), // amber, long

    // ── In production ────────────────────────────────────────────────────────
    job({ id: "opp-010", title: "Event backdrop, 8ft x 8ft fabric print", contactName: "GreenLeaf Expo", value: 1200, stage: "In production", assignee: "Ravi", updatedAt: ago(0, 3), status: "open" }),
    job({ id: "opp-011", title: "Directional signage set, acrylic x 8", contactName: "Klinik Kesihatan Damai", value: 1680, stage: "In production", assignee: "Arun", updatedAt: ago(4), status: "open" }), // stuck → red

    // ── Delivered ────────────────────────────────────────────────────────────
    job({ id: "opp-012", title: "Name tags, engraved acrylic x 30", contactName: "Hotel Seri Malaysia", value: 450, stage: "Delivered", assignee: "Sachin", updatedAt: ago(3), status: "won" }),
    job({ id: "opp-013", title: "Loyalty stamp cards x 2000", contactName: "Bites & Brews Cafe", value: 80, stage: "Delivered", assignee: "Mei", updatedAt: ago(6), status: "won" }),
  ];
}

export class MockGHLClient implements GHLClient {
  private jobs: Job[];

  constructor() {
    this.jobs = seed();
  }

  async listJobs(): Promise<Job[]> {
    // Small delay so callers exercise the async contract like the live client.
    await new Promise((r) => setTimeout(r, 150));
    // Refresh ageDays on read (clock keeps moving between reads).
    return this.jobs.map((j) => ({ ...j, ageDays: ageDaysOf(j.updatedAt) }));
  }

  async getJob(id: string): Promise<Job | null> {
    const found = this.jobs.find((j) => j.id === id);
    return found ? { ...found, ageDays: ageDaysOf(found.updatedAt) } : null;
  }

  async updateJob(id: string, patch: JobPatch): Promise<Job> {
    const idx = this.jobs.findIndex((j) => j.id === id);
    if (idx === -1) throw new Error(`[mock] job not found: ${id}`);
    const updated: Job = {
      ...this.jobs[idx],
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    updated.ageDays = ageDaysOf(updated.updatedAt);
    this.jobs[idx] = updated; // mutate so the board reacts
    return updated;
  }

  async createJob(data: JobCreate): Promise<Job> {
    const now = new Date().toISOString();
    const created: Job = {
      id: `opp-${String(this.jobs.length + 1).padStart(3, "0")}`,
      title: data.title,
      contactName: data.contactName ?? "New contact",
      value: data.value ?? 0,
      currency: data.currency ?? MOCK_CURRENCY,
      stage: data.stage ?? MOCK_STAGES[0],
      assignee: data.assignee ?? null,
      updatedAt: now,
      ageDays: 0,
      status: data.status ?? "open",
    };
    this.jobs.push(created);
    return created;
  }

  async listStages(): Promise<string[]> {
    return [...MOCK_STAGES];
  }
}

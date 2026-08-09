import type { GHLClient } from "./client";
import type {
  GhlOpportunity,
  GhlPipeline,
  Job,
  JobCreate,
  JobPatch,
  JobStatus,
} from "./types";
import { GHL_ENDPOINTS } from "./endpoints";
import { getGhlConfig, ghlHeaders, type GhlConfig } from "./env";
import { userNameMap } from "./users";

/**
 * Live GHL client — talks to the real CRM. Only used when GHL_MODE=live.
 *
 * READS are always allowed in live mode. WRITES (updateJob/createJob) are
 * HARD-gated by GHL_ALLOW_WRITES: if it isn't exactly "true", the write is a
 * no-op that throws a clear "live writes disabled" error and touches nothing.
 *
 * Stage id ↔ name resolution is done against a cached pipelines fetch, so the
 * canonical stage NAMES come from Sachin's real pipeline — never guessed here.
 */
export class LiveGHLClient implements GHLClient {
  private cfg: GhlConfig;
  private pipelinesCache: GhlPipeline[] | null = null;
  private currencyCache: string | null = null;

  constructor(cfg: GhlConfig = getGhlConfig()) {
    this.cfg = cfg;
  }

  // ── low-level fetch ────────────────────────────────────────────────────────

  private assertReadable(): string {
    if (!this.cfg.token) throw new Error("[ghl] missing GHL_API_TOKEN");
    if (!this.cfg.locationId) throw new Error("[ghl] missing GHL_LOCATION_ID");
    return this.cfg.locationId;
  }

  private async get<T>(path: string): Promise<T> {
    const url = `${this.cfg.apiBase}${path}`;
    const res = await fetch(url, {
      method: "GET",
      headers: ghlHeaders(this.cfg),
      cache: "no-store",
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(`[ghl] GET ${url} → ${res.status} ${res.statusText} ${body}`);
    }
    return res.json() as Promise<T>;
  }

  /** Guarded write. Returns parsed JSON, or throws if writes are disabled. */
  private async write<T>(method: "POST" | "PUT", path: string, body: unknown): Promise<T> {
    if (!this.cfg.allowWrites) {
      // HARD gate — no network call is made.
      throw new Error(
        `[ghl] live writes disabled (GHL_ALLOW_WRITES !== "true"). ` +
          `Refused ${method} ${path}. No data was changed.`,
      );
    }
    const url = `${this.cfg.apiBase}${path}`;
    const res = await fetch(url, {
      method,
      headers: ghlHeaders(this.cfg),
      body: JSON.stringify(body),
      cache: "no-store",
    });
    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      throw new Error(`[ghl] ${method} ${url} → ${res.status} ${res.statusText} ${errBody}`);
    }
    return res.json() as Promise<T>;
  }

  // ── pipelines / stage resolution ─────────────────────────────────────────────

  private async pipelines(): Promise<GhlPipeline[]> {
    if (this.pipelinesCache) return this.pipelinesCache;
    const locationId = this.assertReadable();
    const data = await this.get<{ pipelines?: GhlPipeline[] }>(
      GHL_ENDPOINTS.pipelines(locationId),
    );
    this.pipelinesCache = data.pipelines ?? [];
    return this.pipelinesCache;
  }

  private async stageIdToName(): Promise<Map<string, string>> {
    const map = new Map<string, string>();
    for (const p of await this.pipelines()) {
      for (const s of p.stages ?? []) map.set(s.id, s.name);
    }
    return map;
  }

  private async stageNameToId(): Promise<Map<string, string>> {
    const map = new Map<string, string>();
    for (const p of await this.pipelines()) {
      for (const s of p.stages ?? []) map.set(s.name.toLowerCase(), s.id);
    }
    return map;
  }

  /**
   * The account's currency, read from GHL — NOT assumed. GHL opportunities
   * carry no per-opportunity currency, so this sub-account setting is the
   * single source. Whatever GHL reports is what the board shows; if it's wrong
   * for the client, fix it in GHL's account settings, not here.
   */
  private async locationCurrency(): Promise<string> {
    if (this.currencyCache) return this.currencyCache;
    const locationId = this.assertReadable();
    try {
      const data = await this.get<{ location?: { currency?: string }; currency?: string }>(
        GHL_ENDPOINTS.location(locationId),
      );
      const currency = data.location?.currency ?? data.currency ?? "";
      this.currencyCache = currency;
      return currency;
    } catch (err) {
      // Don't fail the whole board over a currency lookup — degrade to blank.
      console.error("[ghl] location currency lookup failed:", err);
      return "";
    }
  }

  // ── mapping GHL → Job ────────────────────────────────────────────────────────

  private mapStatus(raw: string | undefined): JobStatus {
    switch ((raw ?? "").toLowerCase()) {
      case "won":
        return "won";
      case "lost":
        return "lost";
      case "abandoned":
        return "abandoned";
      default:
        return "open";
    }
  }

  private contactName(o: GhlOpportunity): string {
    if (o.contactName) return o.contactName;
    const c = o.contact;
    if (!c) return "Unknown contact";
    if (c.name) return c.name;
    const full = [c.firstName, c.lastName].filter(Boolean).join(" ").trim();
    return full || c.companyName || c.email || c.phone || "Unknown contact";
  }

  private toJob(
    o: GhlOpportunity,
    stageNames: Map<string, string>,
    currency: string,
    userNames: Map<string, string>,
  ): Job {
    const updatedAt = o.updatedAt ?? o.createdAt ?? new Date().toISOString();
    const ageMs = Date.now() - new Date(updatedAt).getTime();
    const ageDays = ageMs < 0 ? 0 : Math.floor(ageMs / (1000 * 60 * 60 * 24));
    return {
      id: o.id,
      title: o.name ?? "(untitled)",
      contactName: this.contactName(o),
      value: typeof o.monetaryValue === "number" ? o.monetaryValue : 0,
      // Currency comes from the sub-account (GHL returns none per opportunity).
      // Read from GHL — never hardcoded. Whatever the account is set to is what
      // shows; a wrong currency is a GHL settings fix.
      currency,
      stage: o.pipelineStageId
        ? stageNames.get(o.pipelineStageId) ?? o.pipelineStageId
        : "(no stage)",
      // assignedTo is a GHL user id → resolve to the staff name (falls back to
      // the id if the user isn't in the location's user list).
      assignee: o.assignedTo ? userNames.get(o.assignedTo) ?? o.assignedTo : null,
      ageDays,
      updatedAt,
      status: this.mapStatus(o.status),
    };
  }

  // ── GHLClient impl ───────────────────────────────────────────────────────────

  async listJobs(): Promise<Job[]> {
    const locationId = this.assertReadable();
    const pipelineId = this.cfg.pipelineId;
    const [data, stageNames, currency, userNames] = await Promise.all([
      this.get<{ opportunities?: GhlOpportunity[] }>(
        GHL_ENDPOINTS.searchOpportunities(locationId, { limit: 100, pipelineId }),
      ),
      this.stageIdToName(),
      this.locationCurrency(),
      userNameMap(),
    ]);
    let opps = data.opportunities ?? [];
    // Belt-and-suspenders: even though we pass pipeline_id, filter client-side
    // so a leftover Cold Outreach / Sales Pipeline opportunity can never leak
    // onto the print-shop board.
    if (pipelineId) opps = opps.filter((o) => o.pipelineId === pipelineId);
    return opps.map((o) => this.toJob(o, stageNames, currency, userNames));
  }

  async getJob(id: string): Promise<Job | null> {
    this.assertReadable();
    try {
      const data = await this.get<{ opportunity?: GhlOpportunity }>(
        GHL_ENDPOINTS.getOpportunity(id),
      );
      if (!data.opportunity) return null;
      const [stageNames, currency, userNames] = await Promise.all([
        this.stageIdToName(),
        this.locationCurrency(),
        userNameMap(),
      ]);
      return this.toJob(data.opportunity, stageNames, currency, userNames);
    } catch (err) {
      if (String(err).includes("→ 404")) return null;
      throw err;
    }
  }

  async updateJob(id: string, patch: JobPatch): Promise<Job> {
    // Translate our Job patch → GHL body (stage NAME → pipelineStageId).
    const body: Record<string, unknown> = {};
    if (patch.title !== undefined) body.name = patch.title;
    if (patch.value !== undefined) body.monetaryValue = patch.value;
    if (patch.assignee !== undefined) body.assignedTo = patch.assignee;
    if (patch.status !== undefined) body.status = patch.status;
    if (patch.stage !== undefined) {
      const id2 = (await this.stageNameToId()).get(patch.stage.toLowerCase());
      if (!id2) throw new Error(`[ghl] unknown stage name: ${patch.stage}`);
      body.pipelineStageId = id2;
    }

    // ⚠️ HARD gate lives in write(); this throws before any network call if
    // GHL_ALLOW_WRITES !== "true".
    await this.write("PUT", GHL_ENDPOINTS.updateOpportunity(id), body);

    const updated = await this.getJob(id);
    if (!updated) throw new Error(`[ghl] updated job vanished: ${id}`);
    return updated;
  }

  async createJob(data: JobCreate): Promise<Job> {
    const locationId = this.assertReadable();
    const body: Record<string, unknown> = {
      locationId,
      name: data.title,
      status: data.status ?? "open",
    };
    if (data.contactId) body.contactId = data.contactId;
    if (data.value !== undefined) body.monetaryValue = data.value;
    if (data.assignee !== undefined) body.assignedTo = data.assignee;
    if (data.stage !== undefined) {
      const id2 = (await this.stageNameToId()).get(data.stage.toLowerCase());
      if (id2) body.pipelineStageId = id2;
    }
    // TODO: confirm-against-docs — create also requires `pipelineId`; resolve
    // from the chosen stage's pipeline before enabling live creates.

    const res = await this.write<{ opportunity?: GhlOpportunity }>(
      "POST",
      GHL_ENDPOINTS.createOpportunity(),
      body,
    );
    if (!res.opportunity) throw new Error("[ghl] create returned no opportunity");
    const [stageNames, currency, userNames] = await Promise.all([
      this.stageIdToName(),
      this.locationCurrency(),
      userNameMap(),
    ]);
    return this.toJob(res.opportunity, stageNames, currency, userNames);
  }

  async listStages(): Promise<string[]> {
    const pipelines = await this.pipelines();
    // When a pipeline is configured (Print Jobs), the board shows ONLY that
    // pipeline's stages, in order — not every stage across the sub-account.
    const scoped = this.cfg.pipelineId
      ? pipelines.filter((p) => p.id === this.cfg.pipelineId)
      : pipelines;

    const stages: string[] = [];
    for (const p of scoped) {
      for (const s of (p.stages ?? []).slice().sort((a, b) => (a.position ?? 0) - (b.position ?? 0))) {
        if (!stages.includes(s.name)) stages.push(s.name);
      }
    }
    return stages;
  }
}

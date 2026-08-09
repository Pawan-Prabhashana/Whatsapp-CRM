/**
 * GoHighLevel (GHL) REST endpoints — the SINGLE source of truth for every URL
 * we hit. Nothing else in the app should build a GHL path by hand.
 *
 * Base URL + version come from env (see `lib/ghl/env.ts`). All paths below are
 * relative to `GHL_API_BASE` (default https://services.leadconnectorhq.com).
 *
 * ⚠️  GHL is inconsistent about the location-id param name across endpoints
 *     (`location_id` on opportunity search, `locationId` on pipelines). Each
 *     path is marked with a confirm-against-docs TODO. The smoke test
 *     (`scripts/ghl-smoke.mjs`) prints the exact URL it tries so any 400/404
 *     is immediately diagnosable, and is how we CONFIRM these before going live.
 *
 * Docs: https://marketplace.gohighlevel.com/docs/ghl/opportunities
 *       https://highlevel.stoplight.io / https://developers.gohighlevel.com
 */

/** Build a query string from defined params only (skips null/undefined/""). */
function qs(params: Record<string, string | number | undefined | null>): string {
  const parts = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  return parts.length ? `?${parts.join("&")}` : "";
}

export const GHL_ENDPOINTS = {
  /**
   * GET pipelines (with their stages) for a location.
   * TODO: confirm-against-docs — path + param name.
   *   Confirmed method/path: GET /opportunities/pipelines
   *   Param name (locationId) still to be verified live via the smoke test.
   * https://marketplace.gohighlevel.com/docs/ghl/opportunities/get-pipelines
   */
  pipelines(locationId: string): string {
    return `/opportunities/pipelines${qs({ locationId })}`;
  },

  /**
   * GET/search opportunities for a location.
   * TODO: confirm-against-docs — path + param name.
   *   Confirmed method/path: GET /opportunities/search
   *   Param name (location_id) still to be verified live via the smoke test.
   * https://marketplace.gohighlevel.com/docs/ghl/opportunities/search-opportunity
   */
  searchOpportunities(
    locationId: string,
    opts: { limit?: number; page?: number; pipelineId?: string } = {},
  ): string {
    return `/opportunities/search${qs({
      location_id: locationId,
      // Confirmed live: `pipeline_id` filters to a single pipeline (200 OK).
      pipeline_id: opts.pipelineId,
      limit: opts.limit,
      page: opts.page,
    })}`;
  },

  /**
   * GET a location (sub-account). Used to read the account's CURRENCY, since
   * GHL opportunities carry no per-opportunity currency — only monetaryValue.
   * TODO: confirm-against-docs.
   *   Confirmed method/path (live): GET /locations/:id → { location: { currency } }
   * https://marketplace.gohighlevel.com/docs/ghl/locations/get-location
   */
  location(locationId: string): string {
    return `/locations/${encodeURIComponent(locationId)}`;
  },

  /**
   * GET the users for a location. Used to resolve assignee id ↔ name (both
   * directions): id→name for the board, name→id for the assign write flow.
   * TODO: confirm-against-docs.
   *   Confirmed method/path (live): GET /users/?locationId=... → { users: [...] }
   *   (Note: `/users/search` returns 422 with just locationId — use this form.)
   * https://marketplace.gohighlevel.com/docs/ghl/users/get-user-by-location
   */
  users(locationId: string): string {
    return `/users/${qs({ locationId })}`;
  },

  /**
   * GET a single opportunity by id.
   * TODO: confirm-against-docs.
   *   Confirmed method/path: GET /opportunities/:id
   * https://marketplace.gohighlevel.com/docs/ghl/opportunities/get-opportunity
   */
  getOpportunity(id: string): string {
    return `/opportunities/${encodeURIComponent(id)}`;
  },

  /**
   * PUT update an opportunity by id.  ⚠️ WRITE — gated by GHL_ALLOW_WRITES.
   * TODO: confirm-against-docs.
   *   Confirmed method/path: PUT /opportunities/:id
   * https://marketplace.gohighlevel.com/docs/ghl/opportunities/update-opportunity
   */
  updateOpportunity(id: string): string {
    return `/opportunities/${encodeURIComponent(id)}`;
  },

  /**
   * POST create an opportunity.  ⚠️ WRITE — gated by GHL_ALLOW_WRITES.
   * TODO: confirm-against-docs.
   *   Confirmed method/path: POST /opportunities/
   *   `locationId` goes in the BODY (not the query) for this endpoint.
   * https://marketplace.gohighlevel.com/docs/ghl/opportunities/create-opportunity
   */
  createOpportunity(): string {
    return `/opportunities/`;
  },

  /**
   * POST send an outbound message into a contact's conversation.
   * ⚠️ WRITE — gated by GHL_ALLOW_WRITES.
   *   Confirmed against GHL's OpenAPI spec (SendMessageBodyDto):
   *     method/path: POST /conversations/messages
   *     body: { type, contactId, message, ... } — `type` enum includes
   *     "WhatsApp" (exact casing), the text field is `message`, and `contactId`
   *     is a first-class body property (no conversationId needed — GHL routes to
   *     the open conversation for that contact).
   * https://marketplace.gohighlevel.com/docs/ghl/conversations/send-a-new-message
   * https://github.com/GoHighLevel/highlevel-api-docs → apps/conversations.json
   */
  sendMessage(): string {
    return `/conversations/messages`;
  },
} as const;

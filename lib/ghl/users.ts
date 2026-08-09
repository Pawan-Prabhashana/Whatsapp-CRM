import { GHL_ENDPOINTS } from "./endpoints";
import { getGhlConfig, ghlHeaders } from "./env";

/**
 * GHL user (staff member) resolution — BOTH directions:
 *   - resolveUserName(id)   → name for the board (falls back to the id).
 *   - resolveUserId(query)  → id for the assign write flow (or candidates/none).
 *
 * The user list rarely changes, so it's fetched once and cached PER PROCESS
 * (module-level, survives across requests) — never a call per opportunity.
 * Everything here is READ-ONLY (GET) and never throws: a lookup failure degrades
 * gracefully so the board and the assign flow can't break.
 */

export interface UserRef {
  id: string;
  name: string;
}

interface GhlUser {
  id: string;
  name?: string;
  firstName?: string;
  lastName?: string;
  email?: string;
}

/** Result of a name → id lookup. Discriminated so callers never guess wrong. */
export type ResolveUserIdResult =
  | { status: "matched"; user: UserRef }
  | { status: "ambiguous"; candidates: UserRef[] }
  | { status: "none" };

// ── per-process cache ─────────────────────────────────────────────────────────
let cache: { locationId: string; users: GhlUser[] } | null = null;

/** Display name for a raw GHL user. */
function displayName(u: GhlUser): string {
  if (u.name && u.name.trim()) return u.name.trim();
  const full = [u.firstName, u.lastName].filter(Boolean).join(" ").trim();
  return full || u.email || u.id;
}

function toRef(u: GhlUser): UserRef {
  return { id: u.id, name: displayName(u) };
}

/**
 * Load (and cache) the location's users. READ-ONLY. Returns [] on any problem
 * (missing creds, network error, non-200) — callers treat empty as "unknown".
 */
async function loadUsers(): Promise<GhlUser[]> {
  const cfg = getGhlConfig();
  if (!cfg.token || !cfg.locationId) return [];

  if (cache && cache.locationId === cfg.locationId) return cache.users;

  try {
    const url = `${cfg.apiBase}${GHL_ENDPOINTS.users(cfg.locationId)}`;
    const res = await fetch(url, {
      method: "GET",
      headers: ghlHeaders(cfg),
      cache: "no-store",
    });
    if (!res.ok) {
      console.error(`[ghl] users fetch → ${res.status} ${res.statusText}`);
      return [];
    }
    const data = (await res.json()) as { users?: GhlUser[] };
    const users = data.users ?? [];
    cache = { locationId: cfg.locationId, users };
    return users;
  } catch (err) {
    console.error("[ghl] users fetch failed:", err);
    return [];
  }
}

/** Clear the cached user list (e.g. for tests). */
export function clearUsersCache(): void {
  cache = null;
}

/** All users as {id, name} refs — used for reporting / disambiguation UIs. */
export async function listUsers(): Promise<UserRef[]> {
  return (await loadUsers()).map(toRef);
}

/** id → name map (id→name for the whole location). */
export async function userNameMap(): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  for (const u of await loadUsers()) map.set(u.id, displayName(u));
  return map;
}

/**
 * Resolve a GHL user id → display name. NEVER throws; if the id is unknown
 * (or users can't be fetched) it returns the id unchanged so nothing breaks.
 */
export async function resolveUserName(id: string | null | undefined): Promise<string> {
  if (!id) return "Unassigned";
  const map = await userNameMap();
  return map.get(id) ?? id;
}

/** The searchable keys for a user: first name, full name, email local-part. */
function keysFor(u: GhlUser): string[] {
  const keys: string[] = [];
  const name = displayName(u);
  if (name) {
    keys.push(name.toLowerCase());
    for (const tok of name.toLowerCase().split(/\s+/).filter(Boolean)) keys.push(tok);
  }
  if (u.firstName) keys.push(u.firstName.toLowerCase());
  if (u.lastName) keys.push(u.lastName.toLowerCase());
  if (u.email) keys.push(u.email.toLowerCase().split("@")[0]);
  return keys;
}

/**
 * Resolve a name query → a GHL user id, fuzzy and case-insensitive. Matches on
 * first name, full name, or email local-part, so "Mei" matches "Mei Ling".
 *
 *   - exactly one match  → { status: "matched", user }
 *   - more than one      → { status: "ambiguous", candidates }  (caller decides)
 *   - none               → { status: "none" }
 *
 * The caller must NOT assign on "ambiguous"/"none" — surface it instead of
 * guessing wrong.
 */
export async function resolveUserId(nameQuery: string): Promise<ResolveUserIdResult> {
  const q = (nameQuery ?? "").trim().toLowerCase();
  if (!q) return { status: "none" };

  const users = await loadUsers();

  // A user matches if any of its keys equals or starts-with the query (prefix
  // match keeps it fuzzy — "mei" → "mei ling" — without over-broad substring hits).
  const hits = users.filter((u) =>
    keysFor(u).some((k) => k === q || k.startsWith(q)),
  );

  if (hits.length === 1) return { status: "matched", user: toRef(hits[0]) };
  if (hits.length > 1) return { status: "ambiguous", candidates: hits.map(toRef) };
  return { status: "none" };
}

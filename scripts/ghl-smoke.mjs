// scripts/ghl-smoke.mjs
//
// READ-ONLY GHL smoke test. Run with:  node scripts/ghl-smoke.mjs
//
// This is the ONLY thing that touches Sachin's real CRM until you say otherwise.
// It makes GET calls only — it NEVER creates, updates, or deletes anything.
//
// Purpose:
//   1. Confirm the Private Integration Token + Location ID actually work.
//   2. Discover the REAL pipeline STAGE NAMES for this location — those become
//      the canonical stages used everywhere (fill lib/jobs/stale.ts STAGE_RULES
//      and confirm the endpoints.ts TODOs against what worked here).
//   3. Print a sample of opportunities so the mapping can be verified.
//
// If a path 404s, the exact URL tried is printed so it's diagnosable.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..");

// ── tiny .env loader (no dependency) — .env.local overrides .env ──────────────
function loadEnvFile(path) {
  let text;
  try {
    text = readFileSync(path, "utf8");
  } catch {
    return {};
  }
  const out = {};
  for (const line of text.split("\n")) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const eq = t.indexOf("=");
    if (eq === -1) continue;
    const key = t.slice(0, eq).trim();
    let val = t.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    out[key] = val;
  }
  return out;
}

const env = {
  ...loadEnvFile(join(ROOT, ".env")),
  ...loadEnvFile(join(ROOT, ".env.local")),
  ...process.env, // real process env wins if set
};

const TOKEN = env.GHL_API_TOKEN;
const LOCATION_ID = env.GHL_LOCATION_ID;
const API_BASE = (env.GHL_API_BASE || "https://services.leadconnectorhq.com").replace(/\/+$/, "");
const API_VERSION = env.GHL_API_VERSION || "2021-07-28";

const line = (c = "─") => console.log(c.repeat(70));

function fail(msg) {
  console.error(`\n❌ ${msg}\n`);
  process.exit(1);
}

if (!TOKEN) fail("GHL_API_TOKEN is not set (.env or .env.local).");
if (!LOCATION_ID) {
  fail(
    "GHL_LOCATION_ID is not set. Paste Sachin's sub-account Location ID into " +
      ".env.local, then re-run. (The repo only had GHL_API_TOKEN.)",
  );
}

// The THREE headers GHL requires on every request. `authStyle` lets the
// diagnosis retry the same call with the raw token vs. the Bearer prefix.
function buildHeaders(authStyle = "bearer") {
  const authorization = authStyle === "raw" ? TOKEN : `Bearer ${TOKEN}`;
  return {
    Authorization: authorization,
    "Content-Type": "application/json",
    Version: API_VERSION,
  };
}

// Default headers used by the main run: Bearer prefix.
const HEADERS = buildHeaders("bearer");

async function getJson(path, { headers = HEADERS } = {}) {
  const url = `${API_BASE}${path}`;
  console.log(`   → GET ${url}`);
  const res = await fetch(url, { method: "GET", headers });
  const body = await res.text();
  let json = null;
  try {
    json = JSON.parse(body);
  } catch {
    /* keep raw */
  }
  return { ok: res.ok, status: res.status, statusText: res.statusText, json, body };
}

const AUTH_CHECKLIST = [
  "Private Integration must have Opportunities (View/Read) scope ENABLED for THIS sub-account.",
  "The token must belong to the SAME sub-account as GHL_LOCATION_ID (a token from a different location returns Invalid JWT).",
  "Confirm the integration is Active, not revoked/regenerated.",
];

/**
 * On a 401, retry the SAME pipelines call three ways so ONE run tells us
 * whether it's the Bearer prefix, a scope problem, or an endpoint shape issue.
 * Returns a successful response if any attempt works, else null.
 */
async function diagnose401(locationId) {
  const base = `/opportunities/pipelines?locationId=${encodeURIComponent(locationId)}`;
  const attempts = [
    { label: "(a) Authorization: Bearer <token>", path: base, headers: buildHeaders("bearer") },
    { label: "(b) Authorization: <token>  (raw)", path: base, headers: buildHeaders("raw") },
    {
      label: "(c) Bearer + trailing-slash path variant",
      path: `/opportunities/pipelines/?locationId=${encodeURIComponent(locationId)}`,
      headers: buildHeaders("bearer"),
    },
  ];

  console.log("\n🔎 401 received — running 3-way auth diagnosis (read-only):");
  line();
  let winner = null;
  for (const a of attempts) {
    const r = await getJson(a.path, { headers: a.headers });
    console.log(`   auth=${a.label}`);
    console.log(`   status=${r.status} ${r.statusText}`);
    console.log(`   body=${r.body.slice(0, 300)}`);
    line();
    if (r.ok && !winner) winner = r;
  }
  return winner;
}

async function main() {
  line("═");
  console.log("GHL READ-ONLY SMOKE TEST  (no writes are performed)");
  line("═");
  console.log(`Base:       ${API_BASE}`);
  console.log(`Version:    ${API_VERSION}`);
  console.log(`Location:   ${LOCATION_ID}`);
  console.log(`Token:      ${TOKEN.slice(0, 8)}…${TOKEN.slice(-4)} (${TOKEN.length} chars)`);
  line();

  // ── 1. AUTH + PIPELINES ─────────────────────────────────────────────────────
  // TODO: confirm-against-docs — GET /opportunities/pipelines?locationId=...
  console.log("\n[1] Fetching pipelines (also confirms auth)…");
  console.log("   auth style: Bearer <token>");
  let pipes = await getJson(
    `/opportunities/pipelines?locationId=${encodeURIComponent(LOCATION_ID)}`,
  );

  if (pipes.status === 401 || pipes.status === 403) {
    // Auto-diagnose: try Bearer, raw, and a trailing-slash variant in one run.
    const winner = await diagnose401(LOCATION_ID);
    if (winner) {
      console.log("✅ One auth style succeeded — continuing with it.\n");
      pipes = winner;
    } else {
      console.log(`\n❌ AUTH FAILED — all three attempts returned 401/error.`);
      console.log("   This is almost certainly NOT a code issue. Check in the GHL UI:");
      line();
      for (const item of AUTH_CHECKLIST) console.log(`   • ${item}`);
      line();
      process.exit(1);
    }
  }
  if (!pipes.ok) {
    console.log(`\n⚠️  Pipelines call failed — ${pipes.status} ${pipes.statusText}`);
    console.log("   The URL above is what was tried — confirm the path/param vs docs.");
    console.log("   Raw:", pipes.body.slice(0, 500));
    process.exit(1);
  }

  console.log("\n✅ AUTH OK — token accepted.\n");

  const pipelines = pipes.json?.pipelines ?? [];
  console.log(`PIPELINES (${pipelines.length}) and their STAGE NAMES:`);
  line();
  for (const p of pipelines) {
    console.log(`• ${p.name}  (id: ${p.id})`);
    const stages = (p.stages ?? [])
      .slice()
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
    for (const s of stages) {
      console.log(`     - ${s.name}   (stageId: ${s.id})`);
    }
  }
  console.log(
    "\n👉 These stage names are CANONICAL. Update lib/jobs/stale.ts STAGE_RULES\n" +
      "   (and any docs) to match — do NOT rely on the mock's guessed names.",
  );

  // Build a stageId → name map for the opportunities sample.
  const stageName = new Map();
  for (const p of pipelines) for (const s of p.stages ?? []) stageName.set(s.id, s.name);

  // ── 2. OPPORTUNITIES SAMPLE ─────────────────────────────────────────────────
  // TODO: confirm-against-docs — GET /opportunities/search?location_id=...
  console.log("\n[2] Fetching a sample of opportunities…");
  const opps = await getJson(
    `/opportunities/search?location_id=${encodeURIComponent(LOCATION_ID)}&limit=10`,
  );

  if (!opps.ok) {
    console.log(`\n⚠️  Opportunities search failed — ${opps.status} ${opps.statusText}`);
    console.log("   The URL above is what was tried. GHL is inconsistent about the");
    console.log("   location param — if this 4xx's, try `locationId` instead of");
    console.log("   `location_id` (and update lib/ghl/endpoints.ts accordingly).");
    console.log("   Raw:", opps.body.slice(0, 500));
    process.exit(1);
  }

  const list = opps.json?.opportunities ?? [];
  console.log(`\nOPPORTUNITIES sample (${list.length} shown):`);
  line();
  for (const o of list.slice(0, 10)) {
    console.log(
      JSON.stringify(
        {
          id: o.id,
          name: o.name,
          monetaryValue: o.monetaryValue,
          stage: o.pipelineStageId
            ? stageName.get(o.pipelineStageId) ?? o.pipelineStageId
            : null,
          pipelineStageId: o.pipelineStageId,
          assignedTo: o.assignedTo ?? null,
          status: o.status,
          updatedAt: o.updatedAt,
        },
        null,
        0,
      ),
    );
  }

  line("═");
  console.log("✅ SMOKE TEST COMPLETE — read-only, nothing was modified.");
  line("═");
}

main().catch((err) => {
  console.error("\n❌ Unexpected error:", err);
  process.exit(1);
});

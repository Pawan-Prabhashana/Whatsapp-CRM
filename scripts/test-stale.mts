// scripts/test-stale.mts
//
// Tiny unit-style test for the pure classify() stale logic.
// Run with:  npm run test:stale   (node --experimental-strip-types)
//
// classify() is pure — it reads only job.ageDays / job.stage / job.status — so
// these asserts fully pin the thresholds with no clock or network involved.

import assert from "node:assert/strict";
import { classify } from "../lib/jobs/stale.ts";
import type { Job, JobStatus } from "../lib/ghl/types.ts";

/** Build a minimal Job with a given stage + age. */
function job(stage: string, ageDays: number, status: JobStatus = "open"): Job {
  return {
    id: "t",
    title: "test job",
    contactName: "Test",
    value: 100,
    currency: "MYR",
    stage,
    assignee: null,
    ageDays,
    updatedAt: new Date(Date.now() - ageDays * 86_400_000).toISOString(),
    status,
  };
}

const cases: Array<[string, Job, string]> = [
  // Required proofs from the spec:
  ["New Enquiry @ 5d → escalated", job("New Enquiry", 5), "escalated"],
  ["Waiting on Client @ 6d → needs_chasing", job("Waiting on Client", 6), "needs_chasing"],
  ["Delivered @ 30d → ok", job("Delivered", 30), "ok"],

  // Boundary / coverage:
  ["New Enquiry @ 2d → ok (not > 2)", job("New Enquiry", 2), "ok"],
  ["New Enquiry @ 3d → needs_chasing", job("New Enquiry", 3), "needs_chasing"],
  ["New Enquiry @ 4d → needs_chasing (not > 4)", job("New Enquiry", 4), "needs_chasing"],
  ["Quoting @ 7d → escalated", job("Quoting", 7), "escalated"],
  ["In Production @ 10d → needs_chasing", job("In Production", 10), "needs_chasing"],
  ["In Production @ 15d → escalated", job("In Production", 15), "escalated"],
  ["Waiting on Client @ 11d → escalated", job("Waiting on Client", 11), "escalated"],
  // Case-insensitive (mock uses "Waiting on client"):
  ["case-insensitive stage name", job("waiting on client", 6), "needs_chasing"],
  // Unknown stage (leftover Cold Outreach / Sales Pipeline) → safe fallback:
  ["Unknown stage 'Contacted' @ 99d → ok", job("Contacted", 99), "ok"],
  ["Unknown stage 'CONVERTED' @ 99d → ok", job("CONVERTED", 99), "ok"],
  // Terminal status overrides stage:
  ["won status @ 99d → ok", job("New Enquiry", 99, "won"), "ok"],
];

let passed = 0;
for (const [label, j, expected] of cases) {
  const got = classify(j);
  assert.equal(got, expected, `${label}: expected ${expected}, got ${got}`);
  console.log(`✓ ${label}`);
  passed++;
}
console.log(`\n${passed}/${cases.length} passed — classify() thresholds verified.`);

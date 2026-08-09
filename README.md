# Print Shop Job Board (WhatsApp-driven, GHL-backed)

A job board for a print & signage shop, organised into a pipeline. Each job is a
GoHighLevel (GHL) *opportunity*. Sachin (eventually) drives assignments over
WhatsApp; an AI parser turns those messages into structured actions.

Built with Next.js (App Router), TypeScript, and Tailwind CSS.

## Safety model — read this first

- **`GHL_MODE` defaults to `mock`.** All UI/parser dev runs against in-memory
  fixtures. Nothing touches the real CRM.
- **`GHL_ALLOW_WRITES` defaults to `false`.** This is a HARD gate. Even in
  `live` mode, no create/update fires unless this is exactly `"true"`.
- The **only** thing that hits real GHL today is the **read-only smoke test**
  (`npm run smoke`). It makes GET calls only — it never writes.
- WhatsApp is **not connected**. The dev simulator (`/dev/assign`) stands in for
  it. Nothing depends on WhatsApp.

## Getting started

```bash
npm install
npm run dev
```

Open http://localhost:3000 for the board and http://localhost:3000/dev/assign
for the WhatsApp simulator.

## Environment (`.env.local`, gitignored)

| Var                  | Default                                | Meaning                                |
| -------------------- | -------------------------------------- | -------------------------------------- |
| `GHL_API_TOKEN`      | —                                      | Private Integration Token (sent as-is) |
| `GHL_LOCATION_ID`    | —                                      | Sub-account Location ID (**set this**) |
| `GHL_MODE`           | `mock`                                 | `mock` \| `live` — READ source         |
| `GHL_ALLOW_WRITES`   | `false`                                | HARD gate on live writes               |
| `GHL_API_BASE`       | `https://services.leadconnectorhq.com` | GHL base URL                           |
| `GHL_API_VERSION`    | `2021-07-28`                           | required `Version` header              |
| `ANTHROPIC_API_KEY`  | —                                      | for the parser; optional in mock       |
| `PARSE_MODEL`        | `claude-haiku-4-5-20251001`            | cheapest suitable model (Haiku)        |

## The data-access boundary

Everything goes through **`getGHLClient()`** (`lib/ghl/index.ts`) — never import
a client directly. It returns a mock or live client based on `GHL_MODE`; both
implement the same `GHLClient` interface, so mock↔live is a single env flip.

### File map

| File                        | Responsibility                                             |
| --------------------------- | --------------------------------------------------------- |
| `lib/ghl/endpoints.ts`      | Every GHL URL, one place, with confirm-against-docs TODOs. |
| `lib/ghl/types.ts`          | `Job` (our normalized shape) + raw GHL payload types.      |
| `lib/ghl/client.ts`         | The `GHLClient` interface.                                 |
| `lib/ghl/env.ts`            | Mode / write-gate / headers read from env (one place).     |
| `lib/ghl/mockClient.ts`     | In-memory fixtures; writes mutate the array.               |
| `lib/ghl/liveClient.ts`     | Real GHL; writes hard-gated by `GHL_ALLOW_WRITES`.         |
| `lib/ghl/index.ts`          | `getGHLClient()` — the sole boundary.                      |
| `lib/parse/assignment.ts`   | `parseAssignment()` — one Haiku call → structured intent.  |
| `lib/ai/anthropic.ts`       | Minimal native Anthropic client (Haiku; logs token usage). |
| `lib/jobs/stale.ts`         | `classify(job)` — pure stale detection (unit-testable).    |
| `lib/ghl/users.ts`          | Staff resolution: id→name (board) and name→id (assign).    |
| `app/api/assign/route.ts`   | POST — parse → match → resolve staff → (gated) apply.      |
| `app/dev/assign/page.js`    | Dev WhatsApp simulator.                                    |
| `scripts/ghl-smoke.mjs`     | READ-ONLY live smoke test (`npm run smoke`).               |

## Going live safely

1. Put `GHL_LOCATION_ID` in `.env.local`, then `npm run smoke` (read-only).
2. Note the **real pipeline stage names** it prints — those are canonical.
   Update `STAGE_RULES` in `lib/jobs/stale.ts` to match.
3. Set `GHL_MODE=live` (and `GHL_PIPELINE_ID` for the Print Jobs pipeline);
   verify the board reads correctly (writes still off).
4. Only then, if you want live writes: `GHL_ALLOW_WRITES=true`.

### Verifying the name→id assign flow live (before enabling writes)

Staff name→id resolution is READ-ONLY and runs even with writes off. With
`GHL_MODE=live` + `GHL_ALLOW_WRITES=false`, POST a message to `/api/assign`
naming a real staff member:

```bash
curl -s -X POST http://localhost:3000/api/assign \
  -H "Content-Type: application/json" \
  -d '{"message":"assign the A5 flyers job to Pawan"}'
```

The response's `assigneeResolution` shows `{ query, id, name }` (proving name→id
worked) while `applied` stays `null` and `writeSkippedReason` explains writes are
disabled. An unknown name returns `staffCandidates` and refuses to assign. Once
you set `GHL_ALLOW_WRITES=true`, the same call will actually set `assignedTo` to
the resolved id.

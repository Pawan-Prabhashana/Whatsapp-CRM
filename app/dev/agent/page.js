"use client";

import { useState } from "react";

/**
 * Dev-only "conversational agent simulator".
 *
 * WhatsApp isn't wired up yet — this single message box stands in for an
 * inbound message from Sachin. It POSTs { message } to /api/agent, which
 * classifies it into one of three intents (LIST_UNASSIGNED / ASSIGN /
 * MOVE_STAGE) and acts, then shows the detected intent, the WhatsApp-style
 * "reply", and the machine-readable data. Same styling as /dev/assign.
 */

const SAMPLES = [
  "show me unassigned leads",
  "assign the Frosted glass vinyl job to Mei",
  "move Frosted glass vinyl to In Production",
];

export default function AgentSimulator() {
  const [message, setMessage] = useState(SAMPLES[0]);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  async function send() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setResult(data);
    } catch (e) {
      setError(String(e.message || e));
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="mx-auto min-h-screen max-w-5xl bg-neutral-50 px-4 py-8 dark:bg-neutral-950 sm:px-6">
      <h1 className="text-2xl font-semibold text-neutral-900 dark:text-neutral-100">
        Agent simulator{" "}
        <span className="align-middle text-xs font-normal text-neutral-500">
          (dev only)
        </span>
      </h1>
      <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
        WhatsApp isn&apos;t connected — type a message as if Sachin sent one. The
        agent detects the intent (list unassigned, assign, or move stage), acts,
        and replies. Writes stay gated by GHL_ALLOW_WRITES.
      </p>

      <div className="mt-6">
        <textarea
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          rows={2}
          className="w-full rounded-lg border border-neutral-300 bg-white p-3 text-sm text-neutral-900 shadow-sm outline-none focus:border-neutral-400 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
          placeholder="e.g. assign the Frosted glass vinyl job to Mei"
        />
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={send}
            disabled={loading}
            className="rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white shadow-sm transition hover:bg-neutral-800 disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-200"
          >
            {loading ? "Sending…" : "Send message"}
          </button>
          {SAMPLES.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setMessage(s)}
              className="rounded-md border border-neutral-300 bg-white px-2.5 py-1 text-xs text-neutral-600 hover:bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300"
            >
              {s.length > 34 ? s.slice(0, 34) + "…" : s}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <p className="mt-4 rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-400">
          {error}
        </p>
      )}

      {result && <Results result={result} />}
    </main>
  );
}

function Field({ label, value }) {
  return (
    <div className="flex justify-between gap-4 border-b border-neutral-100 py-1 last:border-0 dark:border-neutral-800">
      <span className="text-neutral-500 dark:text-neutral-400">{label}</span>
      <span className="font-medium text-neutral-900 dark:text-neutral-100">
        {value === null || value === undefined || value === "" ? (
          <span className="text-neutral-400">null</span>
        ) : (
          String(value)
        )}
      </span>
    </div>
  );
}

function Results({ result }) {
  const { intent, reply, data, mode, allowWrites, writeSkippedReason } = result;

  return (
    <div className="mt-6 grid gap-6 lg:grid-cols-2">
      {/* Reply — the WhatsApp-style message sent back to Sachin */}
      <section className="rounded-lg border border-neutral-200 bg-white p-4 text-sm shadow-sm dark:border-neutral-700 dark:bg-neutral-800">
        <h2 className="mb-2 font-semibold text-neutral-900 dark:text-neutral-100">
          Reply to Sachin
        </h2>
        <div className="rounded-lg bg-emerald-50 p-3 text-sm text-neutral-800 dark:bg-emerald-950/30 dark:text-neutral-100">
          <p className="whitespace-pre-wrap">{reply}</p>
        </div>
        <div className="mt-3">
          <Field label="intent" value={intent} />
          <Field label="mode" value={`${mode} · writes ${allowWrites ? "on" : "off"}`} />
          {writeSkippedReason && <Field label="writeSkipped" value={writeSkippedReason} />}
        </div>
      </section>

      {/* Data — the machine-readable result */}
      <section className="rounded-lg border border-neutral-200 bg-white p-4 text-sm shadow-sm dark:border-neutral-700 dark:bg-neutral-800">
        <h2 className="mb-2 font-semibold text-neutral-900 dark:text-neutral-100">
          Data
        </h2>
        {data === null || data === undefined ? (
          <p className="text-xs text-neutral-400">null</p>
        ) : (
          <pre className="overflow-x-auto whitespace-pre-wrap text-xs text-neutral-700 dark:text-neutral-300">
            {JSON.stringify(data, null, 2)}
          </pre>
        )}
      </section>
    </div>
  );
}

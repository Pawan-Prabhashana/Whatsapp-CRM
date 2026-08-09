"use client";

import { useState } from "react";

/**
 * Dev-only "WhatsApp simulator".
 *
 * WhatsApp is NOT connected yet — this textarea stands in for an inbound
 * message. It POSTs to /api/assign, then shows the parsed fields, the matched
 * job (and candidates), whether an assignment was applied, and the resulting
 * board. In mock mode an applied assignment mutates the fixtures, so the board
 * below (and the main "/" board) reflect the change.
 */

const SAMPLES = [
  "Give the Farah business cards job to Mei", // clean assign
  "someone should probably follow up on that banner thing", // vague
  "morning! is the shop open today?", // non-assignment
];

export default function AssignSimulator() {
  const [message, setMessage] = useState(SAMPLES[0]);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  async function simulate() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/assign", {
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
        WhatsApp simulator{" "}
        <span className="align-middle text-xs font-normal text-neutral-500">
          (dev only)
        </span>
      </h1>
      <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
        WhatsApp isn&apos;t connected — type a message as if Sachin sent one.
        Parses it, matches a job, and (in mock) applies the assignment.
      </p>

      <div className="mt-6">
        <textarea
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          rows={3}
          className="w-full rounded-lg border border-neutral-300 bg-white p-3 text-sm text-neutral-900 shadow-sm outline-none focus:border-neutral-400 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
          placeholder="e.g. Give the Farah business cards job to Mei"
        />
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={simulate}
            disabled={loading}
            className="rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white shadow-sm transition hover:bg-neutral-800 disabled:opacity-50 dark:bg-neutral-100 dark:text-neutral-900 dark:hover:bg-neutral-200"
          >
            {loading ? "Simulating…" : "Simulate message"}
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
  const {
    parsed,
    matchedJobId,
    candidates,
    applied,
    assigneeResolution,
    staffCandidates,
    writeSkippedReason,
    mode,
    allowWrites,
    board,
  } = result;

  return (
    <div className="mt-6 grid gap-6 lg:grid-cols-2">
      {/* Parsed */}
      <section className="rounded-lg border border-neutral-200 bg-white p-4 text-sm shadow-sm dark:border-neutral-700 dark:bg-neutral-800">
        <h2 className="mb-2 font-semibold text-neutral-900 dark:text-neutral-100">
          Parsed
        </h2>
        <Field label="intent" value={parsed.intent} />
        <Field label="jobHint" value={parsed.jobHint} />
        <Field label="assignee" value={parsed.assignee} />
        <Field label="value" value={parsed.value} />
        <Field label="currency" value={parsed.currency} />
        <Field label="deadline" value={parsed.deadline} />
      </section>

      {/* Outcome */}
      <section className="rounded-lg border border-neutral-200 bg-white p-4 text-sm shadow-sm dark:border-neutral-700 dark:bg-neutral-800">
        <h2 className="mb-2 font-semibold text-neutral-900 dark:text-neutral-100">
          Match &amp; outcome
        </h2>
        <Field label="mode" value={`${mode} · writes ${allowWrites ? "on" : "off"}`} />
        <Field label="matchedJobId" value={matchedJobId} />
        <Field
          label="applied"
          value={applied ? `${applied.field} → ${applied.value}` : null}
        />
        {assigneeResolution && (
          <Field
            label="staff resolved"
            value={`${assigneeResolution.query} → ${assigneeResolution.name} (${assigneeResolution.id})`}
          />
        )}
        {staffCandidates?.length > 0 && (
          <div className="mt-2">
            <p className="text-xs uppercase tracking-wide text-neutral-400">
              Staff candidates (disambiguate)
            </p>
            <ul className="mt-1 space-y-1">
              {staffCandidates.map((u) => (
                <li key={u.id} className="text-xs text-neutral-600 dark:text-neutral-400">
                  {u.name} ({u.id})
                </li>
              ))}
            </ul>
          </div>
        )}
        {writeSkippedReason && (
          <p className="mt-2 rounded bg-amber-50 p-2 text-xs text-amber-700 dark:bg-amber-950/40 dark:text-amber-400">
            {writeSkippedReason}
          </p>
        )}
        {candidates?.length > 0 && (
          <div className="mt-3">
            <p className="text-xs uppercase tracking-wide text-neutral-400">
              Candidates
            </p>
            <ul className="mt-1 space-y-1">
              {candidates.map((c) => (
                <li
                  key={c.id}
                  className={`text-xs ${
                    c.id === matchedJobId
                      ? "font-semibold text-neutral-900 dark:text-neutral-100"
                      : "text-neutral-600 dark:text-neutral-400"
                  }`}
                >
                  {c.title} — {c.contactName}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Board snapshot */}
      <section className="rounded-lg border border-neutral-200 bg-white p-4 shadow-sm dark:border-neutral-700 dark:bg-neutral-800 lg:col-span-2">
        <h2 className="mb-3 text-sm font-semibold text-neutral-900 dark:text-neutral-100">
          Board ({board.length} jobs)
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-neutral-400">
              <tr>
                <th className="py-1 pr-4">Job</th>
                <th className="py-1 pr-4">Contact</th>
                <th className="py-1 pr-4">Stage</th>
                <th className="py-1 pr-4">Assignee</th>
                <th className="py-1 pr-4">Value</th>
                <th className="py-1">Age</th>
              </tr>
            </thead>
            <tbody className="text-neutral-700 dark:text-neutral-300">
              {board.map((j) => (
                <tr
                  key={j.id}
                  className={`border-t border-neutral-100 dark:border-neutral-800 ${
                    j.id === matchedJobId ? "bg-neutral-50 dark:bg-neutral-700/40" : ""
                  }`}
                >
                  <td className="py-1 pr-4">{j.title}</td>
                  <td className="py-1 pr-4">{j.contactName}</td>
                  <td className="py-1 pr-4">{j.stage}</td>
                  <td className="py-1 pr-4">{j.assignee ?? "—"}</td>
                  <td className="py-1 pr-4">
                    {j.value} {j.currency}
                  </td>
                  <td className="py-1">{j.ageDays}d</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

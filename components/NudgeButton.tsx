"use client";

import { useState } from "react";

/**
 * "Nudge" button shown on stale jobs.
 *
 * In mock mode this just flashes a toast — "would WhatsApp Sachin re: <job>".
 * Wiring it to a real GHL workflow trigger (send the WhatsApp) is a later TODO;
 * WhatsApp is not connected yet, so nothing here depends on it.
 */
export default function NudgeButton({ jobTitle }: { jobTitle: string }) {
  const [toast, setToast] = useState(false);

  function nudge() {
    // TODO: trigger real GHL workflow / WhatsApp send when WhatsApp is connected.
    setToast(true);
    window.setTimeout(() => setToast(false), 2600);
  }

  return (
    <div className="relative mt-3">
      <button
        type="button"
        onClick={nudge}
        className="rounded-md border border-neutral-300 bg-white px-2.5 py-1 text-xs font-medium text-neutral-700 shadow-sm transition hover:bg-neutral-50 dark:border-neutral-600 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700"
      >
        Nudge
      </button>
      {toast && (
        <span
          role="status"
          className="absolute left-0 top-full z-10 mt-1 whitespace-nowrap rounded-md bg-neutral-900 px-2.5 py-1 text-xs text-white shadow-lg dark:bg-neutral-700"
        >
          would WhatsApp Sachin re: {jobTitle}
        </span>
      )}
    </div>
  );
}

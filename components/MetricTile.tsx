/**
 * A single summary tile: a big headline number and a short label. Nothing else.
 *
 * Tone controls colour and mirrors the board's discipline exactly:
 *   - "neutral" → grey/monochrome. Context metrics are ALWAYS neutral, and a
 *     problem tile is also neutral when its count is 0.
 *   - "amber" / "red" → only when a problem tile has something to shout about
 *     (count > 0). Same shades as the cards.
 */
export type TileTone = "neutral" | "amber" | "red";

const TONE_STYLES: Record<TileTone, { tile: string; value: string }> = {
  neutral: {
    tile: "border-neutral-200 bg-white dark:border-neutral-700 dark:bg-neutral-800",
    value: "text-neutral-900 dark:text-neutral-100",
  },
  amber: {
    tile: "border-amber-500 border-l-4 bg-amber-50 dark:border-amber-500 dark:bg-amber-950/40",
    value: "text-amber-700 dark:text-amber-400",
  },
  red: {
    tile: "border-red-600 border-l-4 bg-red-50 dark:border-red-500 dark:bg-red-950/40",
    value: "text-red-700 dark:text-red-400",
  },
};

export default function MetricTile({
  value,
  label,
  tone = "neutral",
}: {
  value: string | number;
  label: string;
  tone?: TileTone;
}) {
  const styles = TONE_STYLES[tone];

  return (
    <div className={`flex-1 rounded-xl border p-6 shadow-sm ${styles.tile}`}>
      <p
        className={`text-4xl font-bold tracking-tight xl:text-5xl 2xl:text-6xl ${styles.value}`}
      >
        {value}
      </p>
      <p className="mt-1 text-sm font-medium uppercase tracking-wide text-neutral-500 dark:text-neutral-400 2xl:text-base">
        {label}
      </p>
    </div>
  );
}

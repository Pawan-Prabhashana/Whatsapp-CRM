/**
 * Display formatters.
 *
 * Money is currency-aware: the code comes from `job.currency` (MYR / LKR / AED /
 * …). NEVER hardcode "RM" — different sub-accounts (Malaysia, Sri Lanka, UAE)
 * use different currencies. This is the single source of truth for money render.
 */

const cache = new Map<string, Intl.NumberFormat>();

function formatter(currency: string): Intl.NumberFormat {
  const key = currency.toUpperCase();
  let f = cache.get(key);
  if (!f) {
    try {
      f = new Intl.NumberFormat(undefined, {
        style: "currency",
        currency: key,
        currencyDisplay: "narrowSymbol",
        maximumFractionDigits: 0,
      });
    } catch {
      // Unknown/invalid ISO code → fall back to a plain number + code suffix.
      f = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });
    }
    cache.set(key, f);
  }
  return f;
}

/**
 * Formats an amount in its currency, e.g. "RM 12,400", "Rs 8,000", "AED 3,200".
 * No decimals, thousands separated.
 */
export function formatMoney(value: number, currency: string): string {
  const code = (currency || "").toUpperCase();
  const f = formatter(code);
  // If Intl couldn't do currency style, it returns just the number — append code.
  const out = f.format(value);
  return f.resolvedOptions().style === "currency" ? out : `${out} ${code}`.trim();
}

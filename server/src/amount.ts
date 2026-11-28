export const DECIMALS = 6;
const UNIT = 10n ** BigInt(DECIMALS);
/** Sanity ceiling only; the real limit is the on-chain daily cap. */
export const MAX_AMOUNT = 1_000_000n * UNIT;

// Plain decimal: no sign, no exponent, no thousands separator, at most 6 decimals.
const AMOUNT_RE = /^(0|[1-9]\d{0,6})(?:\.(\d{1,6}))?$/;

/** Parses a decimal string into base units. Returns null for anything not strictly valid. */
export function parseAmount(input: string): bigint | null {
  const m = AMOUNT_RE.exec(input.trim());
  if (!m) return null;
  const whole = BigInt(m[1]!);
  const frac = BigInt((m[2] ?? "").padEnd(DECIMALS, "0"));
  const base = whole * UNIT + frac;
  return base > 0n && base <= MAX_AMOUNT ? base : null;
}

/** Base units to a decimal string with trailing zeros trimmed ("5", "5.5", "0.000001"). */
export function formatAmount(base: bigint): string {
  const neg = base < 0n;
  const abs = neg ? -base : base;
  const whole = abs / UNIT;
  const frac = (abs % UNIT).toString().padStart(DECIMALS, "0").replace(/0+$/, "");
  return `${neg ? "-" : ""}${whole}${frac ? "." + frac : ""}`;
}

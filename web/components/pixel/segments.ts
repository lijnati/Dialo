/** Filled segments of an n-segment meter. Rounds down, so it never shows more spent than the chain says. */
export function filledSegments(spent: bigint, cap: bigint, n: number): number {
  if (cap <= 0n || spent <= 0n) return 0;
  return Math.min(n, Number((spent * BigInt(n)) / cap));
}

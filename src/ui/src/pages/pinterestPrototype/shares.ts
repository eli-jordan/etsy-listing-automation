// PROTOTYPE: integer shares for SplitBar.
/** Integer shares of 100 from any non-negative weights. */
export function toShares(weights: number[]): number[] {
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  const raw = weights.map((w) => Math.round((w / total) * 100));
  const drift = 100 - raw.reduce((a, b) => a + b, 0);
  raw[raw.length - 1] = (raw[raw.length - 1] ?? 0) + drift;
  return raw;
}

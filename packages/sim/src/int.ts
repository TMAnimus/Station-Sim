// Integer helpers. All simulation state is whole numbers; these keep it that way.

const MAX = Number.MAX_SAFE_INTEGER;

/**
 * (a * b) / d, truncated toward zero, exact for any safe-integer inputs.
 * Uses plain numbers while the product is exactly representable and falls
 * back to BigInt when it is not.
 */
export function mulDiv(a: number, b: number, d: number): number {
  if (d === 0) throw new Error('mulDiv: division by zero');
  const p = a * b;
  if (p <= MAX && p >= -MAX) return Math.trunc(p / d) + 0; // "+ 0" turns -0 into 0
  return Number((BigInt(a) * BigInt(b)) / BigInt(d));
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

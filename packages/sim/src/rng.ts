// Seeded generator (xoshiro128**). Its four words live in the sim state, so
// the random stream is part of every replay and every state hash.

export type RngState = [number, number, number, number];

function rotl(x: number, k: number): number {
  return (x << k) | (x >>> (32 - k));
}

export function seedRng(seed: number): RngState {
  // splitmix32 spreads one seed over four non-zero words
  let a = seed | 0;
  const next = (): number => {
    a = (a + 0x9e3779b9) | 0;
    let t = a ^ (a >>> 16);
    t = Math.imul(t, 0x21f0aaad);
    t ^= t >>> 15;
    t = Math.imul(t, 0x735a2d97);
    return (t ^ (t >>> 15)) >>> 0;
  };
  const s: RngState = [next(), next(), next(), next()];
  if ((s[0] | s[1] | s[2] | s[3]) === 0) s[0] = 1;
  return s;
}

/** Next value in [0, 2^32). Advances the state in place. */
export function nextU32(s: RngState): number {
  const result = Math.imul(rotl(Math.imul(s[1], 5), 7), 9) >>> 0;
  const t = s[1] << 9;
  let s0 = s[0], s1 = s[1], s2 = s[2], s3 = s[3];
  s2 ^= s0;
  s3 ^= s1;
  s1 ^= s2;
  s0 ^= s3;
  s2 ^= t;
  s3 = rotl(s3, 11);
  s[0] = s0 >>> 0;
  s[1] = s1 >>> 0;
  s[2] = s2 >>> 0;
  s[3] = s3 >>> 0;
  return result;
}

/** Unbiased integer in [0, n). */
export function nextInt(s: RngState, n: number): number {
  if (!Number.isInteger(n) || n <= 0 || n > 0x100000000) throw new Error(`nextInt: bad range ${n}`);
  const limit = 0x100000000 - (0x100000000 % n);
  let r = nextU32(s);
  while (r >= limit) r = nextU32(s);
  return r % n;
}

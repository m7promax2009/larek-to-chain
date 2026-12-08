/** mulberry32: deterministic, so the same seed reproduces the same 30 simulated days. */
export const rngAt = (seed: number, call: number): number => {
  let t = (seed + call * 0x6d2b79f5) >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

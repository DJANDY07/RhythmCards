import type { RngState } from "../types";

/**
 * Deterministic sfc32 PRNG with serializable 4x32-bit state.
 * Enables exact seed replay and refresh-proof save state continuity.
 */
export function createRngState(seed: number): RngState {
  let s = seed >>> 0;
  const splitmix = (): number => {
    s = (s + 0x9e3779b9) >>> 0;
    let z = s;
    z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
    return (z ^ (z >>> 16)) >>> 0;
  };
  const state: RngState = {
    a: splitmix(),
    b: splitmix(),
    c: splitmix(),
    d: splitmix() || 1,
  };
  // Warm up 12 rounds
  for (let i = 0; i < 12; i++) {
    nextUint32(state);
  }
  return state;
}

export function cloneRngState(state: RngState): RngState {
  return { a: state.a >>> 0, b: state.b >>> 0, c: state.c >>> 0, d: state.d >>> 0 };
}

export function nextUint32(state: RngState): number {
  const a = state.a >>> 0;
  const b = state.b >>> 0;
  const c = state.c >>> 0;
  const d = state.d >>> 0;
  const t = (a + b + d) >>> 0;
  state.d = (d + 1) >>> 0;
  state.a = (b ^ (b >>> 9)) >>> 0;
  state.b = (c + (c << 3)) >>> 0;
  state.c = (((c << 21) | (c >>> 11)) + t) >>> 0;
  return t;
}

export function nextFloat(state: RngState): number {
  return nextUint32(state) / 4294967296;
}

export function weightedPickIndex(state: RngState, weights: readonly number[]): number {
  let total = 0;
  for (let i = 0; i < weights.length; i++) {
    if (weights[i] > 0) total += weights[i];
  }
  if (total <= 0) {
    throw new Error("Total weight must be positive");
  }
  let target = nextFloat(state) * total;
  for (let i = 0; i < weights.length; i++) {
    const w = weights[i];
    if (w <= 0) continue;
    if (target < w) return i;
    target -= w;
  }
  for (let i = weights.length - 1; i >= 0; i--) {
    if (weights[i] > 0) return i;
  }
  return 0;
}

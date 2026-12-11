// Small seeded random generator (mulberry32), so a match replays the same way in tests.

export interface Rng {
  /** A number in [0, 1). */
  next(): number
  /** A number in [min, max). */
  range(min: number, max: number): number
  /** An integer in [min, max] (both ends included). */
  int(min: number, max: number): number
  /** `true` with probability `p` (0 never, 1 always). */
  chance(p: number): boolean
  /** A random entry of a non-empty list. */
  pick<T>(list: readonly T[]): T
}

/** A generator whose sequence depends only on `seed` (any number; it is truncated to 32 bits). */
export function createRng(seed: number): Rng {
  let state = seed >>> 0

  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }

  return {
    next,
    range: (min, max) => min + next() * (max - min),
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    chance: (p) => next() < p,
    pick: (list) => {
      if (list.length === 0) throw new Error('pick: empty list')
      return list[Math.floor(next() * list.length)]
    },
  }
}

/** A fresh seed for real play (tests pass their own). */
export function randomSeed(): number {
  return Math.floor(Math.random() * 4294967296)
}

import { describe, expect, it } from 'vitest'
import { createRng, randomSeed } from '../src/game/rng.ts'

const take = (seed: number, n: number) => {
  const rng = createRng(seed)
  return Array.from({ length: n }, () => rng.next())
}

describe('createRng', () => {
  it('repeats the same sequence for the same seed', () => {
    expect(take(42, 20)).toEqual(take(42, 20))
  })

  it('gives different sequences for different seeds', () => {
    expect(take(1, 5)).not.toEqual(take(2, 5))
  })

  it('works with seed 0, negative and fractional seeds', () => {
    for (const seed of [0, -7, 3.9]) {
      const values = take(seed, 10)
      expect(new Set(values).size).toBe(10)
      expect(values).toEqual(take(seed, 10))
    }
  })

  it('next() stays in [0, 1) and spreads evenly', () => {
    const rng = createRng(123)
    const buckets = new Array(10).fill(0)
    for (let i = 0; i < 10_000; i++) {
      const x = rng.next()
      expect(x).toBeGreaterThanOrEqual(0)
      expect(x).toBeLessThan(1)
      buckets[Math.floor(x * 10)]++
    }
    for (const count of buckets) {
      expect(count).toBeGreaterThan(850)
      expect(count).toBeLessThan(1150)
    }
  })

  it('range() stays in [min, max)', () => {
    const rng = createRng(7)
    for (let i = 0; i < 1000; i++) {
      const x = rng.range(1500, 2500)
      expect(x).toBeGreaterThanOrEqual(1500)
      expect(x).toBeLessThan(2500)
    }
  })

  it('int() covers both ends and nothing outside', () => {
    const rng = createRng(9)
    const seen = new Set<number>()
    for (let i = 0; i < 1000; i++) {
      const n = rng.int(1, 3)
      expect(Number.isInteger(n)).toBe(true)
      seen.add(n)
    }
    expect([...seen].sort()).toEqual([1, 2, 3])
  })

  it('chance() is never for 0, always for 1, about half for 0.5', () => {
    const rng = createRng(11)
    let hits = 0
    for (let i = 0; i < 1000; i++) {
      expect(rng.chance(0)).toBe(false)
      expect(rng.chance(1)).toBe(true)
      if (rng.chance(0.5)) hits++
    }
    expect(hits).toBeGreaterThan(400)
    expect(hits).toBeLessThan(600)
  })

  it('pick() returns every entry and throws on an empty list', () => {
    const rng = createRng(5)
    const seen = new Set<string>()
    for (let i = 0; i < 200; i++) seen.add(rng.pick(['a', 'b', 'c']))
    expect([...seen].sort()).toEqual(['a', 'b', 'c'])
    expect(() => rng.pick([])).toThrow()
  })
})

describe('randomSeed', () => {
  it('returns a 32-bit unsigned integer', () => {
    const seed = randomSeed()
    expect(Number.isInteger(seed)).toBe(true)
    expect(seed).toBeGreaterThanOrEqual(0)
    expect(seed).toBeLessThan(2 ** 32)
  })
})

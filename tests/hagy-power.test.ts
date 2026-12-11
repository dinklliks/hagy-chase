import { describe, expect, it } from 'vitest'
import { createHagy, freezeHagy } from '../src/game/hagy.ts'
import {
  NO_POWER,
  POWER_TUNING,
  canUse,
  dribbleFill,
  fillPower,
  isFull,
  powerBoost,
  usePower,
  watchNearMiss,
  type Power,
  type PowerTuning,
} from '../src/game/hagy-power.ts'
import {
  POWER_BOOST,
  POWER_BOOST_MAX,
  POWER_DRIBBLE,
  POWER_FREEZE,
  POWER_GOAL,
  POWER_NEAR_MISS,
  POWER_NEAR_MISS_RANGE,
  SUBSTEP,
} from '../src/game/tuning.ts'
import { vec } from '../src/game/vec.ts'
import { powerButton } from '../src/ui/controls.ts'

const T: PowerTuning = { dribble: 0.1, nearMiss: 0.2, nearMissRange: 1, goal: 0.3, freeze: 3000, boost: 0.1, boostMax: 0.3 }
const FULL: Power = { ...NO_POWER, meter: 1 }

describe('POWER_TUNING', () => {
  it('comes from tuning.ts', () => {
    expect(POWER_TUNING).toEqual({
      dribble: POWER_DRIBBLE,
      nearMiss: POWER_NEAR_MISS,
      nearMissRange: POWER_NEAR_MISS_RANGE,
      goal: POWER_GOAL,
      freeze: POWER_FREEZE,
      boost: POWER_BOOST,
      boostMax: POWER_BOOST_MAX,
    })
  })

  it('freezes Hagy 3 s, near-misses count within 1 m, and the boost is capped', () => {
    expect(POWER_FREEZE).toBe(3000)
    expect(POWER_NEAR_MISS_RANGE).toBe(1)
    expect(POWER_BOOST_MAX).toBeGreaterThanOrEqual(POWER_BOOST)
  })
})

describe('the meter', () => {
  it('starts empty, unused, with no near-miss in the making', () => {
    expect(NO_POWER).toEqual({ meter: 0, uses: 0, close: false })
    expect(isFull(NO_POWER)).toBe(false)
  })

  it('fills by shares and stops at full', () => {
    const half = fillPower(NO_POWER, 0.5)
    expect(half.meter).toBeCloseTo(0.5, 9)
    expect(fillPower(half, 0.8).meter).toBe(1)
    expect(fillPower(half, -0.3).meter).toBeCloseTo(0.5, 9)
  })

  it('shares that add up to 1 are full, rounding and all', () => {
    let p = NO_POWER
    for (let i = 0; i < 10; i++) p = fillPower(p, 0.1)
    expect(isFull(p)).toBe(true)
    expect(p.meter).toBe(1)
  })

  it('dribbling fills it by the second, whatever the sub-step', () => {
    expect(dribbleFill(NO_POWER, 2000, T).meter).toBeCloseTo(0.2, 9)
    let p = NO_POWER
    for (let t = 0; t < 2000 - 1e-9; t += SUBSTEP) p = dribbleFill(p, SUBSTEP, T)
    expect(p.meter).toBeCloseTo(0.2, 9)
    expect(dribbleFill(NO_POWER, -100, T).meter).toBe(0)
  })

  it('with the game numbers, 40 s of dribbling alone fills it', () => {
    expect(dribbleFill(NO_POWER, 39_000).meter).toBeLessThan(1)
    expect(isFull(dribbleFill(NO_POWER, 40_000))).toBe(true)
  })
})

describe('using it', () => {
  it('can be used only when full and while Hagy is not frozen already', () => {
    const hagy = createHagy(vec(0, 0))
    expect(canUse(FULL, hagy)).toBe(true)
    expect(canUse(fillPower(NO_POWER, 0.99), hagy)).toBe(false)
    expect(canUse(FULL, freezeHagy(hagy, 1000))).toBe(false)
    expect(canUse(FULL, { ...hagy, mode: 'carding', wait: 500 })).toBe(true)
  })

  it('empties the meter and counts a use', () => {
    const used = usePower({ meter: 1, uses: 1, close: true })
    expect(used).toEqual({ meter: 0, uses: 2, close: false })
  })

  it('each use stacks a boost, up to the cap', () => {
    expect(powerBoost(NO_POWER, T)).toBe(0)
    expect(powerBoost({ ...NO_POWER, uses: 1 }, T)).toBeCloseTo(0.1, 9)
    expect(powerBoost({ ...NO_POWER, uses: 2 }, T)).toBeCloseTo(0.2, 9)
    expect(powerBoost({ ...NO_POWER, uses: 3 }, T)).toBeCloseTo(0.3, 9)
    expect(powerBoost({ ...NO_POWER, uses: 7 }, T)).toBeCloseTo(0.3, 9)
    expect(powerBoost({ ...NO_POWER, uses: 2 }, { ...T, boost: -1 })).toBe(0)
  })
})

describe('watchNearMiss', () => {
  /** Runs a series of (gap, watching) sub-steps; returns the power and how many near-misses. */
  const watch = (steps: [number, boolean][], power: Power = NO_POWER) => {
    let count = 0
    for (const [gap, watching] of steps) {
      const r = watchNearMiss(power, gap, watching, T)
      power = r.power
      if (r.nearMiss) count += 1
    }
    return { power, count }
  }

  it('Hagy coming within range and the player getting away is a near-miss: the meter fills', () => {
    const { power, count } = watch([
      [3, true],
      [0.8, true],
      [0.4, true],
      [0.9, true],
      [1.5, true],
    ])
    expect(count).toBe(1)
    expect(power.meter).toBeCloseTo(T.nearMiss, 9)
    expect(power.close).toBe(false)
  })

  it('it counts once per approach, however long he stays close', () => {
    const steps: [number, boolean][] = [[0.5, true]]
    for (let i = 0; i < 50; i++) steps.push([0.5 + (i % 3) * 0.2, true])
    steps.push([2, true], [0.7, true], [2, true])
    expect(watch(steps).count).toBe(2)
  })

  it('staying out of range is nothing', () => {
    expect(watch([[1.01, true], [5, true], [1.2, true]])).toEqual({ power: NO_POWER, count: 0 })
  })

  it('a catch (or anything that stops the watching) while close drops it: no near-miss', () => {
    const { power, count } = watch([
      [0.5, true],
      [0, false], // caught: carding, the player protected
      [3, false],
      [3, true],
    ])
    expect(count).toBe(0)
    expect(power).toEqual(NO_POWER)
  })

  it('nothing starts while not watching (a protected player, a frozen or returning Hagy)', () => {
    expect(watch([[0.2, false], [0.2, false], [3, true]]).count).toBe(0)
  })

  it('does not change the power it was given', () => {
    const p: Power = { meter: 0.5, uses: 1, close: true }
    watchNearMiss(p, 3, true, T)
    expect(p).toEqual({ meter: 0.5, uses: 1, close: true })
  })
})

describe('powerButton', () => {
  it('shows how full the meter is, lit only when it can be used', () => {
    const hagy = createHagy(vec(0, 0))
    expect(powerButton(fillPower(NO_POWER, 0.4), hagy)).toEqual({ fill: 0.4, ready: false })
    expect(powerButton(FULL, hagy)).toEqual({ fill: 1, ready: true })
    expect(powerButton(FULL, freezeHagy(hagy, 1000))).toEqual({ fill: 1, ready: false })
  })
})

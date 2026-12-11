import { describe, expect, it } from 'vitest'
import { HAGY_TUNING } from '../src/game/hagy.ts'
import { FREE_BALL, type Possession } from '../src/game/possession.ts'
import {
  RAMP_TUNING,
  STALL_TUNING,
  lostBall,
  rampBoost,
  speedFactor,
  stallBoost,
  stallStacks,
  untilNextStack,
  withSpeedFactor,
} from '../src/game/stall.ts'
import { HAGY_SPEED, RAMP_MAX, RAMP_PER_MINUTE, STALL_BOOST, STALL_LIMIT } from '../src/game/tuning.ts'

describe('the stall clock', () => {
  it('stacks one boost per full limit without a goal', () => {
    expect(stallStacks(0)).toBe(0)
    expect(stallStacks(STALL_LIMIT - 1)).toBe(0)
    expect(stallStacks(STALL_LIMIT)).toBe(1)
    expect(stallStacks(2 * STALL_LIMIT + 5)).toBe(2)
  })

  it('adds the boost per stack: +15% at 30 s, +30% at 60 s', () => {
    expect(stallBoost(0)).toBe(0)
    expect(stallBoost(STALL_LIMIT)).toBeCloseTo(STALL_BOOST, 9)
    expect(stallBoost(30_000)).toBeCloseTo(0.15, 9)
    expect(stallBoost(60_000)).toBeCloseTo(0.3, 9)
  })

  it('counts down to the next stack', () => {
    expect(untilNextStack(0)).toBe(STALL_LIMIT)
    expect(untilNextStack(STALL_LIMIT - 1000)).toBe(1000)
    expect(untilNextStack(STALL_LIMIT)).toBe(STALL_LIMIT)
  })

  it('a negative clock or a limit of 0 adds nothing', () => {
    expect(stallStacks(-5000)).toBe(0)
    expect(stallBoost(100_000, { ...STALL_TUNING, limit: 0 })).toBe(0)
    expect(untilNextStack(100_000, { ...STALL_TUNING, limit: 0 })).toBe(Infinity)
  })
})

describe('the speed ramp', () => {
  it('grows gently with run time', () => {
    expect(rampBoost(0)).toBe(0)
    expect(rampBoost(60_000)).toBeCloseTo(RAMP_PER_MINUTE, 9)
    expect(rampBoost(150_000)).toBeCloseTo(2.5 * RAMP_PER_MINUTE, 9)
  })

  it('stops at its cap', () => {
    const capped = (RAMP_MAX / RAMP_PER_MINUTE) * 60_000
    expect(rampBoost(capped)).toBeCloseTo(RAMP_MAX, 9)
    expect(rampBoost(capped * 3)).toBeCloseTo(RAMP_MAX, 9)
  })

  it('never goes below nothing', () => {
    expect(rampBoost(-60_000)).toBe(0)
    expect(rampBoost(60_000, { perMinute: -1, max: 1 })).toBe(0)
  })
})

describe('speedFactor and withSpeedFactor', () => {
  it('adds the ramp and the stall to 1', () => {
    expect(speedFactor(0, 0)).toBe(1)
    expect(speedFactor(60_000, 30_000)).toBeCloseTo(1 + RAMP_PER_MINUTE + STALL_BOOST, 9)
    expect(speedFactor(60_000, 30_000, STALL_TUNING, { ...RAMP_TUNING, max: 0 })).toBeCloseTo(1 + STALL_BOOST, 9)
  })

  it('adds the "חאגאי" share on top, never a negative one', () => {
    expect(speedFactor(0, 0, STALL_TUNING, RAMP_TUNING, 0.2)).toBeCloseTo(1.2, 9)
    expect(speedFactor(60_000, 30_000, STALL_TUNING, RAMP_TUNING, 0.1)).toBeCloseTo(
      1 + RAMP_PER_MINUTE + STALL_BOOST + 0.1,
      9,
    )
    expect(speedFactor(0, 0, STALL_TUNING, RAMP_TUNING, -0.5)).toBe(1)
  })

  it('multiplies only his chasing speed, on a copy', () => {
    const faster = withSpeedFactor(HAGY_TUNING, 1.15)
    expect(faster.speed).toBeCloseTo(HAGY_TUNING.speed * 1.15, 9)
    expect({ ...faster, speed: HAGY_TUNING.speed }).toEqual(HAGY_TUNING)
    expect(faster).not.toBe(HAGY_TUNING)
    expect(HAGY_TUNING.speed).toBe(HAGY_SPEED)
  })

  it('a factor of 1 gives back the same tuning', () => {
    expect(withSpeedFactor(HAGY_TUNING, 1)).toBe(HAGY_TUNING)
  })
})

describe('lostBall', () => {
  const owned = (owner: Possession['owner']): Possession => ({ ...FREE_BALL, owner })
  const kickedBy = (kicker: Possession['kicker']): Possession => ({ ...FREE_BALL, kicker, claimBlock: 100 })

  it("an opponent stealing the player's ball", () => {
    expect(lostBall(owned('player'), owned('opponent-1'))).toBe(true)
  })

  it('an opponent picking up a ball the player has just kicked', () => {
    expect(lostBall(kickedBy('player'), owned('opponent-0'))).toBe(true)
  })

  it('not the keeper saving a shot, nor an opponent taking a throw-out or a loose ball', () => {
    expect(lostBall(owned('player'), owned('keeper'))).toBe(false)
    expect(lostBall(kickedBy('player'), owned('keeper'))).toBe(false)
    expect(lostBall(kickedBy('keeper'), owned('opponent-2'))).toBe(false)
    expect(lostBall(FREE_BALL, owned('opponent-2'))).toBe(false)
  })

  it('not a pass between opponents, nor the player keeping it', () => {
    expect(lostBall(owned('opponent-0'), owned('opponent-1'))).toBe(false)
    expect(lostBall(owned('player'), owned('player'))).toBe(false)
    expect(lostBall(owned('player'), FREE_BALL)).toBe(false)
  })
})

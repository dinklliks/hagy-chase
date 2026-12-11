// How fast Hagy is right now: his base speed times a factor that grows two ways. The stall clock
// counts the time since the last goal (losing the ball to an opponent adds to it); every full
// `limit` on it stacks a `boost`, and a goal resets it. The ramp adds a little with run time, up
// to a cap. Both are shares of his base speed, added up (with the "חאגאי" share, `hagy-power.ts`). Pure; the config is never changed, the
// sim passes Hagy a changed copy of his tuning (`withSpeedFactor`).

import type { HagyTuning } from './hagy.ts'
import { isOpponent, type Possession } from './possession.ts'
import {
  RAMP_MAX,
  RAMP_PER_MINUTE,
  STALL_BOOST,
  STALL_LIMIT,
  STALL_LOST_BALL,
  STALL_WARN,
} from './tuning.ts'
import type { Ms } from './types.ts'

/** The stall clock's numbers, so upgrades and characters (tasks 30–31) can pass changed copies. */
export interface StallTuning {
  /** Each full `limit` on the stall clock stacks one `boost`. */
  readonly limit: Ms
  /** Share of Hagy's base speed added per stack. */
  readonly boost: number
  /** Added to the stall clock when an opponent field player gets the player's ball. */
  readonly lostBall: Ms
  /** The HUD hint warns this long before the first stack. */
  readonly warn: Ms
}

export const STALL_TUNING: StallTuning = {
  limit: STALL_LIMIT,
  boost: STALL_BOOST,
  lostBall: STALL_LOST_BALL,
  warn: STALL_WARN,
}

/** The ramp of Hagy's base speed over run time. */
export interface RampTuning {
  /** Share of his base speed added per minute of run time. */
  readonly perMinute: number
  /** The most the ramp adds. */
  readonly max: number
}

export const RAMP_TUNING: RampTuning = {
  perMinute: RAMP_PER_MINUTE,
  max: RAMP_MAX,
}

/** How many boosts the stall clock has stacked: one per full `limit`. */
export function stallStacks(stall: Ms, tuning: StallTuning = STALL_TUNING): number {
  if (tuning.limit <= 0) return 0
  return Math.floor(Math.max(0, stall) / tuning.limit)
}

/** Time left on the stall clock before the next stack. */
export function untilNextStack(stall: Ms, tuning: StallTuning = STALL_TUNING): Ms {
  if (tuning.limit <= 0) return Infinity
  return (stallStacks(stall, tuning) + 1) * tuning.limit - Math.max(0, stall)
}

/** The share of his base speed the stall clock adds: `boost` per stack. */
export function stallBoost(stall: Ms, tuning: StallTuning = STALL_TUNING): number {
  return stallStacks(stall, tuning) * Math.max(0, tuning.boost)
}

/** The share of his base speed the ramp adds after `elapsed` ms of run time, up to `max`. */
export function rampBoost(elapsed: Ms, tuning: RampTuning = RAMP_TUNING): number {
  const minutes = Math.max(0, elapsed) / 60_000
  return Math.min(Math.max(0, tuning.max), Math.max(0, tuning.perMinute) * minutes)
}

/**
 * What his base speed is multiplied by: 1 plus the ramp's share plus the stall clock's, plus
 * `power`, the share the "חאגאי" uses add (`powerBoost` in `hagy-power.ts`).
 */
export function speedFactor(
  elapsed: Ms,
  stall: Ms,
  stallTuning: StallTuning = STALL_TUNING,
  rampTuning: RampTuning = RAMP_TUNING,
  power = 0,
): number {
  return 1 + rampBoost(elapsed, rampTuning) + stallBoost(stall, stallTuning) + Math.max(0, power)
}

/** A copy of his tuning with his chasing speed multiplied by `factor` (his walk back stays as it is). */
export function withSpeedFactor(tuning: HagyTuning, factor: number): HagyTuning {
  return factor === 1 ? tuning : { ...tuning, speed: tuning.speed * factor }
}

/**
 * Whether the player lost the ball to an opponent field player between `before` and `after`: it
 * was his (or a free ball he kicked moments ago, while `kicker` still names him) and an opponent
 * owns it now. A keeper's save doesn't count, nor a throw-out an opponent picks up.
 */
export function lostBall(before: Possession, after: Possession): boolean {
  const his = before.owner === 'player' || (before.owner === null && before.kicker === 'player')
  return his && isOpponent(after.owner)
}

// The "חאגאי" power: a meter from 0 to 1 that fills while the player dribbles, on each near-miss
// (a chasing Hagy got within `nearMissRange` and the player got away uncarded) and on each goal.
// Full, the button lights up; using it empties the meter and freezes Hagy for `freeze`, and from
// then on he is `boost` of his base speed faster for the rest of the run (stacking per use, up to
// `boostMax`). Pure; the sim keeps a `Power` and freezes Hagy (`freezeHagy` in `hagy.ts`).

import type { Hagy } from './hagy.ts'
import {
  POWER_BOOST,
  POWER_BOOST_MAX,
  POWER_DRIBBLE,
  POWER_FREEZE,
  POWER_GOAL,
  POWER_NEAR_MISS,
  POWER_NEAR_MISS_RANGE,
} from './tuning.ts'
import type { Ms } from './types.ts'

/** The power's numbers, so upgrades (its fill rate, task 30) and characters can pass changed copies. */
export interface PowerTuning {
  /** Share of the meter per second the player has the ball. */
  readonly dribble: number
  /** Share of the meter per near-miss. */
  readonly nearMiss: number
  /** A chasing Hagy this close (body edge to body edge) to an unprotected player starts a near-miss. */
  readonly nearMissRange: number
  /** Share of the meter per goal. */
  readonly goal: number
  /** How long a use freezes Hagy. */
  readonly freeze: Ms
  /** Share of Hagy's base speed added per use, after the freeze. */
  readonly boost: number
  /** The most all uses together add. */
  readonly boostMax: number
}

export const POWER_TUNING: PowerTuning = {
  dribble: POWER_DRIBBLE,
  nearMiss: POWER_NEAR_MISS,
  nearMissRange: POWER_NEAR_MISS_RANGE,
  goal: POWER_GOAL,
  freeze: POWER_FREEZE,
  boost: POWER_BOOST,
  boostMax: POWER_BOOST_MAX,
}

export interface Power {
  /** 0 (empty) to 1 (full: the button is lit). */
  readonly meter: number
  /** How many times it was used this run; each one stacks a speed boost. */
  readonly uses: number
  /** A chasing Hagy is within `nearMissRange` of the unprotected player right now. */
  readonly close: boolean
}

export const NO_POWER: Power = { meter: 0, uses: 0, close: false }

/** Rounding slack, so shares that add up to 1 (0.1 ten times) count as full. */
const FULL_SLACK = 1e-9

/** The meter plus `share`, kept between 0 and 1. */
export function fillPower(power: Power, share: number): Power {
  const meter = power.meter + Math.max(0, share)
  return { ...power, meter: meter >= 1 - FULL_SLACK ? 1 : Math.max(0, meter) }
}

/** The meter after `dt` ms of the player having the ball. */
export function dribbleFill(power: Power, dt: Ms, tuning: PowerTuning = POWER_TUNING): Power {
  return fillPower(power, (Math.max(0, tuning.dribble) * Math.max(0, dt)) / 1000)
}

/** Whether the meter is full. */
export function isFull(power: Power): boolean {
  return power.meter >= 1 - FULL_SLACK
}

/** Whether it can be used now: the meter is full and Hagy isn't frozen already. The button is lit. */
export function canUse(power: Power, hagy: Hagy): boolean {
  return isFull(power) && hagy.mode !== 'frozen'
}

/** A use: the meter empties and one more boost stacks. Check `canUse` first. */
export function usePower(power: Power): Power {
  return { meter: 0, uses: power.uses + 1, close: false }
}

/** The share of Hagy's base speed the uses so far add: `boost` per use, up to `boostMax`. */
export function powerBoost(power: Power, tuning: PowerTuning = POWER_TUNING): number {
  return Math.min(Math.max(0, tuning.boostMax), power.uses * Math.max(0, tuning.boost))
}

/**
 * Watches for a near-miss, once per sub-step. `gap` is the distance between Hagy's body and the
 * player's (edge to edge); `watching` is whether a catch could happen now (Hagy chasing, the
 * player unprotected). Coming within `nearMissRange` while watching starts one; getting back out
 * of range while still watching completes it and fills the meter by `nearMiss`. If watching stops
 * first (a catch, a goal, a freeze, protection), it's dropped: no near-miss.
 */
export function watchNearMiss(
  power: Power,
  gap: number,
  watching: boolean,
  tuning: PowerTuning = POWER_TUNING,
): { readonly power: Power; readonly nearMiss: boolean } {
  if (!watching) return { power: power.close ? { ...power, close: false } : power, nearMiss: false }
  const inRange = gap <= tuning.nearMissRange
  if (inRange) return { power: power.close ? power : { ...power, close: true }, nearMiss: false }
  if (!power.close) return { power, nearMiss: false }
  return { power: fillPower({ ...power, close: false }, tuning.nearMiss), nearMiss: true }
}

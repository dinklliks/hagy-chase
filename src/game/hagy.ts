// Hagy's body: he chases the player, aiming a little ahead of him, stands still a moment to pull
// a card after a catch, stands frozen while the "חאגאי" power holds him, and walks back to the
// centre circle after a goal. His body moves like the
// player's (`stepPlayer`) with his own numbers. Pure; run once per sub-step.

import type { Pitch } from './pitch.ts'
import { createPlayer, stepPlayer, type Player, type PlayerTuning } from './player.ts'
import {
  HAGY_ACCEL,
  HAGY_ARRIVE,
  HAGY_CARD_PAUSE,
  HAGY_DECEL,
  HAGY_LEAD_MAX,
  HAGY_RADIUS,
  HAGY_SPEED,
  HAGY_WALK_SPEED,
} from './tuning.ts'
import type { Ms, Vec } from './types.ts'
import { ZERO, add, length, normalize, scale, sub } from './vec.ts'

/**
 * What he is doing: running after the player, standing to pull a card (`wait` ms left), frozen
 * on the spot by "חאגאי" (`wait` ms left), or walking back to the centre circle after a goal.
 * Only a chasing Hagy catches.
 */
export type HagyMode = 'chasing' | 'carding' | 'frozen' | 'returning'

export interface Hagy extends Player {
  readonly mode: HagyMode
  /** Time left standing while `carding` or `frozen`; 0 otherwise. */
  readonly wait: Ms
}

/** Hagy's numbers, so the stall clock, the ramp and "חאגאי" (tasks 18–19) can pass changed copies. */
export interface HagyTuning {
  /** Chasing speed, m/s. */
  readonly speed: number
  /** Walking-back speed, m/s. */
  readonly walkSpeed: number
  readonly accel: number
  readonly decel: number
  readonly radius: number
  /** The furthest ahead of the player he aims. */
  readonly leadMax: Ms
  /** How long he stands after a catch. */
  readonly cardPause: Ms
  /** Walking back, how close to his spot on the circle counts as there. */
  readonly arrive: number
}

export const HAGY_TUNING: HagyTuning = {
  speed: HAGY_SPEED,
  walkSpeed: HAGY_WALK_SPEED,
  accel: HAGY_ACCEL,
  decel: HAGY_DECEL,
  radius: HAGY_RADIUS,
  leadMax: HAGY_LEAD_MAX,
  cardPause: HAGY_CARD_PAUSE,
  arrive: HAGY_ARRIVE,
}

/** Standing at `pos`, chasing. */
export function createHagy(pos: Vec, facing: Vec = { x: 1, y: 0 }): Hagy {
  return { ...createPlayer(pos, facing), mode: 'chasing', wait: 0 }
}

/** Where he starts a run: on the centre circle on the far touchline's side, facing the centre. */
export function hagyStart(pitch: Pitch): Hagy {
  const pos = { x: pitch.centre.x, y: pitch.centre.y - pitch.centreCircleRadius }
  return createHagy(pos, { x: 0, y: 1 })
}

/**
 * Where he runs to: the player's position plus his velocity times the time Hagy needs to cover
 * the gap at full speed, that time capped at `leadMax`. Close up, he runs straight at him.
 */
export function chaseTarget(hagy: Hagy, player: Player, tuning: HagyTuning = HAGY_TUNING): Vec {
  const gap = length(sub(player.pos, hagy.pos))
  const lead = tuning.speed > 0 ? Math.min(gap / tuning.speed, Math.max(0, tuning.leadMax) / 1000) : 0
  return add(player.pos, scale(player.vel, lead))
}

/** His spot after a goal: the point of the centre circle nearest to him (on his own side if he's on the spot). */
export function returnSpot(hagy: Hagy, pitch: Pitch): Vec {
  const away = normalize(sub(hagy.pos, pitch.centre))
  const dir = length(away) === 0 ? { x: -1, y: 0 } : away
  return add(pitch.centre, scale(dir, pitch.centreCircleRadius))
}

/**
 * Hagy after `dt` ms. Chasing, he runs at full speed toward `chaseTarget`. Carding, he slows to a
 * stop and stands until `wait` runs out, then chases again. Frozen, he doesn't move at all until
 * `wait` runs out, then chases again. Returning, he walks to `returnSpot`
 * and chases again once within `arrive` of it.
 */
export function stepHagy(
  hagy: Hagy,
  player: Player,
  dt: Ms,
  pitch: Pitch,
  tuning: HagyTuning = HAGY_TUNING,
): Hagy {
  const body: PlayerTuning = {
    maxSpeed: tuning.speed,
    accel: tuning.accel,
    decel: tuning.decel,
    radius: tuning.radius,
  }
  const step = (move: Vec) => stepPlayer(hagy, move, dt, pitch.bounds, body)

  if (hagy.mode === 'frozen') {
    const wait = Math.max(0, hagy.wait - Math.max(0, dt))
    return { ...hagy, vel: ZERO, mode: wait > 0 ? 'frozen' : 'chasing', wait }
  }

  if (hagy.mode === 'carding') {
    const wait = Math.max(0, hagy.wait - Math.max(0, dt))
    return { ...step(ZERO), mode: wait > 0 ? 'carding' : 'chasing', wait }
  }

  if (hagy.mode === 'returning') {
    const spot = returnSpot(hagy, pitch)
    if (length(sub(spot, hagy.pos)) <= tuning.arrive) return { ...hagy, mode: 'chasing' }
    const walk = tuning.speed > 0 ? Math.min(1, tuning.walkSpeed / tuning.speed) : 0
    const moved = step(scale(normalize(sub(spot, hagy.pos)), walk))
    const there = length(sub(spot, moved.pos)) <= tuning.arrive
    return { ...moved, mode: there ? 'chasing' : 'returning', wait: 0 }
  }

  const toward = normalize(sub(chaseTarget(hagy, player, tuning), hagy.pos))
  return { ...step(toward), mode: 'chasing', wait: 0 }
}

/** Whether his body touches the player's (`playerRadius` from the player's tuning). */
export function touches(hagy: Hagy, player: Player, playerRadius: number, tuning: HagyTuning = HAGY_TUNING): boolean {
  return length(sub(player.pos, hagy.pos)) <= playerRadius + tuning.radius
}

/** A catch: he stops to pull the card for `cardPause`. */
export function startCarding(hagy: Hagy, tuning: HagyTuning = HAGY_TUNING): Hagy {
  return { ...hagy, mode: 'carding', wait: Math.max(0, tuning.cardPause) }
}

/** A goal: he walks back to the centre circle from wherever he is. */
export function sendBack(hagy: Hagy): Hagy {
  return { ...hagy, mode: 'returning', wait: 0 }
}

/**
 * "חאגאי": he stops dead where he stands (keeping his facing) for `duration`, whatever he was
 * doing, then chases.
 */
export function freezeHagy(hagy: Hagy, duration: Ms): Hagy {
  return { ...hagy, vel: ZERO, mode: 'frozen', wait: Math.max(0, duration) }
}

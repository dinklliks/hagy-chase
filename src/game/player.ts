// The player's body: running toward the stick with acceleration and deceleration, a speed cap,
// a facing direction, and kept inside the lines. Pure; run once per sub-step.

import type { Rect } from './pitch.ts'
import type { Ms, Vec } from './types.ts'
import { PLAYER_ACCEL, PLAYER_DECEL, PLAYER_MAX_SPEED, PLAYER_RADIUS } from './tuning.ts'
import { add, clampLength, length, normalize, scale, sub } from './vec.ts'

export interface Player {
  /** Centre of the body on the ground, in metres. */
  readonly pos: Vec
  /** In m/s. */
  readonly vel: Vec
  /** Where the player looks (and kicks), length 1. Kept while standing. */
  readonly facing: Vec
}

/** Movement numbers, so upgrades and helpers (mom) can change them without touching `tuning.ts`. */
export interface PlayerTuning {
  /** m/s at full stick. */
  readonly maxSpeed: number
  /** m/s² while speeding up toward the stick. */
  readonly accel: number
  /** m/s² while slowing down, stopping or turning. */
  readonly decel: number
  /** Body radius, in metres; the body stays this far inside the bounds. */
  readonly radius: number
}

export const PLAYER_TUNING: PlayerTuning = {
  maxSpeed: PLAYER_MAX_SPEED,
  accel: PLAYER_ACCEL,
  decel: PLAYER_DECEL,
  radius: PLAYER_RADIUS,
}

/** Facing toward the goal (+x) unless told otherwise. */
export function createPlayer(pos: Vec, facing: Vec = { x: 1, y: 0 }): Player {
  const dir = normalize(facing)
  return { pos, vel: { x: 0, y: 0 }, facing: length(dir) === 0 ? { x: 1, y: 0 } : dir }
}

/**
 * The player after `dt` ms with the stick at `move` (length 0..1; longer is treated as 1).
 * The velocity moves toward `move × maxSpeed`, at `accel` while speeding up and at `decel`
 * otherwise (stopping, slowing or turning), and never exceeds `maxSpeed`. The body is kept
 * `radius` inside `bounds`; running into a line stops the motion across it but not along it.
 */
export function stepPlayer(
  player: Player,
  move: Vec,
  dt: Ms,
  bounds: Rect,
  tuning: PlayerTuning = PLAYER_TUNING,
): Player {
  const seconds = Math.max(0, dt) / 1000
  const stick = clampLength(move, 1)
  const target = scale(stick, tuning.maxSpeed)

  const rate = length(target) > length(player.vel) ? tuning.accel : tuning.decel
  const change = clampLength(sub(target, player.vel), rate * seconds)
  let vel = clampLength(add(player.vel, change), tuning.maxSpeed)

  const moved = add(player.pos, scale(vel, seconds))
  const r = tuning.radius
  const x = clamp(moved.x, bounds.minX + r, bounds.maxX - r)
  const y = clamp(moved.y, bounds.minY + r, bounds.maxY - r)
  if (x !== moved.x) vel = { x: 0, y: vel.y }
  if (y !== moved.y) vel = { x: vel.x, y: 0 }

  const facing = length(stick) > 0 ? normalize(stick) : player.facing
  return { pos: { x, y }, vel, facing }
}

/** `v` within [min, max]; the middle of the range if it is empty (a body wider than the pitch). */
function clamp(v: number, min: number, max: number): number {
  if (min > max) return (min + max) / 2
  return Math.min(max, Math.max(min, v))
}

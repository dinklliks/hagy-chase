import { describe, expect, it } from 'vitest'
import { PITCH } from '../src/game/pitch.ts'
import {
  PLAYER_TUNING,
  createPlayer,
  stepPlayer,
  type Player,
  type PlayerTuning,
} from '../src/game/player.ts'
import { SUBSTEP } from '../src/game/tuning.ts'
import type { Vec } from '../src/game/types.ts'
import { length, vec } from '../src/game/vec.ts'

const BOUNDS = PITCH.bounds
const T: PlayerTuning = { maxSpeed: 6, accel: 30, decel: 60, radius: 0.3 }

/** Runs `ms` of sub-steps with the stick held at `move`. */
function run(p: Player, move: Vec, ms: number, tuning = T): Player {
  for (let t = 0; t < ms - 1e-9; t += SUBSTEP) p = stepPlayer(p, move, SUBSTEP, BOUNDS, tuning)
  return p
}

describe('createPlayer', () => {
  it('stands still, facing the goal by default', () => {
    const p = createPlayer(vec(1, 2))
    expect(p.pos).toEqual({ x: 1, y: 2 })
    expect(p.vel).toEqual({ x: 0, y: 0 })
    expect(p.facing).toEqual({ x: 1, y: 0 })
  })

  it('normalizes a given facing and ignores a zero one', () => {
    expect(createPlayer(vec(0, 0), vec(0, -3)).facing).toEqual({ x: 0, y: -1 })
    expect(createPlayer(vec(0, 0), vec(0, 0)).facing).toEqual({ x: 1, y: 0 })
  })
})

describe('stepPlayer', () => {
  it('speeds up at accel, not instantly', () => {
    const p = stepPlayer(createPlayer(vec(0, 0)), vec(1, 0), 100, BOUNDS, T)
    expect(p.vel.x).toBeCloseTo(3, 10) // 30 m/s² for 0.1 s
    expect(p.vel.y).toBe(0)
    expect(p.pos.x).toBeGreaterThan(0)
  })

  it('reaches and never passes the speed cap', () => {
    const p = run(createPlayer(vec(-10, 0)), vec(1, 0), 1000)
    expect(length(p.vel)).toBeCloseTo(T.maxSpeed, 10)
    expect(run(p, vec(1, 0), 500).vel.x).toBeCloseTo(T.maxSpeed, 10)
  })

  it('a stick longer than 1 counts as full', () => {
    const p = run(createPlayer(vec(-10, 0)), vec(5, 0), 1000)
    expect(length(p.vel)).toBeCloseTo(T.maxSpeed, 10)
  })

  it('a half stick runs at half speed', () => {
    const p = run(createPlayer(vec(-10, 0)), vec(0.5, 0), 1000)
    expect(p.vel.x).toBeCloseTo(T.maxSpeed / 2, 10)
  })

  it('diagonals are capped too', () => {
    const p = run(createPlayer(vec(0, 0)), vec(1, 1), 1000)
    expect(length(p.vel)).toBeCloseTo(T.maxSpeed, 10)
  })

  it('stops at decel when the stick is let go, and stays stopped', () => {
    const fast = run(createPlayer(vec(-15, 0)), vec(1, 0), 1000)
    const slowing = stepPlayer(fast, vec(0, 0), 50, BOUNDS, T)
    expect(slowing.vel.x).toBeCloseTo(T.maxSpeed - 3, 10) // 60 m/s² for 0.05 s
    const stopped = run(fast, vec(0, 0), 200)
    expect(stopped.vel).toEqual({ x: 0, y: 0 })
    expect(run(stopped, vec(0, 0), 200).pos).toEqual(stopped.pos)
  })

  it('turns around at decel', () => {
    const fast = run(createPlayer(vec(0, 0)), vec(1, 0), 1000)
    const turning = stepPlayer(fast, vec(-1, 0), 50, BOUNDS, T)
    expect(turning.vel.x).toBeCloseTo(T.maxSpeed - 3, 10)
    expect(run(fast, vec(-1, 0), 1000).vel.x).toBeCloseTo(-T.maxSpeed, 10)
  })

  it('faces the stick, and keeps facing that way when it is let go', () => {
    let p = stepPlayer(createPlayer(vec(0, 0)), vec(0, -0.4), SUBSTEP, BOUNDS, T)
    expect(p.facing.x).toBeCloseTo(0, 10)
    expect(p.facing.y).toBeCloseTo(-1, 10)
    p = run(p, vec(0, 0), 500)
    expect(p.facing.x).toBeCloseTo(0, 10)
    expect(p.facing.y).toBeCloseTo(-1, 10)
  })

  it('a lower speed cap (a helper or a modifier) slows a running player at once', () => {
    const fast = run(createPlayer(vec(0, 0)), vec(1, 0), 1000)
    const slowed = stepPlayer(fast, vec(1, 0), SUBSTEP, BOUNDS, { ...T, maxSpeed: 3 })
    expect(length(slowed.vel)).toBeLessThanOrEqual(3 + 1e-9)
  })

  it('stays a radius inside every line', () => {
    const corners: Vec[] = [vec(1, 1), vec(1, -1), vec(-1, 1), vec(-1, -1)]
    for (const dir of corners) {
      const p = run(createPlayer(vec(0, 0)), dir, 10_000)
      expect(Math.abs(p.pos.x)).toBeCloseTo(BOUNDS.maxX - T.radius, 10)
      expect(Math.abs(p.pos.y)).toBeCloseTo(BOUNDS.maxY - T.radius, 10)
    }
  })

  it('running into a line stops motion across it but keeps the slide along it', () => {
    const atLine = createPlayer(vec(0, BOUNDS.maxY - T.radius))
    const p = run(atLine, vec(1, 1), 1000)
    expect(p.pos.y).toBeCloseTo(BOUNDS.maxY - T.radius, 10)
    expect(p.vel.y).toBe(0)
    expect(p.vel.x).toBeGreaterThan(0)
    expect(p.pos.x).toBeGreaterThan(1)
  })

  it('is the same whatever the step size, at the end of a full-speed run', () => {
    const fine = run(createPlayer(vec(0, 0)), vec(1, 0), 1000)
    const coarse = stepPlayer(
      stepPlayer(createPlayer(vec(0, 0)), vec(1, 0), 500, BOUNDS, T),
      vec(1, 0),
      500,
      BOUNDS,
      T,
    )
    expect(coarse.vel.x).toBeCloseTo(fine.vel.x, 10)
  })

  it('a zero or negative dt changes nothing but the facing', () => {
    const p = createPlayer(vec(2, 3))
    const q = stepPlayer(p, vec(0, 1), -5, BOUNDS, T)
    expect(q.pos).toEqual(p.pos)
    expect(q.vel).toEqual(p.vel)
    expect(q.facing).toEqual({ x: 0, y: 1 })
  })

  it('does not mutate the player it is given', () => {
    const p = createPlayer(vec(0, 0))
    const copy = structuredClone(p)
    stepPlayer(p, vec(1, 1), 100, BOUNDS, T)
    expect(p).toEqual(copy)
  })

  it('uses the tuning file by default', () => {
    const p = run(createPlayer(vec(-15, 0)), vec(1, 0), 2000, PLAYER_TUNING)
    expect(length(p.vel)).toBeCloseTo(PLAYER_TUNING.maxSpeed, 10)
    const q = stepPlayer(createPlayer(vec(0, 0)), vec(1, 0), 100, BOUNDS)
    expect(q.vel.x).toBeCloseTo(PLAYER_TUNING.accel * 0.1, 10)
  })
})

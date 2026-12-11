import { describe, expect, it } from 'vitest'
import {
  HAGY_TUNING,
  chaseTarget,
  createHagy,
  freezeHagy,
  hagyStart,
  returnSpot,
  sendBack,
  startCarding,
  stepHagy,
  touches,
  type Hagy,
  type HagyTuning,
} from '../src/game/hagy.ts'
import { PITCH } from '../src/game/pitch.ts'
import { createPlayer, type Player } from '../src/game/player.ts'
import { SUBSTEP } from '../src/game/tuning.ts'
import { length, sub, vec } from '../src/game/vec.ts'

const T: HagyTuning = {
  speed: 5,
  walkSpeed: 2.5,
  accel: 20,
  decel: 30,
  radius: 0.35,
  leadMax: 500,
  cardPause: 1000,
  arrive: 0.3,
}

/** A player at `pos` running at `vel`. */
function running(x: number, y: number, vx = 0, vy = 0): Player {
  return { ...createPlayer(vec(x, y)), vel: vec(vx, vy) }
}

/** Runs `ms` of sub-steps of Hagy against a player who doesn't move. */
function run(h: Hagy, player: Player, ms: number, tuning = T): Hagy {
  for (let t = 0; t < ms - 1e-9; t += SUBSTEP) h = stepHagy(h, player, SUBSTEP, PITCH, tuning)
  return h
}

describe('hagyStart', () => {
  it('stands on the centre circle, chasing, not on top of the kick-off spot', () => {
    const h = hagyStart(PITCH)
    expect(length(sub(h.pos, PITCH.centre))).toBeCloseTo(PITCH.centreCircleRadius, 9)
    expect(h.mode).toBe('chasing')
    expect(h.wait).toBe(0)
    expect(length(h.vel)).toBe(0)
  })
})

describe('chaseTarget', () => {
  it('a standing player is aimed at directly', () => {
    expect(chaseTarget(createHagy(vec(0, 0)), running(5, 0), T)).toEqual({ x: 5, y: 0 })
  })

  it('aims ahead of a running player by the time to cover the gap', () => {
    // 2 m at 5 m/s is 0.4 s; the player runs 6 m/s across, so 2.4 m ahead.
    const t = chaseTarget(createHagy(vec(0, 0)), running(2, 0, 0, 6), T)
    expect(t.x).toBeCloseTo(2, 9)
    expect(t.y).toBeCloseTo(2.4, 9)
  })

  it('never aims further ahead than leadMax', () => {
    // 20 m away would be 4 s; capped at 0.5 s, so 3 m ahead.
    const t = chaseTarget(createHagy(vec(0, 0)), running(20, 0, 0, 6), T)
    expect(t.y).toBeCloseTo(3, 9)
  })
})

describe('stepHagy: chasing', () => {
  it('runs toward the player and reaches him', () => {
    const player = running(6, 0)
    let h = createHagy(vec(0, 0))
    h = run(h, player, 300)
    expect(h.vel.x).toBeGreaterThan(0)
    expect(Math.abs(h.vel.y)).toBeLessThan(1e-9)
    h = run(h, player, 1500)
    expect(touches(h, player, 0.3, T)).toBe(true)
  })

  it('never runs faster than his speed', () => {
    const h = run(createHagy(vec(-15, 0)), running(15, 0), 2000)
    expect(length(h.vel)).toBeCloseTo(T.speed, 9)
  })

  it('cuts off a player running across him', () => {
    const player = running(4, 0, 0, 6)
    const h = stepHagy(createHagy(vec(0, 0)), player, SUBSTEP, PITCH, T)
    expect(h.vel.y).toBeGreaterThan(0)
    expect(h.facing.y).toBeGreaterThan(0)
  })

  it('stays inside the pitch', () => {
    const h = run(createHagy(vec(19, 12)), running(25, 20), 2000)
    expect(h.pos.x).toBeLessThanOrEqual(PITCH.bounds.maxX - T.radius + 1e-9)
    expect(h.pos.y).toBeLessThanOrEqual(PITCH.bounds.maxY - T.radius + 1e-9)
  })
})

describe('stepHagy: carding', () => {
  it('stops and stands for cardPause, then chases again', () => {
    const player = running(-5, 0)
    let h: Hagy = { ...createHagy(vec(0, 0)), vel: vec(5, 0) }
    h = startCarding(h, T)
    expect(h).toMatchObject({ mode: 'carding', wait: 1000 })
    h = run(h, player, 500)
    expect(h.mode).toBe('carding')
    expect(length(h.vel)).toBe(0)
    const stood = h.pos
    h = run(h, player, 400)
    expect(h.pos).toEqual(stood)
    h = run(h, player, 150)
    expect(h.mode).toBe('chasing')
    expect(h.wait).toBe(0)
    h = run(h, player, 200)
    expect(h.vel.x).toBeLessThan(0)
  })
})

describe('stepHagy: frozen', () => {
  it('stops dead where he is, keeping his facing, for the freeze, then chases again', () => {
    const player = running(-5, 0)
    const moving: Hagy = { ...createHagy(vec(0, 0), vec(1, 0)), vel: vec(5, 0) }
    let h = freezeHagy(moving, 1000)
    expect(h).toMatchObject({ mode: 'frozen', wait: 1000, vel: { x: 0, y: 0 }, pos: { x: 0, y: 0 } })
    h = run(h, player, 900)
    expect(h.mode).toBe('frozen')
    expect(h.pos).toEqual({ x: 0, y: 0 })
    expect(h.facing).toEqual({ x: 1, y: 0 })
    h = run(h, player, 150)
    expect(h.mode).toBe('chasing')
    expect(h.wait).toBe(0)
    h = run(h, player, 200)
    expect(h.vel.x).toBeLessThan(0)
  })

  it('freezes him whatever he was doing', () => {
    expect(freezeHagy(startCarding(createHagy(vec(0, 0)), T), 3000)).toMatchObject({ mode: 'frozen', wait: 3000 })
    expect(freezeHagy(sendBack(createHagy(vec(9, 0))), 3000).mode).toBe('frozen')
    expect(freezeHagy(createHagy(vec(0, 0)), -5).wait).toBe(0)
  })
})

describe('stepHagy: returning', () => {
  it('his spot is the nearest point on the centre circle', () => {
    const spot = returnSpot(createHagy(vec(15, 0)), PITCH)
    expect(spot.x).toBeCloseTo(PITCH.centreCircleRadius, 9)
    expect(spot.y).toBeCloseTo(0, 9)
    const inside = returnSpot(createHagy(vec(0, -1)), PITCH)
    expect(inside.y).toBeCloseTo(-PITCH.centreCircleRadius, 9)
    expect(returnSpot(createHagy(PITCH.centre), PITCH).x).toBeCloseTo(-PITCH.centreCircleRadius, 9)
  })

  it('walks there at walking speed, ignoring the player, then chases', () => {
    const player = running(18, 10) // somewhere else entirely
    let h = sendBack({ ...createHagy(vec(14, 0)), mode: 'carding', wait: 500 })
    expect(h).toMatchObject({ mode: 'returning', wait: 0 })
    h = run(h, player, 1000)
    expect(h.mode).toBe('returning')
    expect(h.vel.x).toBeLessThan(0)
    expect(length(h.vel)).toBeCloseTo(T.walkSpeed, 9)
    // About 7.5 m left at 2.5 m/s: there in about 3 s, chasing from the circle.
    let t = 0
    while (h.mode === 'returning' && t < 5000) {
      h = stepHagy(h, player, SUBSTEP, PITCH, T)
      t += SUBSTEP
    }
    expect(h.mode).toBe('chasing')
    expect(t).toBeGreaterThan(2500)
    expect(t).toBeLessThan(3500)
    expect(length(sub(h.pos, PITCH.centre))).toBeCloseTo(PITCH.centreCircleRadius, 0)
  })

  it('already on his spot, he chases straight away', () => {
    const h = stepHagy(sendBack(createHagy(vec(-4, 0))), running(10, 0), SUBSTEP, PITCH, T)
    expect(h.mode).toBe('chasing')
  })
})

describe('touches', () => {
  it('bodies touching or overlapping count, a gap does not', () => {
    const h = createHagy(vec(0, 0))
    expect(touches(h, running(0.64, 0), 0.3, T)).toBe(true)
    expect(touches(h, running(0.2, 0.2), 0.3, T)).toBe(true)
    expect(touches(h, running(0.7, 0), 0.3, T)).toBe(false)
  })
})

describe('HAGY_TUNING', () => {
  it('is slower than the player at full speed, and walks back slower still', () => {
    expect(HAGY_TUNING.speed).toBeLessThan(7)
    expect(HAGY_TUNING.walkSpeed).toBeLessThan(HAGY_TUNING.speed)
  })
})

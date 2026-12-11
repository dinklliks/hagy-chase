import { describe, expect, it } from 'vitest'
import { CONE_TUNING, coneFacing, coneOf, coneOutline, inCone, type Cone } from '../src/game/cone.ts'
import { createHagy, startCarding, stepHagy } from '../src/game/hagy.ts'
import { PITCH } from '../src/game/pitch.ts'
import { createPlayer } from '../src/game/player.ts'
import { CONE_DEPTH, CONE_WIDTH } from '../src/game/tuning.ts'
import { add, length, rotate, scale, sub, vec } from '../src/game/vec.ts'

const DEG = Math.PI / 180

/** A 70° cone, 12 m deep, at the origin facing +x. */
const CONE: Cone = { apex: vec(0, 0), facing: vec(1, 0), width: 70 * DEG, depth: 12 }

/** The point `distance` from the apex, `degrees` off the centre line (positive turns toward +y). */
function at(cone: Cone, distance: number, degrees: number) {
  return add(cone.apex, scale(rotate(cone.facing, degrees * DEG), distance))
}

describe('cone tuning', () => {
  it('is about 70° wide and 12 m deep', () => {
    expect(CONE_TUNING).toEqual({ width: CONE_WIDTH, depth: CONE_DEPTH })
    expect(CONE_WIDTH / DEG).toBeCloseTo(70, 9)
    expect(CONE_DEPTH).toBe(12)
  })
})

describe('inCone', () => {
  it('sees what is ahead, within its depth', () => {
    expect(inCone(CONE, vec(1, 0))).toBe(true)
    expect(inCone(CONE, vec(11.9, 0))).toBe(true)
    expect(inCone(CONE, vec(12.1, 0))).toBe(false)
  })

  it('sees up to half its width off the centre line, on both sides', () => {
    expect(inCone(CONE, at(CONE, 6, 34))).toBe(true)
    expect(inCone(CONE, at(CONE, 6, -34))).toBe(true)
    expect(inCone(CONE, at(CONE, 6, 36))).toBe(false)
    expect(inCone(CONE, at(CONE, 6, -36))).toBe(false)
  })

  it('sees nothing behind or beside him', () => {
    expect(inCone(CONE, vec(-1, 0))).toBe(false)
    expect(inCone(CONE, vec(0, 3))).toBe(false)
    expect(inCone(CONE, vec(-5, -0.1))).toBe(false)
  })

  it('the apex itself is inside', () => {
    expect(inCone(CONE, CONE.apex)).toBe(true)
  })

  it('follows the apex and the facing', () => {
    const down: Cone = { ...CONE, apex: vec(5, -3), facing: vec(0, 1) }
    expect(inCone(down, vec(5, 5))).toBe(true)
    expect(inCone(down, vec(5, -5))).toBe(false)
    expect(inCone(down, vec(12, -3 + 1))).toBe(false)
    const diagonal: Cone = { ...CONE, facing: vec(Math.SQRT1_2, -Math.SQRT1_2) }
    expect(inCone(diagonal, vec(4, -4))).toBe(true)
    expect(inCone(diagonal, vec(4, 4))).toBe(false)
  })

  it('a full-circle cone sees all around within its depth', () => {
    const round: Cone = { ...CONE, width: 2 * Math.PI }
    expect(inCone(round, vec(-5, 0))).toBe(true)
    expect(inCone(round, vec(0, -11))).toBe(true)
    expect(inCone(round, vec(-13, 0))).toBe(false)
  })
})

describe('the cone of a body', () => {
  it('points the way the body faces, length 1, and +x with no facing', () => {
    expect(coneFacing({ facing: vec(0, -2) })).toEqual({ x: 0, y: -1 })
    expect(coneFacing({ facing: vec(0, 0) })).toEqual({ x: 1, y: 0 })
  })

  it("starts at his feet with the tuning's size", () => {
    const cone = coneOf(createPlayer(vec(3, 4), vec(0, 1)), { width: 1, depth: 5 })
    expect(cone).toEqual({ apex: { x: 3, y: 4 }, facing: { x: 0, y: 1 }, width: 1, depth: 5 })
    expect(coneOf(createPlayer(vec(0, 0))).width).toBe(CONE_TUNING.width)
  })

  it('a chasing Hagy looks where he runs; carding, he keeps his last facing', () => {
    const player = createPlayer(vec(-10, 6))
    let hagy = createHagy(vec(-10, 0), vec(1, 0))
    for (let i = 0; i < 30; i++) hagy = stepHagy(hagy, player, 1000 / 120, PITCH)
    expect(coneFacing(hagy).y).toBeGreaterThan(0.99)
    const facing = hagy.facing
    let carding = startCarding(hagy)
    for (let i = 0; i < 60; i++) carding = stepHagy(carding, player, 1000 / 120, PITCH)
    expect(carding.mode).toBe('carding')
    expect(coneFacing(carding)).toEqual(facing)
    expect(inCone(coneOf(carding), player.pos)).toBe(true)
  })
})

describe('coneOutline', () => {
  it('is the apex, then the far arc from one edge to the other', () => {
    const points = coneOutline(CONE, 4)
    expect(points).toHaveLength(6)
    expect(points[0]).toEqual(CONE.apex)
    for (const p of points.slice(1)) expect(length(sub(p, CONE.apex))).toBeCloseTo(CONE.depth, 9)
    const first = at(CONE, 12, -35)
    const middle = at(CONE, 12, 0)
    const last = at(CONE, 12, 35)
    expect(points[1].x).toBeCloseTo(first.x, 9)
    expect(points[1].y).toBeCloseTo(first.y, 9)
    expect(points[3].x).toBeCloseTo(middle.x, 9)
    expect(points[3].y).toBeCloseTo(middle.y, 9)
    expect(points[5].x).toBeCloseTo(last.x, 9)
    expect(points[5].y).toBeCloseTo(last.y, 9)
  })

  it('follows the apex and facing, and has at least one segment', () => {
    const cone: Cone = { ...CONE, apex: vec(2, 2), facing: vec(0, -1), depth: 3 }
    const points = coneOutline(cone, 0)
    expect(points).toHaveLength(3)
    expect(points[0]).toEqual({ x: 2, y: 2 })
    for (const p of points.slice(1)) expect(p.y).toBeLessThan(2)
  })
})

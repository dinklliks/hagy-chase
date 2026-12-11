import { describe, expect, it } from 'vitest'
import { PITCH, createPitch, groundRect, inBounds } from '../src/game/pitch.ts'
import { GOAL_WIDTH, PITCH_LENGTH, PITCH_WIDTH } from '../src/game/tuning.ts'

describe('pitch', () => {
  it('is centred on the origin with the tuned size', () => {
    expect(PITCH.length).toBe(PITCH_LENGTH)
    expect(PITCH.width).toBe(PITCH_WIDTH)
    expect(PITCH.bounds).toEqual({
      minX: -PITCH_LENGTH / 2,
      maxX: PITCH_LENGTH / 2,
      minY: -PITCH_WIDTH / 2,
      maxY: PITCH_WIDTH / 2,
    })
    expect(PITCH.centre).toEqual({ x: 0, y: 0 })
  })

  it('has the goal on the +x line, centred, as wide as tuned', () => {
    const { goal, bounds } = PITCH
    expect(goal.lineX).toBe(bounds.maxX)
    expect(goal.mouthMaxY - goal.mouthMinY).toBeCloseTo(GOAL_WIDTH, 10)
    expect(goal.mouthMinY).toBeCloseTo(-goal.mouthMaxY, 10)
  })

  it('puts the posts on the goal line just outside the mouth', () => {
    const p = createPitch(40, 26, 6, 1.5, 0.1, 4)
    const [far, near] = p.goal.posts
    expect(far.x).toBe(20)
    expect(near.x).toBe(20)
    expect(far.y + p.goal.postRadius).toBeCloseTo(p.goal.mouthMinY, 10)
    expect(near.y - p.goal.postRadius).toBeCloseTo(p.goal.mouthMaxY, 10)
  })

  it('the centre circle fits on the pitch', () => {
    expect(PITCH.centreCircleRadius).toBeGreaterThan(0)
    expect(PITCH.centreCircleRadius).toBeLessThan(PITCH.width / 2)
  })

  it('inBounds includes the lines and nothing outside them', () => {
    const b = PITCH.bounds
    expect(inBounds(PITCH, PITCH.centre)).toBe(true)
    expect(inBounds(PITCH, { x: b.maxX, y: b.minY })).toBe(true)
    expect(inBounds(PITCH, { x: b.maxX + 0.01, y: 0 })).toBe(false)
    expect(inBounds(PITCH, { x: 0, y: b.minY - 0.01 })).toBe(false)
  })

  it('groundRect adds the net behind the goal line only', () => {
    const g = groundRect(PITCH)
    expect(g.maxX).toBe(PITCH.goal.lineX + PITCH.goal.depth)
    expect(g.minX).toBe(PITCH.bounds.minX)
    expect(g.minY).toBe(PITCH.bounds.minY)
    expect(g.maxY).toBe(PITCH.bounds.maxY)
  })
})

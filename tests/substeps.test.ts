import { describe, expect, it } from 'vitest'
import { fixedSteps } from '../src/game/substeps.ts'
import { MAX_FRAME_STEP, SUBSTEP } from '../src/game/tuning.ts'

describe('fixedSteps', () => {
  it('SUBSTEP is 1/120 s', () => {
    expect(SUBSTEP * 120).toBeCloseTo(1000, 10)
  })

  it('a 50 ms frame gives 6 sub-steps and nothing left over', () => {
    const { steps, leftover } = fixedSteps(0, MAX_FRAME_STEP, SUBSTEP)
    expect(steps).toBe(6)
    expect(leftover).toBeCloseTo(0, 9)
    expect(leftover).toBeGreaterThanOrEqual(0)
  })

  it('a 50 ms frame never gives more than 6, whatever the carry', () => {
    for (const carry of [0, 1, 4, 8, SUBSTEP - 1e-6]) {
      expect(fixedSteps(carry, MAX_FRAME_STEP, SUBSTEP).steps).toBe(6)
    }
  })

  it('a short frame carries its time over until a whole step fits', () => {
    const first = fixedSteps(0, 5, SUBSTEP)
    expect(first).toEqual({ steps: 0, leftover: 5 })
    const second = fixedSteps(first.leftover, 5, SUBSTEP)
    expect(second.steps).toBe(1)
    expect(second.leftover).toBeCloseTo(10 - SUBSTEP, 10)
  })

  it('a 16 ms frame gives 1 step and keeps the rest', () => {
    const { steps, leftover } = fixedSteps(0, 16, SUBSTEP)
    expect(steps).toBe(1)
    expect(leftover).toBeCloseTo(16 - SUBSTEP, 10)
  })

  it('no time, no steps', () => {
    expect(fixedSteps(0, 0, SUBSTEP)).toEqual({ steps: 0, leftover: 0 })
  })

  it('over many 60 Hz frames, sub-steps track real time at 120 per second', () => {
    let carry = 0
    let total = 0
    for (let i = 0; i < 600; i++) {
      const r = fixedSteps(carry, 1000 / 60, SUBSTEP)
      total += r.steps
      carry = r.leftover
      expect(carry).toBeGreaterThanOrEqual(0)
      expect(carry).toBeLessThan(SUBSTEP)
    }
    expect(total).toBeGreaterThanOrEqual(1199)
    expect(total).toBeLessThanOrEqual(1200)
  })
})

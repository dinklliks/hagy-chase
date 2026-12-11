import { describe, expect, it } from 'vitest'
import type { Vec } from '../src/game/types.ts'
import {
  ZERO,
  add,
  angle,
  clampLength,
  length,
  normalize,
  rotate,
  scale,
  sub,
  vec,
} from '../src/game/vec.ts'

const expectClose = (actual: Vec, expected: Vec) => {
  expect(actual.x).toBeCloseTo(expected.x, 10)
  expect(actual.y).toBeCloseTo(expected.y, 10)
}

describe('vec basics', () => {
  it('add, sub and scale work per component', () => {
    expect(add(vec(1, 2), vec(3, -5))).toEqual({ x: 4, y: -3 })
    expect(sub(vec(1, 2), vec(3, -5))).toEqual({ x: -2, y: 7 })
    expect(scale(vec(1.5, -2), 2)).toEqual({ x: 3, y: -4 })
  })

  it('length is the Euclidean length', () => {
    expect(length(vec(3, 4))).toBe(5)
    expect(length(ZERO)).toBe(0)
  })

  it('does not mutate its inputs', () => {
    const a = vec(1, 2)
    const b = vec(3, 4)
    add(a, b)
    sub(a, b)
    scale(a, 3)
    normalize(a)
    clampLength(b, 1)
    rotate(a, 1)
    expect(a).toEqual({ x: 1, y: 2 })
    expect(b).toEqual({ x: 3, y: 4 })
  })
})

describe('normalize', () => {
  it('gives length 1 in the same direction', () => {
    const n = normalize(vec(3, 4))
    expectClose(n, { x: 0.6, y: 0.8 })
    expect(length(n)).toBeCloseTo(1, 12)
  })

  it('keeps the zero vector zero (no NaN)', () => {
    expect(normalize(ZERO)).toEqual({ x: 0, y: 0 })
  })
})

describe('clampLength', () => {
  it('shortens a long vector to the max, same direction', () => {
    const c = clampLength(vec(6, 8), 5)
    expectClose(c, { x: 3, y: 4 })
  })

  it('returns a vector already within the max unchanged', () => {
    const v = vec(0.3, 0.4)
    expect(clampLength(v, 1)).toBe(v)
    expect(clampLength(vec(3, 4), 5)).toEqual({ x: 3, y: 4 })
  })

  it('gives zero for a max of zero', () => {
    expect(clampLength(vec(3, 4), 0)).toEqual({ x: 0, y: 0 })
  })
})

describe('angle', () => {
  it('measures from +x toward +y', () => {
    expect(angle(vec(1, 0))).toBe(0)
    expect(angle(vec(0, 1))).toBeCloseTo(Math.PI / 2, 12)
    expect(angle(vec(-1, 0))).toBeCloseTo(Math.PI, 12)
    expect(angle(vec(0, -1))).toBeCloseTo(-Math.PI / 2, 12)
  })

  it('is zero for the zero vector', () => {
    expect(angle(ZERO)).toBe(0)
  })
})

describe('rotate', () => {
  it('turns +x toward +y for a positive angle', () => {
    expectClose(rotate(vec(1, 0), Math.PI / 2), { x: 0, y: 1 })
    expectClose(rotate(vec(1, 0), -Math.PI / 2), { x: 0, y: -1 })
    expectClose(rotate(vec(2, 1), Math.PI), { x: -2, y: -1 })
  })

  it('keeps the length and adds to the angle', () => {
    const v = vec(3, 4)
    const r = rotate(v, 0.7)
    expect(length(r)).toBeCloseTo(5, 12)
    expect(angle(r)).toBeCloseTo(angle(v) + 0.7, 12)
  })
})

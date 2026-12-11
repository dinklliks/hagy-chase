import { describe, expect, it } from 'vitest'
import { PITCH, groundRect } from '../src/game/pitch.ts'
import type { Vec } from '../src/game/types.ts'
import {
  DEFAULT_VIEW,
  NO_INSETS,
  fitCamera,
  screenToWorld,
  worldToScreen,
  type Insets,
  type Size,
} from '../src/render/camera.ts'

const PHONE: Size = { width: 844, height: 390 }
const NOTCH: Insets = { top: 0, right: 34, bottom: 21, left: 47 }
const TABLET: Size = { width: 1024, height: 768 }

const b = PITCH.bounds
const ground = groundRect(PITCH)
const corners: Vec[] = [
  { x: b.minX, y: b.minY },
  { x: b.maxX, y: b.minY },
  { x: b.minX, y: b.maxY },
  { x: b.maxX, y: b.maxY },
  { x: ground.maxX, y: b.minY },
  { x: ground.maxX, y: b.maxY },
]

const expectInside = (viewport: Size, insets: Insets, x: number, y: number) => {
  expect(x).toBeGreaterThanOrEqual(insets.left - 1e-9)
  expect(x).toBeLessThanOrEqual(viewport.width - insets.right + 1e-9)
  expect(y).toBeGreaterThanOrEqual(insets.top - 1e-9)
  expect(y).toBeLessThanOrEqual(viewport.height - insets.bottom + 1e-9)
}

describe('fitCamera', () => {
  for (const [name, viewport, insets] of [
    ['a phone, no insets', PHONE, NO_INSETS],
    ['a phone with a notch', PHONE, NOTCH],
    ['a 4:3 tablet', TABLET, NO_INSETS],
  ] as const) {
    it(`${name}: every ground corner maps inside the safe viewport`, () => {
      const cam = fitCamera(viewport, insets, ground)
      for (const c of corners) {
        const s = worldToScreen(cam, c)
        expectInside(viewport, insets, s.x, s.y)
      }
    })

    it(`${name}: a head on the far touchline stays on screen`, () => {
      const cam = fitCamera(viewport, insets, ground)
      const s = worldToScreen(cam, { x: 0, y: b.minY }, DEFAULT_VIEW.headroom)
      expectInside(viewport, insets, s.x, s.y)
    })
  }

  it('fills a phone: the pitch is far more than half the width', () => {
    const cam = fitCamera(PHONE, NO_INSETS, ground)
    const left = worldToScreen(cam, { x: b.minX, y: 0 })
    const right = worldToScreen(cam, { x: ground.maxX, y: 0 })
    expect(right.x - left.x).toBeGreaterThan(PHONE.width * 0.8)
  })

  it('centres the pitch between the insets', () => {
    const cam = fitCamera(PHONE, NOTCH, ground)
    const left = worldToScreen(cam, { x: ground.minX - DEFAULT_VIEW.margin, y: 0 })
    const right = worldToScreen(cam, { x: ground.maxX + DEFAULT_VIEW.margin, y: 0 })
    const gapLeft = left.x - NOTCH.left
    const gapRight = PHONE.width - NOTCH.right - right.x
    expect(gapLeft).toBeCloseTo(gapRight, 6)
  })

  it('the far touchline is above the near one, and height goes up', () => {
    const cam = fitCamera(PHONE, NO_INSETS, ground)
    const far = worldToScreen(cam, { x: 0, y: b.minY })
    const near = worldToScreen(cam, { x: 0, y: b.maxY })
    expect(far.y).toBeLessThan(near.y)
    expect(worldToScreen(cam, PITCH.centre, 1).y).toBeLessThan(worldToScreen(cam, PITCH.centre).y)
  })

  it('stays finite on an empty viewport', () => {
    const cam = fitCamera({ width: 0, height: 0 }, NO_INSETS, ground)
    const p = screenToWorld(cam, { x: 10, y: 10 })
    expect(Number.isFinite(p.x)).toBe(true)
    expect(Number.isFinite(p.y)).toBe(true)
  })
})

describe('screenToWorld', () => {
  it('round-trips world → screen → world', () => {
    const cam = fitCamera(PHONE, NOTCH, ground)
    for (const p of [...corners, PITCH.centre, { x: 3.7, y: -8.25 }, { x: -19.9, y: 12.1 }]) {
      const back = screenToWorld(cam, worldToScreen(cam, p))
      expect(back.x).toBeCloseTo(p.x, 9)
      expect(back.y).toBeCloseTo(p.y, 9)
    }
  })

  it('round-trips screen → world → screen', () => {
    const cam = fitCamera(TABLET, NO_INSETS, ground)
    const s = { x: 123.5, y: 456.25 }
    const back = worldToScreen(cam, screenToWorld(cam, s))
    expect(back.x).toBeCloseTo(s.x, 9)
    expect(back.y).toBeCloseTo(s.y, 9)
  })
})

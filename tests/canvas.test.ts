import { describe, expect, it } from 'vitest'
import { PITCH, groundRect } from '../src/game/pitch.ts'
import { NO_INSETS, fitCamera, worldToScreen } from '../src/render/camera.ts'
import { backingSize, byDepth, rectToScreen } from '../src/render/canvas.ts'

describe('backingSize', () => {
  it('scales the CSS size by the device pixel ratio', () => {
    expect(backingSize({ width: 844, height: 390 }, 2)).toEqual({ width: 1688, height: 780, dpr: 2 })
  })

  it('caps the ratio at 2', () => {
    expect(backingSize({ width: 844, height: 390 }, 3)).toEqual({ width: 1688, height: 780, dpr: 2 })
  })

  it('rounds fractional ratios to whole pixels', () => {
    expect(backingSize({ width: 801, height: 401 }, 1.5)).toEqual({ width: 1202, height: 602, dpr: 1.5 })
  })

  it('treats a missing or broken ratio as 1', () => {
    expect(backingSize({ width: 100, height: 50 }, 0).dpr).toBe(1)
    expect(backingSize({ width: 100, height: 50 }, NaN).dpr).toBe(1)
  })

  it('never gives a 0-pixel canvas', () => {
    expect(backingSize({ width: 0, height: 0 }, 2)).toEqual({ width: 1, height: 1, dpr: 2 })
  })
})

describe('byDepth', () => {
  it('puts far things (smaller y) first', () => {
    const items = [
      { id: 'near', pos: { x: 0, y: 5 } },
      { id: 'far', pos: { x: 0, y: -5 } },
      { id: 'mid', pos: { x: 3, y: 0 } },
    ]
    expect(byDepth(items).map((i) => i.id)).toEqual(['far', 'mid', 'near'])
  })

  it('keeps the order of equal depths and leaves the input alone', () => {
    const items = [
      { id: 'a', pos: { x: 5, y: 1 } },
      { id: 'b', pos: { x: -5, y: 1 } },
      { id: 'c', pos: { x: 0, y: 0 } },
    ]
    expect(byDepth(items).map((i) => i.id)).toEqual(['c', 'a', 'b'])
    expect(items.map((i) => i.id)).toEqual(['a', 'b', 'c'])
  })
})

describe('rectToScreen', () => {
  it('maps a ground rect to the screen rect between its corners', () => {
    const cam = fitCamera({ width: 844, height: 390 }, NO_INSETS, groundRect(PITCH))
    const b = PITCH.bounds
    const r = rectToScreen(cam, b)
    const topLeft = worldToScreen(cam, { x: b.minX, y: b.minY })
    const bottomRight = worldToScreen(cam, { x: b.maxX, y: b.maxY })
    expect(r.x).toBeCloseTo(topLeft.x)
    expect(r.y).toBeCloseTo(topLeft.y)
    expect(r.w).toBeCloseTo(bottomRight.x - topLeft.x)
    expect(r.h).toBeCloseTo(bottomRight.y - topLeft.y)
    expect(r.w).toBeGreaterThan(0)
    expect(r.h).toBeGreaterThan(0)
  })
})

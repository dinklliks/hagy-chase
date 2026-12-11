import { describe, expect, it } from 'vitest'
import {
  PARTICLE_LEVELS,
  QUALITY_TUNING,
  createQuality,
  effectsFor,
  lowerLevel,
  observeFrame,
  type Quality,
  type QualityTuning,
} from '../src/render/quality.ts'
import { QUALITY_SLOW_FRAME, QUALITY_WARMUP, QUALITY_WINDOW } from '../src/game/tuning.ts'

const TUNING: QualityTuning = { window: 10, slowFrame: 22, warmup: 5 }

/** `count` frames of `dt` each. */
function frames(q: Quality, count: number, dt: number, tuning: QualityTuning = TUNING): Quality {
  for (let i = 0; i < count; i++) q = observeFrame(q, dt, tuning)
  return q
}

/** Past the warm-up, at a fresh window. */
const warm = (level = createQuality().level) => frames(createQuality(level), TUNING.warmup, 16)

describe('the quality tuning', () => {
  it('comes from tuning.ts', () => {
    expect(QUALITY_TUNING).toEqual({ window: QUALITY_WINDOW, slowFrame: QUALITY_SLOW_FRAME, warmup: QUALITY_WARMUP })
  })
})

describe('lowerLevel', () => {
  it('steps down one level and stays at the bottom', () => {
    expect(PARTICLE_LEVELS).toEqual(['high', 'medium', 'low', 'off'])
    expect(lowerLevel('high')).toBe('medium')
    expect(lowerLevel('medium')).toBe('low')
    expect(lowerLevel('low')).toBe('off')
    expect(lowerLevel('off')).toBe('off')
  })
})

describe('observeFrame', () => {
  it('starts at high', () => {
    expect(createQuality().level).toBe('high')
  })

  it('keeps the level at 60 FPS', () => {
    expect(frames(warm(), 100, 1000 / 60).level).toBe('high')
  })

  it('keeps it at 120 FPS', () => {
    expect(frames(warm(), 100, 1000 / 120).level).toBe('high')
  })

  it('drops one level after a slow window', () => {
    const q = warm()
    expect(frames(q, TUNING.window - 1, 30).level).toBe('high')
    expect(frames(q, TUNING.window, 30).level).toBe('medium')
  })

  it('judges the average, so one hitch in a fast window drops nothing', () => {
    let q = warm()
    q = observeFrame(q, 50, TUNING)
    q = frames(q, TUNING.window - 1, 1000 / 60)
    expect(q.level).toBe('high')
  })

  it('drops one level per slow window, down to off and no further', () => {
    const q = warm()
    expect(frames(q, 2 * TUNING.window, 40).level).toBe('low')
    expect(frames(q, 10 * TUNING.window, 40).level).toBe('off')
  })

  it('never climbs back once fast frames return', () => {
    const slow = frames(warm(), TUNING.window, 40)
    expect(slow.level).toBe('medium')
    expect(frames(slow, 20 * TUNING.window, 1000 / 60).level).toBe('medium')
  })

  it('ignores the warm-up frames, however slow', () => {
    const q = frames(createQuality(), TUNING.warmup, 50)
    expect(q.level).toBe('high')
    expect(q.frames).toBe(0)
    expect(frames(q, TUNING.window, 1000 / 60).level).toBe('high')
  })

  it('skips steps of 0 (a start, a resume, a pause), so they neither count nor drag the average down', () => {
    let q = warm()
    for (let i = 0; i < 100; i++) q = observeFrame(q, 0, TUNING)
    expect(q).toEqual(warm())
    // Half the window slow, then zero steps: the window still needs its other half before judging.
    q = frames(q, TUNING.window / 2, 40)
    q = frames(q, 50, 0)
    expect(q.frames).toBe(TUNING.window / 2)
    expect(frames(q, TUNING.window / 2, 40).level).toBe('medium')
  })

  it('treats a broken step as no frame', () => {
    const q = warm()
    expect(observeFrame(q, NaN, TUNING)).toEqual(q)
    expect(observeFrame(q, -5, TUNING)).toEqual(q)
  })

  it('drops at about 45 FPS with the game tuning, not at 50', () => {
    const fresh = frames(createQuality(), QUALITY_WARMUP, 16, QUALITY_TUNING)
    expect(frames(fresh, QUALITY_WINDOW, 1000 / 50, QUALITY_TUNING).level).toBe('high')
    expect(frames(fresh, QUALITY_WINDOW, 1000 / 40, QUALITY_TUNING).level).toBe('medium')
  })

  it('can start lower', () => {
    expect(createQuality('low').level).toBe('low')
    expect(frames(warm('low'), TUNING.window, 40).level).toBe('off')
  })
})

describe('effectsFor', () => {
  it('scales the particles by level', () => {
    expect(PARTICLE_LEVELS.map((l) => effectsFor(l, false).particles)).toEqual([1, 0.5, 0.25, 0])
  })

  it('keeps full motion, the flash and moving steam without reduced motion, at every level', () => {
    for (const level of PARTICLE_LEVELS) {
      const e = effectsFor(level, false)
      expect(e.speed).toBe(1)
      expect(e.flash).toBeGreaterThan(0)
      expect(e.steamMoves).toBe(true)
    }
  })

  it('is calmer under reduced motion: fewer, slower particles, a softer flash, still steam', () => {
    for (const level of PARTICLE_LEVELS) {
      const full = effectsFor(level, false)
      const calm = effectsFor(level, true)
      expect(calm.particles).toBeLessThanOrEqual(full.particles)
      expect(calm.speed).toBeLessThan(full.speed)
      expect(calm.flash).toBeLessThan(full.flash)
      expect(calm.flash).toBeGreaterThan(0)
      expect(calm.steamMoves).toBe(false)
    }
    expect(effectsFor('high', true).particles).toBeLessThan(effectsFor('high', false).particles)
  })

  it('never brings particles back under reduced motion when the level is off', () => {
    expect(effectsFor('off', true).particles).toBe(0)
  })
})

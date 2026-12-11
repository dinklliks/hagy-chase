// How much eye candy the phone can take. A pure frame-time monitor: frames are averaged in windows,
// and a slow window drops the particle level one step (it never climbs back in that page load, so a
// phone on the edge doesn't flicker between levels). `effectsFor` turns the level, and the player's
// `prefers-reduced-motion`, into what the effects do: fewer and slower particles, a softer card
// flash, and Hagy's steam standing still.
//
// Pure: main feeds it each frame's time (the loop's clamped step) and reads the media query.

import { QUALITY_SLOW_FRAME, QUALITY_WARMUP, QUALITY_WINDOW } from '../game/tuning.ts'
import type { Ms } from '../game/types.ts'

/** Particle levels, best first. */
export const PARTICLE_LEVELS = ['high', 'medium', 'low', 'off'] as const
export type ParticleLevel = (typeof PARTICLE_LEVELS)[number]

export interface QualityTuning {
  /** Frames averaged for each judgement. */
  readonly window: number
  /** A window averaging longer frames than this drops one level. */
  readonly slowFrame: Ms
  /** Frames ignored first. */
  readonly warmup: number
}

export const QUALITY_TUNING: QualityTuning = {
  window: QUALITY_WINDOW,
  slowFrame: QUALITY_SLOW_FRAME,
  warmup: QUALITY_WARMUP,
}

export interface Quality {
  readonly level: ParticleLevel
  /** Frames seen so far, warm-up included (counts only up to the end of the warm-up). */
  readonly seen: number
  /** Frames in the current window, and their total time. */
  readonly frames: number
  readonly total: Ms
}

export function createQuality(level: ParticleLevel = 'high'): Quality {
  return { level, seen: 0, frames: 0, total: 0 }
}

/** One level down, or the same at the bottom. */
export function lowerLevel(level: ParticleLevel): ParticleLevel {
  const i = PARTICLE_LEVELS.indexOf(level)
  return PARTICLE_LEVELS[Math.min(PARTICLE_LEVELS.length - 1, i + 1)]
}

/**
 * Count one frame that took `dt`. Steps of 0 (the first frame after a start or resume, a pause's
 * release) aren't frames and are skipped, as are the first `warmup` frames. Each full window is
 * judged: slower on average than `slowFrame` drops one level. Then a new window starts.
 */
export function observeFrame(q: Quality, dt: Ms, tuning: QualityTuning = QUALITY_TUNING): Quality {
  if (!(dt > 0)) return q
  if (q.seen < tuning.warmup) return { ...q, seen: q.seen + 1 }
  const frames = q.frames + 1
  const total = q.total + dt
  if (frames < tuning.window) return { ...q, frames, total }
  const slow = total / frames > tuning.slowFrame
  return { ...q, level: slow ? lowerLevel(q.level) : q.level, frames: 0, total: 0 }
}

// ---------- What the effects do ----------

export interface Effects {
  /** Share of each burst's particles that are emitted (0: none). */
  readonly particles: number
  /** Particle speeds are multiplied by this. */
  readonly speed: number
  /** Peak opacity of a card's flash over the pitch (0: no flash). */
  readonly flash: number
  /** Hagy's steam rises from his ears; `false` draws it standing still. */
  readonly steamMoves: boolean
}

const LEVEL_SHARE: Readonly<Record<ParticleLevel, number>> = {
  high: 1,
  medium: 0.5,
  low: 0.25,
  off: 0,
}

/** Reduced motion: at most this share of particles, this much of their speed, and this soft a flash. */
const CALM = { particles: 0.3, speed: 0.4, flash: 0.12 }
const FLASH = 0.35

/** The effects for a particle level, calmer when the player asked the system for reduced motion. */
export function effectsFor(level: ParticleLevel, reducedMotion: boolean): Effects {
  const share = LEVEL_SHARE[level]
  if (!reducedMotion) return { particles: share, speed: 1, flash: FLASH, steamMoves: true }
  return { particles: Math.min(share, CALM.particles), speed: CALM.speed, flash: CALM.flash, steamMoves: false }
}

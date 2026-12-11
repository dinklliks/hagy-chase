// Short bursts of eye candy on the pitch, from the sim's events: confetti for a goal, flying cards
// and a flash for a card, steam off Hagy when he gets angrier (a stall stack or a "חאגאי"), and a
// puff of dust for a kick. Looks only: nothing here touches the run.
//
// The particles live in a fixed pool made once, so a burst allocates nothing (no garbage-collector
// hitches on a cheap phone); a burst that finds the pool full emits what fits. Particles are in world
// metres with a height, moved by the run's frame time, so they stand still while the run is paused.
// How many are emitted, and how fast, comes from `Effects` (`quality.ts`).
//
// `burstsFor`, `emit` and `stepParticles` are pure apart from the pool they change in place, and run
// in plain Node; `drawParticles` touches the canvas and is checked in the dev server.

import type { Pitch } from '../game/pitch.ts'
import type { GameEvent, Ms, Vec } from '../game/types.ts'
import { worldToScreen, type Camera, type Size } from './camera.ts'
import type { Effects } from './quality.ts'

// ---------- Bursts ----------

export type BurstKind = 'goal' | 'card' | 'steam' | 'dust'

/** A burst to emit: where (ground point and height in metres) and, for a card, its colour. */
export interface Burst {
  readonly kind: BurstKind
  readonly at: Vec
  readonly height: number
  readonly color?: string
}

/** What a particle looks like. */
type Shape = 'confetti' | 'card' | 'puff'

interface BurstSpec {
  /** Particles at full quality. */
  readonly count: number
  readonly shape: Shape
  readonly colors: readonly string[]
  /** Lifetime range (ms). */
  readonly life: readonly [Ms, Ms]
  /** Speed range along the ground, in a random direction (m/s). */
  readonly speed: readonly [number, number]
  /** Upward speed range (m/s). */
  readonly rise: readonly [number, number]
  /** Pull down (m/s²); negative lifts. */
  readonly gravity: number
  /** Share of speed lost per second, as an exponential rate. */
  readonly drag: number
  /** Size at birth (metres) and how many times bigger at the end of its life. */
  readonly size: number
  readonly grow: number
  /** Spin range each way (radians per second). */
  readonly spin: number
}

const CARD_COLORS = { yellow: '#ffd23f', red: '#e5332a' } as const

const BURSTS: Readonly<Record<BurstKind, BurstSpec>> = {
  goal: {
    count: 48,
    shape: 'confetti',
    colors: ['#ffd23f', '#ffffff', '#2f6fd6', '#e5332a'],
    life: [1100, 1700],
    speed: [1.5, 5],
    rise: [3, 7],
    gravity: 9,
    drag: 1.2,
    size: 0.24,
    grow: 1,
    spin: 12,
  },
  card: {
    count: 14,
    shape: 'card',
    colors: [CARD_COLORS.yellow],
    life: [700, 1000],
    speed: [1, 3],
    rise: [2, 4],
    gravity: 7,
    drag: 1.5,
    size: 0.4,
    grow: 1,
    spin: 10,
  },
  steam: {
    count: 10,
    shape: 'puff',
    colors: ['rgba(255, 255, 255, 0.9)'],
    life: [900, 1400],
    speed: [0.2, 0.8],
    rise: [0.8, 1.6],
    gravity: -0.5,
    drag: 1,
    size: 0.16,
    grow: 2.5,
    spin: 0,
  },
  dust: {
    count: 8,
    shape: 'puff',
    colors: ['#c9b48a', '#a8956c'],
    life: [350, 600],
    speed: [0.8, 2.4],
    rise: [0.2, 0.8],
    gravity: 3,
    drag: 4,
    size: 0.1,
    grow: 3,
    spin: 0,
  },
}

/** How long a card's flash over the pitch takes to fade. */
const FLASH_TIME: Ms = 450
/** Heights (metres) bursts start at: above a head for cards and steam, the crossbar's middle for a goal. */
const HEAD_HEIGHT = 1.7
const GOAL_BURST_HEIGHT = 1.2
/** Pool size: a goal's confetti with room for what's still in the air. */
export const PARTICLE_POOL = 160

/** Where things are when the step's events are turned into bursts. */
export interface BurstPlaces {
  readonly player: { readonly pos: Vec }
  readonly hagy: { readonly pos: Vec }
}

/**
 * The bursts for a step's events: confetti in the goal mouth for a goal; cards (yellow or red)
 * over the player for a card; dust at his feet for a kick; steam over Hagy for a "חאגאי" or a
 * stall stack. `runOver` adds nothing (its red card already burst).
 */
export function burstsFor(events: readonly GameEvent[], at: BurstPlaces, pitch: Pitch): Burst[] {
  const bursts: Burst[] = []
  for (const e of events) {
    switch (e.type) {
      case 'goal': {
        const g = pitch.goal
        const mouth = { x: g.lineX, y: (g.mouthMinY + g.mouthMaxY) / 2 }
        bursts.push({ kind: 'goal', at: mouth, height: GOAL_BURST_HEIGHT })
        break
      }
      case 'card':
        bursts.push({ kind: 'card', at: at.player.pos, height: HEAD_HEIGHT, color: CARD_COLORS[e.card] })
        break
      case 'kick':
        bursts.push({ kind: 'dust', at: at.player.pos, height: 0 })
        break
      case 'hagy':
      case 'stall':
        bursts.push({ kind: 'steam', at: at.hagy.pos, height: HEAD_HEIGHT })
        break
      case 'runOver':
        break
    }
  }
  return bursts
}

// ---------- The pool ----------

interface Particle {
  live: boolean
  shape: Shape
  color: string
  x: number
  y: number
  /** Height above the ground (metres). */
  z: number
  vx: number
  vy: number
  vz: number
  gravity: number
  drag: number
  age: Ms
  life: Ms
  size: number
  grow: number
  angle: number
  spin: number
}

/** A full-pitch tint after a card, fading out. */
interface Flash {
  readonly color: string
  readonly peak: number
  left: Ms
}

export interface Particles {
  readonly pool: readonly Particle[]
  flash: Flash | null
}

export function createParticles(capacity: number = PARTICLE_POOL): Particles {
  const pool: Particle[] = []
  for (let i = 0; i < capacity; i++) {
    pool.push({
      live: false,
      shape: 'puff',
      color: '',
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      gravity: 0,
      drag: 0,
      age: 0,
      life: 0,
      size: 0,
      grow: 1,
      angle: 0,
      spin: 0,
    })
  }
  return { pool, flash: null }
}

/** Particles in the air now. */
export function liveCount(system: Particles): number {
  let n = 0
  for (const p of system.pool) if (p.live) n++
  return n
}

/** Everything gone (a new run). */
export function clearParticles(system: Particles): void {
  for (const p of system.pool) p.live = false
  system.flash = null
}

/** The particles a burst emits at these effects: its full count times their share, rounded. */
export function burstSize(kind: BurstKind, effects: Effects): number {
  return Math.round(BURSTS[kind].count * Math.max(0, effects.particles))
}

/**
 * Emit a burst into free slots of the pool (what doesn't fit is dropped), scaled by `effects`; a
 * card also starts the flash, when `effects` has one. `random` (0 ≤ r < 1) is for the spread; it's
 * never the run's seeded rng, so effects can't change a run.
 */
export function emit(system: Particles, burst: Burst, effects: Effects, random: () => number = Math.random): void {
  const spec = BURSTS[burst.kind]
  if (burst.kind === 'card' && effects.flash > 0) {
    system.flash = { color: burst.color ?? spec.colors[0], peak: effects.flash, left: FLASH_TIME }
  }
  const between = ([min, max]: readonly [number, number]) => min + (max - min) * random()
  let count = burstSize(burst.kind, effects)
  for (const p of system.pool) {
    if (count <= 0) break
    if (p.live) continue
    count--
    const heading = random() * Math.PI * 2
    const speed = between(spec.speed) * effects.speed
    p.live = true
    p.shape = spec.shape
    p.color = burst.color ?? spec.colors[Math.floor(random() * spec.colors.length)]
    p.x = burst.at.x
    p.y = burst.at.y
    p.z = burst.height
    p.vx = Math.cos(heading) * speed
    p.vy = Math.sin(heading) * speed
    p.vz = between(spec.rise) * effects.speed
    p.gravity = spec.gravity * effects.speed
    p.drag = spec.drag
    p.age = 0
    p.life = between(spec.life)
    p.size = spec.size
    p.grow = spec.grow
    p.angle = random() * Math.PI * 2
    p.spin = (random() * 2 - 1) * spec.spin * effects.speed
  }
}

/**
 * Move every live particle on by `dt`: gravity, drag, spin; one that reaches the ground lies there.
 * A particle past its life is freed. The flash fades.
 */
export function stepParticles(system: Particles, dt: Ms): void {
  if (dt <= 0) return
  const s = dt / 1000
  const damp = (drag: number) => Math.exp(-drag * s)
  for (const p of system.pool) {
    if (!p.live) continue
    p.age += dt
    if (p.age >= p.life) {
      p.live = false
      continue
    }
    p.vz -= p.gravity * s
    const k = damp(p.drag)
    p.vx *= k
    p.vy *= k
    p.vz *= k
    p.x += p.vx * s
    p.y += p.vy * s
    p.z += p.vz * s
    if (p.z <= 0) {
      p.z = 0
      p.vx = 0
      p.vy = 0
      p.vz = 0
      p.spin = 0
    }
    p.angle += p.spin * s
  }
  if (system.flash !== null) {
    system.flash.left -= dt
    if (system.flash.left <= 0) system.flash = null
  }
}

// ---------- Drawing ----------

/**
 * Every live particle over the scene (in CSS pixels through the camera), then the flash over the
 * whole canvas. Cards and confetti stay solid and fade out at the end; puffs grow and fade all along.
 */
export function drawParticles(ctx: CanvasRenderingContext2D, cam: Camera, size: Size, system: Particles): void {
  ctx.save()
  for (const p of system.pool) {
    if (!p.live) continue
    const t = p.age / p.life
    const at = worldToScreen(cam, { x: p.x, y: p.y }, p.z)
    const r = p.size * (1 + (p.grow - 1) * t) * cam.scale
    ctx.fillStyle = p.color
    if (p.shape === 'puff') {
      ctx.globalAlpha = 0.6 * (1 - t)
      ctx.beginPath()
      ctx.arc(at.x, at.y, r, 0, Math.PI * 2)
      ctx.fill()
      continue
    }
    ctx.globalAlpha = t < 0.7 ? 1 : (1 - t) / 0.3
    // A card is upright, about 2:3; confetti is a strip that flutters (its width follows the spin).
    const w = p.shape === 'card' ? r * 0.7 : r * Math.max(0.15, Math.abs(Math.cos(p.angle * 1.7)))
    const h = p.shape === 'card' ? r : r * 0.5
    ctx.translate(at.x, at.y)
    ctx.rotate(p.angle)
    ctx.fillRect(-w / 2, -h / 2, w, h)
    ctx.rotate(-p.angle)
    ctx.translate(-at.x, -at.y)
  }
  if (system.flash !== null) {
    ctx.globalAlpha = system.flash.peak * Math.max(0, system.flash.left / FLASH_TIME)
    ctx.fillStyle = system.flash.color
    ctx.fillRect(0, 0, size.width, size.height)
  }
  ctx.restore()
}

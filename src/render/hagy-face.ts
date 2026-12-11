// Hagy's face on the canvas: his photo from content.ts, or a drawn face when there is no photo or
// it won't load, with drawn effect layers on top (angry eyebrows, red face, steam, whistle,
// squint). The layers are switched by his mood, which comes from the run's state. Ported from
// chagai2's `ui/hagy-view.ts` (SVG and CSS there), redrawn here with the same 100×100 shapes.
//
// `moodFor`, `photoUrl` and `loadPhoto` are pure or take an injected image, so tests run in plain
// Node. The drawing (`drawHagyFace`) and `createPhoto` touch the DOM and are checked in the dev server.

import type { GameState } from '../game/sim.ts'
import { stallStacks } from '../game/stall.ts'
import type { Ms } from '../game/types.ts'
import type { ScreenPoint } from './camera.ts'
import { drawPhotoOval, type DrawHead } from './bobblehead.ts'

// ---------- Mood ----------

/**
 * How Hagy feels: running after you, pulling a card, frozen by "חאגאי", or enraged (sped up
 * by the stall clock or by a "חאגאי" used on him; he stays that way while it lasts).
 */
export type Mood = 'chasing' | 'carding' | 'frozen' | 'enraged'

/** A drawn layer on his face. */
export type FaceEffect = 'browsAngry' | 'red' | 'steam' | 'whistle' | 'squint'

/** The layers each mood switches on. */
export const MOOD_EFFECTS: Readonly<Record<Mood, readonly FaceEffect[]>> = {
  chasing: ['squint'],
  carding: ['browsAngry', 'red', 'whistle'],
  frozen: ['browsAngry', 'red'],
  enraged: ['browsAngry', 'red', 'steam', 'squint'],
}

/** The parts of the state his mood depends on. */
export type MoodState = Pick<GameState, 'hagy' | 'stall' | 'power' | 'config'>

/**
 * His mood for a state. Frozen while "חאגאי" holds him; carding while he stands to pull a card
 * (the red too, so the run ends on that face). Otherwise enraged once the stall clock has
 * stacked a speed boost or a "חאגאי" has been used on him (both speed him up), else chasing.
 * Walking back after a goal counts as chasing (or enraged).
 */
export function moodFor(state: MoodState): Mood {
  const { mode } = state.hagy
  if (mode === 'frozen') return 'frozen'
  if (mode === 'carding') return 'carding'
  if (stallStacks(state.stall, state.config.stall) > 0 || state.power.uses > 0) return 'enraged'
  return 'chasing'
}

// ---------- Photo ----------

/**
 * The photo's URL under the site's base path, or `null` to draw the face. A blank path means
 * no photo; a full URL is kept as it is.
 */
export function photoUrl(path: string | null, base: string): string | null {
  const trimmed = path?.trim()
  if (!trimmed) return null
  if (/^(?:[a-z]+:)?\/\//i.test(trimmed) || trimmed.startsWith('data:')) return trimmed
  return base.replace(/\/*$/, '/') + trimmed.replace(/^\/+/, '')
}

/** The parts of an `<img>` that `loadPhoto` uses, so tests can pass a fake. */
export interface PhotoImage {
  src: string
  readonly naturalWidth: number
  addEventListener(type: 'load' | 'error', listener: () => void): void
}

/**
 * Load `src` into `img` and call `done` once: `true` if it loaded as a real picture, `false`
 * if it failed. A load with no width counts as failed (a broken file, or a dev server that
 * answered a missing file with something that isn't a picture).
 */
export function loadPhoto(img: PhotoImage, src: string, done: (ok: boolean) => void): void {
  let settled = false
  const settle = (ok: boolean) => {
    if (settled) return
    settled = true
    done(ok)
  }
  img.addEventListener('load', () => settle(img.naturalWidth > 0))
  img.addEventListener('error', () => settle(false))
  img.src = src
}

/** A face photo being loaded: `image()` is `null` until it has loaded, and stays `null` if it never does. */
export interface Photo {
  image(): HTMLImageElement | null
}

/**
 * Start loading `url` (from `photoUrl`); `null` means no photo at all. `onLoad` runs once it has
 * loaded, so a still picture (the start screen) can be redrawn with it.
 */
export function createPhoto(url: string | null, onLoad: () => void = () => {}): Photo {
  let loaded: HTMLImageElement | null = null
  if (url !== null) {
    const img = new Image()
    img.decoding = 'async'
    loadPhoto(img, url, (ok) => {
      if (!ok) return
      loaded = img
      onLoad()
    })
  }
  return { image: () => loaded }
}

// ---------- Drawing ----------

/** What his head shows this frame. */
export interface HagyLook {
  /** His photo once loaded, or `null` for the drawn face. */
  readonly photo: HTMLImageElement | null
  readonly effects: readonly FaceEffect[]
  /** Run time, for the steam's rise (it stands still while the run is paused). */
  readonly time: Ms
  /** Reduced motion: the steam stands still, partly risen, whatever the time. */
  readonly calm?: boolean
}

type Ctx = CanvasRenderingContext2D

const COLORS = {
  ink: '#1d1d27',
  red: '#e5332a',
  skin: '#f0c38e',
  skinRed: '#f0846a',
  hair: '#3b2a20',
  whistle: '#c9ced6',
  steam: '#ffffff',
  steamEdge: 'rgba(29, 29, 39, 0.45)',
}

/** One steam cycle, and each puff's offset in it (chagai2: 0.9 s, the second puff half a cycle on). */
const STEAM_PERIOD: Ms = 900
/** Where in its cycle calm steam stands (a share of the cycle): about the puffs' drawn spots, where chagai2's still ones stay. */
const STEAM_CALM_PHASE = 0.25

/** chagai2's SVG paths, in the face's 100×100 box. Made on first draw (Path2D is DOM only). */
interface Shapes {
  hair: Path2D
  browsCalm: Path2D
  nose: Path2D
  mouthCalm: Path2D
  browsAngry: Path2D
  squint: Path2D
  whistleCord: Path2D
}

let shapes: Shapes | null = null

function getShapes(): Shapes {
  shapes ??= {
    hair: new Path2D('M11 48 Q10 8 50 8 Q90 8 89 48 Q80 22 50 22 Q20 22 11 48Z'),
    browsCalm: new Path2D('M27 41 L42 43 M58 43 L73 41'),
    nose: new Path2D('M50 57 Q45 67 51 69'),
    mouthCalm: new Path2D('M37 79 Q50 86 63 79'),
    browsAngry: new Path2D('M25 35 L44 45 M56 45 L75 35'),
    squint: new Path2D('M28 54 Q35 50 42 54 M58 54 Q65 50 72 54'),
    whistleCord: new Path2D('M62 83 Q76 92 70 100'),
  }
  return shapes
}

/** Steam puffs out of each ear: three circles each (cx, cy, r), left ear then right. */
const PUFFS: readonly (readonly (readonly [number, number, number])[])[] = [
  [
    [4, 36, 6],
    [-1, 27, 7.5],
    [5, 17, 5.5],
  ],
  [
    [96, 36, 6],
    [101, 27, 7.5],
    [95, 17, 5.5],
  ],
]

/** Hagy's head, for `drawBobblehead`. */
export function hagyHead(look: HagyLook): DrawHead {
  return (ctx, head, radius) => drawHagyFace(ctx, head, radius, look)
}

/**
 * His face with its centre at `head` and `radius` (CSS px) to the edge of the 100×100 box: the
 * photo in the drawn head's oval (with a red wash) or the drawing (its calm brows, open eyes and
 * smile give way to the layers that replace them), then the effects, then steam over everything.
 */
export function drawHagyFace(ctx: Ctx, head: ScreenPoint, radius: number, look: HagyLook): void {
  if (radius <= 0) return
  const on = new Set(look.effects)
  const k = (2 * radius) / 100
  const s = getShapes()

  if (look.photo !== null) {
    // The photo fills the face oval (cx 50, cy 53, 40 × 43 in the box).
    const cx = head.x
    const cy = head.y + 3 * k
    drawPhotoOval(ctx, look.photo, cx, cy, 40 * k, 43 * k)
    if (on.has('red')) {
      ctx.save()
      ctx.beginPath()
      ctx.ellipse(cx, cy, 40 * k, 43 * k, 0, 0, Math.PI * 2)
      ctx.globalCompositeOperation = 'multiply'
      ctx.globalAlpha = 0.45
      ctx.fillStyle = COLORS.red
      ctx.fill()
      ctx.restore()
    }
  }

  ctx.save()
  ctx.translate(head.x - radius, head.y - radius)
  ctx.scale(k, k)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  if (look.photo === null) {
    ctx.fillStyle = on.has('red') ? COLORS.skinRed : COLORS.skin
    ctx.beginPath()
    ctx.ellipse(9, 55, 7, 10, 0, 0, Math.PI * 2)
    ctx.ellipse(91, 55, 7, 10, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.beginPath()
    ctx.ellipse(50, 53, 40, 43, 0, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = COLORS.hair
    ctx.fill(s.hair)

    ctx.strokeStyle = COLORS.ink
    ctx.fillStyle = COLORS.ink
    ctx.lineWidth = 3.5
    if (!on.has('browsAngry')) ctx.stroke(s.browsCalm)
    if (!on.has('squint')) {
      ctx.beginPath()
      ctx.arc(35, 53, 4.5, 0, Math.PI * 2)
      ctx.moveTo(69.5, 53)
      ctx.arc(65, 53, 4.5, 0, Math.PI * 2)
      ctx.fill()
    }
    if (!on.has('whistle')) ctx.stroke(s.mouthCalm)
    ctx.lineWidth = 2.2
    ctx.stroke(s.nose)
  }

  ctx.strokeStyle = COLORS.ink
  if (on.has('browsAngry')) {
    ctx.lineWidth = 6
    ctx.stroke(s.browsAngry)
  }
  if (on.has('squint')) {
    ctx.lineWidth = 4
    ctx.stroke(s.squint)
  }
  if (on.has('whistle')) drawWhistle(ctx, s)
  if (on.has('steam')) drawSteam(ctx, look.time, look.calm ?? false)

  ctx.restore()
}

/** In the face's box. */
function drawWhistle(ctx: Ctx, s: Shapes) {
  ctx.strokeStyle = COLORS.red
  ctx.lineWidth = 2
  ctx.stroke(s.whistleCord)
  ctx.fillStyle = COLORS.whistle
  ctx.strokeStyle = COLORS.ink
  ctx.lineWidth = 1.8
  for (const [x, y, w, h, r] of [
    [45, 76, 22, 11, 5.5],
    [38, 78.5, 10, 6, 1.5],
  ]) {
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, r)
    ctx.fill()
    ctx.stroke()
  }
  ctx.fillStyle = COLORS.ink
  ctx.beginPath()
  ctx.arc(57, 78.5, 2.2, 0, Math.PI * 2)
  ctx.fill()
}

/**
 * In the face's box: each puff rises from its ear, growing and fading, over `STEAM_PERIOD`
 * (chagai2's `steam-rise`: up 18 units, scale 0.6 → 1.15 from its bottom middle, opacity 0.95 → 0.2).
 * `calm`: both puffs stand still at `STEAM_CALM_PHASE` (chagai2 drops the animation under reduced motion too).
 */
function drawSteam(ctx: Ctx, time: Ms, calm: boolean) {
  ctx.fillStyle = COLORS.steam
  ctx.strokeStyle = COLORS.steamEdge
  ctx.lineWidth = 1.2
  PUFFS.forEach((circles, i) => {
    const raw = calm ? STEAM_CALM_PHASE : (((Math.max(0, time) / STEAM_PERIOD + i * 0.5) % 1) + 1) % 1
    const t = 1 - (1 - raw) * (1 - raw)
    const minX = Math.min(...circles.map(([x, , r]) => x - r))
    const maxX = Math.max(...circles.map(([x, , r]) => x + r))
    const bottom = Math.max(...circles.map(([, y, r]) => y + r))
    const ox = (minX + maxX) / 2
    const grow = 0.6 + 0.55 * t
    ctx.save()
    ctx.globalAlpha = 0.85 * (0.95 - 0.75 * t)
    ctx.translate(ox, bottom + 8 - 18 * t)
    ctx.scale(grow, grow)
    ctx.translate(-ox, -bottom)
    ctx.beginPath()
    for (const [x, y, r] of circles) {
      ctx.moveTo(x + r, y)
      ctx.arc(x, y, r, 0, Math.PI * 2)
    }
    ctx.fill()
    ctx.stroke()
    ctx.restore()
  })
}

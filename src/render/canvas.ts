// The one pitch canvas: sized to its CSS box times devicePixelRatio, refitted on resize, and drawn
// in CSS pixels through the 3/4 camera. Ground first (grass, lines, the net's floor, Hagy's vision
// cone), then every shadow, then upright things (bodies, ball, posts) far to near, so nearer ones cover farther ones,
// then the overlay on top (the particles, `particles.ts`).
// Bodies are bobbleheads (`bobblehead.ts`); Hagy's head is his face with its mood (`hagy-face.ts`).
//
// The pure parts (backing size, depth order, rect projection) are exported for tests; the rest
// touches the DOM and is checked in the dev server.

import { groundRect, type Pitch, type Rect } from '../game/pitch.ts'
import type { Vec } from '../game/types.ts'
import {
  NO_INSETS,
  fitCamera,
  worldToScreen,
  type Camera,
  type Insets,
  type Size,
} from './camera.ts'
import { drawBobblehead, friendHead } from './bobblehead.ts'
import { hagyHead, type HagyLook } from './hagy-face.ts'

// ---------- What gets drawn ----------

export type BodyKind = 'player' | 'hagy' | 'opponent' | 'keeper'

/**
 * Something upright on the pitch. `pos` is its ground point (the feet). Hagy's head shows his
 * look; anyone else's shows `photo`, or a silhouette when it's `null` or left out.
 */
export type SceneItem =
  | { readonly kind: 'hagy'; readonly pos: Vec; readonly look: HagyLook }
  | { readonly kind: Exclude<BodyKind, 'hagy'>; readonly pos: Vec; readonly photo?: HTMLImageElement | null }
  | { readonly kind: 'ball'; readonly pos: Vec; readonly height?: number }

// ---------- Drawing sizes (metres; looks only, not physics) ----------

const LINE_WIDTH = 0.12
const STRIPES = 10
const GOAL_HEIGHT = 2
const BALL_RADIUS = 0.22
const SHADOW_RADIUS = 0.45
/** Sharper than 2x costs fill rate on cheap phones for little visible gain. */
const MAX_DPR = 2

const COLORS = {
  surround: '#2f7d3a',
  grass: '#3d9b48',
  grassDark: '#348a3e',
  line: 'rgba(255, 255, 255, 0.8)',
  net: 'rgba(255, 255, 255, 0.35)',
  netFloor: 'rgba(255, 255, 255, 0.12)',
  cone: 'rgba(255, 226, 92, 0.2)',
  coneEdge: 'rgba(255, 226, 92, 0.55)',
  post: '#f4f4f4',
  shadow: 'rgba(0, 0, 0, 0.25)',
  ball: '#ffffff',
  ballEdge: '#1d1d27',
}

const KIT: Record<BodyKind, string> = {
  player: '#2f6fd6',
  hagy: '#16161c',
  opponent: '#f08a24',
  keeper: '#9b59b6',
}

// ---------- Pure helpers ----------

export interface Backing {
  /** Canvas pixel size (the `width`/`height` attributes). */
  readonly width: number
  readonly height: number
  /** The ratio actually used, after the cap. */
  readonly dpr: number
}

/** The canvas pixel size for a CSS size at a device pixel ratio (capped at 2, at least 1 px). */
export function backingSize(css: Size, devicePixelRatio: number): Backing {
  const dpr = Math.min(MAX_DPR, devicePixelRatio > 0 ? devicePixelRatio : 1)
  return {
    width: Math.max(1, Math.round(css.width * dpr)),
    height: Math.max(1, Math.round(css.height * dpr)),
    dpr,
  }
}

/**
 * Far to near: smaller world y (the far touchline, top of the screen) first. A new array; equal
 * depths keep their order, so the result is stable frame to frame.
 */
export function byDepth<T extends { readonly pos: Vec }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => a.pos.y - b.pos.y)
}

/** A ground rect on screen. The projection has no rotation, so it stays an axis-aligned rect. */
export function rectToScreen(camera: Camera, r: Rect): { x: number; y: number; w: number; h: number } {
  const a = worldToScreen(camera, { x: r.minX, y: r.minY })
  const b = worldToScreen(camera, { x: r.maxX, y: r.maxY })
  return { x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y }
}

// ---------- The canvas ----------

export interface GameCanvas {
  readonly el: HTMLCanvasElement
  /** The camera for the current size; changes on resize. */
  camera(): Camera
  /** Called after every resize (the canvas is blank then; redraw). Returns an unsubscribe. */
  onResize(listener: () => void): () => void
  /**
   * `cone`: a ground outline in world metres (Hagy's vision cone), drawn on the pitch under everything upright.
   * `overlay`: drawn last, over everything, in CSS pixels through the camera.
   */
  draw(items: readonly SceneItem[], cone?: readonly Vec[], overlay?: Overlay): void
}

/** Something drawn over the whole scene (the particles). */
export type Overlay = (ctx: CanvasRenderingContext2D, camera: Camera, size: Size) => void

export function createCanvas(pitch: Pitch): GameCanvas {
  const el = document.createElement('canvas')
  el.className = 'pitch-canvas'
  const ctx = el.getContext('2d')!
  const probe = createInsetProbe()
  const listeners = new Set<() => void>()
  const ground = groundRect(pitch)

  let cssSize: Size = { width: 0, height: 0 }
  let dpr = 1
  let cam = fitCamera(cssSize, NO_INSETS, ground)

  const resize = () => {
    cssSize = { width: el.clientWidth, height: el.clientHeight }
    const backing = backingSize(cssSize, window.devicePixelRatio)
    dpr = backing.dpr
    if (el.width !== backing.width) el.width = backing.width
    if (el.height !== backing.height) el.height = backing.height
    cam = fitCamera(cssSize, probe.read(), ground)
    for (const listener of listeners) listener()
  }

  // Window size, rotation, and the device pixel ratio (browser zoom, another monitor).
  window.addEventListener('resize', resize)
  window.addEventListener('orientationchange', resize)
  const watchDpr = () => {
    matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`).addEventListener(
      'change',
      () => {
        resize()
        watchDpr()
      },
      { once: true },
    )
  }
  watchDpr()
  // The canvas has no size until it's in the page.
  requestAnimationFrame(resize)

  return {
    el,
    camera: () => cam,
    onResize(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    draw(items, cone = [], overlay) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      drawScene(ctx, cssSize, cam, pitch, items, cone)
      overlay?.(ctx, cam, cssSize)
    },
  }
}

/** Reads `env(safe-area-inset-*)` through a hidden element's padding. */
function createInsetProbe(): { read(): Insets } {
  const probe = document.createElement('div')
  probe.className = 'inset-probe'
  probe.setAttribute('aria-hidden', 'true')
  document.body.append(probe)
  return {
    read() {
      const s = getComputedStyle(probe)
      return {
        top: parseFloat(s.paddingTop) || 0,
        right: parseFloat(s.paddingRight) || 0,
        bottom: parseFloat(s.paddingBottom) || 0,
        left: parseFloat(s.paddingLeft) || 0,
      }
    },
  }
}

// ---------- Drawing ----------

type Ctx = CanvasRenderingContext2D

/** One upright thing in depth order: a scene item or a goal post. */
type Upright = { readonly pos: Vec; draw(): void }

function drawScene(
  ctx: Ctx,
  size: Size,
  cam: Camera,
  pitch: Pitch,
  items: readonly SceneItem[],
  cone: readonly Vec[],
) {
  drawGround(ctx, size, cam, pitch)
  drawCone(ctx, cam, pitch, cone)

  for (const item of items) drawShadow(ctx, cam, item)

  const [farPost, nearPost] = pitch.goal.posts
  const uprights: Upright[] = [
    { pos: farPost, draw: () => drawNetAndPost(ctx, cam, pitch, farPost) },
    { pos: nearPost, draw: () => drawPostAndCrossbar(ctx, cam, pitch, nearPost, farPost) },
    ...items.map((item) => ({ pos: item.pos, draw: () => drawItem(ctx, cam, item) })),
  ]
  for (const u of byDepth(uprights)) u.draw()
}

function drawGround(ctx: Ctx, size: Size, cam: Camera, pitch: Pitch) {
  ctx.fillStyle = COLORS.surround
  ctx.fillRect(0, 0, size.width, size.height)

  // Mowing stripes across the pitch, alternating along x.
  const b = pitch.bounds
  const stripe = pitch.length / STRIPES
  for (let i = 0; i < STRIPES; i++) {
    const r = rectToScreen(cam, { ...b, minX: b.minX + i * stripe, maxX: b.minX + (i + 1) * stripe })
    ctx.fillStyle = i % 2 === 0 ? COLORS.grass : COLORS.grassDark
    // A hair wider, so neighbouring stripes leave no seam.
    ctx.fillRect(r.x, r.y, r.w + 0.5, r.h)
  }

  // The net's floor, behind the goal line.
  const g = pitch.goal
  const floor = rectToScreen(cam, {
    minX: g.lineX,
    maxX: g.lineX + g.depth,
    minY: g.mouthMinY,
    maxY: g.mouthMaxY,
  })
  ctx.fillStyle = COLORS.netFloor
  ctx.fillRect(floor.x, floor.y, floor.w, floor.h)

  // Lines: the boundary, halfway line, centre circle and spot.
  ctx.strokeStyle = COLORS.line
  ctx.fillStyle = COLORS.line
  ctx.lineWidth = Math.max(1, LINE_WIDTH * cam.scale)
  const all = rectToScreen(cam, b)
  ctx.strokeRect(all.x, all.y, all.w, all.h)

  const top = worldToScreen(cam, { x: pitch.centre.x, y: b.minY })
  const bottom = worldToScreen(cam, { x: pitch.centre.x, y: b.maxY })
  ctx.beginPath()
  ctx.moveTo(top.x, top.y)
  ctx.lineTo(bottom.x, bottom.y)
  ctx.stroke()

  const c = worldToScreen(cam, pitch.centre)
  const r = pitch.centreCircleRadius * cam.scale
  ctx.beginPath()
  ctx.ellipse(c.x, c.y, r, r * cam.squash, 0, 0, Math.PI * 2)
  ctx.stroke()
  ctx.beginPath()
  ctx.ellipse(c.x, c.y, 2 * LINE_WIDTH * cam.scale, 2 * LINE_WIDTH * cam.scale * cam.squash, 0, 0, Math.PI * 2)
  ctx.fill()
}

/** A vision cone: a see-through wedge on the grass, kept inside the pitch's lines. */
function drawCone(ctx: Ctx, cam: Camera, pitch: Pitch, outline: readonly Vec[]) {
  if (outline.length < 3) return
  const area = rectToScreen(cam, pitch.bounds)
  ctx.save()
  ctx.beginPath()
  ctx.rect(area.x, area.y, area.w, area.h)
  ctx.clip()
  ctx.beginPath()
  outline.forEach((point, i) => {
    const p = worldToScreen(cam, point)
    if (i === 0) ctx.moveTo(p.x, p.y)
    else ctx.lineTo(p.x, p.y)
  })
  ctx.closePath()
  ctx.fillStyle = COLORS.cone
  ctx.fill()
  ctx.strokeStyle = COLORS.coneEdge
  ctx.lineWidth = Math.max(1, 0.06 * cam.scale)
  ctx.lineJoin = 'round'
  ctx.stroke()
  ctx.restore()
}

function drawShadow(ctx: Ctx, cam: Camera, item: SceneItem) {
  const p = worldToScreen(cam, item.pos)
  const r = (item.kind === 'ball' ? BALL_RADIUS : SHADOW_RADIUS) * cam.scale
  ctx.fillStyle = COLORS.shadow
  ctx.beginPath()
  ctx.ellipse(p.x, p.y, r, r * cam.squash, 0, 0, Math.PI * 2)
  ctx.fill()
}

function drawItem(ctx: Ctx, cam: Camera, item: SceneItem) {
  if (item.kind === 'ball') {
    drawBall(ctx, cam, item.pos, item.height ?? 0)
    return
  }
  const head = item.kind === 'hagy' ? hagyHead(item.look) : friendHead(item.photo ?? null)
  drawBobblehead(ctx, worldToScreen(cam, item.pos), cam.scale, KIT[item.kind], head)
}

function drawBall(ctx: Ctx, cam: Camera, pos: Vec, height: number) {
  const c = worldToScreen(cam, pos, height + BALL_RADIUS)
  ctx.fillStyle = COLORS.ball
  ctx.strokeStyle = COLORS.ballEdge
  ctx.lineWidth = Math.max(1, 0.04 * cam.scale)
  ctx.beginPath()
  ctx.arc(c.x, c.y, BALL_RADIUS * cam.scale, 0, Math.PI * 2)
  ctx.fill()
  ctx.stroke()
}

/** The net (back and roof, seen through) and the far post, drawn at the far post's depth. */
function drawNetAndPost(ctx: Ctx, cam: Camera, pitch: Pitch, farPost: Vec) {
  const g = pitch.goal
  const backX = g.lineX + g.depth
  const farTop = worldToScreen(cam, farPost, GOAL_HEIGHT)
  const nearTop = worldToScreen(cam, g.posts[1], GOAL_HEIGHT)
  const backFar = worldToScreen(cam, { x: backX, y: g.mouthMinY })
  const backNear = worldToScreen(cam, { x: backX, y: g.mouthMaxY })

  ctx.fillStyle = COLORS.net
  ctx.strokeStyle = COLORS.net
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(farTop.x, farTop.y)
  ctx.lineTo(nearTop.x, nearTop.y)
  ctx.lineTo(backNear.x, backNear.y)
  ctx.lineTo(backFar.x, backFar.y)
  ctx.closePath()
  ctx.globalAlpha = 0.5
  ctx.fill()
  ctx.globalAlpha = 1
  // A few strings across the net, from the crossbar down to the back.
  const strings = 6
  for (let i = 1; i < strings; i++) {
    const t = i / strings
    ctx.beginPath()
    ctx.moveTo(farTop.x + (nearTop.x - farTop.x) * t, farTop.y + (nearTop.y - farTop.y) * t)
    ctx.lineTo(backFar.x + (backNear.x - backFar.x) * t, backFar.y + (backNear.y - backFar.y) * t)
    ctx.stroke()
  }

  drawPost(ctx, cam, pitch, farPost)
}

/** The near post and the crossbar, drawn at the near post's depth so they cover the goal mouth. */
function drawPostAndCrossbar(ctx: Ctx, cam: Camera, pitch: Pitch, nearPost: Vec, farPost: Vec) {
  const a = worldToScreen(cam, farPost, GOAL_HEIGHT)
  const b = worldToScreen(cam, nearPost, GOAL_HEIGHT)
  ctx.strokeStyle = COLORS.post
  ctx.lineCap = 'round'
  ctx.lineWidth = Math.max(2, pitch.goal.postRadius * 2 * cam.scale)
  ctx.beginPath()
  ctx.moveTo(a.x, a.y)
  ctx.lineTo(b.x, b.y)
  ctx.stroke()
  drawPost(ctx, cam, pitch, nearPost)
}

function drawPost(ctx: Ctx, cam: Camera, pitch: Pitch, post: Vec) {
  const foot = worldToScreen(cam, post)
  const top = worldToScreen(cam, post, GOAL_HEIGHT)
  ctx.strokeStyle = COLORS.post
  ctx.lineCap = 'round'
  ctx.lineWidth = Math.max(2, pitch.goal.postRadius * 2 * cam.scale)
  ctx.beginPath()
  ctx.moveTo(foot.x, foot.y)
  ctx.lineTo(top.x, top.y)
  ctx.stroke()
}

// A bobblehead on the pitch: a big round face on a small drawn body. The face is a photo in a
// circle, or a drawn silhouette when there's no photo (or it never loaded), so the game is
// complete with no pictures at all. Hagy's head is drawn by `hagy-face.ts` on the same body.
//
// Sizes are in metres above the feet, turned into CSS pixels by the camera's scale (upright
// heights aren't squashed). `bobbleLayout` is pure and tested; the drawing is checked in the
// dev server.

import type { ScreenPoint } from './camera.ts'

// ---------- Sizes (metres; looks only, not physics) ----------

const LEG_HEIGHT = 0.32
const LEG_WIDTH = 0.12
const LEG_GAP = 0.08
const TORSO_WIDTH = 0.5
const TORSO_HEIGHT = 0.42
const ARM_LENGTH = 0.3
const ARM_WIDTH = 0.1
/** Big on purpose: the faces are the joke. */
const HEAD_RADIUS = 0.55
/** How far the head sinks into the torso (a share of its radius). */
const HEAD_SINK = 0.25

const COLORS = {
  ink: '#1d1d27',
  outline: 'rgba(0, 0, 0, 0.35)',
  legs: '#24242e',
  skin: '#f0c38e',
  disc: '#cfd6e0',
  figure: '#8a94a6',
}

// ---------- Layout ----------

export interface ScreenRect {
  readonly x: number
  readonly y: number
  readonly w: number
  readonly h: number
}

export interface BobbleLayout {
  readonly head: ScreenPoint
  readonly headRadius: number
  readonly torso: ScreenRect
  /** Left then right, as seen on screen. */
  readonly legs: readonly [ScreenRect, ScreenRect]
}

/** Where each part goes for a body standing at `feet` (on screen), at `scale` CSS px per metre. */
export function bobbleLayout(feet: ScreenPoint, scale: number): BobbleLayout {
  const s = Math.max(0, scale)
  const legW = LEG_WIDTH * s
  const legH = LEG_HEIGHT * s
  const gap = LEG_GAP * s
  const legY = feet.y - legH
  const torsoTop = feet.y - (LEG_HEIGHT + TORSO_HEIGHT) * s
  const headRadius = HEAD_RADIUS * s
  return {
    head: { x: feet.x, y: torsoTop - headRadius * (1 - HEAD_SINK) },
    headRadius,
    torso: { x: feet.x - (TORSO_WIDTH * s) / 2, y: torsoTop, w: TORSO_WIDTH * s, h: TORSO_HEIGHT * s },
    legs: [
      { x: feet.x - gap / 2 - legW, y: legY, w: legW, h: legH },
      { x: feet.x + gap / 2, y: legY, w: legW, h: legH },
    ],
  }
}

// ---------- Drawing ----------

type Ctx = CanvasRenderingContext2D

/** Draws a head with its centre at `head` and the given radius (CSS px). */
export type DrawHead = (ctx: Ctx, head: ScreenPoint, radius: number) => void

/** A small body in its kit colour at `feet`, then the big head on top (`drawHead`). */
export function drawBobblehead(ctx: Ctx, feet: ScreenPoint, scale: number, kit: string, drawHead: DrawHead): void {
  const l = bobbleLayout(feet, scale)
  ctx.save()
  ctx.lineWidth = Math.max(1, 0.04 * scale)
  ctx.strokeStyle = COLORS.outline
  ctx.lineCap = 'round'

  ctx.fillStyle = COLORS.legs
  for (const leg of l.legs) {
    ctx.beginPath()
    ctx.roundRect(leg.x, leg.y, leg.w, leg.h, leg.w / 2)
    ctx.fill()
  }

  // Arms: short skin-coloured stubs out of the shoulders, under the torso's edge.
  const t = l.torso
  ctx.strokeStyle = COLORS.skin
  ctx.lineWidth = Math.max(1, ARM_WIDTH * scale)
  ctx.beginPath()
  ctx.moveTo(t.x + t.w * 0.15, t.y + t.h * 0.25)
  ctx.lineTo(t.x - ARM_LENGTH * scale * 0.45, t.y + t.h * 0.25 + ARM_LENGTH * scale * 0.85)
  ctx.moveTo(t.x + t.w * 0.85, t.y + t.h * 0.25)
  ctx.lineTo(t.x + t.w + ARM_LENGTH * scale * 0.45, t.y + t.h * 0.25 + ARM_LENGTH * scale * 0.85)
  ctx.stroke()

  ctx.fillStyle = kit
  ctx.strokeStyle = COLORS.outline
  ctx.lineWidth = Math.max(1, 0.04 * scale)
  ctx.beginPath()
  ctx.roundRect(t.x, t.y, t.w, t.h, t.w * 0.3)
  ctx.fill()
  ctx.stroke()
  ctx.restore()

  drawHead(ctx, l.head, l.headRadius)
}

/** A friend's head: the photo in a circle if it has loaded, otherwise the silhouette. */
export function friendHead(photo: HTMLImageElement | null): DrawHead {
  return (ctx, head, radius) => {
    if (photo !== null) drawPhotoOval(ctx, photo, head.x, head.y, radius, radius)
    else drawSilhouette(ctx, head, radius)
  }
}

/**
 * A photo filling an oval (centre and radii in CSS px), cropped like CSS `object-fit: cover`,
 * with a thin dark ring so it reads on the grass.
 */
export function drawPhotoOval(ctx: Ctx, img: HTMLImageElement, cx: number, cy: number, rx: number, ry: number): void {
  if (rx <= 0 || ry <= 0) return
  ctx.save()
  ctx.beginPath()
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2)
  ctx.save()
  ctx.clip()
  const w = img.naturalWidth || 1
  const h = img.naturalHeight || 1
  const cover = Math.max((2 * rx) / w, (2 * ry) / h)
  ctx.drawImage(img, cx - (w * cover) / 2, cy - (h * cover) / 2, w * cover, h * cover)
  ctx.restore()
  ctx.strokeStyle = COLORS.ink
  ctx.lineWidth = Math.max(1, Math.min(rx, ry) * 0.06)
  ctx.stroke()
  ctx.restore()
}

/** No photo: a pale disc with a plain head-and-shoulders figure in it. */
function drawSilhouette(ctx: Ctx, head: ScreenPoint, r: number): void {
  if (r <= 0) return
  ctx.save()
  ctx.beginPath()
  ctx.arc(head.x, head.y, r, 0, Math.PI * 2)
  ctx.fillStyle = COLORS.disc
  ctx.fill()
  ctx.save()
  ctx.clip()
  ctx.fillStyle = COLORS.figure
  ctx.beginPath()
  ctx.arc(head.x, head.y - r * 0.15, r * 0.38, 0, Math.PI * 2)
  ctx.fill()
  ctx.beginPath()
  ctx.ellipse(head.x, head.y + r * 0.85, r * 0.72, r * 0.55, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
  ctx.strokeStyle = COLORS.outline
  ctx.lineWidth = Math.max(1, r * 0.08)
  ctx.stroke()
  ctx.restore()
}

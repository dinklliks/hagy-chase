// A pure 3/4 camera: the pitch seen from above at a slant. World x maps straight to screen x;
// world y (across the pitch) is squashed, so the far touchline is near the top of the screen.
// Upright things (bodies, heads) are drawn at full scale above their ground point. Screen
// coordinates are CSS pixels from the top-left of the viewport.

import type { Rect } from '../game/pitch.ts'
import type { Vec } from '../game/types.ts'

/** A point on the screen, in CSS pixels. */
export interface ScreenPoint {
  readonly x: number
  readonly y: number
}

export interface Size {
  readonly width: number
  readonly height: number
}

/** The `env(safe-area-inset-*)` values, in CSS pixels. */
export interface Insets {
  readonly top: number
  readonly right: number
  readonly bottom: number
  readonly left: number
}

export const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 }

export interface ViewOptions {
  /** Screen height of one metre across the pitch, relative to one metre along it (0..1]. */
  readonly squash: number
  /** Metres of room kept around the ground on every side. */
  readonly margin: number
  /** Metres of height kept above the far edge, so heads on the far touchline stay on screen. */
  readonly headroom: number
}

export const DEFAULT_VIEW: ViewOptions = { squash: 0.6, margin: 1, headroom: 2 }

export interface Camera {
  /** CSS pixels per metre along x (and for upright heights). */
  readonly scale: number
  /** See `ViewOptions.squash`. */
  readonly squash: number
  /** Screen position of the world origin. */
  readonly originX: number
  readonly originY: number
}

/** Keeps the inverse finite when the viewport is momentarily empty (a hidden tab, mid-rotation). */
const MIN_SCALE = 1e-3

/**
 * The camera that fits `area` (plus margins and headroom) as large as possible inside the
 * viewport minus the safe-area insets, centred in what's left.
 */
export function fitCamera(
  viewport: Size,
  insets: Insets,
  area: Rect,
  view: ViewOptions = DEFAULT_VIEW,
): Camera {
  const availW = viewport.width - insets.left - insets.right
  const availH = viewport.height - insets.top - insets.bottom

  const minX = area.minX - view.margin
  const maxX = area.maxX + view.margin
  const minY = area.minY - view.margin
  const maxY = area.maxY + view.margin
  const worldW = maxX - minX
  // In "metres of screen height": the squashed ground plus the upright headroom.
  const worldH = (maxY - minY) * view.squash + view.headroom

  const scale = Math.max(MIN_SCALE, Math.min(availW / worldW, availH / worldH))

  const left = insets.left + (availW - worldW * scale) / 2
  const top = insets.top + (availH - worldH * scale) / 2 + view.headroom * scale
  return {
    scale,
    squash: view.squash,
    originX: left - minX * scale,
    originY: top - minY * view.squash * scale,
  }
}

/** Where a world point, `height` metres above the ground, is drawn. */
export function worldToScreen(camera: Camera, p: Vec, height = 0): ScreenPoint {
  return {
    x: camera.originX + p.x * camera.scale,
    y: camera.originY + (p.y * camera.squash - height) * camera.scale,
  }
}

/** The ground point under a screen point (the inverse of `worldToScreen` at height 0). */
export function screenToWorld(camera: Camera, s: ScreenPoint): Vec {
  return {
    x: (s.x - camera.originX) / camera.scale,
    y: (s.y - camera.originY) / (camera.scale * camera.squash),
  }
}

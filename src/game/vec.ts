// 2D vector helpers. Every function is pure and returns a new vector; none mutates its input.

import type { Vec } from './types.ts'

/** The zero vector. */
export const ZERO: Vec = { x: 0, y: 0 }

export function vec(x: number, y: number): Vec {
  return { x, y }
}

export function add(a: Vec, b: Vec): Vec {
  return { x: a.x + b.x, y: a.y + b.y }
}

export function sub(a: Vec, b: Vec): Vec {
  return { x: a.x - b.x, y: a.y - b.y }
}

export function scale(v: Vec, k: number): Vec {
  return { x: v.x * k, y: v.y * k }
}

export function length(v: Vec): number {
  return Math.hypot(v.x, v.y)
}

/** `v` with length 1, in the same direction. The zero vector stays zero (it has no direction). */
export function normalize(v: Vec): Vec {
  const len = length(v)
  return len === 0 ? ZERO : { x: v.x / len, y: v.y / len }
}

/** `v` shortened to at most `max` long, same direction. Shorter vectors are returned unchanged. */
export function clampLength(v: Vec, max: number): Vec {
  const len = length(v)
  if (len <= max) return v
  if (max <= 0) return ZERO
  return scale(v, max / len)
}

/** Direction of `v` in radians, from the +x axis toward +y, in (-π, π]. Zero for the zero vector. */
export function angle(v: Vec): number {
  return Math.atan2(v.y, v.x)
}

/** `v` turned by `radians` (positive turns +x toward +y). Length is kept. */
export function rotate(v: Vec, radians: number): Vec {
  const cos = Math.cos(radians)
  const sin = Math.sin(radians)
  return { x: v.x * cos - v.y * sin, y: v.x * sin + v.y * cos }
}

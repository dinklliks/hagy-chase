// Vision cones: a wedge on the ground from someone's feet, centred on where he faces. A tackle
// inside Hagy's cone is a foul he sees (a yellow); outside it, he missed it. The linesman's
// smaller cone (task 25) is the same shape with its own numbers. Pure.

import { CONE_DEPTH, CONE_WIDTH } from './tuning.ts'
import type { Vec } from './types.ts'
import { add, length, normalize, rotate, scale, sub } from './vec.ts'

/** A cone's size, so the linesman and later tuning can pass their own. */
export interface ConeTuning {
  /** Edge to edge, in radians (0..2π). */
  readonly width: number
  /** How far from the apex it reaches, in metres. */
  readonly depth: number
}

export const CONE_TUNING: ConeTuning = { width: CONE_WIDTH, depth: CONE_DEPTH }

export interface Cone extends ConeTuning {
  /** Where it starts: the watcher's feet. */
  readonly apex: Vec
  /** Its centre line, length 1. */
  readonly facing: Vec
}

/** Where a body's cone points: the way it faces (kept while it stands), length 1; +x if it has none. */
export function coneFacing(body: { readonly facing: Vec }): Vec {
  const dir = normalize(body.facing)
  return length(dir) === 0 ? { x: 1, y: 0 } : dir
}

/** The cone a body sees: from its feet, the way it faces. */
export function coneOf(body: { readonly pos: Vec; readonly facing: Vec }, tuning: ConeTuning = CONE_TUNING): Cone {
  return { apex: body.pos, facing: coneFacing(body), width: tuning.width, depth: tuning.depth }
}

/**
 * Whether `point` is inside the cone: no further than `depth` from the apex, and no more than
 * half the `width` off its centre line. The apex itself is inside.
 */
export function inCone(cone: Cone, point: Vec): boolean {
  const to = sub(point, cone.apex)
  const distance = length(to)
  if (distance > cone.depth) return false
  if (distance === 0) return true
  const half = Math.min(Math.PI, Math.max(0, cone.width / 2))
  const cos = (to.x * cone.facing.x + to.y * cone.facing.y) / (distance * length(cone.facing))
  return cos >= Math.cos(half)
}

/**
 * The cone's outline on the ground, for drawing: the apex, then `segments + 1` points along its
 * far arc from one edge to the other (turning +x toward +y).
 */
export function coneOutline(cone: Cone, segments: number = 16): Vec[] {
  const n = Math.max(1, Math.floor(segments))
  const half = Math.min(Math.PI, Math.max(0, cone.width / 2))
  const reach = scale(normalize(cone.facing), cone.depth)
  const points: Vec[] = [cone.apex]
  for (let i = 0; i <= n; i++) {
    points.push(add(cone.apex, rotate(reach, -half + (2 * half * i) / n)))
  }
  return points
}

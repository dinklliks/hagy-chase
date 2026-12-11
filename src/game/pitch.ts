// The pitch in world coordinates (metres). The origin is the centre spot; x runs along the pitch
// toward the one goal you attack (at +x), y runs across it (+y is the near touchline, at the
// bottom of the screen). There is only one goal: opponents dribble and pass but never score.

import type { Vec } from './types.ts'
import {
  CENTRE_CIRCLE_RADIUS,
  GOAL_DEPTH,
  GOAL_WIDTH,
  PITCH_LENGTH,
  PITCH_WIDTH,
  POST_RADIUS,
} from './tuning.ts'

/** An axis-aligned rectangle in metres. */
export interface Rect {
  readonly minX: number
  readonly maxX: number
  readonly minY: number
  readonly maxY: number
}

export interface Goal {
  /** x of the goal line (the right end of the pitch). */
  readonly lineX: number
  /** The mouth along the goal line, between the posts' inner edges. */
  readonly mouthMinY: number
  readonly mouthMaxY: number
  /** How far the net reaches behind the line. */
  readonly depth: number
  /** Post centres: the far post (smaller y), then the near post. */
  readonly posts: readonly [Vec, Vec]
  readonly postRadius: number
}

export interface Pitch {
  readonly length: number
  readonly width: number
  /** The touchlines and goal lines; the playing area. */
  readonly bounds: Rect
  readonly centre: Vec
  readonly centreCircleRadius: number
  /** The goal to attack. */
  readonly goal: Goal
}

export function createPitch(
  length = PITCH_LENGTH,
  width = PITCH_WIDTH,
  goalWidth = GOAL_WIDTH,
  goalDepth = GOAL_DEPTH,
  postRadius = POST_RADIUS,
  centreCircleRadius = CENTRE_CIRCLE_RADIUS,
): Pitch {
  const halfL = length / 2
  const halfW = width / 2
  const halfGoal = goalWidth / 2
  return {
    length,
    width,
    bounds: { minX: -halfL, maxX: halfL, minY: -halfW, maxY: halfW },
    centre: { x: 0, y: 0 },
    centreCircleRadius,
    goal: {
      lineX: halfL,
      mouthMinY: -halfGoal,
      mouthMaxY: halfGoal,
      depth: goalDepth,
      posts: [
        { x: halfL, y: -halfGoal - postRadius },
        { x: halfL, y: halfGoal + postRadius },
      ],
      postRadius,
    },
  }
}

/** The game's pitch, from `tuning.ts`. */
export const PITCH: Pitch = createPitch()

/** Whether `p` is on the playing area (lines included). */
export function inBounds(pitch: Pitch, p: Vec): boolean {
  const b = pitch.bounds
  return p.x >= b.minX && p.x <= b.maxX && p.y >= b.minY && p.y <= b.maxY
}

/** Everything that gets drawn on the ground: the bounds plus the net behind the goal line. */
export function groundRect(pitch: Pitch): Rect {
  const b = pitch.bounds
  return { ...b, maxX: pitch.goal.lineX + pitch.goal.depth }
}

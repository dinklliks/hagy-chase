// Fixed sub-steps: splits a frame's time into whole SUBSTEP-long physics steps and carries the
// rest to the next frame, so the simulation runs at the same rate whatever the frame rate.

import type { Ms } from './types.ts'

export interface SubSteps {
  /** How many whole sub-steps to run this frame. */
  steps: number
  /** Time left over, carried into the next frame. Always in [0, step). */
  leftover: Ms
}

/** Slack for float error, so 50 ms is 6 steps of 1000/120 ms and not 5 plus a whole step left over. */
const EPSILON = 1e-9

/**
 * The sub-steps for a frame of `dt`, with `carry` left over from the last frame. With `carry`
 * below `step` (as `leftover` always is), a frame of `MAX_FRAME_STEP` runs at most 6 sub-steps.
 */
export function fixedSteps(carry: Ms, dt: Ms, step: Ms): SubSteps {
  const total = Math.max(0, carry + dt)
  const steps = Math.floor(total / step + EPSILON)
  return { steps, leftover: Math.max(0, total - steps * step) }
}

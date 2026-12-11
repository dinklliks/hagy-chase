// Touch input for phones: a floating joystick on the left half, a kick button and a "חאגאי"
// button on the right. Pure (screen points in, actions out, no DOM), so tests run in plain Node;
// `ui/controls.ts` draws the controls and feeds this from pointer events.
//
// Each finger's role is picked once, where it lands, and kept until it lifts: a stick thumb that
// slides over the kick button is still the stick, and a kick finger sliding left never steers.

import { STICK_DEAD_ZONE, STICK_MAX_RADIUS } from '../game/tuning.ts'
import type { InputAction, Vec } from '../game/types.ts'
import { ZERO, add, clampLength, length, scale, sub } from '../game/vec.ts'

/** A point on the screen, in CSS px (y grows downwards). */
export type Point = Vec

export interface Circle {
  readonly x: number
  readonly y: number
  readonly r: number
}

/** Where the controls are on the screen right now (they move on resize). */
export interface PadLayout {
  /** Screen width: a finger landing left of `width / 2` (and not on a button) is the stick. */
  readonly width: number
  /** The kick button's hit circle (already grown by the slop). */
  readonly kick: Circle
  /** The "חאגאי" button's hit circle. */
  readonly hagy: Circle
}

/** What a finger does. `none`: it landed nowhere useful, or a pause locked it; it sends nothing until it lifts. */
export type Role = 'stick' | 'kick' | 'hagy' | 'none'

/** The role for a finger landing at `p`. The buttons win over the left half, so a button never steers. */
export function roleAt(layout: PadLayout, p: Point): Role {
  if (inCircle(layout.kick, p)) return 'kick'
  if (inCircle(layout.hagy, p)) return 'hagy'
  return p.x < layout.width / 2 ? 'stick' : 'none'
}

function inCircle(c: Circle, p: Point): boolean {
  return Math.hypot(p.x - c.x, p.y - c.y) <= c.r
}

export interface StickOptions {
  deadZone: number
  maxRadius: number
}

const DEFAULT_STICK: StickOptions = { deadZone: STICK_DEAD_ZONE, maxRadius: STICK_MAX_RADIUS }

/**
 * The run direction for a thumb `offset` from where it landed: zero inside the dead zone, then
 * growing to length 1 at the max radius (and staying 1 beyond it). Screen right is toward the
 * goal (+x) and screen down is the near touchline (+y), as with the keys.
 */
export function stickVector(offset: Vec, options: StickOptions = DEFAULT_STICK): Vec {
  const len = length(offset)
  if (len <= options.deadZone) return ZERO
  const strength = Math.min(1, (len - options.deadZone) / (options.maxRadius - options.deadZone))
  return scale(offset, strength / len)
}

/** What `ui/controls.ts` draws. */
export interface PadView {
  /** The live stick: its centre (where the thumb landed) and the knob, kept within the ring. `null`: no stick. */
  readonly stick: { readonly centre: Point; readonly knob: Point } | null
  /** The kick button is held. */
  readonly kick: boolean
  /** The "חאגאי" button is held. */
  readonly hagy: boolean
  /** The direction the stick sends now (zero with no stick). */
  readonly vector: Vec
}

export interface Pointers {
  /**
   * A finger goes down at `p`; its role comes from `layout`. Only one stick, one kick finger
   * and one "חאגאי" finger at a time: a second finger for a role already taken does nothing.
   * The stick sends nothing until the thumb leaves the dead zone. Kick sends `kickStart`,
   * "חאגאי" sends `hagy`.
   */
  down(id: number, p: Point, layout: PadLayout): InputAction[]
  /** It moves. Only the stick reacts: a `move` when the direction changes. */
  move(id: number, p: Point): InputAction[]
  /**
   * It lifts, or the browser took it away (`pointercancel`): the stick stops (`move` zero if it
   * was moving), the kick finger sends `kickEnd`.
   */
  up(id: number): InputAction[]
  /**
   * Forget every role (pause; the loop's `releaseAll` already stopped the run and dropped the
   * kick). Sends nothing. Fingers still down are locked until they lift: they send nothing,
   * and a new finger works at once.
   */
  clear(): void
  /** Whether this finger is being followed (a down was seen and no up yet). */
  tracking(id: number): boolean
  view(): PadView
}

interface Finger {
  role: Role
  /** Stick only: where the thumb landed, and where it is now. */
  centre: Point
  at: Point
}

export function createPointers(options: StickOptions = DEFAULT_STICK): Pointers {
  const fingers = new Map<number, Finger>()

  function holder(role: Role): Finger | undefined {
    for (const f of fingers.values()) if (f.role === role) return f
    return undefined
  }

  function currentVector(): Vec {
    const stick = holder('stick')
    return stick === undefined ? ZERO : stickVector(sub(stick.at, stick.centre), options)
  }

  /** A `move` if the stick's direction is no longer `before`. */
  function moved(before: Vec): InputAction[] {
    const after = currentVector()
    return after.x === before.x && after.y === before.y ? [] : [{ type: 'move', vector: after }]
  }

  return {
    down(id, p, layout) {
      if (fingers.has(id)) return []
      let role = roleAt(layout, p)
      if (role !== 'none' && holder(role) !== undefined) role = 'none'
      fingers.set(id, { role, centre: p, at: p })
      if (role === 'kick') return [{ type: 'kickStart' }]
      if (role === 'hagy') return [{ type: 'hagy' }]
      return []
    },

    move(id, p) {
      const f = fingers.get(id)
      if (f === undefined || f.role !== 'stick') return []
      const before = currentVector()
      f.at = p
      return moved(before)
    },

    up(id) {
      const f = fingers.get(id)
      if (f === undefined) return []
      const before = currentVector()
      fingers.delete(id)
      if (f.role === 'kick') return [{ type: 'kickEnd' }]
      if (f.role === 'stick') return moved(before)
      return []
    },

    clear() {
      for (const f of fingers.values()) f.role = 'none'
    },

    tracking: (id) => fingers.has(id),

    view() {
      const stick = holder('stick')
      return {
        stick:
          stick === undefined
            ? null
            : {
                centre: stick.centre,
                knob: add(stick.centre, clampLength(sub(stick.at, stick.centre), options.maxRadius)),
              },
        kick: holder('kick') !== undefined,
        hagy: holder('hagy') !== undefined,
        vector: currentVector(),
      }
    },
  }
}

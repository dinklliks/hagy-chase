import { describe, expect, it } from 'vitest'
import { createPointers, roleAt, stickVector } from '../src/input/pointers.ts'
import type { PadLayout } from '../src/input/pointers.ts'
import type { InputAction, Vec } from '../src/game/types.ts'

/** An 800 x 400 landscape screen: kick bottom right, "חאגאי" above and left of it. */
const LAYOUT: PadLayout = {
  width: 800,
  kick: { x: 720, y: 320, r: 60 },
  hagy: { x: 600, y: 250, r: 45 },
}

const OPTS = { deadZone: 8, maxRadius: 56 }

const p = (x: number, y: number): Vec => ({ x, y })

function moveVec(actions: InputAction[]): Vec {
  expect(actions).toHaveLength(1)
  expect(actions[0].type).toBe('move')
  return (actions[0] as Extract<InputAction, { type: 'move' }>).vector
}

describe('roleAt', () => {
  it('left half is the stick, the buttons are themselves, the rest of the right half is nothing', () => {
    expect(roleAt(LAYOUT, p(100, 300))).toBe('stick')
    expect(roleAt(LAYOUT, p(399, 10))).toBe('stick')
    expect(roleAt(LAYOUT, p(720, 320))).toBe('kick')
    expect(roleAt(LAYOUT, p(600, 250))).toBe('hagy')
    expect(roleAt(LAYOUT, p(500, 50))).toBe('none')
  })

  it('a button reaching into the left half wins over the stick', () => {
    const narrow: PadLayout = { ...LAYOUT, width: 300 }
    expect(roleAt(narrow, p(130, 50))).toBe('stick')
    expect(roleAt({ ...narrow, hagy: { x: 130, y: 50, r: 40 } }, p(130, 50))).toBe('hagy')
  })
})

describe('stickVector', () => {
  it('is zero inside the dead zone', () => {
    expect(stickVector(p(0, 0), OPTS)).toEqual({ x: 0, y: 0 })
    expect(stickVector(p(5, -6), OPTS)).toEqual({ x: 0, y: 0 })
  })

  it('grows from the dead zone to length 1 at the max radius, and stays 1 beyond', () => {
    expect(stickVector(p(32, 0), OPTS).x).toBeCloseTo(0.5)
    expect(stickVector(p(56, 0), OPTS)).toEqual({ x: 1, y: 0 })
    const far = stickVector(p(-300, 400), OPTS)
    expect(far.x).toBeCloseTo(-0.6)
    expect(far.y).toBeCloseTo(0.8)
  })

  it('keeps the direction: screen down is +y, screen right is +x', () => {
    const v = stickVector(p(0, 100), OPTS)
    expect(v).toEqual({ x: 0, y: 1 })
  })
})

describe('createPointers', () => {
  it('a stick sends nothing on landing, then the direction as it changes, and zero on lift', () => {
    const pad = createPointers(OPTS)
    expect(pad.down(1, p(150, 300), LAYOUT)).toEqual([])
    expect(pad.move(1, p(154, 300))).toEqual([])
    expect(moveVec(pad.move(1, p(250, 300)))).toEqual({ x: 1, y: 0 })
    expect(pad.move(1, p(300, 300))).toEqual([])
    expect(moveVec(pad.move(1, p(150, 200)))).toEqual({ x: 0, y: -1 })
    expect(pad.up(1)).toEqual([{ type: 'move', vector: { x: 0, y: 0 } }])
  })

  it('a stick lifted inside the dead zone sends nothing', () => {
    const pad = createPointers(OPTS)
    pad.down(1, p(150, 300), LAYOUT)
    pad.move(1, p(153, 302))
    expect(pad.up(1)).toEqual([])
  })

  it('kick down starts a kick and up ends it; "חאגאי" sends on down only', () => {
    const pad = createPointers(OPTS)
    expect(pad.down(1, p(720, 320), LAYOUT)).toEqual([{ type: 'kickStart' }])
    expect(pad.up(1)).toEqual([{ type: 'kickEnd' }])
    expect(pad.down(2, p(600, 250), LAYOUT)).toEqual([{ type: 'hagy' }])
    expect(pad.up(2)).toEqual([])
  })

  it('two fingers at once: run with the stick while charging a kick', () => {
    const pad = createPointers(OPTS)
    pad.down(1, p(150, 300), LAYOUT)
    expect(pad.down(2, p(700, 330), LAYOUT)).toEqual([{ type: 'kickStart' }])
    expect(moveVec(pad.move(1, p(150, 400)))).toEqual({ x: 0, y: 1 })
    expect(pad.view()).toMatchObject({ kick: true, hagy: false, vector: { x: 0, y: 1 } })
    expect(pad.up(2)).toEqual([{ type: 'kickEnd' }])
    expect(pad.view().vector).toEqual({ x: 0, y: 1 })
    expect(pad.up(1)).toEqual([{ type: 'move', vector: { x: 0, y: 0 } }])
  })

  it('a second finger for a role already taken does nothing', () => {
    const pad = createPointers(OPTS)
    pad.down(1, p(150, 300), LAYOUT)
    expect(pad.down(2, p(50, 50), LAYOUT)).toEqual([])
    expect(pad.move(2, p(300, 50))).toEqual([])
    expect(pad.up(2)).toEqual([])
    expect(pad.view().stick?.centre).toEqual({ x: 150, y: 300 })

    pad.down(3, p(720, 320), LAYOUT)
    expect(pad.down(4, p(730, 330), LAYOUT)).toEqual([])
    expect(pad.up(4)).toEqual([])
    expect(pad.up(3)).toEqual([{ type: 'kickEnd' }])
  })

  it('a slide across keeps the role it landed with', () => {
    const pad = createPointers(OPTS)
    // The stick thumb slides over the kick button: still the stick, no kick.
    pad.down(1, p(380, 320), LAYOUT)
    expect(moveVec(pad.move(1, p(720, 320)))).toEqual({ x: 1, y: 0 })
    expect(pad.view().kick).toBe(false)
    // The kick finger slides into the left half: never steers.
    pad.down(2, p(720, 320), LAYOUT)
    expect(pad.move(2, p(100, 100))).toEqual([])
    expect(pad.view().vector).toEqual({ x: 1, y: 0 })
    expect(pad.up(2)).toEqual([{ type: 'kickEnd' }])
    expect(pad.up(1)).toEqual([{ type: 'move', vector: { x: 0, y: 0 } }])
  })

  it('after a pause, fingers still down are locked until they lift; new fingers work at once', () => {
    const pad = createPointers(OPTS)
    pad.down(1, p(150, 300), LAYOUT)
    pad.move(1, p(250, 300))
    pad.down(2, p(720, 320), LAYOUT)

    pad.clear()
    expect(pad.view()).toEqual({ stick: null, kick: false, hagy: false, vector: { x: 0, y: 0 } })
    expect(pad.move(1, p(150, 200))).toEqual([])
    expect(pad.up(2)).toEqual([])
    expect(pad.tracking(1)).toBe(true)

    // A new kick finger works while the locked stick thumb is still down...
    expect(pad.down(3, p(720, 320), LAYOUT)).toEqual([{ type: 'kickStart' }])
    // ...and so does a new stick thumb: the locked one doesn't hold the role.
    pad.down(4, p(100, 100), LAYOUT)
    expect(moveVec(pad.move(4, p(100, 0)))).toEqual({ x: 0, y: -1 })

    // The locked thumb lifts quietly; once lifted, its id works afresh.
    expect(pad.up(1)).toEqual([])
    expect(pad.tracking(1)).toBe(false)
    expect(pad.down(1, p(600, 250), LAYOUT)).toEqual([{ type: 'hagy' }])
  })

  it('a down it already follows, and moves or ups it never saw, send nothing', () => {
    const pad = createPointers(OPTS)
    expect(pad.move(9, p(10, 10))).toEqual([])
    expect(pad.up(9)).toEqual([])
    pad.down(1, p(720, 320), LAYOUT)
    expect(pad.down(1, p(720, 320), LAYOUT)).toEqual([])
  })

  it('view: the knob follows the thumb but stays on the ring', () => {
    const pad = createPointers(OPTS)
    expect(pad.view().stick).toBeNull()
    pad.down(1, p(150, 300), LAYOUT)
    pad.move(1, p(170, 300))
    expect(pad.view().stick).toEqual({ centre: { x: 150, y: 300 }, knob: { x: 170, y: 300 } })
    pad.move(1, p(150, 0))
    expect(pad.view().stick).toEqual({ centre: { x: 150, y: 300 }, knob: { x: 150, y: 244 } })
  })
})

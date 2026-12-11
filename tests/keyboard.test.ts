import { describe, expect, it } from 'vitest'
import { bindKeyboard, createKeyboard, isGameKey, moveVector } from '../src/input/keyboard.ts'
import type { KeyEventLike, KeyTarget } from '../src/input/keyboard.ts'
import type { InputAction } from '../src/game/types.ts'

function key(code: string, over: Partial<KeyEventLike> = {}) {
  let prevented = false
  const event: KeyEventLike = {
    code,
    repeat: false,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    preventDefault: () => {
      prevented = true
    },
    ...over,
  }
  return { event, prevented: () => prevented }
}

const D = Math.SQRT1_2

describe('moveVector', () => {
  it('is zero with nothing held', () => {
    expect(moveVector(new Set())).toEqual({ x: 0, y: 0 })
  })

  it('WASD and arrows point the same way: right is toward the goal, down the near touchline', () => {
    expect(moveVector(new Set(['KeyD']))).toEqual({ x: 1, y: 0 })
    expect(moveVector(new Set(['ArrowRight']))).toEqual({ x: 1, y: 0 })
    expect(moveVector(new Set(['KeyA']))).toEqual({ x: -1, y: 0 })
    expect(moveVector(new Set(['ArrowLeft']))).toEqual({ x: -1, y: 0 })
    expect(moveVector(new Set(['KeyW']))).toEqual({ x: 0, y: -1 })
    expect(moveVector(new Set(['ArrowUp']))).toEqual({ x: 0, y: -1 })
    expect(moveVector(new Set(['KeyS']))).toEqual({ x: 0, y: 1 })
    expect(moveVector(new Set(['ArrowDown']))).toEqual({ x: 0, y: 1 })
  })

  it('normalizes diagonals', () => {
    const v = moveVector(new Set(['KeyW', 'KeyD']))
    expect(v.x).toBeCloseTo(D)
    expect(v.y).toBeCloseTo(-D)
    expect(Math.hypot(v.x, v.y)).toBeCloseTo(1)
  })

  it('two keys for one direction are no faster, and opposite keys cancel', () => {
    expect(moveVector(new Set(['KeyW', 'ArrowUp']))).toEqual({ x: 0, y: -1 })
    expect(moveVector(new Set(['KeyA', 'KeyD'])).x).toBe(0)
    expect(moveVector(new Set(['KeyA', 'ArrowRight', 'KeyS']))).toEqual({ x: 0, y: 1 })
  })

  it('ignores keys that are not run keys', () => {
    expect(moveVector(new Set(['Space', 'KeyE', 'KeyD']))).toEqual({ x: 1, y: 0 })
  })
})

describe('createKeyboard', () => {
  it('Space down starts a kick, Space up ends it', () => {
    const kb = createKeyboard()
    expect(kb.key('down', key('Space').event)).toEqual([{ type: 'kickStart' }])
    expect(kb.key('up', key('Space').event)).toEqual([{ type: 'kickEnd' }])
  })

  it('E sends "hagy" on down only, by physical key', () => {
    const kb = createKeyboard()
    expect(kb.key('down', key('KeyE').event)).toEqual([{ type: 'hagy' }])
    expect(kb.key('up', key('KeyE').event)).toEqual([])
  })

  it('run keys send the held direction as it changes', () => {
    const kb = createKeyboard()
    expect(kb.key('down', key('KeyD').event)).toEqual([{ type: 'move', vector: { x: 1, y: 0 } }])
    const diag = kb.key('down', key('ArrowDown').event)
    expect(diag).toHaveLength(1)
    const v = (diag[0] as Extract<InputAction, { type: 'move' }>).vector
    expect(v.x).toBeCloseTo(D)
    expect(v.y).toBeCloseTo(D)
    expect(kb.key('up', key('KeyD').event)).toEqual([{ type: 'move', vector: { x: 0, y: 1 } }])
    expect(kb.key('up', key('ArrowDown').event)).toEqual([{ type: 'move', vector: { x: 0, y: 0 } }])
  })

  it('a key that does not change the direction sends nothing', () => {
    const kb = createKeyboard()
    kb.key('down', key('KeyW').event)
    expect(kb.key('down', key('ArrowUp').event)).toEqual([])
    expect(kb.key('up', key('KeyW').event)).toEqual([])
    expect(kb.key('up', key('ArrowUp').event)).toEqual([{ type: 'move', vector: { x: 0, y: 0 } }])
  })

  it('a held key counts once: auto-repeats are ignored', () => {
    const kb = createKeyboard()
    kb.key('down', key('Space').event)
    expect(kb.key('down', key('Space', { repeat: true }).event)).toEqual([])
    expect(kb.key('down', key('Space').event)).toEqual([])
    kb.key('down', key('KeyA').event)
    expect(kb.key('down', key('KeyA', { repeat: true }).event)).toEqual([])
    expect(kb.key('down', key('KeyE', { repeat: true }).event)).toEqual([])
  })

  it('leaves other keys and modified keys to the browser', () => {
    const kb = createKeyboard()
    expect(kb.key('down', key('KeyQ').event)).toEqual([])
    expect(kb.key('down', key('Enter').event)).toEqual([])
    expect(kb.key('down', key('Space', { ctrlKey: true }).event)).toEqual([])
    expect(kb.key('down', key('ArrowLeft', { metaKey: true }).event)).toEqual([])
    expect(kb.key('down', key('KeyE', { altKey: true }).event)).toEqual([])
  })

  it('a release with a modifier held still ends the kick', () => {
    const kb = createKeyboard()
    kb.key('down', key('Space').event)
    expect(kb.key('up', key('Space', { ctrlKey: true }).event)).toEqual([{ type: 'kickEnd' }])
  })

  it('a release of a key it never saw go down sends nothing', () => {
    const kb = createKeyboard()
    expect(kb.key('up', key('Space').event)).toEqual([])
    expect(kb.key('up', key('KeyD').event)).toEqual([])
  })

  it('clear forgets held keys: their releases are ignored, a fresh press counts', () => {
    const kb = createKeyboard()
    kb.key('down', key('Space').event)
    kb.key('down', key('KeyD').event)
    kb.clear()
    expect(kb.key('up', key('Space').event)).toEqual([])
    expect(kb.key('down', key('KeyD', { repeat: true }).event)).toEqual([])
    expect(kb.key('up', key('KeyD').event)).toEqual([])
    expect(kb.key('down', key('KeyD').event)).toEqual([{ type: 'move', vector: { x: 1, y: 0 } }])
    expect(kb.key('down', key('Space').event)).toEqual([{ type: 'kickStart' }])
  })

  it('vector is the direction of the keys held now', () => {
    const kb = createKeyboard()
    expect(kb.vector()).toEqual({ x: 0, y: 0 })
    kb.key('down', key('KeyD').event)
    kb.key('down', key('KeyS').event)
    const v = kb.vector()
    expect(v.x).toBeCloseTo(D)
    expect(v.y).toBeCloseTo(D)
    kb.clear()
    expect(kb.vector()).toEqual({ x: 0, y: 0 })
  })

  it('knows its own keys', () => {
    for (const code of ['Space', 'KeyE', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) {
      expect(isGameKey(code)).toBe(true)
    }
    expect(isGameKey('Enter')).toBe(false)
    expect(isGameKey('KeyQ')).toBe(false)
    // Not an own property lookup trap.
    expect(isGameKey('toString')).toBe(false)
  })
})

function fakeTarget() {
  const listeners = new Map<string, Set<(e: KeyEventLike) => void>>()
  const target: KeyTarget = {
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type)!.add(fn)
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn)
    },
  }
  const fire = (type: string, code: string, over: Partial<KeyEventLike> = {}) => {
    const e = key(code, over)
    for (const fn of [...(listeners.get(type) ?? [])]) fn(e.event)
    return e
  }
  const count = () => [...listeners.values()].reduce((n, set) => n + set.size, 0)
  return { target, fire, count }
}

describe('bindKeyboard', () => {
  it('sends actions and stops game keys scrolling, even on repeat', () => {
    const t = fakeTarget()
    const sent: InputAction[] = []
    bindKeyboard((a) => sent.push(a), t.target)
    expect(t.fire('keydown', 'Space').prevented()).toBe(true)
    expect(t.fire('keydown', 'Space', { repeat: true }).prevented()).toBe(true)
    expect(t.fire('keydown', 'ArrowRight').prevented()).toBe(true)
    t.fire('keydown', 'KeyE')
    expect(t.fire('keyup', 'Space').prevented()).toBe(true)
    expect(sent).toEqual([
      { type: 'kickStart' },
      { type: 'move', vector: { x: 1, y: 0 } },
      { type: 'hagy' },
      { type: 'kickEnd' },
    ])
  })

  it('leaves other keys and shortcuts alone', () => {
    const t = fakeTarget()
    const sent: InputAction[] = []
    bindKeyboard((a) => sent.push(a), t.target)
    expect(t.fire('keydown', 'Tab').prevented()).toBe(false)
    expect(t.fire('keydown', 'ArrowLeft', { metaKey: true }).prevented()).toBe(false)
    expect(sent).toEqual([])
  })

  it('clear drops held keys, so a release after a pause sends nothing', () => {
    const t = fakeTarget()
    const sent: InputAction[] = []
    const kb = bindKeyboard((a) => sent.push(a), t.target)
    t.fire('keydown', 'Space')
    t.fire('keydown', 'KeyW')
    kb.clear()
    t.fire('keyup', 'Space')
    t.fire('keyup', 'KeyW')
    expect(sent).toEqual([{ type: 'kickStart' }, { type: 'move', vector: { x: 0, y: -1 } }])
  })

  it('vector reports the held direction even when its move went nowhere', () => {
    const t = fakeTarget()
    const kb = bindKeyboard(() => {}, t.target)
    t.fire('keydown', 'ArrowUp')
    expect(kb.vector()).toEqual({ x: 0, y: -1 })
  })

  it('unbinds', () => {
    const t = fakeTarget()
    const kb = bindKeyboard(() => {}, t.target)
    expect(t.count()).toBe(2)
    kb.unbind()
    expect(t.count()).toBe(0)
  })
})

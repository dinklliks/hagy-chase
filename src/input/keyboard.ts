// Keyboard input for laptops: WASD or arrows to run, Space held to kick (tap or charge), E for "חאגאי".
// Keys are read by `code` (the physical key), so a Hebrew layout works the same.
// `createKeyboard` turns key events into actions (no DOM); `bindKeyboard` feeds it from the window.

import type { InputAction, Vec } from '../game/types.ts'
import { normalize, vec } from '../game/vec.ts'

const KICK_KEY = 'Space'
const HAGY_KEY = 'KeyE'

/** Where each run key points on the pitch: +x toward the goal (screen right), +y toward the near touchline (screen down). */
const MOVE_KEYS: Readonly<Record<string, Vec>> = {
  KeyW: vec(0, -1),
  ArrowUp: vec(0, -1),
  KeyS: vec(0, 1),
  ArrowDown: vec(0, 1),
  KeyA: vec(-1, 0),
  ArrowLeft: vec(-1, 0),
  KeyD: vec(1, 0),
  ArrowRight: vec(1, 0),
}

/** The parts of a keyboard event this module reads. */
export interface KeyEventLike {
  code: string
  repeat: boolean
  ctrlKey: boolean
  metaKey: boolean
  altKey: boolean
  preventDefault(): void
}

function isMoveKey(code: string): boolean {
  return Object.hasOwn(MOVE_KEYS, code)
}

/** Whether the game owns this key (and the browser must not scroll or click with it). */
export function isGameKey(code: string): boolean {
  return code === KICK_KEY || code === HAGY_KEY || isMoveKey(code)
}

function modified(e: KeyEventLike): boolean {
  return e.ctrlKey || e.metaKey || e.altKey
}

/**
 * The run direction for a set of held keys: length 1, or zero when nothing (or only
 * opposite keys) is held. A diagonal is as fast as a straight line. W and ArrowUp together
 * are just up.
 */
export function moveVector(held: ReadonlySet<string>): Vec {
  let x = 0
  let y = 0
  for (const code of held) {
    if (!isMoveKey(code)) continue
    x += MOVE_KEYS[code].x
    y += MOVE_KEYS[code].y
  }
  return normalize(vec(Math.sign(x), Math.sign(y)))
}

export interface Keyboard {
  /**
   * The actions for a key going down or up, in order (often none). A held key counts once:
   * auto-repeats are ignored. Presses with Ctrl, Cmd or Alt are left to the browser; releasing
   * a held key always counts, so a kick or a run never sticks. A run key sends `move` only
   * when the direction changes.
   */
  key(kind: 'down' | 'up', e: KeyEventLike): InputAction[]
  /**
   * Forget every held key (pause; the loop's `releaseAll` already stopped the run and dropped
   * the kick). Sends nothing. Keys still down count again only once pressed afresh: their
   * release is ignored.
   */
  clear(): void
  /** The run direction of the keys held now (as `moveVector`). */
  vector(): Vec
}

export function createKeyboard(): Keyboard {
  const held = new Set<string>()

  return {
    key(kind, e) {
      const code = e.code
      if (!isGameKey(code)) return []
      if (kind === 'down') {
        if (e.repeat || modified(e) || held.has(code)) return []
      } else if (!held.has(code)) {
        return []
      }

      const before = moveVector(held)
      if (kind === 'down') held.add(code)
      else held.delete(code)

      if (code === KICK_KEY) return [{ type: kind === 'down' ? 'kickStart' : 'kickEnd' }]
      if (code === HAGY_KEY) return kind === 'down' ? [{ type: 'hagy' }] : []
      const after = moveVector(held)
      return after.x === before.x && after.y === before.y ? [] : [{ type: 'move', vector: after }]
    },
    clear() {
      held.clear()
    },
    vector: () => moveVector(held),
  }
}

export interface KeyTarget {
  addEventListener(type: string, listener: (event: KeyEventLike) => void): void
  removeEventListener(type: string, listener: (event: KeyEventLike) => void): void
}

export interface BoundKeyboard {
  /** Forget every held key; call it on pause. */
  clear(): void
  /**
   * The run direction of the keys held now. The loop drops actions until the run is going, so
   * main re-sends this when it starts or resumes, for a key held through the countdown.
   */
  vector(): Vec
  /** Remove the listeners. */
  unbind(): void
}

/**
 * Listens for game keys on `target` (the window by default) and sends their actions,
 * usually to `loop.input`. Game keys never scroll the page or click a focused button.
 */
export function bindKeyboard(send: (action: InputAction) => void, target: KeyTarget = window): BoundKeyboard {
  const keyboard = createKeyboard()
  const handler = (kind: 'down' | 'up') => (e: KeyEventLike) => {
    if (!isGameKey(e.code) || (kind === 'down' && modified(e))) return
    e.preventDefault()
    for (const action of keyboard.key(kind, e)) send(action)
  }
  const onDown = handler('down')
  const onUp = handler('up')
  target.addEventListener('keydown', onDown)
  target.addEventListener('keyup', onUp)
  return {
    clear: () => keyboard.clear(),
    vector: () => keyboard.vector(),
    unbind: () => {
      target.removeEventListener('keydown', onDown)
      target.removeEventListener('keyup', onUp)
    },
  }
}

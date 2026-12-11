// The frame loop: one requestAnimationFrame loop that steps the run, with the time step
// clamped per frame and an automatic pause when the page goes to the background.
// The browser is injected (`LoopHost`), so tests run in plain Node with fakes.

import { MAX_FRAME_STEP, RESUME_COUNTDOWN } from './game/tuning.ts'
import type { InputAction, Ms, StepInput } from './game/types.ts'

/** Where the loop is. `count` is the number showing in the resume countdown (3, 2, 1). */
export type LoopStatus =
  | { kind: 'stopped' }
  | { kind: 'running' }
  | { kind: 'paused' }
  | { kind: 'countdown'; count: number }

/** Advances the run by `dt` with the actions since the last call, in order. */
export type Tick = (dt: Ms, input: StepInput) => void

interface Listenable {
  addEventListener(type: string, listener: () => void): void
  removeEventListener(type: string, listener: () => void): void
}

/** The parts of the browser the loop uses. */
export interface LoopHost {
  requestFrame(callback: (now: Ms) => void): number
  cancelFrame(id: number): void
  /** Fires `visibilitychange`; `hidden` is true while the page is in the background. */
  document: Listenable & { readonly hidden: boolean }
  /** Fires `blur` and `pagehide`. */
  window: Listenable
}

export function browserHost(): LoopHost {
  return {
    requestFrame: (callback) => requestAnimationFrame(callback),
    cancelFrame: (id) => cancelAnimationFrame(id),
    document,
    window,
  }
}

export interface Loop {
  /** Kick-off: starts running and listening for the page going to the background. */
  start(): void
  /** Run over or leaving the screen: no more frames, no more listening. */
  stop(): void
  /** Pause (the pause button; the page going to the background calls it too). Releases everything held. */
  pause(): void
  /** The tap that resumes a pause: starts the 3-2-1 countdown, then runs. */
  resume(): void
  /** Queue an action for the next step. Dropped unless running. */
  input(action: InputAction): void
  status(): LoopStatus
}

export interface LoopOptions {
  host?: LoopHost
  /** Runs on every status change, and each time the countdown number changes. */
  onStatus?: (status: LoopStatus) => void
}

/** Time one frame may advance the run: the real gap, clamped to 0..MAX_FRAME_STEP. */
export function frameStep(last: Ms, now: Ms): Ms {
  return Math.min(MAX_FRAME_STEP, Math.max(0, now - last))
}

/** The number to show with `remaining` countdown time left. */
export function countdownNumber(remaining: Ms): number {
  return Math.ceil(remaining / 1000)
}

const PAUSE_EVENTS = [
  ['window', 'blur'],
  ['window', 'pagehide'],
  ['document', 'visibilitychange'],
] as const

/**
 * Drives `tick` once per frame while running. Background time never reaches the run: each
 * frame's step is clamped, and leaving the page (`visibilitychange` to hidden, `blur`,
 * `pagehide`) pauses at once. Pausing steps 0 ms with a `releaseAll` (after any actions still
 * queued), so the player stops and a charging kick is dropped, not fired. Coming back stays
 * paused until `resume()`, which counts down 3-2-1 before the run goes on.
 */
export function createLoop(tick: Tick, options: LoopOptions = {}): Loop {
  const host = options.host ?? browserHost()
  const onStatus = options.onStatus ?? (() => {})

  let status: LoopStatus = { kind: 'stopped' }
  let queue: InputAction[] = []
  let frameId: number | null = null
  /** Time of the last frame, or `null` if the next frame is the first since (re)starting. */
  let last: Ms | null = null
  let countdownLeft: Ms = 0

  function setStatus(next: LoopStatus): void {
    status = next
    onStatus(next)
  }

  function schedule(): void {
    if (frameId === null) frameId = host.requestFrame(frame)
  }

  function halt(): void {
    if (frameId !== null) host.cancelFrame(frameId)
    frameId = null
    last = null
  }

  function frame(now: Ms): void {
    frameId = null
    const dt = last === null ? 0 : frameStep(last, now)
    last = now

    if (status.kind === 'running') {
      const input = queue
      queue = []
      tick(dt, input)
    } else if (status.kind === 'countdown') {
      countdownLeft -= dt
      if (countdownLeft <= 0) setStatus({ kind: 'running' })
      else if (countdownNumber(countdownLeft) !== status.count) {
        setStatus({ kind: 'countdown', count: countdownNumber(countdownLeft) })
      }
    }

    // `tick` may have stopped or paused the loop.
    if (status.kind === 'running' || status.kind === 'countdown') schedule()
  }

  const onVisibility = () => {
    if (host.document.hidden) loop.pause()
  }
  const onLeave = () => loop.pause()
  const listener = (type: string) => (type === 'visibilitychange' ? onVisibility : onLeave)

  const loop: Loop = {
    start() {
      if (status.kind !== 'stopped') return
      queue = []
      for (const [target, type] of PAUSE_EVENTS) host[target].addEventListener(type, listener(type))
      setStatus({ kind: 'running' })
      schedule()
    },

    stop() {
      if (status.kind === 'stopped') return
      halt()
      queue = []
      for (const [target, type] of PAUSE_EVENTS) host[target].removeEventListener(type, listener(type))
      setStatus({ kind: 'stopped' })
    },

    pause() {
      if (status.kind !== 'running' && status.kind !== 'countdown') return
      halt()
      if (status.kind === 'running') {
        const input = [...queue, { type: 'releaseAll' } as const]
        queue = []
        tick(0, input)
      }
      // `tick` may have stopped the loop (the pending actions ended the run).
      if (loop.status().kind !== 'stopped') setStatus({ kind: 'paused' })
    },

    resume() {
      if (status.kind !== 'paused') return
      countdownLeft = RESUME_COUNTDOWN
      setStatus({ kind: 'countdown', count: countdownNumber(countdownLeft) })
      schedule()
    },

    input(action) {
      if (status.kind === 'running') queue.push(action)
    },

    status: () => status,
  }
  return loop
}

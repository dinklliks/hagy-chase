import { describe, expect, it } from 'vitest'
import { countdownNumber, createLoop, frameStep } from '../src/loop.ts'
import type { Loop, LoopHost, LoopStatus, Tick } from '../src/loop.ts'
import { MAX_FRAME_STEP, RESUME_COUNTDOWN } from '../src/game/tuning.ts'
import type { Ms, StepInput } from '../src/game/types.ts'

// Plain Node, no DOM: a fake frame scheduler and fake event targets.
function fakeTarget() {
  const listeners = new Map<string, Set<() => void>>()
  return {
    addEventListener(type: string, fn: () => void) {
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type)!.add(fn)
    },
    removeEventListener(type: string, fn: () => void) {
      listeners.get(type)?.delete(fn)
    },
    fire(type: string) {
      for (const fn of [...(listeners.get(type) ?? [])]) fn()
    },
    count: () => [...listeners.values()].reduce((n, set) => n + set.size, 0),
  }
}

/** `tick` defaults to recording each tick in `ticks`. */
function fakes(tick?: Tick) {
  let pending: { id: number; callback: (now: Ms) => void } | null = null
  let nextId = 1
  let now = 1000
  const doc = Object.assign(fakeTarget(), { hidden: false })
  const win = fakeTarget()
  const host: LoopHost = {
    requestFrame(callback) {
      pending = { id: nextId++, callback }
      return pending.id
    },
    cancelFrame(id) {
      if (pending?.id === id) pending = null
    },
    document: doc,
    window: win,
  }
  const ticks: { dt: Ms; input: StepInput }[] = []
  const statuses: LoopStatus[] = []
  const loop = createLoop(tick ?? ((dt, input) => ticks.push({ dt, input })), {
    host,
    onStatus: (s) => statuses.push(s),
  })
  /** Run the pending frame `gap` ms after the previous one. Returns false if none was scheduled. */
  const frame = (gap: Ms): boolean => {
    now += gap
    const p = pending
    if (p === null) return false
    pending = null
    p.callback(now)
    return true
  }
  return { loop, doc, win, ticks, statuses, frame, scheduled: () => pending !== null }
}

describe('frameStep', () => {
  it('passes a normal frame through', () => {
    expect(frameStep(1000, 1016)).toBe(16)
  })

  it('clamps a stall or a background gap', () => {
    expect(frameStep(1000, 1000 + 30_000)).toBe(MAX_FRAME_STEP)
  })

  it('never goes backwards', () => {
    expect(frameStep(1000, 990)).toBe(0)
  })
})

describe('countdownNumber', () => {
  it('counts 3, 2, 1', () => {
    expect(countdownNumber(RESUME_COUNTDOWN)).toBe(3)
    expect(countdownNumber(2001)).toBe(3)
    expect(countdownNumber(2000)).toBe(2)
    expect(countdownNumber(1)).toBe(1)
  })
})

describe('createLoop', () => {
  it('starts stopped and does nothing until start', () => {
    const { loop, scheduled } = fakes()
    expect(loop.status()).toEqual({ kind: 'stopped' })
    expect(scheduled()).toBe(false)
  })

  it('ticks once per frame, the first frame with 0, later ones clamped', () => {
    const { loop, ticks, frame } = fakes()
    loop.start()
    expect(loop.status()).toEqual({ kind: 'running' })
    frame(16)
    frame(16)
    frame(5_000)
    expect(ticks.map((t) => t.dt)).toEqual([0, 16, MAX_FRAME_STEP])
  })

  it('hands queued input to the next tick, in order, once', () => {
    const { loop, ticks, frame } = fakes()
    loop.start()
    loop.input({ type: 'kickStart' })
    loop.input({ type: 'move', vector: { x: 1, y: 0 } })
    frame(16)
    frame(16)
    expect(ticks[0].input).toEqual([{ type: 'kickStart' }, { type: 'move', vector: { x: 1, y: 0 } }])
    expect(ticks[1].input).toEqual([])
  })

  it.each([
    ['blur', 'window'],
    ['pagehide', 'window'],
    ['visibilitychange', 'document'],
  ] as const)('pauses on %s, releasing everything with a 0 ms step', (type, target) => {
    const f = fakes()
    f.loop.start()
    f.frame(16)
    f.loop.input({ type: 'kickStart' })
    if (target === 'document') f.doc.hidden = true
    ;(target === 'window' ? f.win : f.doc).fire(type)
    expect(f.loop.status()).toEqual({ kind: 'paused' })
    expect(f.ticks.at(-1)).toEqual({ dt: 0, input: [{ type: 'kickStart' }, { type: 'releaseAll' }] })
    expect(f.scheduled()).toBe(false)
  })

  it('ignores visibilitychange back to visible', () => {
    const { loop, doc, ticks } = fakes()
    loop.start()
    doc.fire('visibilitychange')
    expect(loop.status()).toEqual({ kind: 'running' })
    expect(ticks).toEqual([])
  })

  it('background time never reaches the run, and coming back stays paused', () => {
    const { loop, doc, ticks, frame } = fakes()
    loop.start()
    frame(16)
    doc.hidden = true
    doc.fire('visibilitychange')
    expect(frame(60_000)).toBe(false)
    doc.hidden = false
    doc.fire('visibilitychange')
    expect(loop.status()).toEqual({ kind: 'paused' })
    const runTime = ticks.reduce((sum, t) => sum + t.dt, 0)
    expect(runTime).toBe(0)
  })

  it('drops input while paused', () => {
    const { loop, ticks, frame } = fakes()
    loop.start()
    loop.pause()
    loop.input({ type: 'kickStart' })
    loop.resume()
    for (let i = 0; i < 100; i++) frame(MAX_FRAME_STEP)
    expect(ticks.every((t) => t.input.every((a) => a.type === 'releaseAll'))).toBe(true)
  })

  it('resume counts down 3-2-1 before running, with no run time meanwhile', () => {
    const { loop, ticks, statuses, frame } = fakes()
    loop.start()
    loop.pause()
    const ticksAtPause = ticks.length
    loop.resume()
    expect(loop.status()).toEqual({ kind: 'countdown', count: 3 })
    // First frame after resume is 0 ms; then 3000 ms in 50 ms frames.
    frame(16)
    for (let i = 0; i < RESUME_COUNTDOWN / MAX_FRAME_STEP - 1; i++) frame(MAX_FRAME_STEP)
    expect(loop.status()).toEqual({ kind: 'countdown', count: 1 })
    expect(ticks.length).toBe(ticksAtPause)
    frame(MAX_FRAME_STEP)
    expect(loop.status()).toEqual({ kind: 'running' })
    expect(statuses.map((s) => (s.kind === 'countdown' ? s.count : s.kind))).toEqual([
      'running',
      'paused',
      3,
      2,
      1,
      'running',
    ])
    frame(16)
    expect(ticks.slice(ticksAtPause).map((t) => t.dt)).toEqual([16])
  })

  it('a clamped background gap does not skip the countdown', () => {
    const { loop, frame } = fakes()
    loop.start()
    loop.pause()
    loop.resume()
    frame(16)
    frame(60_000)
    expect(loop.status()).toEqual({ kind: 'countdown', count: 3 })
  })

  it('leaving during the countdown pauses again without a tick', () => {
    const { loop, win, ticks, frame, scheduled } = fakes()
    loop.start()
    loop.pause()
    const ticksAtPause = ticks.length
    loop.resume()
    frame(16)
    win.fire('blur')
    expect(loop.status()).toEqual({ kind: 'paused' })
    expect(ticks.length).toBe(ticksAtPause)
    expect(scheduled()).toBe(false)
    loop.resume()
    expect(loop.status()).toEqual({ kind: 'countdown', count: 3 })
  })

  it('resume does nothing unless paused', () => {
    const { loop, statuses } = fakes()
    loop.resume()
    loop.start()
    loop.resume()
    expect(statuses).toEqual([{ kind: 'running' }])
  })

  it('stop ends the frames and the listening', () => {
    const { loop, doc, win, ticks, scheduled } = fakes()
    loop.start()
    expect(doc.count() + win.count()).toBe(3)
    loop.stop()
    expect(loop.status()).toEqual({ kind: 'stopped' })
    expect(scheduled()).toBe(false)
    expect(doc.count() + win.count()).toBe(0)
    win.fire('blur')
    expect(ticks).toEqual([])
  })

  it('a tick that stops the loop schedules no more frames', () => {
    let stopNext = false
    let loop: Loop | null = null
    const f = fakes(() => {
      if (stopNext) loop?.stop()
    })
    loop = f.loop
    loop.start()
    f.frame(16)
    stopNext = true
    f.frame(16)
    expect(loop.status()).toEqual({ kind: 'stopped' })
    expect(f.frame(16)).toBe(false)
    expect(f.doc.count() + f.win.count()).toBe(0)
  })
})

describe('pause with a kick charging', () => {
  it('the pause step drops the charge: releaseAll comes after everything still queued', () => {
    const f = fakes()
    f.loop.start()
    f.frame(16)
    f.loop.input({ type: 'move', vector: { x: 0, y: 1 } })
    f.loop.input({ type: 'kickStart' })
    f.loop.pause()
    expect(f.ticks.at(-1)).toEqual({
      dt: 0,
      input: [{ type: 'move', vector: { x: 0, y: 1 } }, { type: 'kickStart' }, { type: 'releaseAll' }],
    })
  })

  it('pausing during the countdown sends no second releaseAll', () => {
    const f = fakes()
    f.loop.start()
    f.loop.pause()
    f.loop.resume()
    f.loop.pause()
    expect(f.ticks.filter((t) => t.input.some((a) => a.type === 'releaseAll'))).toHaveLength(1)
  })
})

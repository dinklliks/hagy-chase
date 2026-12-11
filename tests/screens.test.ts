import { describe, expect, it } from 'vitest'
import { screenFor } from '../src/ui/screens.ts'

describe('screenFor', () => {
  it('shows the start screen before a run', () => {
    expect(screenFor({ kind: 'stopped' })).toEqual({ kind: 'start' })
    expect(screenFor({ kind: 'stopped' }, null)).toEqual({ kind: 'start' })
  })

  it('shows the result once a run is over', () => {
    const result = { score: 3, goals: 3, elapsed: 125_000 }
    expect(screenFor({ kind: 'stopped' }, result)).toEqual({ kind: 'result', result })
  })

  it('a result only shows while stopped', () => {
    const result = { score: 1, goals: 1, elapsed: 1000 }
    expect(screenFor({ kind: 'running' }, result)).toEqual({ kind: 'none' })
    expect(screenFor({ kind: 'paused' }, result)).toEqual({ kind: 'pause' })
  })

  it('shows the pause screen while paused', () => {
    expect(screenFor({ kind: 'paused' })).toEqual({ kind: 'pause' })
  })

  it('shows the countdown number', () => {
    expect(screenFor({ kind: 'countdown', count: 2 })).toEqual({ kind: 'countdown', count: 2 })
  })

  it('shows nothing while running', () => {
    expect(screenFor({ kind: 'running' })).toEqual({ kind: 'none' })
  })
})

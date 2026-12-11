import { describe, expect, it } from 'vitest'
import { STALL_TUNING } from '../src/game/stall.ts'
import { formatClock, stallHint } from '../src/ui/hud.ts'

describe('formatClock', () => {
  it('shows minutes and two-digit seconds', () => {
    expect(formatClock(0)).toBe('0:00')
    expect(formatClock(65_000)).toBe('1:05')
    expect(formatClock(750_000)).toBe('12:30')
  })

  it('rounds down to whole seconds', () => {
    expect(formatClock(999)).toBe('0:00')
    expect(formatClock(59_999)).toBe('0:59')
    expect(formatClock(60_000)).toBe('1:00')
  })

  it('never shows a negative time', () => {
    expect(formatClock(-500)).toBe('0:00')
  })
})

describe('stallHint', () => {
  it('says nothing while the first speed-up is more than the warning away', () => {
    expect(stallHint(0, STALL_TUNING)).toBeNull()
    expect(stallHint(STALL_TUNING.limit - STALL_TUNING.warn - 1, STALL_TUNING)).toBeNull()
  })

  it('counts down the last seconds before Hagy speeds up, in whole seconds', () => {
    expect(stallHint(STALL_TUNING.limit - 10_000, STALL_TUNING)).toEqual({ kind: 'warn', text: 'תבקיע! חאגאי מאיץ בעוד 10' })
    expect(stallHint(STALL_TUNING.limit - 4500, STALL_TUNING)).toEqual({ kind: 'warn', text: 'תבקיע! חאגאי מאיץ בעוד 5' })
    expect(stallHint(STALL_TUNING.limit - 1, STALL_TUNING)?.text).toBe('תבקיע! חאגאי מאיץ בעוד 1')
  })

  it('then says how much faster the stall has made him, stacking', () => {
    expect(stallHint(30_000, STALL_TUNING)).toEqual({ kind: 'boost', text: 'חאגאי מאיץ +15% · רק גול ירגיע אותו' })
    expect(stallHint(65_000, STALL_TUNING)?.text).toBe('חאגאי מאיץ +30% · רק גול ירגיע אותו')
  })
})

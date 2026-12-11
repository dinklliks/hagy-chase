import { describe, expect, it } from 'vitest'
import { isPortrait } from '../src/ui/rotate.ts'

describe('isPortrait', () => {
  it('is true for a phone held upright', () => {
    expect(isPortrait(390, 844)).toBe(true)
  })

  it('is false for a phone held sideways', () => {
    expect(isPortrait(844, 390)).toBe(false)
  })

  it('counts a square as landscape', () => {
    expect(isPortrait(600, 600)).toBe(false)
  })
})

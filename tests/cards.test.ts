import { describe, expect, it } from 'vitest'
import { CARD_TUNING, NO_CARDS, blinkVisible, giveYellow, type CardTuning } from '../src/game/cards.ts'

const TWO: CardTuning = { yellowsForRed: 2, protection: 2000 }

describe('giveYellow', () => {
  it('counts yellows', () => {
    expect(giveYellow(NO_CARDS, TWO)).toEqual({ yellows: 1, red: false })
  })

  it('the yellow that reaches yellowsForRed is a red', () => {
    expect(giveYellow(giveYellow(NO_CARDS, TWO), TWO)).toEqual({ yellows: 2, red: true })
  })

  it('an extra allowed yellow moves the red one later', () => {
    const three = { ...TWO, yellowsForRed: 3 }
    let cards = NO_CARDS
    cards = giveYellow(cards, three)
    cards = giveYellow(cards, three)
    expect(cards).toEqual({ yellows: 2, red: false })
    expect(giveYellow(cards, three).red).toBe(true)
  })

  it('a red stays a red, and a broken limit below 1 means the first yellow is a red', () => {
    expect(giveYellow({ yellows: 5, red: true }, { ...TWO, yellowsForRed: 10 }).red).toBe(true)
    expect(giveYellow(NO_CARDS, { ...TWO, yellowsForRed: 0 }).red).toBe(true)
  })

  it('does not change the cards it was given', () => {
    const cards = { yellows: 1, red: false }
    giveYellow(cards, TWO)
    expect(cards).toEqual({ yellows: 1, red: false })
  })

  it('the game default is two yellows for a red', () => {
    expect(CARD_TUNING.yellowsForRed).toBe(2)
  })
})

describe('blinkVisible', () => {
  it('always shown without protection', () => {
    expect(blinkVisible(0, 200)).toBe(true)
    expect(blinkVisible(-5, 200)).toBe(true)
  })

  it('on for half of each blink, off for the other half', () => {
    expect(blinkVisible(50, 200)).toBe(true)
    expect(blinkVisible(150, 200)).toBe(false)
    expect(blinkVisible(250, 200)).toBe(true)
    expect(blinkVisible(1950, 200)).toBe(false)
  })

  it('a broken period shows him all the time', () => {
    expect(blinkVisible(150, 0)).toBe(true)
  })
})

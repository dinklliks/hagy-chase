// The player's cards: yellows counted up, and at `yellowsForRed` a red, which ends the run.
// Also the short protection after a yellow, while he blinks and can't be caught again. Pure.

import type { Ms } from './types.ts'
import { CARD_PROTECTION, PROTECTION_BLINK, YELLOWS_FOR_RED } from './tuning.ts'

export interface Cards {
  readonly yellows: number
  /** Shown once `yellows` reaches `yellowsForRed`: the run is over. */
  readonly red: boolean
}

/** Card numbers, so upgrades (an extra yellow, task 30) and characters can change them. */
export interface CardTuning {
  /** Yellows that make a red. At least 1. */
  readonly yellowsForRed: number
  /** Time after a yellow when the player can't be caught. */
  readonly protection: Ms
}

export const CARD_TUNING: CardTuning = {
  yellowsForRed: YELLOWS_FOR_RED,
  protection: CARD_PROTECTION,
}

export const NO_CARDS: Cards = { yellows: 0, red: false }

/** One more yellow; it's a red once the yellows reach `yellowsForRed`. A red stays a red. */
export function giveYellow(cards: Cards, tuning: CardTuning = CARD_TUNING): Cards {
  const yellows = cards.yellows + 1
  return { yellows, red: cards.red || yellows >= Math.max(1, tuning.yellowsForRed) }
}

/** Whether the protected player is drawn at this moment: on for half of each blink, off for the other. */
export function blinkVisible(protection: Ms, period: Ms = PROTECTION_BLINK): boolean {
  if (protection <= 0 || period <= 0) return true
  return Math.floor(protection / (period / 2)) % 2 === 0
}

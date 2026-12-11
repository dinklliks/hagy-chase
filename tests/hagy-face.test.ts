import { describe, expect, it } from 'vitest'
import { CONTENT } from '../src/content.ts'
import { freezeHagy, sendBack, startCarding } from '../src/game/hagy.ts'
import { createRun, type GameState } from '../src/game/sim.ts'
import { STALL_TUNING } from '../src/game/stall.ts'
import {
  MOOD_EFFECTS,
  loadPhoto,
  moodFor,
  photoUrl,
  type PhotoImage,
} from '../src/render/hagy-face.ts'

const kickOff = createRun(1)

function withState(extra: Partial<GameState>): GameState {
  return { ...kickOff, ...extra }
}

describe('moodFor', () => {
  it('is chasing at kick-off and while walking back after a goal', () => {
    expect(kickOff.hagy.mode).toBe('chasing')
    expect(moodFor(kickOff)).toBe('chasing')
    expect(moodFor(withState({ hagy: sendBack(kickOff.hagy) }))).toBe('chasing')
  })

  it('is carding while he stands to pull a card', () => {
    expect(moodFor(withState({ hagy: startCarding(kickOff.hagy) }))).toBe('carding')
  })

  it('is frozen while "חאגאי" holds him', () => {
    expect(moodFor(withState({ hagy: freezeHagy(kickOff.hagy, 3000) }))).toBe('frozen')
  })

  it('is enraged once the stall clock has stacked a boost, and calms on a goal (stall back to 0)', () => {
    expect(moodFor(withState({ stall: STALL_TUNING.limit - 1 }))).toBe('chasing')
    expect(moodFor(withState({ stall: STALL_TUNING.limit }))).toBe('enraged')
    expect(moodFor(withState({ stall: 3 * STALL_TUNING.limit }))).toBe('enraged')
    expect(moodFor(withState({ stall: 0 }))).toBe('chasing')
  })

  it('is enraged for the rest of the run after a "חאגאי" is used on him', () => {
    const power = { ...kickOff.power, uses: 1 }
    expect(moodFor(withState({ power }))).toBe('enraged')
    expect(moodFor(withState({ power, hagy: sendBack(kickOff.hagy) }))).toBe('enraged')
  })

  it('lets a freeze or a card show over the rage', () => {
    const angry = { stall: STALL_TUNING.limit, power: { ...kickOff.power, uses: 2 } }
    expect(moodFor(withState({ ...angry, hagy: freezeHagy(kickOff.hagy, 3000) }))).toBe('frozen')
    expect(moodFor(withState({ ...angry, hagy: startCarding(kickOff.hagy) }))).toBe('carding')
  })

  it('reads the stall limit from the run config', () => {
    const config = { ...kickOff.config, stall: { ...kickOff.config.stall, limit: 1000 } }
    expect(moodFor(withState({ config, stall: 1000 }))).toBe('enraged')
  })
})

describe('MOOD_EFFECTS', () => {
  it('pulls the whistle only to card, and steams only when enraged', () => {
    for (const [mood, effects] of Object.entries(MOOD_EFFECTS)) {
      expect(effects.includes('whistle')).toBe(mood === 'carding')
      expect(effects.includes('steam')).toBe(mood === 'enraged')
    }
  })

  it('goes red when carding, frozen or enraged, but not just chasing', () => {
    expect(MOOD_EFFECTS.chasing).not.toContain('red')
    expect(MOOD_EFFECTS.carding).toContain('red')
    expect(MOOD_EFFECTS.frozen).toContain('red')
    expect(MOOD_EFFECTS.enraged).toEqual(expect.arrayContaining(['browsAngry', 'red', 'steam']))
  })
})

describe('photoUrl', () => {
  it('draws the face when there is no photo path', () => {
    expect(photoUrl(null, '/')).toBeNull()
    expect(photoUrl('', '/')).toBeNull()
    expect(photoUrl('   ', '/')).toBeNull()
  })

  it('puts a public/ path under the base path', () => {
    expect(photoUrl('img/hagy.png', '/')).toBe('/img/hagy.png')
    expect(photoUrl('/img/hagy.png', '/hagy-chase/')).toBe('/hagy-chase/img/hagy.png')
    expect(photoUrl('img/hagy.png', '/hagy-chase')).toBe('/hagy-chase/img/hagy.png')
    expect(photoUrl('  img/hagy.png  ', '/')).toBe('/img/hagy.png')
  })

  it('keeps a full URL as it is', () => {
    expect(photoUrl('https://example.com/h.png', '/x/')).toBe('https://example.com/h.png')
    expect(photoUrl('//example.com/h.png', '/x/')).toBe('//example.com/h.png')
    expect(photoUrl('data:image/png;base64,AAAA', '/x/')).toBe('data:image/png;base64,AAAA')
  })
})

describe('content.ts faces', () => {
  const isPath = (p: string | null) => p === null || /^[^/].*\.\w+$/.test(p.trim())

  it('has no Hagy photo or a relative path under public/', () => {
    expect(isPath(CONTENT.hagyPhoto)).toBe(true)
  })

  it('has at least one character, each with a name, a unique id and no photo or a relative path', () => {
    expect(CONTENT.characters.length).toBeGreaterThan(0)
    for (const c of CONTENT.characters) {
      expect(c.id.trim()).not.toBe('')
      expect(c.name.trim()).not.toBe('')
      expect(isPath(c.photo)).toBe(true)
    }
    expect(new Set(CONTENT.characters.map((c) => c.id)).size).toBe(CONTENT.characters.length)
  })

  it('has at least one quote, none blank', () => {
    expect(CONTENT.quotes.length).toBeGreaterThan(0)
    expect(CONTENT.quotes.every((q) => q.trim() !== '')).toBe(true)
  })
})

/** An image whose load result the test decides. */
function fakeImage() {
  const listeners: Record<string, (() => void)[]> = { load: [], error: [] }
  const img = {
    src: '',
    naturalWidth: 0,
    addEventListener(type: 'load' | 'error', listener: () => void) {
      listeners[type].push(listener)
    },
    fire(type: 'load' | 'error') {
      for (const l of listeners[type]) l()
    },
  }
  return img satisfies PhotoImage
}

describe('loadPhoto', () => {
  function start() {
    const img = fakeImage()
    const results: boolean[] = []
    loadPhoto(img, '/img/hagy.png', (ok) => results.push(ok))
    return { img, results }
  }

  it('sets the source and reports a picture that loaded', () => {
    const { img, results } = start()
    expect(img.src).toBe('/img/hagy.png')
    expect(results).toEqual([])
    img.naturalWidth = 400
    img.fire('load')
    expect(results).toEqual([true])
  })

  it('falls back when the file is missing or broken', () => {
    const { img, results } = start()
    img.fire('error')
    expect(results).toEqual([false])
  })

  it('falls back when it "loads" with no picture in it', () => {
    const { img, results } = start()
    img.fire('load')
    expect(results).toEqual([false])
  })

  it('answers only once', () => {
    const { img, results } = start()
    img.naturalWidth = 400
    img.fire('load')
    img.fire('error')
    img.fire('load')
    expect(results).toEqual([true])
  })
})

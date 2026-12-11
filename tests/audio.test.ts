import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  LATE_PLAY,
  GENERIC_SOUNDS,
  MUTE_KEY,
  SLOT_GENERIC,
  createAudio,
  genericUrl,
  loadMuted,
  resolveSlot,
  saveMuted,
  slotsForStep,
  voiceUrl,
} from '../src/audio.ts'
import type { AudioHost, ClipStatus, SoundEngine, SoundSlot, VoicePack } from '../src/audio.ts'
import { CONTENT } from '../src/content.ts'
import type { GameEvent } from '../src/game/types.ts'
import type { KeyValueStorage } from '../src/storage.ts'

function memoryStorage(initial: Record<string, string> = {}): KeyValueStorage & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial))
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  }
}

const brokenStorage: KeyValueStorage = {
  getItem: () => {
    throw new Error('denied')
  },
  setItem: () => {
    throw new Error('quota')
  },
  removeItem: () => {},
}

describe('mute setting', () => {
  it('defaults to unmuted, with or without storage', () => {
    expect(loadMuted(memoryStorage())).toBe(false)
    expect(loadMuted(undefined)).toBe(false)
  })

  it('round-trips under chase:muted', () => {
    const storage = memoryStorage()
    expect(MUTE_KEY).toBe('chase:muted')
    saveMuted(true, storage)
    expect(storage.data.get(MUTE_KEY)).toBe('true')
    expect(loadMuted(storage)).toBe(true)
    saveMuted(false, storage)
    expect(loadMuted(storage)).toBe(false)
  })

  it('treats junk as unmuted and leaves the other games alone', () => {
    expect(loadMuted(memoryStorage({ [MUTE_KEY]: 'yes' }))).toBe(false)
    expect(loadMuted(memoryStorage({ 'chagai:muted': 'true' }))).toBe(false)
    expect(loadMuted(memoryStorage({ 'hagy:muted': 'true' }))).toBe(false)
  })

  it('survives storage that throws or is missing', () => {
    expect(loadMuted(brokenStorage)).toBe(false)
    expect(() => saveMuted(true, brokenStorage)).not.toThrow()
    expect(() => saveMuted(true, undefined)).not.toThrow()
  })
})

describe('URLs', () => {
  it('builds generic and voice URLs under the base path', () => {
    expect(genericUrl('whistle-short', '/')).toBe('/sounds/generic/whistle-short.wav')
    expect(genericUrl('crowd-ooh', '/hagy-chase/')).toBe('/hagy-chase/sounds/generic/crowd-ooh.wav')
    expect(voiceUrl('hagy-dani.m4a', '/x')).toBe('/x/sounds/voices/hagy-dani.m4a')
    expect(voiceUrl(' /mom.mp3 ', '/')).toBe('/sounds/voices/mom.mp3')
  })
})

describe('resolveSlot', () => {
  const pack: VoicePack = { caught: 'hagy-caught.m4a', hagy: 'hagy.m4a' }
  const status =
    (value: ClipStatus | undefined) =>
    (_file: string): ClipStatus | undefined =>
      value

  it('plays the voice clip when it is ready or still loading', () => {
    expect(resolveSlot('caught', pack, status('ready'))).toEqual({ kind: 'voice', file: 'hagy-caught.m4a' })
    expect(resolveSlot('caught', pack, status('loading'))).toEqual({ kind: 'voice', file: 'hagy-caught.m4a' })
  })

  it('falls back to the generic sound when the clip failed or was never loaded', () => {
    expect(resolveSlot('caught', pack, status('failed'))).toEqual({ kind: 'generic', name: 'crowd-ooh' })
    expect(resolveSlot('caught', pack, status(undefined))).toEqual({ kind: 'generic', name: 'crowd-ooh' })
  })

  it('uses the generic sound for a slot with no clip, and silence when it has none', () => {
    expect(resolveSlot('whistle', pack, status('ready'))).toEqual({ kind: 'generic', name: 'whistle-short' })
    expect(resolveSlot('red-card', {}, status('ready'))).toEqual({ kind: 'generic', name: 'whistle-long' })
    expect(resolveSlot('hagy', pack, status('failed'))).toEqual({ kind: 'generic', name: 'hagy-burst' })
    expect(resolveSlot('kick', {}, status('ready'))).toEqual({ kind: 'generic', name: 'kick' })
    expect(resolveSlot('stall', {}, status('ready'))).toBeNull()
  })

  it('ignores a blank file name', () => {
    expect(resolveSlot('whistle', { whistle: '  ' }, status('ready'))).toEqual({
      kind: 'generic',
      name: 'whistle-short',
    })
  })
})

describe('slotsForStep', () => {
  const yellow = (reason: 'caught' | 'foul'): GameEvent => ({ type: 'card', card: 'yellow', reason, yellows: 1 })
  const red = (reason: 'caught' | 'foul'): GameEvent => ({ type: 'card', card: 'red', reason, yellows: 2 })

  it('a quiet step sounds nothing', () => {
    expect(slotsForStep([])).toEqual([])
  })

  it('maps kicks, goals, the power and the stall to their slots', () => {
    expect(slotsForStep([{ type: 'kick' }])).toEqual(['kick'])
    expect(slotsForStep([{ type: 'goal', points: 1 }])).toEqual(['goal'])
    expect(slotsForStep([{ type: 'stall', stacks: 2 }])).toEqual(['stall'])
  })

  it('a "חאגאי" is the shout, then Hagy freezing', () => {
    expect(slotsForStep([{ type: 'hagy', uses: 1 }])).toEqual(['hagy', 'freeze'])
  })

  it('a catch sounds before its whistle; a foul is just the whistle', () => {
    expect(slotsForStep([yellow('caught')])).toEqual(['caught', 'whistle'])
    expect(slotsForStep([yellow('foul')])).toEqual(['whistle'])
  })

  it('the red is the long whistle, and the run being over adds nothing', () => {
    const over: GameEvent = { type: 'runOver', result: { score: 2, goals: 2, elapsed: 90_000 } }
    expect(slotsForStep([red('caught'), over])).toEqual(['caught', 'red-card'])
    expect(slotsForStep([red('foul'), over])).toEqual(['red-card'])
  })

  it('keeps the order the events came in', () => {
    expect(
      slotsForStep([{ type: 'hagy', uses: 2 }, { type: 'kick' }, { type: 'goal', points: 1 }, yellow('foul')]),
    ).toEqual(['hagy', 'freeze', 'kick', 'goal', 'whistle'])
  })
})

describe('slots', () => {
  it('has every slot the plan names, each with a known generic sound or silence', () => {
    expect(Object.keys(SLOT_GENERIC).sort()).toEqual(
      ['caught', 'freeze', 'goal', 'hagy', 'kick', 'red-card', 'stall', 'whistle'].sort(),
    )
    for (const name of Object.values(SLOT_GENERIC)) if (name !== null) expect(GENERIC_SOUNDS).toContain(name)
  })

  it('maps each slot to its generic sound', () => {
    expect(SLOT_GENERIC).toEqual({
      kick: 'kick',
      goal: 'net',
      whistle: 'whistle-short',
      'red-card': 'whistle-long',
      caught: 'crowd-ooh',
      hagy: 'hagy-burst',
      freeze: 'cheer',
      stall: null,
    })
  })

  it('bundles the copied and the synthesized sounds, each once and each used by a slot', () => {
    expect([...GENERIC_SOUNDS].sort()).toEqual(
      ['cheer', 'crowd-ooh', 'hagy-burst', 'kick', 'net', 'whistle-long', 'whistle-short'].sort(),
    )
    const used = new Set(Object.values(SLOT_GENERIC))
    for (const name of GENERIC_SOUNDS) expect(used).toContain(name)
  })

  it('a "חאגאי" sounds the burst, then the cheer', () => {
    const generic = slotsForStep([{ type: 'hagy', uses: 1 }]).map((slot) => SLOT_GENERIC[slot])
    expect(generic).toEqual(['hagy-burst', 'cheer'])
  })
})

describe('content voices', () => {
  it('only names known slots', () => {
    for (const slot of Object.keys(CONTENT.voices)) expect(Object.keys(SLOT_GENERIC)).toContain(slot)
  })
})

// ---------- createAudio with a fake browser ----------

const encode = (text: string) => new TextEncoder().encode(text).buffer as ArrayBuffer
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

/** A fake host: `files` is what the server answers (missing means 404); decoding fails on HTML. */
function fakeHost(files: Record<string, string>, storage: KeyValueStorage | undefined) {
  const played: string[] = []
  const muteCalls: boolean[] = []
  let gesture: (() => void) | undefined
  let time = 0
  const decodeGates: Promise<void>[] = []
  const engine: SoundEngine = {
    async decode(data) {
      await Promise.all(decodeGates)
      const text = new TextDecoder().decode(data)
      if (text.startsWith('<!doctype html>')) throw new Error('not audio')
      return text
    },
    play: (buffer) => void played.push(String(buffer)),
    setMuted: (muted) => void muteCalls.push(muted),
  }
  const host: AudioHost = {
    base: '/',
    storage,
    fetch: async (url) => {
      const body = files[url]
      return { ok: body !== undefined, status: body === undefined ? 404 : 200, arrayBuffer: async () => encode(body ?? '') }
    },
    createEngine: () => engine,
    onFirstGesture: (callback) => void (gesture = callback),
    ignoreSilentSwitch: () => {},
    now: () => time,
  }
  return {
    host,
    played,
    muteCalls,
    tap: () => gesture?.(),
    advance: (ms: number) => void (time += ms),
    holdDecoding: (gate: Promise<void>) => void decodeGates.push(gate),
  }
}

const GENERIC_FILES: Record<string, string> = Object.fromEntries(
  GENERIC_SOUNDS.map((name) => [`/sounds/generic/${name}.wav`, name]),
)
const HTML_PAGE = '<!doctype html><html lang="he"></html>'

describe('createAudio', () => {
  beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => {}))
  afterEach(() => void vi.restoreAllMocks())

  async function started(files: Record<string, string> = GENERIC_FILES, storage?: KeyValueStorage) {
    const fake = fakeHost(files, storage ?? memoryStorage())
    const audio = createAudio(fake.host)
    audio.start()
    return { ...fake, audio }
  }

  it('plays nothing before the first gesture, then the generic sound', async () => {
    const { audio, played, tap } = await started()
    await flush()
    audio.play('whistle')
    expect(played).toEqual([])
    tap()
    await flush()
    audio.play('whistle')
    audio.play('kick')
    audio.play('stall')
    expect(played).toEqual(['whistle-short', 'kick'])
  })

  it('downloads every generic sound at start', async () => {
    const requested: string[] = []
    const fake = fakeHost(GENERIC_FILES, memoryStorage())
    const audio = createAudio({ ...fake.host, fetch: (url) => (requested.push(url), fake.host.fetch(url)) })
    audio.start()
    expect(requested.sort()).toEqual(GENERIC_SOUNDS.map((name) => genericUrl(name, '/')).sort())
  })

  it('plays a voice clip when the pack has one', async () => {
    const { audio, played, tap } = await started({ ...GENERIC_FILES, '/sounds/voices/caught.m4a': 'hagy says caught' })
    tap()
    audio.loadVoices({ caught: 'caught.m4a' })
    await flush()
    audio.play('caught')
    audio.play('whistle')
    expect(played).toEqual(['hagy says caught', 'whistle-short'])
  })

  it('falls back to the generic sound when a voice clip is missing (404)', async () => {
    const { audio, played, tap } = await started()
    tap()
    audio.loadVoices({ caught: 'missing.m4a' })
    await flush()
    audio.play('caught')
    expect(played).toEqual(['crowd-ooh'])
  })

  it('falls back when the server answers a missing clip with the HTML page', async () => {
    const { audio, played, tap } = await started({ ...GENERIC_FILES, '/sounds/voices/missing.m4a': HTML_PAGE })
    audio.loadVoices({ caught: 'missing.m4a', hagy: 'missing.m4a' })
    tap()
    await flush()
    audio.play('caught')
    audio.play('hagy')
    expect(played).toEqual(['crowd-ooh', 'hagy-burst'])
  })

  it('plays a sound asked for while decoding once ready, unless too late', async () => {
    let release = () => {}
    const fake = fakeHost({ ...GENERIC_FILES, '/sounds/voices/caught.m4a': HTML_PAGE }, memoryStorage())
    fake.holdDecoding(new Promise<void>((resolve) => (release = resolve)))
    const audio = createAudio(fake.host)
    audio.start()
    audio.loadVoices({ caught: 'caught.m4a' })
    fake.tap()
    audio.play('whistle') // still decoding, and ready too late: dropped
    fake.advance(LATE_PLAY / 2)
    audio.play('caught') // the voice is still decoding; it then fails, so the generic sound plays
    fake.advance(LATE_PLAY / 2 + 1)
    release()
    await flush()
    expect(fake.played).toEqual(['crowd-ooh'])
  })

  it('starts muted from the saved setting and saves changes', async () => {
    const storage = memoryStorage({ [MUTE_KEY]: 'true' })
    const { audio, played, muteCalls, tap } = await started(GENERIC_FILES, storage)
    expect(audio.isMuted()).toBe(true)
    tap()
    await flush()
    expect(muteCalls).toEqual([true])
    audio.play('whistle')
    expect(played).toEqual([])
    audio.setMuted(false)
    expect(storage.getItem(MUTE_KEY)).toBe('false')
    expect(muteCalls).toEqual([true, false])
    audio.play('whistle')
    expect(played).toEqual(['whistle-short'])
  })

  it('works with no storage and with storage that throws', async () => {
    for (const storage of [undefined, brokenStorage]) {
      const fake = fakeHost(GENERIC_FILES, storage)
      const audio = createAudio(fake.host)
      expect(audio.isMuted()).toBe(false)
      expect(() => audio.setMuted(true)).not.toThrow()
      expect(audio.isMuted()).toBe(true)
    }
  })

  it('plays nothing when the browser has no Web Audio', async () => {
    const fake = fakeHost(GENERIC_FILES, memoryStorage())
    const audio = createAudio({ ...fake.host, createEngine: () => undefined })
    audio.start()
    fake.tap()
    await flush()
    const slots: SoundSlot[] = ['whistle', 'caught']
    for (const slot of slots) expect(() => audio.play(slot)).not.toThrow()
    expect(fake.played).toEqual([])
  })
})

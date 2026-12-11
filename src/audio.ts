// Sound: named slots played through Web Audio, plus the saved mute switch. Ported from chagai2:
// clips download on page load, but the audio context isn't created (and nothing decoded) until
// the first tap, click or key anywhere, because iOS only starts audio inside a gesture.
//
// Each slot (`kick`, `goal`, `caught`, ...) plays the group's voice clip from content.ts when
// there is one, otherwise a generic sound, otherwise nothing. A voice clip that fails to download
// or decode falls back to the generic sound too: a dev server answers a missing file with the
// HTML page and a 200, so only the decode notices it. Generic sounds load at start; voice clips
// load when main calls `loadVoices`.
//
// The browser is injected (`AudioHost`), so tests run in plain Node with fakes.

import type { GameEvent, Ms } from './game/types.ts'
import { defaultStorage } from './storage.ts'
import type { KeyValueStorage } from './storage.ts'

/**
 * The bundled fallback sounds, in `public/sounds/generic/` (see the README for credits): three
 * copied from chagai2, the rest synthesized by `scripts/make-sounds.mjs`.
 */
export type GenericSound =
  | 'whistle-short'
  | 'whistle-long'
  | 'crowd-ooh'
  | 'kick'
  | 'net'
  | 'cheer'
  | 'hagy-burst'

export const GENERIC_SOUNDS: readonly GenericSound[] = [
  'whistle-short',
  'whistle-long',
  'crowd-ooh',
  'kick',
  'net',
  'cheer',
  'hagy-burst',
]

/** A moment in the game that makes a sound. Later tasks add slots (waves, helpers, ...). */
export type SoundSlot =
  /** The player kicks his ball. */
  | 'kick'
  /** A goal. */
  | 'goal'
  /** A yellow card (caught or a foul). */
  | 'whistle'
  /** The red card: the run is over. */
  | 'red-card'
  /** Hagy catches the player, before the card's whistle. */
  | 'caught'
  /** The "חאגאי" button is used: the shout itself. */
  | 'hagy'
  /** Hagy freezes, right after the shout: his reaction, so the `hagy` clip can be just the word. */
  | 'freeze'
  /** The stall clock speeds Hagy up again. */
  | 'stall'

/**
 * What each slot plays when it has no voice clip, or its clip won't load. `null` is silence. A
 * goal is the ball in the net; the crowd cheers when the "חאגאי" freezes Hagy, right after the
 * power's burst. The stall has no generic sound: its HUD hint says it.
 */
export const SLOT_GENERIC: Readonly<Record<SoundSlot, GenericSound | null>> = {
  kick: 'kick',
  goal: 'net',
  whistle: 'whistle-short',
  'red-card': 'whistle-long',
  caught: 'crowd-ooh',
  hagy: 'hagy-burst',
  freeze: 'cheer',
  stall: null,
}

/** Voice clips by slot: file names under `public/sounds/voices/`, such as `'hagy-dani.m4a'`. */
export type VoicePack = Partial<Record<SoundSlot, string>>

export const MUTE_KEY = 'chase:muted'

/**
 * A sound asked for while its clip is still loading plays late, but only this late; after that
 * it's dropped. Generous because the first tap waits on decoding, and maybe on the download too.
 */
export const LATE_PLAY: Ms = 1000

const withSlash = (base: string) => base.replace(/\/*$/, '/')

/** Where a generic sound is served from, under Vite's base path. */
export function genericUrl(name: GenericSound, base: string): string {
  return `${withSlash(base)}sounds/generic/${name}.wav`
}

/** Where a voice clip is served from, under Vite's base path. */
export function voiceUrl(file: string, base: string): string {
  return `${withSlash(base)}sounds/voices/${file.trim().replace(/^\/+/, '')}`
}

/**
 * Saved mute switch. Sound starts on, so anything other than a saved "true" means unmuted.
 * `undefined` storage (none available) reads as unmuted and saves nothing.
 */
export function loadMuted(storage: KeyValueStorage | undefined): boolean {
  try {
    return storage?.getItem(MUTE_KEY) === 'true'
  } catch {
    return false
  }
}

export function saveMuted(muted: boolean, storage: KeyValueStorage | undefined): void {
  try {
    storage?.setItem(MUTE_KEY, String(muted))
  } catch {
    // ignore: the switch still works for this visit
  }
}

/** Where a clip is: downloading or decoding, ready to play, or never going to play. */
export type ClipStatus = 'loading' | 'ready' | 'failed'

/** What a slot plays. */
export type SoundSource = { kind: 'voice'; file: string } | { kind: 'generic'; name: GenericSound }

/**
 * What a slot plays right now: its voice clip unless that clip is missing from the pack, not
 * loaded or failed, then its generic sound, else nothing. A clip still loading counts as the
 * voice, so the play waits for it (and falls back if it then fails).
 */
export function resolveSlot(
  slot: SoundSlot,
  voices: VoicePack,
  voiceStatus: (file: string) => ClipStatus | undefined,
): SoundSource | null {
  const file = voices[slot]?.trim()
  if (file) {
    const status = voiceStatus(file)
    if (status === 'ready' || status === 'loading') return { kind: 'voice', file }
  }
  const name = SLOT_GENERIC[slot]
  return name ? { kind: 'generic', name } : null
}

/**
 * The slots one game step's events sound, in order. A catch sounds `caught` before its card's
 * whistle (a foul is just the whistle); the red is the long whistle, and the run being over adds
 * nothing to it. A "חאגאי" is the shout, then Hagy freezing.
 */
export function slotsForStep(events: readonly GameEvent[]): SoundSlot[] {
  const slots: SoundSlot[] = []
  for (const event of events) {
    switch (event.type) {
      case 'kick':
        slots.push('kick')
        break
      case 'goal':
        slots.push('goal')
        break
      case 'card':
        if (event.reason === 'caught') slots.push('caught')
        slots.push(event.card === 'red' ? 'red-card' : 'whistle')
        break
      case 'hagy':
        slots.push('hagy', 'freeze')
        break
      case 'stall':
        slots.push('stall')
        break
      case 'runOver':
        break
    }
  }
  return slots
}

// ---------- Playing ----------

/** Decodes and plays clips. The Web Audio one is `webAudioEngine`; tests pass a fake. */
export interface SoundEngine {
  decode(data: ArrayBuffer): Promise<unknown>
  play(buffer: unknown): void
  setMuted(muted: boolean): void
}

/** The parts of the browser the sound uses. */
export interface AudioHost {
  /** Vite's base path. */
  base: string
  storage: KeyValueStorage | undefined
  fetch(url: string): Promise<Pick<Response, 'ok' | 'status' | 'arrayBuffer'>>
  /** Runs inside the first user gesture. `undefined` when the browser has no Web Audio. */
  createEngine(): SoundEngine | undefined
  /** Calls `callback` once, inside the first user gesture. */
  onFirstGesture(callback: () => void): void
  /** iOS: play even with the silent switch on. Runs at start. */
  ignoreSilentSwitch(): void
  now(): Ms
}

export interface GameAudio {
  /** Downloads the generic sounds and waits for the first gesture to unlock audio. Call once at boot. */
  start(): void
  /** Sets the voice clips and starts downloading them. */
  loadVoices(pack: VoicePack): void
  /** Plays a slot, unless muted or audio isn't available. Never throws, never blocks. */
  play(slot: SoundSlot): void
  isMuted(): boolean
  /** Switches sound on or off (cutting off anything playing) and saves the choice. */
  setMuted(muted: boolean): void
}

interface Clip {
  status: ClipStatus
  data: Promise<ArrayBuffer | undefined>
  buffer?: unknown
  /** Settles when the clip is ready or failed; only once an engine exists. */
  decoded?: Promise<void>
}

export function createAudio(host: AudioHost = browserAudioHost()): GameAudio {
  let muted = loadMuted(host.storage)
  let engine: SoundEngine | undefined
  let started = false
  let voices: VoicePack = {}
  const clips = new Map<string, Clip>()

  const decode = (clip: Clip, sound: SoundEngine): void => {
    clip.decoded = clip.data.then(async (data) => {
      if (!data) return
      try {
        clip.buffer = await sound.decode(data)
        clip.status = 'ready'
      } catch (error) {
        clip.status = 'failed'
        console.warn('Sound failed to decode:', error)
      }
    })
  }

  const load = (url: string): void => {
    if (clips.has(url)) return
    const clip: Clip = { status: 'loading', data: Promise.resolve(undefined) }
    clip.data = host
      .fetch(url)
      .then((response) => {
        if (!response.ok) throw new Error(`${response.status}`)
        return response.arrayBuffer()
      })
      .catch((error: unknown) => {
        clip.status = 'failed'
        console.warn('Sound failed to load:', url, error)
        return undefined
      })
    clips.set(url, clip)
    if (engine) decode(clip, engine)
  }

  const urlOf = (source: SoundSource): string =>
    source.kind === 'voice' ? voiceUrl(source.file, host.base) : genericUrl(source.name, host.base)

  const voiceStatus = (file: string) => clips.get(voiceUrl(file, host.base))?.status

  const unlock = (): void => {
    if (engine) return
    engine = host.createEngine()
    if (!engine) return
    engine.setMuted(muted)
    for (const clip of clips.values()) decode(clip, engine)
  }

  return {
    start() {
      if (started) return
      started = true
      host.ignoreSilentSwitch()
      for (const name of GENERIC_SOUNDS) load(genericUrl(name, host.base))
      host.onFirstGesture(unlock)
    },
    loadVoices(pack) {
      voices = { ...pack }
      for (const file of Object.values(voices)) {
        if (file?.trim()) load(voiceUrl(file, host.base))
      }
    },
    play(slot) {
      const askedAt = host.now()
      const attempt = (): void => {
        if (muted || !engine) return
        const source = resolveSlot(slot, voices, voiceStatus)
        const clip = source && clips.get(urlOf(source))
        if (!clip) return
        if (clip.status === 'ready') return engine.play(clip.buffer)
        if (clip.status === 'loading') {
          // Still loading: try again once it settles (a failed voice then falls back).
          void clip.decoded?.then(() => {
            if (clip.status !== 'loading' && host.now() - askedAt <= LATE_PLAY) attempt()
          })
        }
      }
      attempt()
    },
    isMuted: () => muted,
    setMuted(value) {
      muted = value
      saveMuted(value, host.storage)
      engine?.setMuted(value)
    },
  }
}

// ---------- Browser ----------

/**
 * Web Audio on iOS follows the silent switch unless the page says it plays real sound (Safari 17+
 * has `navigator.audioSession`; elsewhere this does nothing). Without it most iPhones hear nothing.
 */
function ignoreSilentSwitch(): void {
  const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession
  if (!session) return
  try {
    session.type = 'playback'
  } catch {
    // ignore: sound still plays when the switch is off
  }
}

/** The audio graph: every source into a master gain (the mute), then a compressor. */
export function webAudioEngine(): SoundEngine | undefined {
  if (typeof AudioContext === 'undefined') return undefined
  const context = new AudioContext()
  // A compressor keeps a pile of overlapping sounds from clipping.
  const compressor = context.createDynamicsCompressor()
  const master = context.createGain()
  master.connect(compressor).connect(context.destination)
  void context.resume().catch(() => {})
  return {
    decode: (data) => context.decodeAudioData(data),
    play(buffer) {
      // iOS suspends the context after interruptions (calls, backgrounding); a tap may resume it.
      if (context.state !== 'running') void context.resume().catch(() => {})
      // A fresh source node per call: sources are one-shot, and this lets sounds overlap.
      const source = context.createBufferSource()
      source.buffer = buffer as AudioBuffer
      source.connect(master)
      source.start()
    },
    setMuted(value) {
      master.gain.setValueAtTime(value ? 0 : 1, context.currentTime)
    },
  }
}

export function browserAudioHost(): AudioHost {
  return {
    base: import.meta.env.BASE_URL,
    storage: defaultStorage(),
    fetch: (url) => fetch(url),
    createEngine: webAudioEngine,
    // Capture phase on window, so it runs before a button's own handler and that first tap can
    // already ask for its sound.
    onFirstGesture(callback) {
      const events = ['touchend', 'click', 'keydown'] as const
      const onGesture = (): void => {
        for (const type of events) window.removeEventListener(type, onGesture, true)
        callback()
      }
      for (const type of events) window.addEventListener(type, onGesture, true)
    },
    ignoreSilentSwitch,
    now: () => performance.now(),
  }
}

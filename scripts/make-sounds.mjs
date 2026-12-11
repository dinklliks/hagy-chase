// Builds the synthesized generic sounds in public/sounds/generic/. Not part of the app or the build;
// run by hand when the sounds need remaking:
//
//   node scripts/make-sounds.mjs
//
// Every sound here is made from scratch (oscillators, filtered noise, a seeded PRNG), so each run
// writes the same files and there are no third-party rights. The three WAVs copied from chagai2
// (whistle-short, whistle-long, crowd-ooh) aren't touched; see the README for where they come from.
// Output: 24 kHz mono 16-bit WAV, which every browser (iOS Safari included) decodes.

import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const RATE = 24000
const outDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'sounds', 'generic')

// ---------- WAV output ----------

function writeWav(name, samples) {
  const n = samples.length
  const b = Buffer.alloc(44 + n * 2)
  b.write('RIFF', 0, 'ascii')
  b.writeUInt32LE(36 + n * 2, 4)
  b.write('WAVEfmt ', 8, 'ascii')
  b.writeUInt32LE(16, 16)
  b.writeUInt16LE(1, 20) // PCM
  b.writeUInt16LE(1, 22) // mono
  b.writeUInt32LE(RATE, 24)
  b.writeUInt32LE(RATE * 2, 28)
  b.writeUInt16LE(2, 32)
  b.writeUInt16LE(16, 34)
  b.write('data', 36, 'ascii')
  b.writeUInt32LE(n * 2, 40)
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), 44 + i * 2)
  mkdirSync(outDir, { recursive: true })
  writeFileSync(join(outDir, name), b)
  console.log(`${name}: ${(n / RATE).toFixed(2)}s, ${b.length} bytes`)
}

// ---------- helpers ----------

const sec = (s) => Math.round(s * RATE)

function normalize(samples, peak) {
  let max = 0
  for (const v of samples) max = Math.max(max, Math.abs(v))
  return max === 0 ? samples : samples.map((v) => (v * peak) / max)
}

/** Linear fades at both ends (fade lengths in seconds). */
function fade(samples, fadeIn, fadeOut) {
  const out = Float64Array.from(samples)
  const a = sec(fadeIn)
  const b = sec(fadeOut)
  for (let i = 0; i < a && i < out.length; i++) out[i] *= i / a
  for (let i = 0; i < b && i < out.length; i++) out[out.length - 1 - i] *= i / b
  return out
}

/** RBJ band-pass biquad (constant 0 dB peak gain). `setFreq` retunes it, for sweeps. */
function bandpass(freq, q) {
  let b0, b2, a1, a2
  const tune = (f) => {
    const w = (2 * Math.PI * f) / RATE
    const alpha = Math.sin(w) / (2 * q)
    const a0 = 1 + alpha
    b0 = alpha / a0
    b2 = -alpha / a0
    a1 = (-2 * Math.cos(w)) / a0
    a2 = (1 - alpha) / a0
  }
  tune(freq)
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0
  const filter = (x) => {
    const y = b0 * x + b2 * x2 - a1 * y1 - a2 * y2
    x2 = x1; x1 = x; y2 = y1; y1 = y
    return y
  }
  filter.setFreq = tune
  return filter
}

/** One-pole low-pass. */
function lowpass(freq) {
  const k = 1 - Math.exp((-2 * Math.PI * freq) / RATE)
  let y = 0
  return (x) => (y += k * (x - y))
}

/** Seeded PRNG (mulberry32) so every run writes the same files. */
function rng(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// ---------- kick: boot on ball ----------

/** A short leather "thock": a low thump whose pitch drops fast, with a bright click on contact. */
function kick() {
  const random = rng(11)
  const length = sec(0.28)
  const out = new Float64Array(length)
  let phase = 0
  const click = bandpass(2600, 1.4)
  const body = bandpass(900, 2)
  for (let i = 0; i < length; i++) {
    const t = i / RATE
    // Thump: 170 Hz falling to 60 Hz in ~60 ms, decaying over ~0.1 s.
    const f = 60 + 110 * Math.exp(-t / 0.02)
    phase += f / RATE
    const thump = Math.sin(2 * Math.PI * phase) * Math.exp(-t / 0.07)
    const n = random() * 2 - 1
    // Contact: a 10 ms click and a slightly longer hollow "tock" of the ball's skin.
    const contact = click(n) * Math.exp(-t / 0.004) * 1.6 + body(n) * Math.exp(-t / 0.025) * 0.9
    out[i] = thump + contact
  }
  writeWav('kick.wav', normalize(fade(out, 0.001, 0.05), 0.9))
}

// ---------- net: the ball hits the net ----------

/** A soft thud into the mesh, then the net's rustle and rattle settling down. */
function net() {
  const random = rng(23)
  const length = sec(0.75)
  const out = new Float64Array(length)
  let phase = 0
  const swish = bandpass(3000, 0.9)
  const rattle = bandpass(1400, 2.5)
  const smooth = lowpass(40)
  for (let i = 0; i < length; i++) {
    const t = i / RATE
    // The ball's dull hit: lower and softer than the kick.
    const f = 55 + 45 * Math.exp(-t / 0.03)
    phase += f / RATE
    const thud = Math.sin(2 * Math.PI * phase) * Math.exp(-t / 0.09) * 0.8
    // The mesh: noise whose pitch falls as it stretches and swings back, with a grainy flutter.
    swish.setFreq(1800 + 2200 * Math.exp(-t / 0.15))
    const n = random() * 2 - 1
    const flutter = 0.55 + 0.45 * Math.abs(smooth(random() * 2 - 1)) * 8
    const rise = Math.min(1, t / 0.015)
    const mesh = (swish(n) * 1.1 + rattle(n) * 0.6) * flutter * rise * Math.exp(-t / 0.22)
    out[i] = thud + mesh
  }
  writeWav('net.wav', normalize(fade(out, 0.002, 0.15), 0.85))
}

// ---------- cheer: a crowd roar ----------

/** A crowd shouting "aaah!": many open-vowel voices rising together, roar noise and a few claps. */
function cheer() {
  const random = rng(37)
  const length = sec(2.0)
  const out = new Float64Array(length)
  const VOICES = 44
  // /a/ formants (F1, F2, F3 in Hz with their weights): open, shouted, not the "ooh".
  const formants = [
    [750, 1],
    [1200, 0.6],
    [2600, 0.18],
  ]
  for (let v = 0; v < VOICES; v++) {
    const female = random() < 0.4
    const base = (female ? 260 : 150) * 2 ** ((random() - 0.5) * 0.7)
    const onset = random() * 0.12 + (random() < 0.25 ? 0.12 : 0)
    const peak = onset + 0.25 + random() * 0.2
    const end = 1.3 + random() * 0.6
    const vibRate = 5 + random() * 2
    const vibDepth = 0.015 + random() * 0.02
    const gain = 0.5 + random() * 0.5
    const spread = 1 + (random() - 0.5) * 0.1
    const filters = formants.map(([f]) => bandpass(f * spread, 5))
    let phase = random()
    for (let i = sec(onset); i < length && i < sec(end); i++) {
      const t = i / RATE
      // Pitch jumps up into the shout, then slowly drops as breath runs out.
      const contour = t < peak ? ((t - onset) / (peak - onset)) * 5 : 5 - ((t - peak) / (end - peak)) * 4
      const f0 = base * 2 ** (contour / 12) * (1 + vibDepth * Math.sin(2 * Math.PI * vibRate * t + v))
      phase += f0 / RATE
      phase -= Math.floor(phase)
      // A brighter, harsher source than the "ooh": a sawtooth plus breath noise.
      const source = 2 * phase - 1 + (random() - 0.5) * 0.5
      let voiced = 0
      for (let k = 0; k < filters.length; k++) voiced += filters[k](source) * formants[k][1]
      const env =
        t < peak
          ? Math.sin((Math.PI / 2) * Math.min(1, (t - onset) / (peak - onset)))
          : Math.max(0, 1 - (t - peak) / (end - peak)) ** 1.2
      out[i] += voiced * env * gain
    }
  }
  // The roar of the stand: wide band-passed noise on the same swell.
  const roar = [bandpass(700, 0.6), bandpass(2000, 0.9)]
  for (let i = 0; i < length; i++) {
    const t = i / RATE
    const env = t < 0.3 ? Math.sin((Math.PI / 2) * (t / 0.3)) : Math.max(0, 1 - (t - 0.3) / 1.7) ** 1.1
    const n = random() * 2 - 1
    out[i] += (roar[0](n) * 0.7 + roar[1](n) * 0.4) * env * 3
  }
  // Claps: short noise bursts scattered through the middle.
  const clap = bandpass(1500, 1.2)
  const claps = new Float64Array(length)
  for (let c = 0; c < 60; c++) {
    const at = sec(0.15 + random() * 1.4)
    const gain = 0.4 + random() * 0.6
    for (let i = 0; i < sec(0.03) && at + i < length; i++) claps[at + i] += (random() * 2 - 1) * Math.exp(-i / sec(0.006)) * gain
  }
  for (let i = 0; i < length; i++) out[i] += clap(claps[i]) * 2.5
  writeWav('cheer.wav', normalize(fade(out, 0.01, 0.3), 0.8))
}

// ---------- hagy-burst: the "חאגאי" power going off ----------

/** A whoosh that sweeps up into a bright, ringing chord: the power firing and the freeze landing. */
function hagyBurst() {
  const random = rng(53)
  const length = sec(1.0)
  const out = new Float64Array(length)
  const RISE = 0.28
  // Whoosh: noise through a band-pass sweeping up.
  const whoosh = bandpass(400, 2.5)
  // Charge: a buzzy sawtooth gliding up an octave and a half, softened.
  const soften = lowpass(2500)
  let sawPhase = 0
  for (let i = 0; i < length; i++) {
    const t = i / RATE
    const rise = Math.min(1, t / RISE)
    whoosh.setFreq(400 * 2 ** (rise * 3))
    const n = random() * 2 - 1
    const whooshEnv = t < RISE ? rise ** 2 : Math.exp(-(t - RISE) / 0.08)
    const f = 220 * 2 ** (rise * 1.5) * (1 + 0.02 * Math.sin(2 * Math.PI * 18 * t))
    sawPhase += f / RATE
    sawPhase -= Math.floor(sawPhase)
    const sawEnv = t < RISE ? rise : Math.exp(-(t - RISE) / 0.05)
    out[i] = whoosh(n) * whooshEnv * 1.4 + soften(2 * sawPhase - 1) * sawEnv * 0.35
  }
  // The burst: a bell-like major chord with slightly detuned partials, ringing out.
  const chord = [880, 1108.7, 1318.5, 1760]
  for (const [k, f] of chord.entries()) {
    for (const detune of [0.997, 1.003]) {
      let phase = random()
      for (let i = sec(RISE); i < length; i++) {
        const t = i / RATE - RISE
        phase += (f * detune) / RATE
        const env = Math.min(1, t / 0.005) * Math.exp(-t / (0.35 - k * 0.04))
        out[i] += Math.sin(2 * Math.PI * phase) * env * 0.22
      }
    }
  }
  // A sparkle on top: a quick shimmer of high noise as the chord lands.
  const sparkle = bandpass(6000, 1.5)
  for (let i = sec(RISE); i < length; i++) {
    const t = i / RATE - RISE
    out[i] += sparkle(random() * 2 - 1) * Math.exp(-t / 0.12) * 0.5
  }
  writeWav('hagy-burst.wav', normalize(fade(out, 0.005, 0.2), 0.85))
}

kick()
net()
cheer()
hagyBurst()

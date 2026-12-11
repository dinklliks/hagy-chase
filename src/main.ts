// Boot and wiring only: the pitch canvas, touch controls, HUD and screens, the frame loop,
// keyboard and touch input, the sim, sound (each step's events played as slots) and particles (each step's events
// burst, as many as the frame-time monitor allows, calmer under reduced motion). A red ends the run (`runOver`): the loop stops and the
// result screen shows over the frozen pitch until "again". Layers, bottom to top: canvas, touch pad, HUD, screens,
// rotate overlay.
import './style.css'
import { createAudio, slotsForStep } from './audio.ts'
import { CONTENT } from './content.ts'
import { blinkVisible } from './game/cards.ts'
import { coneOf, coneOutline } from './game/cone.ts'
import { PITCH } from './game/pitch.ts'
import { randomSeed } from './game/rng.ts'
import { createRun, step, type GameState } from './game/sim.ts'
import type { RunResult } from './game/types.ts'
import { bindKeyboard } from './input/keyboard.ts'
import { createLoop, type LoopStatus } from './loop.ts'
import { createCanvas, type Overlay, type SceneItem } from './render/canvas.ts'
import { MOOD_EFFECTS, createPhoto, moodFor, photoUrl } from './render/hagy-face.ts'
import { burstsFor, clearParticles, createParticles, drawParticles, emit, stepParticles } from './render/particles.ts'
import { createQuality, effectsFor, observeFrame, type Effects } from './render/quality.ts'
import { createTouchControls, powerButton } from './ui/controls.ts'
import { createHud } from './ui/hud.ts'
import { createRotateOverlay } from './ui/rotate.ts'
import { createScreens, screenFor } from './ui/screens.ts'

const app = document.querySelector<HTMLDivElement>('#app')!

/** Faces: drawn (a face for Hagy, a silhouette for the player) until a photo loads, or for good without one. */
const hagyPhoto = createPhoto(photoUrl(CONTENT.hagyPhoto, import.meta.env.BASE_URL), () => draw())
/** The placeholder character (task 31 brings the select screen). */
const playerPhoto = createPhoto(photoUrl(CONTENT.characters[0]?.photo ?? null, import.meta.env.BASE_URL), () => draw())

/** Generic sounds download now; nothing plays until the first tap or key unlocks audio. */
const audio = createAudio()
audio.start()
audio.loadVoices(CONTENT.voices)

/** The run being played, or the kick-off picture behind the start screen. */
let state: GameState = createRun(randomSeed())
/** How the last run ended, while its result screen is up; `null` before the first run and during one. */
let result: RunResult | null = null

/** The particle pool, and the particle level the frame times allow (it only ever drops, for the page's life). */
const particles = createParticles()
let quality = createQuality()
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
/** Read each time, so a change of the system setting applies at once. */
const effects = (): Effects => effectsFor(quality.level, reducedMotion.matches)
const drawEffects: Overlay = (ctx, camera, size) => drawParticles(ctx, camera, size, particles)

const loop = createLoop(
  (dt, input) => {
    const stepped = step(state, dt, input)
    state = stepped.state
    quality = observeFrame(quality, dt)
    stepParticles(particles, dt)
    for (const burst of burstsFor(stepped.events, state, PITCH)) emit(particles, burst, effects())
    draw()
    for (const slot of slotsForStep(stepped.events)) audio.play(slot)
    const over = stepped.events.find((e) => e.type === 'runOver')
    if (over !== undefined) {
      result = over.result
      loop.stop()
    }
  },
  { onStatus },
)

const canvas = createCanvas(PITCH)
const controls = createTouchControls(loop.input)
const keyboard = bindKeyboard(loop.input)
const hud = createHud({ onPause: () => loop.pause(), onMute: toggleMute })
const screens = createScreens({ onStart: startRun, onResume: resume, onAgain: startRun, onMute: toggleMute })
const rotate = createRotateOverlay()
app.append(canvas.el, controls.el, hud.el, screens.el, rotate.el)

/** Everything upright on the pitch: Hagy (his face showing his mood), the opponents, the keeper, the ball and the player. */
function scene(s: GameState): SceneItem[] {
  const look = {
    photo: hagyPhoto.image(),
    effects: MOOD_EFFECTS[moodFor(s)],
    time: s.elapsed,
    calm: !effects().steamMoves,
  }
  const items: SceneItem[] = [
    { kind: 'hagy', pos: s.hagy.pos, look },
    ...s.opponents.map((o): SceneItem => ({ kind: 'opponent', pos: o.pos })),
    ...(s.keeper !== null ? [{ kind: 'keeper', pos: s.keeper.pos } as const] : []),
    { kind: 'ball', pos: s.ball.pos },
  ]
  // Protected after a yellow, the player blinks.
  if (blinkVisible(s.protection)) items.push({ kind: 'player', pos: s.player.pos, photo: playerPhoto.image() })
  return items
}

function draw(): void {
  canvas.draw(scene(state), coneOutline(coneOf(state.hagy, state.config.cone)), drawEffects)
  hud.render(state)
  controls.showPower(powerButton(state.power, state.hagy))
}

function onStatus(status: LoopStatus): void {
  if (status.kind === 'paused' || status.kind === 'stopped') {
    // Paused, the loop's `releaseAll` already stopped the player; over, the run is frozen. Forget
    // what the keys and fingers held, so nothing carries into the countdown or the next run.
    keyboard.clear()
    controls.clear()
  }
  if (status.kind === 'running') resendMove()
  screens.show(screenFor(status, result))
  hud.setVisible(status.kind !== 'stopped')
  hud.setPausable(status.kind === 'running' || status.kind === 'countdown')
}

/**
 * The loop drops actions until the run is going, so a thumb or key already held through the
 * countdown (or the start screen) lost its `move`. Send the current direction again.
 */
function resendMove(): void {
  const pad = controls.view()
  const vector = pad.stick !== null ? pad.vector : keyboard.vector()
  if (vector.x !== 0 || vector.y !== 0) loop.input({ type: 'move', vector })
}

function toggleMute(): void {
  audio.setMuted(!audio.isMuted())
  syncMute()
}

/** The HUD's and the screens' mute buttons show the same setting. */
function syncMute(): void {
  hud.setMuted(audio.isMuted())
  screens.setMuted(audio.isMuted())
}

function startRun(): void {
  if (rotate.update(window.innerWidth, window.innerHeight)) return
  state = createRun(randomSeed())
  result = null
  clearParticles(particles)
  draw()
  loop.start()
}

function resume(): void {
  if (rotate.update(window.innerWidth, window.innerHeight)) return
  loop.resume()
}

// A resize clears the canvas, so redraw. Held upright, the overlay covers everything: pause.
canvas.onResize(() => {
  if (rotate.update(window.innerWidth, window.innerHeight)) loop.pause()
  draw()
})

screens.show(screenFor(loop.status()))
syncMute()
draw()

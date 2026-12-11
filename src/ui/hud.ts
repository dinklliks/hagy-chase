// The HUD over the pitch: the score, the run clock, the stalling hint, and the pause and mute
// buttons. It sits above the touch pad (style.css), so a tap on a button never reaches the stick.
// `formatClock` and `stallHint` are pure for tests; `createHud` touches the DOM and is checked in
// the dev server.

import type { GameState } from '../game/sim.ts'
import { stallBoost, stallStacks, untilNextStack, type StallTuning } from '../game/stall.ts'
import type { Ms } from '../game/types.ts'
import { createMuteButton } from './mute-button.ts'

/** Run time as `m:ss`, whole seconds rounded down (`0:00`, `1:05`, `12:30`). */
export function formatClock(elapsed: Ms): string {
  const seconds = Math.max(0, Math.floor(elapsed / 1000))
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

/** The stalling hint: `warn` counts down to Hagy's first speed-up, `boost` says he is faster. */
export interface StallHint {
  readonly kind: 'warn' | 'boost'
  readonly text: string
}

/**
 * What the HUD says about the stall clock: nothing while a goal is still far off the limit, a
 * countdown in whole seconds over the last `warn` before the first speed-up, then how much faster
 * the stall has made Hagy (a goal resets it all).
 */
export function stallHint(stall: Ms, tuning: StallTuning): StallHint | null {
  if (stallStacks(stall, tuning) > 0) {
    const percent = Math.round(stallBoost(stall, tuning) * 100)
    return { kind: 'boost', text: `חאגאי מאיץ +${percent}% · רק גול ירגיע אותו` }
  }
  const left = untilNextStack(stall, tuning)
  if (left > tuning.warn) return null
  return { kind: 'warn', text: `תבקיע! חאגאי מאיץ בעוד ${Math.max(1, Math.ceil(left / 1000))}` }
}

export interface HudHandlers {
  onPause(): void
  /** Main wires this to the audio's mute. */
  onMute(): void
}

export interface Hud {
  readonly el: HTMLDivElement
  /** Shows the run's score, clock and stalling hint. Cheap to call every frame: only changed text is written. */
  render(state: Pick<GameState, 'score' | 'elapsed' | 'stall' | 'config'>): void
  /** The HUD shows only while a run is on screen. */
  setVisible(visible: boolean): void
  /** The pause button shows only while there is something to pause (running or counting down). */
  setPausable(pausable: boolean): void
  /** Show the mute button as on or off. */
  setMuted(muted: boolean): void
}

export function createHud(handlers: HudHandlers): Hud {
  const el = document.createElement('div')
  el.className = 'hud'
  el.hidden = true
  el.innerHTML = `
    <div class="hud-stats">
      <div class="hud-stat"><span class="hud-label">ניקוד</span><span class="hud-value hud-score" aria-live="off">0</span></div>
      <div class="hud-stat"><span class="hud-label">זמן</span><span class="hud-value hud-clock" dir="ltr">0:00</span></div>
    </div>
    <div class="hud-hint" role="status" hidden></div>
    <button type="button" class="hud-pause" aria-label="השהיה">
      <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>
    </button>`
  const score = el.querySelector<HTMLSpanElement>('.hud-score')!
  const clock = el.querySelector<HTMLSpanElement>('.hud-clock')!
  const hint = el.querySelector<HTMLDivElement>('.hud-hint')!
  const pause = el.querySelector<HTMLButtonElement>('.hud-pause')!
  pause.hidden = true
  pause.addEventListener('click', () => handlers.onPause())
  const mute = createMuteButton(() => handlers.onMute(), 'hud-mute')
  pause.after(mute.el)

  const write = (node: HTMLElement, text: string) => {
    if (node.textContent !== text) node.textContent = text
  }

  return {
    el,
    render(state) {
      write(score, String(state.score))
      write(clock, formatClock(state.elapsed))
      const said = stallHint(state.stall, state.config.stall)
      if (hint.hidden !== (said === null)) hint.hidden = said === null
      if (said !== null) {
        write(hint, said.text)
        if (hint.dataset.kind !== said.kind) hint.dataset.kind = said.kind
      }
    },
    setVisible(visible) {
      el.hidden = !visible
    },
    setPausable(pausable) {
      pause.hidden = !pausable
    },
    setMuted: mute.setMuted,
  }
}

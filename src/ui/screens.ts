// The screens over the pitch: start, pause, the 3-2-1 countdown before the run goes on, and the
// result after a red. One overlay holds them all and shows the one the loop's status (and the
// finished run's result) calls for (`screenFor`, pure for tests). Buttons only call back; main.ts
// wires them to the loop.
//
// The overlay itself lets taps through: only the start, pause and result panels take them, and
// their mute button (so sound can be turned off before it ever plays). The countdown takes none,
// so thumbs can land on the touch pad under it and be ready when the run goes on.

import type { RunResult } from '../game/types.ts'
import type { LoopStatus } from '../loop.ts'
import { formatClock } from './hud.ts'
import { createMuteButton } from './mute-button.ts'

export type Screen =
  | { kind: 'start' }
  | { kind: 'pause' }
  | { kind: 'countdown'; count: number }
  | { kind: 'result'; result: RunResult }
  | { kind: 'none' }

/**
 * The screen to show for the loop's status: stopped after a run that ended (`result`) → its
 * result; stopped with no run yet → start; paused → pause; running → nothing.
 */
export function screenFor(status: LoopStatus, result: RunResult | null = null): Screen {
  switch (status.kind) {
    case 'stopped':
      return result !== null ? { kind: 'result', result } : { kind: 'start' }
    case 'paused':
      return { kind: 'pause' }
    case 'countdown':
      return { kind: 'countdown', count: status.count }
    case 'running':
      return { kind: 'none' }
  }
}

export interface ScreenHandlers {
  /** The start screen's button: a new run. */
  onStart(): void
  /** The pause screen's button: the 3-2-1 countdown, then the run goes on. */
  onResume(): void
  /** The result screen's "again" button: a new run. */
  onAgain(): void
  /** The mute button on the start, pause and result screens. Main wires it to the audio's mute. */
  onMute(): void
}

export interface Screens {
  readonly el: HTMLDivElement
  show(screen: Screen): void
  /** Show the mute button as on or off. */
  setMuted(muted: boolean): void
}

export function createScreens(handlers: ScreenHandlers): Screens {
  const el = document.createElement('div')
  el.className = 'screens'
  el.innerHTML = `
    <section class="screen screen-start" hidden>
      <h1>חאגאי: המרדף</h1>
      <p class="screen-hint">אגודל שמאל לריצה, בעיטה בימין (הקשה קצרה או החזקה לבעיטה חזקה).<br />במחשב: חיצים או WASD, ורווח לבעיטה.</p>
      <button type="button" class="screen-button start-button">יאללה, משחקים</button>
    </section>
    <section class="screen screen-pause" hidden>
      <h2>הפסקה</h2>
      <button type="button" class="screen-button resume-button">ממשיכים</button>
    </section>
    <section class="screen screen-result" hidden>
      <h2>כרטיס אדום!</h2>
      <dl class="result-stats">
        <div class="result-stat"><dt>ניקוד</dt><dd class="result-score">0</dd></div>
        <div class="result-stat"><dt>שערים</dt><dd class="result-goals">0</dd></div>
        <div class="result-stat"><dt>זמן</dt><dd class="result-time" dir="ltr">0:00</dd></div>
      </dl>
      <button type="button" class="screen-button again-button">עוד פעם</button>
    </section>
    <div class="screen-countdown" aria-live="assertive" hidden></div>`
  const start = el.querySelector<HTMLElement>('.screen-start')!
  const pause = el.querySelector<HTMLElement>('.screen-pause')!
  const result = el.querySelector<HTMLElement>('.screen-result')!
  const resultScore = el.querySelector<HTMLElement>('.result-score')!
  const resultGoals = el.querySelector<HTMLElement>('.result-goals')!
  const resultTime = el.querySelector<HTMLElement>('.result-time')!
  const countdown = el.querySelector<HTMLDivElement>('.screen-countdown')!
  const startButton = el.querySelector<HTMLButtonElement>('.start-button')!
  const resumeButton = el.querySelector<HTMLButtonElement>('.resume-button')!
  const againButton = el.querySelector<HTMLButtonElement>('.again-button')!
  startButton.addEventListener('click', () => handlers.onStart())
  resumeButton.addEventListener('click', () => handlers.onResume())
  againButton.addEventListener('click', () => handlers.onAgain())
  const mute = createMuteButton(() => handlers.onMute(), 'screen-mute')
  el.append(mute.el)

  return {
    el,
    show(screen) {
      start.hidden = screen.kind !== 'start'
      pause.hidden = screen.kind !== 'pause'
      result.hidden = screen.kind !== 'result'
      countdown.hidden = screen.kind !== 'countdown'
      mute.el.hidden = screen.kind !== 'start' && screen.kind !== 'pause' && screen.kind !== 'result'
      if (screen.kind === 'countdown') countdown.textContent = String(screen.count)
      if (screen.kind === 'result') {
        resultScore.textContent = String(screen.result.score)
        resultGoals.textContent = String(screen.result.goals)
        resultTime.textContent = formatClock(screen.result.elapsed)
      }
      // Enter presses the screen's button (Space is a game key and never clicks).
      if (screen.kind === 'start') startButton.focus({ preventScroll: true })
      if (screen.kind === 'pause') resumeButton.focus({ preventScroll: true })
      if (screen.kind === 'result') againButton.focus({ preventScroll: true })
    },
    setMuted: mute.setMuted,
  }
}

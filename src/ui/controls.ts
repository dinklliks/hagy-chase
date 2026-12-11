// The touch controls on screen: a floating joystick on the left, the kick button and the "חאגאי"
// button on the right, all kept inside env(safe-area-inset-*) and away from the edges (style.css).
// A full-screen pad takes every pointer and feeds `input/pointers.ts`, which picks each finger's
// role; this file only draws what it reports. Actions go to `loop.input`. The "חאגאי" button
// also shows the power's meter filling, and lights up when it can be used (`powerButton`, pure).

import type { Hagy } from '../game/hagy.ts'
import { canUse, type Power } from '../game/hagy-power.ts'
import { BUTTON_SLOP, STICK_MAX_RADIUS } from '../game/tuning.ts'
import type { InputAction } from '../game/types.ts'
import { createPointers } from '../input/pointers.ts'
import type { Circle, PadLayout, PadView } from '../input/pointers.ts'

/** A drawn button's hit circle, from its box, grown by `slop`. */
export function circleOfRect(r: { left: number; top: number; width: number; height: number }, slop: number): Circle {
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, r: Math.max(r.width, r.height) / 2 + slop }
}

/** What the "חאגאי" button shows: how full the meter is (0..1), and whether it's lit (usable now). */
export interface PowerButton {
  readonly fill: number
  readonly ready: boolean
}

/** The "חאגאי" button for this moment of the run: lit when the power can be used (`canUse`). */
export function powerButton(power: Power, hagy: Hagy): PowerButton {
  return { fill: Math.min(1, Math.max(0, power.meter)), ready: canUse(power, hagy) }
}

export interface TouchControls {
  /** Full-screen; add it above the canvas and below the HUD. */
  readonly el: HTMLDivElement
  /** Forget every finger's role (call it on pause). Fingers still down are locked until they lift. */
  clear(): void
  /** What the controls show now (the stick's direction is in `vector`). */
  view(): PadView
  /** Shows the power on the "חאגאי" button. Cheap to call every frame: only changes are written. */
  showPower(button: PowerButton): void
  /** Remove the listeners. */
  unbind(): void
}

export function createTouchControls(send: (action: InputAction) => void): TouchControls {
  const el = document.createElement('div')
  el.className = 'touch-pad'
  el.style.setProperty('--stick-radius', `${STICK_MAX_RADIUS}px`)
  el.innerHTML = `
    <div class="stick" aria-hidden="true"><div class="stick-knob"></div></div>
    <div class="pad-button hagy-button" aria-hidden="true">חאגאי</div>
    <div class="pad-button kick-button" aria-hidden="true">בעיטה</div>`
  const stick = el.querySelector<HTMLDivElement>('.stick')!
  const knob = el.querySelector<HTMLDivElement>('.stick-knob')!
  const kick = el.querySelector<HTMLDivElement>('.kick-button')!
  const hagy = el.querySelector<HTMLDivElement>('.hagy-button')!

  const pointers = createPointers()
  let shownFill = -1

  /** Read at each finger's landing, so a resize or rotation is always current. */
  const layout = (): PadLayout => ({
    width: el.clientWidth,
    kick: circleOfRect(kick.getBoundingClientRect(), BUTTON_SLOP),
    hagy: circleOfRect(hagy.getBoundingClientRect(), BUTTON_SLOP),
  })

  /** The stick rests at its corner until a thumb lands, then sits under the thumb. */
  const render = () => {
    const view = pointers.view()
    if (view.stick === null) {
      stick.classList.remove('active')
      stick.style.left = ''
      stick.style.top = ''
      knob.style.translate = ''
    } else {
      const { centre, knob: k } = view.stick
      stick.classList.add('active')
      stick.style.left = `${centre.x}px`
      stick.style.top = `${centre.y}px`
      knob.style.translate = `${k.x - centre.x}px ${k.y - centre.y}px`
    }
    kick.classList.toggle('held', view.kick)
    hagy.classList.toggle('held', view.hagy)
  }

  const emit = (actions: InputAction[]) => {
    for (const action of actions) send(action)
    render()
  }

  const offs: (() => void)[] = []
  const on = <K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => void) => {
    el.addEventListener(type, fn)
    offs.push(() => el.removeEventListener(type, fn))
  }
  const lift = (e: PointerEvent) => emit(pointers.up(e.pointerId))

  on('pointerdown', (e) => {
    // Mouse: main button only. Touch and pen report 0 too.
    if (e.pointerType === 'mouse' && e.button !== 0) return
    e.preventDefault()
    if (pointers.tracking(e.pointerId)) return
    try {
      // A finger dragged off the pad still lifts here.
      el.setPointerCapture(e.pointerId)
    } catch {
      // The pointer is already gone; its up or cancel still arrives.
    }
    emit(pointers.down(e.pointerId, { x: e.clientX, y: e.clientY }, layout()))
  })
  on('pointermove', (e) => {
    if (!pointers.tracking(e.pointerId)) return
    emit(pointers.move(e.pointerId, { x: e.clientX, y: e.clientY }))
  })
  on('pointerup', lift)
  on('pointercancel', lift)
  on('lostpointercapture', lift)
  on('contextmenu', (e) => e.preventDefault())

  return {
    el,
    clear() {
      pointers.clear()
      render()
    },
    view: () => pointers.view(),
    showPower({ fill, ready }) {
      // In whole percent, so a slowly filling meter writes the style at most 100 times.
      const percent = Math.round(fill * 100)
      if (percent !== shownFill) {
        shownFill = percent
        hagy.style.setProperty('--fill', `${percent}%`)
      }
      if (hagy.classList.contains('ready') !== ready) hagy.classList.toggle('ready', ready)
    },
    unbind() {
      for (const off of offs.splice(0)) off()
    },
  }
}

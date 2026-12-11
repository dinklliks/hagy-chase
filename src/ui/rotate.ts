// The "turn the phone" overlay. The game is landscape only: held upright, the overlay covers
// everything until the phone is turned. `isPortrait` is the pure rule; main calls `update` on
// every resize.

/** Taller than wide. A square counts as landscape. */
export function isPortrait(width: number, height: number): boolean {
  return height > width
}

export interface RotateOverlay {
  readonly el: HTMLDivElement
  /** Shows or hides the overlay for this viewport size; returns whether it's showing. */
  update(width: number, height: number): boolean
}

const PHONE_ICON = `
<svg viewBox="0 0 64 64" aria-hidden="true">
  <rect class="phone" x="20" y="6" width="24" height="44" rx="4" />
  <path class="arrow" d="M50 40 A20 20 0 0 1 30 58 M30 58 l6 -5 M30 58 l7 3" />
</svg>`

export function createRotateOverlay(): RotateOverlay {
  const el = document.createElement('div')
  el.className = 'rotate-overlay'
  el.setAttribute('role', 'alert')
  el.innerHTML = `${PHONE_ICON}<p>סובבו את הטלפון לרוחב</p>`
  el.hidden = true
  return {
    el,
    update(width, height) {
      const show = isPortrait(width, height)
      el.hidden = !show
      return show
    },
  }
}

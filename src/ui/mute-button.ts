// The mute button, shared by every screen that shows one (the HUD and the start screen). It
// only calls back and shows a state: main wires it to the audio's mute. Ported from chagai2.

export interface MuteButton {
  el: HTMLButtonElement
  /** Show the button as on or off. */
  setMuted(muted: boolean): void
}

const MUTE_ICON = `
<svg viewBox="0 0 24 24" aria-hidden="true">
  <path class="speaker" d="M4 9 H8 L13 5 V19 L8 15 H4Z" />
  <path class="waves" d="M16 9 Q18.5 12 16 15 M18.5 6.5 Q23 12 18.5 17.5" />
  <path class="cross" d="M16 9 L22 15 M22 9 L16 15" />
</svg>`

/** `className` adds the screen's own classes (size, place) to `mute-button`. */
export function createMuteButton(onClick?: () => void, className = ''): MuteButton {
  const el = document.createElement('button')
  el.type = 'button'
  el.className = `mute-button ${className}`.trim()
  el.innerHTML = MUTE_ICON
  if (onClick) el.addEventListener('click', onClick)
  const setMuted = (muted: boolean) => {
    el.setAttribute('aria-pressed', String(muted))
    el.setAttribute('aria-label', muted ? 'הפעלת קול' : 'השתקה')
  }
  setMuted(false)
  return { el, setMuted }
}

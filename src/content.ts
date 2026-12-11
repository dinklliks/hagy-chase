// THE editable file: everything about the group that isn't game rules. Change values here,
// not in the code. Every text below is a placeholder until the group writes its own.
//
// Consent first: a face photo goes into `public/img/` (and so into the public repo and its
// history) only once that person has agreed. Until then leave the path `null`: the game draws
// a face instead and is complete without any photo. The same goes for a voice clip in
// `public/sounds/voices/`: until that person agrees, leave their slot out; the game plays a
// generic sound (or nothing) instead.

import type { VoicePack } from './audio.ts'

/** A friend you can play as. Perks, downsides and unlocks are game rules (task 31), not here. */
export interface CharacterContent {
  /** A stable key for the save file (never shown; don't rename once players have saves). */
  readonly id: string
  /** The name shown in the game. */
  readonly name: string
  /**
   * The face photo, a path under `public/` such as `'img/dani.png'`, or `null` for a drawn
   * silhouette. Crop it square to the face (chin to top of the head); it is shown in a circle.
   * If the file is missing or won't load, the silhouette is shown instead.
   */
  readonly photo: string | null
}

export interface Content {
  /**
   * Hagy's face photo, a path under `public/` such as `'img/hagy.png'`, or `null` for the
   * drawn face. Crop it square to the face (chin to top of the head, ears at the edges);
   * it is shown in an oval and the angry eyebrows, squint, whistle and steam are drawn on top
   * of it. If the file is missing or won't load, the drawn face is shown instead.
   */
  hagyPhoto: string | null
  /**
   * The group's voice clips, by sound slot: a file name under `public/sounds/voices/`, such as
   * `hagy: 'hagy-dani.m4a'`. Slots: `kick`, `goal`, `whistle` (a yellow), `red-card`, `caught`
   * (Hagy catches you, before the whistle), `hagy` (the "חאגאי" shout), `freeze` (Hagy freezing,
   * right after it), `stall` (Hagy speeding up). A slot left out, or a clip that is missing or
   * won't play, uses the generic sound (or stays silent if the slot has none).
   */
  voices: VoicePack
  /** Things Hagy says. Keep each one short (one line on a phone). At least one. */
  quotes: string[]
  /** The friends you can play as; the first is the one you start with. At least one. */
  characters: CharacterContent[]
}

export const CONTENT: Content = {
  hagyPhoto: null,
  voices: {},
  quotes: [
    'אני אתפוס אותך. תמיד תופס.',
    'לאן אתה רץ? אין לאן לברוח!',
    'עוד צעד אחד ואתה בחוץ.',
    'ראיתי את זה!',
    'שקט במגרש!',
    'אל תסתכל עליי ככה.',
  ],
  characters: [{ id: 'striker', name: 'החלוץ', photo: null }],
}

// Shared game types. Pure data, no logic. The run state itself (`GameState`) lives in `sim.ts`.

/** Milliseconds. Every time in the game is in ms. */
export type Ms = number

/** A point or direction on the pitch, in metres (x along the pitch, y across it). */
export interface Vec {
  readonly x: number
  readonly y: number
}

// ---------- Input ----------

/** What the player did since the last step, in order. */
export type InputAction =
  /** Where the stick or keys point now; length 0 (standing) to 1 (full speed). */
  | { type: 'move'; vector: Vec }
  /** The kick button or Space went down. */
  | { type: 'kickStart' }
  /** The kick button or Space came up. */
  | { type: 'kickEnd' }
  /** The "חאגאי" button or `KeyE`. */
  | { type: 'hagy' }
  /** Let go of everything (pause): stop moving, drop a charging kick without kicking. */
  | { type: 'releaseAll' }

export type StepInput = readonly InputAction[]

// ---------- Events ----------

/**
 * Something that happened during a step, for sound, effects and the HUD, in the order it
 * happened. Later tasks add more.
 */
export type GameEvent =
  /** The ball went in; `points` were added to the score, and play restarts from kick-off. */
  | { type: 'goal'; points: number }
  /**
   * A card for the player. `card` is `'red'` when this yellow reached the red (the run is over);
   * `yellows` counts them so far, this one included. `caught`: Hagy touched him. `foul`: he
   * tackled inside Hagy's vision cone.
   */
  | { type: 'card'; card: 'yellow' | 'red'; reason: CardReason; yellows: number }
  /** The run is over (a red): sent once, right after the red `card` event, with the final result. */
  | { type: 'runOver'; result: RunResult }
  /** The player kicked his ball (a tap or a charged shot). A tackle isn't a kick. */
  | { type: 'kick' }
  /** The "חאגאי" power was used: Hagy freezes on the spot. `uses` counts them, this one included. */
  | { type: 'hagy'; uses: number }
  /** The stall clock stacked another speed-up on Hagy; `stacks` is how many it has now. */
  | { type: 'stall'; stacks: number }

/** Why a card was shown. */
export type CardReason = 'caught' | 'foul'

/** How a run ended, for the result screen: its score, the goals scored and the time played. */
export interface RunResult {
  readonly score: number
  readonly goals: number
  readonly elapsed: Ms
}

// One run, stepped frame by frame: the input (the "חאגאי" power, kicks, and tackles judged by
// Hagy's vision cone), then fixed physics sub-steps (the player, Hagy, the opponents, the keeper,
// the ball and who has it), catches and cards, near-misses, goals and the run clock. Pure apart from the seeded `rng`, which the opponents
// and the keeper draw from: state in, state out, plus the events the step produced for sound,
// effects and the HUD.

import { BALL_TUNING, createBall, stepBall, type Ball, type BallTuning } from './ball.ts'
import { CARD_TUNING, NO_CARDS, giveYellow, type CardTuning, type Cards } from './cards.ts'
import { CONE_TUNING, coneOf, inCone, type ConeTuning } from './cone.ts'
import {
  HAGY_TUNING,
  freezeHagy,
  hagyStart,
  sendBack,
  startCarding,
  stepHagy,
  touches,
  type Hagy,
  type HagyTuning,
} from './hagy.ts'
import {
  NO_POWER,
  POWER_TUNING,
  canUse,
  dribbleFill,
  fillPower,
  powerBoost,
  usePower,
  watchNearMiss,
  type Power,
  type PowerTuning,
} from './hagy-power.ts'
import {
  OPPONENT_TUNING,
  backToSpots,
  createOpponents,
  passBall,
  playBall,
  stepOpponents,
  type Opponent,
  type OpponentTuning,
} from './opponents.ts'
import {
  KEEPER_TUNING,
  catchBall,
  holdOrThrow,
  keeperStart,
  stepKeeper,
  type Keeper,
  type KeeperTuning,
} from './keeper.ts'
import { PITCH, type Pitch } from './pitch.ts'
import { PLAYER_TUNING, createPlayer, stepPlayer, type Player, type PlayerTuning } from './player.ts'
import {
  DRIBBLE_TUNING,
  FREE_BALL,
  IDLE_CONTROLS,
  KICK_TUNING,
  applyInput,
  chargeKick,
  claimBall,
  dribble,
  dribbleSpot,
  isOpponent,
  kickBall,
  kickSpeed,
  tackleBall,
  tickPossession,
  type DribbleTuning,
  type KickTuning,
  type PlayerControls,
  type Possession,
} from './possession.ts'
import { createRng, type Rng } from './rng.ts'
import {
  RAMP_TUNING,
  STALL_TUNING,
  lostBall,
  speedFactor,
  stallStacks,
  withSpeedFactor,
  type RampTuning,
  type StallTuning,
} from './stall.ts'
import { fixedSteps } from './substeps.ts'
import { GOAL_POINTS, SUBSTEP } from './tuning.ts'
import type { CardReason, GameEvent, Ms, StepInput } from './types.ts'
import { length, sub } from './vec.ts'

/** What a run is played with. Upgrades and characters (tasks 30–31) pass changed copies. */
export interface RunConfig {
  readonly pitch: Pitch
  readonly player: PlayerTuning
  readonly ball: BallTuning
  readonly dribble: DribbleTuning
  readonly kick: KickTuning
  readonly hagy: HagyTuning
  readonly cards: CardTuning
  /** Hagy's vision cone: a tackle inside it is a yellow. */
  readonly cone: ConeTuning
  readonly opponents: OpponentTuning
  /** `null`: a run with no keeper (tests about the ball and goals). */
  readonly keeper: KeeperTuning | null
  /** The stall clock: Hagy speeds up with time since the last goal. */
  readonly stall: StallTuning
  /** The gentle ramp of Hagy's speed over run time. */
  readonly ramp: RampTuning
  /** The "חאגאי" power: how its meter fills, how long it freezes Hagy, the boost after. */
  readonly power: PowerTuning
}

export const DEFAULT_RUN_CONFIG: RunConfig = {
  pitch: PITCH,
  player: PLAYER_TUNING,
  ball: BALL_TUNING,
  dribble: DRIBBLE_TUNING,
  kick: KICK_TUNING,
  hagy: HAGY_TUNING,
  cards: CARD_TUNING,
  cone: CONE_TUNING,
  opponents: OPPONENT_TUNING,
  keeper: KEEPER_TUNING,
  stall: STALL_TUNING,
  ramp: RAMP_TUNING,
  power: POWER_TUNING,
}

export interface GameState {
  readonly config: RunConfig
  /** Seeded at `createRun`; advanced in place by whoever draws from it (opponents, keeper). */
  readonly rng: Rng
  /** Run time played so far (the run clock). */
  readonly elapsed: Ms
  /** Frame time not yet run as a sub-step, carried into the next step. Always below `SUBSTEP`. */
  readonly carry: Ms
  readonly score: number
  readonly goals: number
  readonly player: Player
  readonly controls: PlayerControls
  readonly ball: Ball
  readonly possession: Possession
  readonly hagy: Hagy
  /** The opponent field players, one per `config.opponents.spots`. */
  readonly opponents: readonly Opponent[]
  /** `null` when `config.keeper` is. */
  readonly keeper: Keeper | null
  readonly cards: Cards
  /** Time left of the player's protection after a yellow (he blinks and can't be caught). */
  readonly protection: Ms
  /**
   * The stall clock: sub-step time since the last goal (or the run's start), plus `stall.lostBall`
   * each time an opponent took the player's ball. Each full `stall.limit` on it speeds Hagy up.
   */
  readonly stall: Ms
  /** The "חאגאי" meter, its uses so far (each one a speed boost) and a near-miss in the making. */
  readonly power: Power
}

export interface StepResult {
  readonly state: GameState
  readonly events: readonly GameEvent[]
}

/**
 * A run at kick-off, its random numbers seeded by `seed` (the opponents' spots are the first drawn;
 * the keeper draws nothing here, only one roll per shot during play).
 */
export function createRun(seed: number, config: RunConfig = DEFAULT_RUN_CONFIG): GameState {
  const rng = createRng(seed)
  return {
    config,
    rng,
    elapsed: 0,
    carry: 0,
    score: 0,
    goals: 0,
    controls: IDLE_CONTROLS,
    ...kickOff(config),
    hagy: hagyStart(config.pitch),
    opponents: createOpponents(config.pitch, rng, config.opponents),
    keeper: config.keeper === null ? null : keeperStart(config.pitch, config.keeper),
    cards: NO_CARDS,
    protection: 0,
    stall: 0,
    power: NO_POWER,
  }
}

/**
 * Kick-off: the ball on the centre spot, the player just behind it facing the goal with the ball
 * at his feet (his to start with). Hagy isn't placed here: after a goal he walks back to the
 * centre circle (`sendBack`), and a new run puts him at `hagyStart`. The opponents go back to
 * their spots (`backToSpots`) and the keeper to the middle of his line (`keeperStart`).
 */
export function kickOff(config: RunConfig): Pick<GameState, 'player' | 'ball' | 'possession'> {
  const centre = config.pitch.centre
  const facing = { x: 1, y: 0 }
  const spot = dribbleSpot(createPlayer(centre, facing), config.dribble, config.ball)
  return {
    player: createPlayer(sub(centre, sub(spot, centre)), facing),
    ball: createBall(centre),
    possession: { ...FREE_BALL, owner: 'player' },
  }
}

/**
 * Advance the run by `dt` ms. Order: the input once (a `releaseAll` drops the stick and the
 * charge), then each released kick (or tackle), then as many fixed sub-steps as `dt` plus the carry hold
 * (`fixedSteps`), each running charge, player, Hagy, the catch, the opponents (moving and
 * choosing, drawing from `rng`), possession clocks, an opponent's pass, the player's claim and
 * dribble (so he wins a free ball both reach), the opponents' claims, steals and dribble, the
 * keeper (moving, rolling a new shot from `rng`, holding or throwing out the ball he has), ball,
 * the keeper's catch along the ball's path (a catch stops a goal on the same sub-step).
 * A goal scores `GOAL_POINTS`, sends a `goal` event, resets to kick-off, sends Hagy back to the
 * centre circle, the opponents to their spots and the keeper to his; the remaining sub-steps of
 * the frame play on from there. The run clock advances by the whole `dt`. Each kick of the
 * player's own ball sends a `kick` event (a tackle doesn't).
 *
 * Hagy's chasing speed each sub-step is his base speed times `speedFactor` of the run time, the
 * stall clock at its start and the "חאגאי" uses so far, so it is the same whatever the frame rate. The stall clock runs
 * by the sub-step, jumps by `stall.lostBall` when an opponent field player gets the player's ball
 * (`lostBall`, checked across each sub-step), and goes back to 0 on a goal. A sub-step that ends
 * with one more stack on it than it started with sends a `stall` event.
 *
 * A chasing Hagy touching an unprotected player shows a yellow (a `card` event): he stops to pull
 * it, and the player is protected for `cards.protection`. The yellow that makes a red ends the
 * run there: no more sub-steps, the clock stops at that moment, and later steps change nothing.
 * The step that shows the red sends a `runOver` event after its `card` event, with the final
 * score, goals and run time.
 *
 * A kick released without the ball, with an opponent's ball in `kick.tackleReach`, is a tackle:
 * the player wins the ball (`tackleBall`). Done inside Hagy's vision cone (`coneOf`, from where he
 * stands now, whatever he is doing), it's a foul: a yellow as for a catch, protection or not.
 * Outside the cone nothing more happens. A tackle that makes the red ends the run before the
 * frame's sub-steps.
 *
 * The "חאגאי" power, before the kicks: a `hagy` press with the meter full and Hagy not frozen
 * already (`canUse`) empties the meter and freezes him for `power.freeze` (`freezeHagy`), and
 * sends a `hagy` event (first in the step's events); once he
 * thaws he chases again, and each use adds `powerBoost` to his speed factor for the rest of the
 * run. A press with the meter not full does nothing. The meter fills each sub-step the player
 * ends with the ball (`dribbleFill`), on a near-miss (`watchNearMiss`, checked after the catch:
 * a chasing Hagy within `power.nearMissRange` of the unprotected player, who then gets away
 * uncarded) and on a goal (`power.goal`).
 */
export function step(state: GameState, dt: Ms, input: StepInput): StepResult {
  if (state.cards.red) return { state, events: [] }
  const { config } = state
  const frame = Math.max(0, dt)
  const events: GameEvent[] = []
  let { score, goals, player, ball, possession, hagy, opponents, keeper, cards, protection, stall, power } = state
  const opponentDribble: DribbleTuning = { ...config.dribble, bodyRadius: config.opponents.radius }
  let elapsed = state.elapsed + frame

  /** A yellow for `reason` (a red once they add up); unless it's the red, Hagy stops to pull it and the player is protected. True on a red. */
  const showCard = (reason: CardReason): boolean => {
    cards = giveYellow(cards, config.cards)
    events.push({ type: 'card', card: cards.red ? 'red' : 'yellow', reason, yellows: cards.yellows })
    if (cards.red) return true
    hagy = startCarding(hagy, config.hagy)
    protection = config.cards.protection
    return false
  }

  const applied = applyInput(state.controls, input)
  let controls = applied.controls
  if (applied.hagy > 0 && canUse(power, hagy)) {
    power = usePower(power)
    hagy = freezeHagy(hagy, config.power.freeze)
    events.push({ type: 'hagy', uses: power.uses })
  }
  let redOnTackle = false
  for (const held of applied.kicks) {
    if (possession.owner === 'player') {
      ;({ possession, ball } = kickBall(possession, ball, 'player', player, kickSpeed(held, config.kick), config.dribble))
      events.push({ type: 'kick' })
      continue
    }
    if (!isOpponent(possession.owner)) continue
    const tackle = tackleBall(possession, ball, 'player', player, config.kick, config.dribble, config.ball)
    if (tackle.possession.owner !== 'player') continue
    ;({ possession, ball } = tackle)
    if (inCone(coneOf(hagy, config.cone), player.pos) && showCard('foul')) {
      redOnTackle = true
      break
    }
  }

  let { steps, leftover } = fixedSteps(state.carry, frame, SUBSTEP)
  if (redOnTackle) {
    // The run ends at the tackle, before this frame's sub-steps.
    elapsed = state.elapsed - state.carry
    steps = 0
    leftover = 0
  }
  for (let i = 0; i < steps; i++) {
    const played = state.elapsed - state.carry + i * SUBSTEP
    const factor = speedFactor(played, stall, config.stall, config.ramp, powerBoost(power, config.power))
    const hagyTuning = withSpeedFactor(config.hagy, factor)
    const before = possession
    const stacked = stallStacks(stall, config.stall)
    controls = chargeKick(controls, SUBSTEP, config.kick)
    player = stepPlayer(player, controls.move, SUBSTEP, config.pitch.bounds, config.player)
    hagy = stepHagy(hagy, player, SUBSTEP, config.pitch, hagyTuning)
    protection = Math.max(0, protection - SUBSTEP)
    if (hagy.mode === 'chasing' && protection === 0 && touches(hagy, player, config.player.radius, config.hagy)) {
      if (showCard('caught')) {
        // The run ends on this sub-step: the clock counts only the time played up to it.
        elapsed = state.elapsed - state.carry + (i + 1) * SUBSTEP
        leftover = 0
        break
      }
    }
    const gap = length(sub(player.pos, hagy.pos)) - config.player.radius - config.hagy.radius
    power = watchNearMiss(power, gap, hagy.mode === 'chasing' && protection === 0, config.power).power
    const team = stepOpponents(
      opponents,
      { player, ball, possession, pitch: config.pitch, ballTuning: config.ball },
      SUBSTEP,
      state.rng,
      config.opponents,
    )
    opponents = team.team
    possession = tickPossession(possession, SUBSTEP)
    const pass = team.pass
    const passer = pass === null ? undefined : opponents.find((o) => o.id === pass.from)
    if (pass !== null && passer !== undefined) {
      ;({ possession, ball } = passBall({ possession, ball }, passer, pass.to, opponentDribble, config.ball, config.opponents))
    }
    ;({ possession, ball } = claimBall(possession, ball, 'player', player, config.dribble, config.ball))
    ;({ possession, ball } = dribble(possession, ball, 'player', player, config.dribble, config.ball))
    ;({ possession, ball } = playBall(opponents, { possession, ball }, opponentDribble, config.ball))
    if (possession.owner === 'player') power = dribbleFill(power, SUBSTEP, config.power)
    stall += SUBSTEP
    if (lostBall(before, possession)) stall += Math.max(0, config.stall.lostBall)
    if (keeper !== null && config.keeper !== null) {
      const view = { ball, possession, pitch: config.pitch, ballTuning: config.ball }
      keeper = stepKeeper(keeper, view, SUBSTEP, state.rng, config.keeper)
      ;({ possession, ball } = holdOrThrow(
        keeper,
        { possession, ball },
        { player, opponents },
        config.dribble,
        config.ball,
        config.keeper,
      ))
    }
    const from = ball.pos
    const moved = stepBall(ball, SUBSTEP, config.pitch, config.ball)
    ball = moved.ball
    let caught = false
    if (keeper !== null && config.keeper !== null && possession.owner !== 'keeper') {
      ;({ possession, ball } = catchBall(keeper, { possession, ball }, from, config.pitch, config.dribble, config.ball, config.keeper))
      caught = possession.owner === 'keeper'
    }
    if (moved.goal && !caught) {
      score += GOAL_POINTS
      goals += 1
      events.push({ type: 'goal', points: GOAL_POINTS })
      stall = 0
      power = fillPower(power, config.power.goal)
      ;({ player, ball, possession } = kickOff(config))
      hagy = sendBack(hagy)
      opponents = backToSpots(opponents, config.opponents)
      if (config.keeper !== null) keeper = keeperStart(config.pitch, config.keeper)
    }
    // Checked after the goal, so a goal on the sub-step that would have stacked one stacks nothing.
    const stacks = stallStacks(stall, config.stall)
    if (stacks > stacked) events.push({ type: 'stall', stacks })
  }

  // A red ends the run (the step returned at the top if it was already over).
  if (cards.red) events.push({ type: 'runOver', result: { score, goals, elapsed } })

  return {
    state: {
      ...state,
      elapsed,
      carry: leftover,
      score,
      goals,
      player,
      controls,
      ball,
      possession,
      hagy,
      opponents,
      keeper,
      cards,
      protection,
      stall,
      power,
    },
    events,
  }
}

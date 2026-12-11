// Who has the ball, dribbling, and kicking. Pure; the sim runs `tickPossession`, `claimBall`,
// `dribble` and then `stepBall` once per sub-step, and `kickBall` when a kick is released.
//
// Dribbling is small touches, not glue: the owner sends the ball a little ahead of where he will
// be, it rolls and slows, he catches up, and once it strays from its spot in front of him he
// touches it again. A free ball is claimed by touching it. A kick is a tap (released quickly: a
// short kick ahead to chase) or a charged shot whose power grows with the time held. Opponents
// take an owned ball by touching it (`stealBall`), once its owner has had it a moment; the player
// takes one by a tackle (`tackleBall`), a kick without the ball near it.

import { BALL_TUNING, rollDistance, type Ball, type BallTuning } from './ball.ts'
import type { Ms, StepInput, Vec } from './types.ts'
import {
  CLAIM_BLOCK,
  CLAIM_MARGIN,
  DRIBBLE_GAP,
  DRIBBLE_LOSE_RANGE,
  DRIBBLE_TOUCH_INTERVAL,
  DRIBBLE_TOUCH_LEAD,
  DRIBBLE_TOUCH_SLACK,
  DRIBBLE_TOUCH_TIME,
  KICK_MAX_CHARGE,
  KICK_MAX_SPEED,
  KICK_MIN_SPEED,
  KICK_TAP_SPEED,
  KICK_TAP_TIME,
  PLAYER_RADIUS,
  STEAL_GRACE,
  TACKLE_REACH,
} from './tuning.ts'
import { ZERO, add, clampLength, length, normalize, scale, sub } from './vec.ts'

/** An opponent field player, numbered from 0 (`opponents.ts`). */
export type OpponentId = `opponent-${number}`

/** Who can own the ball. The keeper holds it in his hands (`keeper.ts`). */
export type OwnerId = 'player' | 'keeper' | OpponentId

/** Whether `owner` is an opponent field player (not the keeper, the player or nobody). */
export function isOpponent(owner: OwnerId | null): owner is OpponentId {
  return owner !== null && owner.startsWith('opponent-')
}

/** Anything that can own the ball: a `Player` fits. */
export interface Body {
  readonly pos: Vec
  readonly vel: Vec
  /** Length 1. The ball is kept, and kicked, this way. */
  readonly facing: Vec
}

export interface Possession {
  /** Who has the ball; `null` for a free ball. */
  readonly owner: OwnerId | null
  /** ms since the owner last touched the ball. */
  readonly sinceTouch: Ms
  /** ms since the owner got the ball (0 for a free ball). Nobody steals it before `stealGrace`. */
  readonly held: Ms
  /** Who kicked last; they can't claim the ball until `claimBlock` runs out. */
  readonly kicker: OwnerId | null
  /** ms left before `kicker` can claim the ball again. */
  readonly claimBlock: Ms
}

/** Dribble numbers, so upgrades (dribble control) can pass changed copies. */
export interface DribbleTuning {
  /** Radius of the owner's body, in metres. */
  readonly bodyRadius: number
  /** Gap between the body and the ball's spot in front of it. */
  readonly gap: number
  /** A touch sends the ball to where the owner will be this long from now (ms)... */
  readonly touchTime: Ms
  /** ...plus this much more of his running (ms). */
  readonly touchLead: Ms
  /** How far the ball may stray from its spot before the next touch. */
  readonly touchSlack: number
  /** Shortest time between touches (ms). */
  readonly touchInterval: Ms
  /** An owned ball further than this from the owner's centre is lost. */
  readonly loseRange: number
  /** A free ball is claimed when its edge is this close to the body. */
  readonly claimMargin: number
  /** After a kick, the kicker can't claim the ball for this long (ms). */
  readonly claimBlock: Ms
  /** A ball can't be stolen until its owner has had it this long (ms). */
  readonly stealGrace: Ms
}

export const DRIBBLE_TUNING: DribbleTuning = {
  bodyRadius: PLAYER_RADIUS,
  gap: DRIBBLE_GAP,
  touchTime: DRIBBLE_TOUCH_TIME,
  touchLead: DRIBBLE_TOUCH_LEAD,
  touchSlack: DRIBBLE_TOUCH_SLACK,
  touchInterval: DRIBBLE_TOUCH_INTERVAL,
  loseRange: DRIBBLE_LOSE_RANGE,
  claimMargin: CLAIM_MARGIN,
  claimBlock: CLAIM_BLOCK,
  stealGrace: STEAL_GRACE,
}

/** Kick numbers, so upgrades (shot power) can pass changed copies. */
export interface KickTuning {
  /** Released sooner than this (ms) is a tap. */
  readonly tapTime: Ms
  /** Charging stops here (ms). */
  readonly maxCharge: Ms
  /** m/s of a tap. */
  readonly tapSpeed: number
  /** m/s of a shot released at `tapTime`. */
  readonly minSpeed: number
  /** m/s of a shot held for `maxCharge`. */
  readonly maxSpeed: number
  /** A kick without the ball tackles a ball whose edge is this close to the body. */
  readonly tackleReach: number
}

export const KICK_TUNING: KickTuning = {
  tapTime: KICK_TAP_TIME,
  maxCharge: KICK_MAX_CHARGE,
  tapSpeed: KICK_TAP_SPEED,
  minSpeed: KICK_MIN_SPEED,
  maxSpeed: KICK_MAX_SPEED,
  tackleReach: TACKLE_REACH,
}

/** Nobody has the ball and anyone may claim it. */
export const FREE_BALL: Possession = { owner: null, sinceTouch: 0, held: 0, kicker: null, claimBlock: 0 }

// ---------- Controls ----------

/** What the player is holding: the stick and the kick button. */
export interface PlayerControls {
  /** The stick, length 0..1. */
  readonly move: Vec
  /** ms the kick has been held, or `null` when it isn't held. */
  readonly charge: Ms | null
}

export const IDLE_CONTROLS: PlayerControls = { move: ZERO, charge: null }

export interface AppliedInput {
  readonly controls: PlayerControls
  /** The time held of each kick released in this input, in order. */
  readonly kicks: readonly Ms[]
  /** How many times the "חאגאי" button or key was pressed in this input. */
  readonly hagy: number
}

/**
 * The controls after `input`. `kickStart` begins a charge (a repeat while held changes nothing),
 * `kickEnd` releases it as a kick, and `releaseAll` lets go of the stick and drops a charge
 * without kicking. `hagy` presses are only counted, for the sim to use the "חאגאי" power.
 */
export function applyInput(controls: PlayerControls, input: StepInput): AppliedInput {
  let { move, charge } = controls
  const kicks: Ms[] = []
  let hagy = 0
  for (const action of input) {
    switch (action.type) {
      case 'move':
        move = clampLength(action.vector, 1)
        break
      case 'kickStart':
        if (charge === null) charge = 0
        break
      case 'kickEnd':
        if (charge !== null) kicks.push(charge)
        charge = null
        break
      case 'releaseAll':
        move = ZERO
        charge = null
        break
      case 'hagy':
        hagy += 1
        break
    }
  }
  return { controls: { move, charge }, kicks, hagy }
}

/** The controls after `dt` ms: a held kick charges, up to `maxCharge`. */
export function chargeKick(
  controls: PlayerControls,
  dt: Ms,
  tuning: KickTuning = KICK_TUNING,
): PlayerControls {
  if (controls.charge === null) return controls
  return { ...controls, charge: Math.min(tuning.maxCharge, controls.charge + Math.max(0, dt)) }
}

/** Ball speed for a kick held `held` ms: a tap, or a shot growing from `minSpeed` to `maxSpeed`. */
export function kickSpeed(held: Ms, tuning: KickTuning = KICK_TUNING): number {
  if (held < tuning.tapTime) return tuning.tapSpeed
  const span = tuning.maxCharge - tuning.tapTime
  const level = span > 0 ? Math.min(1, (held - tuning.tapTime) / span) : 1
  return tuning.minSpeed + (tuning.maxSpeed - tuning.minSpeed) * level
}

// ---------- Possession ----------

export interface BallControl {
  readonly possession: Possession
  readonly ball: Ball
}

/** Where the ball sits in front of `body`. */
export function dribbleSpot(
  body: Body,
  tuning: DribbleTuning = DRIBBLE_TUNING,
  ballTuning: BallTuning = BALL_TUNING,
): Vec {
  return add(body.pos, scale(body.facing, tuning.bodyRadius + ballTuning.radius + tuning.gap))
}

/**
 * Possession's clocks after `dt` ms. Run once per sub-step, before claiming and dribbling. One
 * clock for everyone: `sinceTouch` and `held` belong to whoever owns the ball now (both restart
 * when it changes hands), and `claimBlock` only stops `kicker`.
 */
export function tickPossession(possession: Possession, dt: Ms): Possession {
  const d = Math.max(0, dt)
  const claimBlock = Math.max(0, possession.claimBlock - d)
  return {
    ...possession,
    sinceTouch: possession.sinceTouch + d,
    held: possession.owner === null ? 0 : possession.held + d,
    claimBlock,
    kicker: claimBlock > 0 ? possession.kicker : null,
  }
}

/**
 * `id` takes a free ball that touches its body (unless it just kicked it), with a first touch
 * that brings the ball to its spot. An owned ball is left alone (that's `stealBall`).
 */
export function claimBall(
  possession: Possession,
  ball: Ball,
  id: OwnerId,
  body: Body,
  tuning: DribbleTuning = DRIBBLE_TUNING,
  ballTuning: BallTuning = BALL_TUNING,
): BallControl {
  if (possession.owner !== null) return { possession, ball }
  if (possession.kicker === id && possession.claimBlock > 0) return { possession, ball }
  if (!inReach(ball, body, tuning, ballTuning)) return { possession, ball }
  return {
    possession: { owner: id, sinceTouch: 0, held: 0, kicker: null, claimBlock: 0 },
    ball: touch(ball, body, tuning, ballTuning),
  }
}

/**
 * `id` takes a ball someone else owns by touching it with its body (the same reach as a claim),
 * once the owner has had it for `stealGrace`, with a first touch to its own spot. A free ball,
 * or one `id` already owns, is left alone. Who may steal from whom is the caller's rule:
 * opponents steal from the player, never from each other.
 */
export function stealBall(
  possession: Possession,
  ball: Ball,
  id: OwnerId,
  body: Body,
  tuning: DribbleTuning = DRIBBLE_TUNING,
  ballTuning: BallTuning = BALL_TUNING,
): BallControl {
  if (possession.owner === null || possession.owner === id) return { possession, ball }
  if (possession.held < tuning.stealGrace) return { possession, ball }
  if (!inReach(ball, body, tuning, ballTuning)) return { possession, ball }
  return {
    possession: { owner: id, sinceTouch: 0, held: 0, kicker: null, claimBlock: 0 },
    ball: touch(ball, body, tuning, ballTuning),
  }
}

/**
 * A tackle: `id` takes a ball someone else owns when its edge is within `tackleReach` of its body,
 * with a first touch to its own spot. Unlike `stealBall` it needs no contact and ignores
 * `stealGrace`: a tackle in reach always wins the ball. A free ball, or one `id` already owns, is
 * left alone. Who may tackle whom is the caller's rule: the player tackles opponents.
 */
export function tackleBall(
  possession: Possession,
  ball: Ball,
  id: OwnerId,
  body: Body,
  kick: KickTuning = KICK_TUNING,
  tuning: DribbleTuning = DRIBBLE_TUNING,
  ballTuning: BallTuning = BALL_TUNING,
): BallControl {
  const reach: DribbleTuning = { ...tuning, claimMargin: Math.max(0, kick.tackleReach), stealGrace: 0 }
  return stealBall(possession, ball, id, body, reach, ballTuning)
}

/** Whether the ball's edge is within `claimMargin` of the body. */
function inReach(ball: Ball, body: Body, tuning: DribbleTuning, ballTuning: BallTuning): boolean {
  return length(sub(ball.pos, body.pos)) <= tuning.bodyRadius + ballTuning.radius + tuning.claimMargin
}

/**
 * The owner `id` keeps the ball: once it strays `touchSlack` from its spot in front of him (and
 * the last touch was at least `touchInterval` ago) he touches it toward where he'll be. A ball
 * further than `loseRange` is lost. Nothing happens if `id` doesn't have the ball.
 */
export function dribble(
  possession: Possession,
  ball: Ball,
  id: OwnerId,
  body: Body,
  tuning: DribbleTuning = DRIBBLE_TUNING,
  ballTuning: BallTuning = BALL_TUNING,
): BallControl {
  if (possession.owner !== id) return { possession, ball }
  if (length(sub(ball.pos, body.pos)) > tuning.loseRange) {
    return { possession: { ...possession, owner: null, held: 0 }, ball }
  }
  if (possession.sinceTouch < tuning.touchInterval) return { possession, ball }
  const stray = length(sub(ball.pos, dribbleSpot(body, tuning, ballTuning)))
  if (stray <= tuning.touchSlack) return { possession, ball }
  return {
    possession: { ...possession, sinceTouch: 0 },
    ball: touch(ball, body, tuning, ballTuning),
  }
}

/**
 * `id` kicks the ball the way it faces at `speed` m/s, if it has the ball; it becomes a free ball
 * that `id` can't claim for `claimBlock` ms. Otherwise nothing changes.
 */
export function kickBall(
  possession: Possession,
  ball: Ball,
  id: OwnerId,
  body: Body,
  speed: number,
  tuning: DribbleTuning = DRIBBLE_TUNING,
): BallControl {
  if (possession.owner !== id) return { possession, ball }
  return {
    possession: { owner: null, sinceTouch: 0, held: 0, kicker: id, claimBlock: tuning.claimBlock },
    ball: { pos: ball.pos, vel: scale(body.facing, Math.max(0, speed)) },
  }
}

/**
 * A touch: the ball is sent toward its spot in front of where `body` will be `touchTime` from
 * now (plus `touchLead` more of its running), at the speed that rolls it there in that time.
 */
function touch(ball: Ball, body: Body, tuning: DribbleTuning, ballTuning: BallTuning): Ball {
  const seconds = tuning.touchTime / 1000
  const ahead = scale(body.vel, (tuning.touchTime + tuning.touchLead) / 1000)
  const target = add(dribbleSpot(body, tuning, ballTuning), ahead)
  const way = sub(target, ball.pos)
  const speed = launchSpeed(length(way), seconds, ballTuning)
  return { pos: ball.pos, vel: scale(normalize(way), speed) }
}

/** The speed (up to `maxSpeed`) at which a free ball rolls `distance` in `seconds`. */
export function launchSpeed(distance: number, seconds: number, t: BallTuning): number {
  if (distance <= 0) return 0
  if (rollDistance(t.maxSpeed, seconds, t) <= distance) return t.maxSpeed
  let lo = 0
  let hi = t.maxSpeed
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2
    if (rollDistance(mid, seconds, t) < distance) lo = mid
    else hi = mid
  }
  return (lo + hi) / 2
}

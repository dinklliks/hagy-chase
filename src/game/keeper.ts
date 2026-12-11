// The keeper: he moves only along his line in front of the goal, following the ball's side a
// little late (his reaction). A free ball heading into the mouth is a shot, and each shot gets one
// seeded roll, `saveChance`, falling with its power and with how far from him it crosses the line.
// Saved, he dives at it once his reaction time is up and catches it within his stretched reach;
// beaten, he dives the wrong way and can't touch it. He also catches any other free ball (or the
// player's ball) that reaches him. He holds a caught ball a moment, then throws it out to the
// opponent furthest from the player. Pure apart from the `rng`; run once per sub-step:
// `stepKeeper` and `holdOrThrow` before `stepBall`, then `catchBall` with where the ball came from.
//
// The catch tests the whole path the ball moved in the sub-step, not just where it ended, so even
// the hardest shot can't pass through him between two checks. Only the part of the path in front
// of the goal line counts: he can't reach into the net.

import { rollDistance, type Ball, type BallTuning } from './ball.ts'
import type { Pitch, Rect } from './pitch.ts'
import { createPlayer, stepPlayer, type Player, type PlayerTuning } from './player.ts'
import {
  kickBall,
  launchSpeed,
  type BallControl,
  type DribbleTuning,
  type Possession,
} from './possession.ts'
import type { Rng } from './rng.ts'
import {
  KEEPER_ACCEL,
  KEEPER_ARRIVE,
  KEEPER_CATCH_MARGIN,
  KEEPER_CORNER_LOSS,
  KEEPER_DECEL,
  KEEPER_DIVE_ACCEL,
  KEEPER_DIVE_REACH,
  KEEPER_DIVE_SPEED,
  KEEPER_EASY_SPEED,
  KEEPER_HARD_SPEED,
  KEEPER_HOLD,
  KEEPER_LINE_GAP,
  KEEPER_POWER_LOSS,
  KEEPER_RADIUS,
  KEEPER_REACTION,
  KEEPER_SAVE_MAX,
  KEEPER_SIDE,
  KEEPER_SPEED,
  KEEPER_THROW_DISTANCE,
  KEEPER_THROW_TIME,
  KEEPER_TRACK,
} from './tuning.ts'
import type { Ms, Vec } from './types.ts'
import { ZERO, add, length, normalize, scale, sub } from './vec.ts'

/** A shot on its way: decided once, when it is first seen. */
export interface Shot {
  /** Whether the roll gave him this one. Beaten, he can't touch the ball until the shot is over. */
  readonly saves: boolean
  /** Time left before he dives. */
  readonly wait: Ms
  /** Where (y) it was heading to cross the goal line when he first saw it. */
  readonly at: number
}

export interface Keeper extends Player {
  /** Where (y) along his line he is heading: the ball's side, followed late by `reaction`. */
  readonly aim: number
  /** The shot coming at him, or `null`. */
  readonly shot: Shot | null
}

/** The keeper's numbers, so waves and tests can pass changed copies. */
export interface KeeperTuning {
  /** He stands this far in front of the goal line. */
  readonly lineGap: number
  /** His line reaches this far past each post. */
  readonly side: number
  /** Along his line, m/s and m/s². */
  readonly speed: number
  readonly accel: number
  readonly decel: number
  readonly radius: number
  /** Share of the ball's distance from the goal's middle (across) he follows. */
  readonly track: number
  /** He slows down within this distance of where he wants to be. */
  readonly arrive: number
  /** How late he follows the ball, and how long after seeing a shot he dives (ms). */
  readonly reaction: Ms
  /** Diving, m/s and m/s². */
  readonly diveSpeed: number
  readonly diveAccel: number
  /** Extra reach of his hands while diving for a save. */
  readonly diveReach: number
  /** A ball whose edge is this close to his body is caught. */
  readonly catchMargin: number
  /** Save chance of the easiest shot (no power, straight at him). */
  readonly saveMax: number
  /** Share of the chance lost at full power, and at a corner (half the goal's width from him). */
  readonly powerLoss: number
  readonly cornerLoss: number
  /** Shot speeds (m/s) from no power to full power. */
  readonly easySpeed: number
  readonly hardSpeed: number
  /** He holds a caught ball this long (ms)... */
  readonly hold: Ms
  /** ...then throws it to arrive this long after it leaves his hands (ms)... */
  readonly throwTime: Ms
  /** ...this far out in front of him when there is nobody to throw to. */
  readonly throwDistance: number
}

export const KEEPER_TUNING: KeeperTuning = {
  lineGap: KEEPER_LINE_GAP,
  side: KEEPER_SIDE,
  speed: KEEPER_SPEED,
  accel: KEEPER_ACCEL,
  decel: KEEPER_DECEL,
  radius: KEEPER_RADIUS,
  track: KEEPER_TRACK,
  arrive: KEEPER_ARRIVE,
  reaction: KEEPER_REACTION,
  diveSpeed: KEEPER_DIVE_SPEED,
  diveAccel: KEEPER_DIVE_ACCEL,
  diveReach: KEEPER_DIVE_REACH,
  catchMargin: KEEPER_CATCH_MARGIN,
  saveMax: KEEPER_SAVE_MAX,
  powerLoss: KEEPER_POWER_LOSS,
  cornerLoss: KEEPER_CORNER_LOSS,
  easySpeed: KEEPER_EASY_SPEED,
  hardSpeed: KEEPER_HARD_SPEED,
  hold: KEEPER_HOLD,
  throwTime: KEEPER_THROW_TIME,
  throwDistance: KEEPER_THROW_DISTANCE,
}

/** Out toward the field: the way he faces, and where his hands hold the ball. */
const OUT: Vec = { x: -1, y: 0 }
/** Diving, he slows down within this distance of where he dives to. */
const DIVE_ARRIVE = 0.25

// ---------- Where he stands ----------

/** x of his line. */
export function keeperX(pitch: Pitch, tuning: KeeperTuning = KEEPER_TUNING): number {
  return pitch.goal.lineX - tuning.lineGap
}

/** The middle of the goal mouth, across (y). */
export function mouthMiddle(pitch: Pitch): number {
  return (pitch.goal.mouthMinY + pitch.goal.mouthMaxY) / 2
}

/**
 * Where his body may be, as bounds for `stepPlayer`: exactly on his line along x, and from `side`
 * past one post to `side` past the other across.
 */
export function keeperArea(pitch: Pitch, tuning: KeeperTuning = KEEPER_TUNING): Rect {
  const x = keeperX(pitch, tuning)
  const r = tuning.radius
  return {
    minX: x - r,
    maxX: x + r,
    minY: pitch.goal.mouthMinY - tuning.side,
    maxY: pitch.goal.mouthMaxY + tuning.side,
  }
}

/** A run's keeper, and after every goal: standing in the middle of his line, facing the field. */
export function keeperStart(pitch: Pitch, tuning: KeeperTuning = KEEPER_TUNING): Keeper {
  const y = mouthMiddle(pitch)
  return { ...createPlayer({ x: keeperX(pitch, tuning), y }, OUT), aim: y, shot: null }
}

/**
 * Where across (y) he wants to stand for a ball at `ballPos`: `track` of its distance from the
 * goal's middle, toward its side, never so far that his body passes a post.
 */
export function trackY(ballPos: Vec, pitch: Pitch, tuning: KeeperTuning = KEEPER_TUNING): number {
  const mid = mouthMiddle(pitch)
  const most = Math.max(0, (pitch.goal.mouthMaxY - pitch.goal.mouthMinY) / 2 - tuning.radius)
  return mid + clamp((ballPos.y - mid) * tuning.track, -most, most)
}

/** Where his hands hold the ball: just in front of him, toward the field. */
export function handSpot(keeper: Player, ballTuning: BallTuning, tuning: KeeperTuning = KEEPER_TUNING): Vec {
  return add(keeper.pos, scale(OUT, tuning.radius + ballTuning.radius))
}

// ---------- Shots ----------

/**
 * Where (y) a ball rolling straight on will wholly cross the goal line, if it is heading into the
 * mouth and has the pace to get there (friction and drag, no bounces). `null` otherwise, and for a
 * ball already over the line.
 */
export function goalCrossing(ball: Ball, pitch: Pitch, ballTuning: BallTuning): number | null {
  const g = pitch.goal
  const speed = length(ball.vel)
  if (ball.vel.x <= 0 || speed === 0 || ball.pos.x > g.lineX) return null
  const ahead = g.lineX + ballTuning.radius - ball.pos.x
  if ((rollDistance(speed, Infinity, ballTuning) * ball.vel.x) / speed < ahead) return null
  const y = ball.pos.y + (ball.vel.y * (g.lineX - ball.pos.x)) / ball.vel.x
  return y >= g.mouthMinY && y <= g.mouthMaxY ? y : null
}

/** How far (0..1) a shot crossing at `at` is from him: 1 is half the goal's width away, or more. */
export function cornerShare(keeper: Player, at: number, pitch: Pitch): number {
  const half = (pitch.goal.mouthMaxY - pitch.goal.mouthMinY) / 2
  return half > 0 ? clamp(Math.abs(at - keeper.pos.y) / half, 0, 1) : 1
}

/**
 * The chance (0..1) he saves a shot at `speed` m/s, `corner` (0..1, `cornerShare`) away from him:
 * `saveMax`, less `powerLoss` of it at full power and less `cornerLoss` at a corner, both scaled
 * in between and multiplied.
 */
export function saveChance(speed: number, corner: number, tuning: KeeperTuning = KEEPER_TUNING): number {
  const span = tuning.hardSpeed - tuning.easySpeed
  const power = span > 0 ? clamp((speed - tuning.easySpeed) / span, 0, 1) : speed >= tuning.hardSpeed ? 1 : 0
  const c = clamp(corner, 0, 1)
  return clamp(tuning.saveMax * (1 - tuning.powerLoss * power) * (1 - tuning.cornerLoss * c), 0, 1)
}

/** Whether he is diving for a shot he saves: his hands reach `diveReach` further. */
export function diving(keeper: Keeper): boolean {
  return keeper.shot !== null && keeper.shot.saves && keeper.shot.wait <= 0
}

// ---------- Stepping ----------

/** What the keeper sees each sub-step. */
export interface KeeperView {
  readonly ball: Ball
  readonly possession: Possession
  readonly pitch: Pitch
  readonly ballTuning: BallTuning
}

/**
 * The keeper after `dt` ms. A free ball moving toward the goal that `goalCrossing` puts in the
 * mouth starts a shot, rolled once from `rng` with `saveChance`; the shot lasts while the ball is
 * free and still moving toward the goal. Once `reaction` is up he dives (at `diveSpeed`) to where
 * it crosses his line if he saves it, the other way if not. Otherwise he walks his line toward
 * `aim`, which follows `trackY` late by `reaction` (or the middle while he holds the ball).
 */
export function stepKeeper(
  keeper: Keeper,
  view: KeeperView,
  dt: Ms,
  rng: Rng,
  tuning: KeeperTuning = KEEPER_TUNING,
): Keeper {
  const { ball, possession, pitch } = view
  const d = Math.max(0, dt)
  const shot = nextShot(keeper, view, d, rng, tuning)
  const area = keeperArea(pitch, tuning)
  const y = keeper.pos.y

  if (shot !== null && shot.wait <= 0) {
    const dive: PlayerTuning = {
      maxSpeed: tuning.diveSpeed,
      accel: tuning.diveAccel,
      decel: tuning.diveAccel,
      radius: tuning.radius,
    }
    const target = shot.saves ? interceptY(ball, keeperX(pitch, tuning)) : y + (shot.at > y ? -1 : 1) * pitch.width
    const moved = stepPlayer(keeper, along(target - y, DIVE_ARRIVE), d, area, dive)
    return { ...moved, aim: keeper.aim, shot }
  }

  const body: PlayerTuning = {
    maxSpeed: tuning.speed,
    accel: tuning.accel,
    decel: tuning.decel,
    radius: tuning.radius,
  }
  const target = possession.owner === 'keeper' ? mouthMiddle(pitch) : trackY(ball.pos, pitch, tuning)
  const aim = tuning.reaction > 0 ? keeper.aim + (target - keeper.aim) * Math.min(1, d / tuning.reaction) : target
  const moved = stepPlayer(keeper, along(aim - y, tuning.arrive), d, area, body)
  return { ...moved, aim, shot }
}

/**
 * The ball in his hands for one sub-step, before `stepBall`. Held for less than `hold`, it stays in
 * his hands; then he throws it to the opponent furthest from the player (or `throwDistance` out
 * in front of him), at the speed that gets it there in `throwTime`. Like any kick, it's a free
 * ball he can't catch back for `claimBlock`. Nothing happens if he doesn't have the ball.
 */
export function holdOrThrow(
  keeper: Keeper,
  control: BallControl,
  view: { readonly player: Player; readonly opponents: readonly Player[] },
  dribbleTuning: DribbleTuning,
  ballTuning: BallTuning,
  tuning: KeeperTuning = KEEPER_TUNING,
): BallControl {
  const { possession } = control
  if (possession.owner !== 'keeper') return control
  const inHands: Ball = { pos: handSpot(keeper, ballTuning, tuning), vel: ZERO }
  if (possession.held < tuning.hold) return { possession, ball: inHands }
  const to = throwTarget(keeper, view.player, view.opponents, tuning)
  const way = sub(to, inHands.pos)
  const facing = length(way) > 0 ? normalize(way) : OUT
  const speed = launchSpeed(length(way), Math.max(0, tuning.throwTime) / 1000, ballTuning)
  return kickBall(possession, inHands, 'keeper', { ...keeper, facing }, speed, dribbleTuning)
}

/** Where he throws: the opponent furthest from the player, or `throwDistance` out in front of him. */
export function throwTarget(
  keeper: Player,
  player: Player,
  opponents: readonly Player[],
  tuning: KeeperTuning = KEEPER_TUNING,
): Vec {
  let best: Vec | null = null
  let bestGap = -Infinity
  for (const o of opponents) {
    const gap = length(sub(o.pos, player.pos))
    if (gap > bestGap) {
      best = o.pos
      bestGap = gap
    }
  }
  return best ?? add(keeper.pos, scale(OUT, tuning.throwDistance))
}

/**
 * After `stepBall` moved the ball from `from` to `control.ball.pos`: he catches it if any point of
 * that path in front of the goal line came within his reach (body plus ball plus `catchMargin`,
 * plus `diveReach` while `diving`). He catches a free ball unless he is beaten on this shot or
 * just threw it, and the player's ball once the player has had it `stealGrace`; never an
 * opponent's. Caught, the ball is in his hands.
 */
export function catchBall(
  keeper: Keeper,
  control: BallControl,
  from: Vec,
  pitch: Pitch,
  dribbleTuning: DribbleTuning,
  ballTuning: BallTuning,
  tuning: KeeperTuning = KEEPER_TUNING,
): BallControl {
  const { possession, ball } = control
  if (!mayCatch(keeper, possession, dribbleTuning)) return control
  const path = frontPart(from, ball.pos, pitch.goal.lineX)
  if (path === null) return control
  const reach = tuning.radius + ballTuning.radius + tuning.catchMargin + (diving(keeper) ? tuning.diveReach : 0)
  if (distanceToSegment(keeper.pos, path[0], path[1]) > reach) return control
  return {
    possession: { owner: 'keeper', sinceTouch: 0, held: 0, kicker: null, claimBlock: 0 },
    ball: { pos: handSpot(keeper, ballTuning, tuning), vel: ZERO },
  }
}

// ---------- Helpers ----------

/** The shot after `dt`: kept (counting down to the dive), started (one roll), or over. */
function nextShot(keeper: Keeper, view: KeeperView, dt: Ms, rng: Rng, tuning: KeeperTuning): Shot | null {
  const { ball, possession, pitch, ballTuning } = view
  if (possession.owner !== null || ball.vel.x <= 0) return null
  if (keeper.shot !== null) return { ...keeper.shot, wait: Math.max(0, keeper.shot.wait - dt) }
  const at = goalCrossing(ball, pitch, ballTuning)
  if (at === null) return null
  const chance = saveChance(length(ball.vel), cornerShare(keeper, at, pitch), tuning)
  return { saves: rng.chance(chance), wait: Math.max(0, tuning.reaction), at }
}

function mayCatch(keeper: Keeper, possession: Possession, dribbleTuning: DribbleTuning): boolean {
  if (possession.owner === null) {
    if (possession.kicker === 'keeper' && possession.claimBlock > 0) return false
    return keeper.shot === null || keeper.shot.saves
  }
  return possession.owner === 'player' && possession.held >= dribbleTuning.stealGrace
}

/** Where (y) the ball, rolling straight, crosses x; where it is now if it isn't heading there. */
function interceptY(ball: Ball, x: number): number {
  if (ball.vel.x <= 0 || ball.pos.x >= x) return ball.pos.y
  return ball.pos.y + (ball.vel.y * (x - ball.pos.x)) / ball.vel.x
}

/** A move along his line toward `dy` away, full speed until within `arrive` of it. */
function along(dy: number, arrive: number): Vec {
  return { x: 0, y: arrive > 0 ? clamp(dy / arrive, -1, 1) : Math.sign(dy) }
}

/** The part of the path from `a` to `b` in front of the goal line (x ≤ `lineX`); `null` if none. */
function frontPart(a: Vec, b: Vec, lineX: number): [Vec, Vec] | null {
  if (a.x > lineX && b.x > lineX) return null
  if (a.x <= lineX && b.x <= lineX) return [a, b]
  const cut = add(a, scale(sub(b, a), (lineX - a.x) / (b.x - a.x)))
  return a.x <= lineX ? [a, cut] : [cut, b]
}

/** Distance from `p` to the segment from `a` to `b`. */
function distanceToSegment(p: Vec, a: Vec, b: Vec): number {
  const ab = sub(b, a)
  const len2 = ab.x * ab.x + ab.y * ab.y
  const t = len2 > 0 ? clamp(((p.x - a.x) * ab.x + (p.y - a.y) * ab.y) / len2, 0, 1) : 0
  return length(sub(p, add(a, scale(ab, t))))
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v))
}

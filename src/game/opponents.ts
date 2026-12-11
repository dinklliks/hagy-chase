// The opponents: a few field players defending the goal. Without the ball, the nearest to it press
// the player when he has it, the one nearest where a free ball stops goes for it, and the rest
// hold their spots. They take the player's ball by touching it. With the ball, the carrier
// dribbles away from the player (off the lines) and every so often chooses, seeded by the run's
// `rng`, between a pass to an open teammate and a new dribbling way. They never shoot. Pure apart
// from the `rng`; run once per sub-step: `stepOpponents`, then `passBall` for a pass it chose,
// then `playBall` after the player's claim and dribble.

import { rollDistance, type Ball, type BallTuning } from './ball.ts'
import type { Pitch, Rect } from './pitch.ts'
import { createPlayer, stepPlayer, type Player, type PlayerTuning } from './player.ts'
import {
  claimBall,
  dribble,
  kickBall,
  launchSpeed,
  stealBall,
  type BallControl,
  type DribbleTuning,
  type OpponentId,
  type Possession,
} from './possession.ts'
import type { Rng } from './rng.ts'
import {
  OPPONENT_ACCEL,
  OPPONENT_ARRIVE,
  OPPONENT_DECEL,
  OPPONENT_DRIBBLE_SPEED,
  OPPONENT_FREE_PASS_CHANCE,
  OPPONENT_LANE,
  OPPONENT_LEAD_MAX,
  OPPONENT_LINE_MARGIN,
  OPPONENT_PASS_CHANCE,
  OPPONENT_PASS_MAX,
  OPPONENT_PASS_MIN,
  OPPONENT_PASS_TIME,
  OPPONENT_PRESSERS,
  OPPONENT_PRESSURE,
  OPPONENT_RADIUS,
  OPPONENT_SETTLE,
  OPPONENT_SPEED,
  OPPONENT_SPOTS,
  OPPONENT_SPOT_JITTER,
  OPPONENT_THINK_MAX,
  OPPONENT_THINK_MIN,
  OPPONENT_WOBBLE,
} from './tuning.ts'
import type { Ms, Vec } from './types.ts'
import { ZERO, add, clampLength, length, normalize, rotate, scale, sub } from './vec.ts'

export interface Opponent extends Player {
  readonly id: OpponentId
  /** His spot: where he stands at kick-off and goes back to when he has nothing else to do. */
  readonly home: Vec
  /** With the ball: time left before his next choice. Without it: `settle`. */
  readonly think: Ms
  /** With the ball: how far he turns from straight away from the player (radians). */
  readonly wobble: number
}

/** The team's numbers, so waves and tests can pass changed copies. */
export interface OpponentTuning {
  /** One opponent per spot, as fractions of the half-pitch from the centre spot. */
  readonly spots: readonly Vec[]
  /** Each spot moves by up to this much each way along x and y, seeded per run. */
  readonly spotJitter: number
  /** Running speed, m/s. */
  readonly speed: number
  /** Dribbling speed, m/s. */
  readonly dribbleSpeed: number
  readonly accel: number
  readonly decel: number
  readonly radius: number
  /** How many of them press the player's ball. */
  readonly pressers: number
  /** The furthest ahead of the ball a presser aims. */
  readonly leadMax: Ms
  /** Going home, he slows down within this distance of his spot. */
  readonly arrive: number
  /** A carrier's first choice comes this long after he gets the ball. */
  readonly settle: Ms
  /** Then a choice every `thinkMin`..`thinkMax` (seeded). */
  readonly thinkMin: Ms
  readonly thinkMax: Ms
  /** Largest dribbling turn from straight away from the player (radians). */
  readonly wobble: number
  /** The player this close to the carrier is pressing him. */
  readonly pressure: number
  /** Chance of a pass at a choice, pressed and unpressed, when a teammate is open. */
  readonly passChance: number
  readonly freePassChance: number
  /** Distances a teammate can be passed to. */
  readonly passMin: number
  readonly passMax: number
  /** A lane is open when the player is further than this from it. */
  readonly lane: number
  /** A pass reaches the teammate's spot this long after it's kicked. */
  readonly passTime: Ms
  /** A carrier steers away from a line this close. */
  readonly lineMargin: number
}

export const OPPONENT_TUNING: OpponentTuning = {
  spots: OPPONENT_SPOTS,
  spotJitter: OPPONENT_SPOT_JITTER,
  speed: OPPONENT_SPEED,
  dribbleSpeed: OPPONENT_DRIBBLE_SPEED,
  accel: OPPONENT_ACCEL,
  decel: OPPONENT_DECEL,
  radius: OPPONENT_RADIUS,
  pressers: OPPONENT_PRESSERS,
  leadMax: OPPONENT_LEAD_MAX,
  arrive: OPPONENT_ARRIVE,
  settle: OPPONENT_SETTLE,
  thinkMin: OPPONENT_THINK_MIN,
  thinkMax: OPPONENT_THINK_MAX,
  wobble: OPPONENT_WOBBLE,
  pressure: OPPONENT_PRESSURE,
  passChance: OPPONENT_PASS_CHANCE,
  freePassChance: OPPONENT_FREE_PASS_CHANCE,
  passMin: OPPONENT_PASS_MIN,
  passMax: OPPONENT_PASS_MAX,
  lane: OPPONENT_LANE,
  passTime: OPPONENT_PASS_TIME,
  lineMargin: OPPONENT_LINE_MARGIN,
}

export function opponentId(index: number): OpponentId {
  return `opponent-${index}`
}

/**
 * The team at kick-off: one opponent per spot, each spot moved a little by `rng`, kept inside the
 * pitch, all facing the player's end.
 */
export function createOpponents(pitch: Pitch, rng: Rng, tuning: OpponentTuning = OPPONENT_TUNING): Opponent[] {
  const half = { x: pitch.length / 2, y: pitch.width / 2 }
  const j = Math.max(0, tuning.spotJitter)
  return tuning.spots.map((spot, i) => {
    const base = add(pitch.centre, { x: spot.x * half.x, y: spot.y * half.y })
    const moved = add(base, { x: rng.range(-j, j), y: rng.range(-j, j) })
    const home = inside(moved, pitch.bounds, tuning.radius)
    return { ...createPlayer(home, { x: -1, y: 0 }), id: opponentId(i), home, think: tuning.settle, wobble: 0 }
  })
}

/** Kick-off after a goal: everyone back on his spot, standing, facing the player's end. */
export function backToSpots(team: readonly Opponent[], tuning: OpponentTuning = OPPONENT_TUNING): Opponent[] {
  return team.map((o) => ({ ...o, ...createPlayer(o.home, { x: -1, y: 0 }), think: tuning.settle, wobble: 0 }))
}

// ---------- Decisions ----------

/** The ids of the `count` opponents nearest `ballPos`, nearest first. They press the player. */
export function pressers(team: readonly Opponent[], ballPos: Vec, count: number): OpponentId[] {
  return [...team]
    .sort((a, b) => length(sub(a.pos, ballPos)) - length(sub(b.pos, ballPos)))
    .slice(0, Math.max(0, count))
    .map((o) => o.id)
}

/**
 * Where a presser runs: the ball plus the carrier's velocity times the time the presser needs to
 * get there, that time capped at `leadMax`.
 */
export function pressTarget(
  opponent: Opponent,
  ball: Ball,
  carrier: Player,
  tuning: OpponentTuning = OPPONENT_TUNING,
): Vec {
  const gap = length(sub(ball.pos, opponent.pos))
  const lead = tuning.speed > 0 ? Math.min(gap / tuning.speed, Math.max(0, tuning.leadMax) / 1000) : 0
  return add(ball.pos, scale(carrier.vel, lead))
}

/** Where a free ball will be `seconds` from now, rolling straight (no bounces). `Infinity`: where it stops. */
export function ballAhead(ball: Ball, seconds: number, ballTuning: BallTuning): Vec {
  return add(ball.pos, scale(normalize(ball.vel), rollDistance(length(ball.vel), seconds, ballTuning)))
}

/** The opponent who goes for a free ball: the one nearest where it will stop. `null` for no team. */
export function chaser(team: readonly Opponent[], ball: Ball, ballTuning: BallTuning): OpponentId | null {
  const rest = ballAhead(ball, Infinity, ballTuning)
  return pressers(team, rest, 1)[0] ?? null
}

/**
 * The teammate the carrier would pass to: of those between `passMin` and `passMax` away whose
 * lane the player is further than `lane` from, the one furthest from the player. `null` when
 * nobody is open.
 */
export function choosePass(
  carrier: Opponent,
  team: readonly Opponent[],
  player: Player,
  tuning: OpponentTuning = OPPONENT_TUNING,
): Opponent | null {
  let best: Opponent | null = null
  let bestGap = -Infinity
  for (const mate of team) {
    if (mate.id === carrier.id) continue
    const dist = length(sub(mate.pos, carrier.pos))
    if (dist < tuning.passMin || dist > tuning.passMax) continue
    if (distanceToSegment(player.pos, carrier.pos, mate.pos) <= tuning.lane) continue
    const gap = length(sub(mate.pos, player.pos))
    if (gap > bestGap) {
      best = mate
      bestGap = gap
    }
  }
  return best
}

export type Decision =
  | { readonly kind: 'pass'; readonly to: OpponentId }
  | { readonly kind: 'dribble'; readonly wobble: number }

/**
 * A carrier's choice. With an open teammate (`choosePass`) he passes with `passChance` when the
 * player is within `pressure`, `freePassChance` otherwise. If not, he dribbles on, turning a new
 * random `wobble` from straight away from the player.
 */
export function decide(
  carrier: Opponent,
  team: readonly Opponent[],
  player: Player,
  rng: Rng,
  tuning: OpponentTuning = OPPONENT_TUNING,
): Decision {
  const mate = choosePass(carrier, team, player, tuning)
  const pressed = length(sub(player.pos, carrier.pos)) <= tuning.pressure
  if (mate !== null && rng.chance(pressed ? tuning.passChance : tuning.freePassChance)) {
    return { kind: 'pass', to: mate.id }
  }
  const w = Math.max(0, tuning.wobble)
  return { kind: 'dribble', wobble: rng.range(-w, w) }
}

/**
 * The carrier's dribbling way (length 1): straight away from the player, turned by his `wobble`,
 * then pushed off any line closer than `lineMargin` (harder the closer), so he doesn't run into a
 * corner or carry the ball into the goal.
 */
export function dribbleWay(
  carrier: Opponent,
  player: Player,
  bounds: Rect,
  tuning: OpponentTuning = OPPONENT_TUNING,
): Vec {
  const off = normalize(sub(carrier.pos, player.pos))
  const away = rotate(length(off) === 0 ? { x: -1, y: 0 } : off, carrier.wobble)
  const m = tuning.lineMargin
  const push = (d: number) => (m > 0 ? Math.max(0, (m - d) / m) : 0)
  const p = carrier.pos
  const inward = {
    x: push(p.x - bounds.minX) - push(bounds.maxX - p.x),
    y: push(p.y - bounds.minY) - push(bounds.maxY - p.y),
  }
  const way = normalize(add(away, scale(inward, 2)))
  return length(way) === 0 ? away : way
}

// ---------- Stepping ----------

/** What the team sees each sub-step. */
export interface TeamView {
  readonly player: Player
  readonly ball: Ball
  readonly possession: Possession
  readonly pitch: Pitch
  readonly ballTuning: BallTuning
}

/** A pass the carrier chose this sub-step: the ball goes to `to` (the teammate's position). */
export interface Pass {
  readonly from: OpponentId
  readonly to: Vec
}

export interface TeamStep {
  readonly team: Opponent[]
  readonly pass: Pass | null
}

/**
 * The team after `dt` ms. The carrier counts down to his next choice (`decide`) and dribbles at
 * `dribbleSpeed` along `dribbleWay`; a pass he chooses is returned for `passBall`. Without the
 * ball: the `pressers` nearest it run at `pressTarget` while the player has it, the `chaser` runs
 * to where a free ball will be, and everyone else goes back to his spot.
 */
export function stepOpponents(
  team: readonly Opponent[],
  view: TeamView,
  dt: Ms,
  rng: Rng,
  tuning: OpponentTuning = OPPONENT_TUNING,
): TeamStep {
  const { player, ball, possession, pitch, ballTuning } = view
  const owner = possession.owner
  const pressing = owner === 'player' ? pressers(team, ball.pos, tuning.pressers) : []
  const going = owner === null ? chaser(team, ball, ballTuning) : null
  const body: PlayerTuning = {
    maxSpeed: tuning.speed,
    accel: tuning.accel,
    decel: tuning.decel,
    radius: tuning.radius,
  }
  let pass: Pass | null = null

  const next = team.map((o): Opponent => {
    const run = (move: Vec, think: Ms, wobble: number): Opponent => ({
      ...o,
      ...stepPlayer(o, move, dt, pitch.bounds, body),
      think,
      wobble,
    })

    if (owner === o.id) {
      let think = o.think - Math.max(0, dt)
      let wobble = o.wobble
      if (think <= 0) {
        const choice = decide(o, team, player, rng, tuning)
        if (choice.kind === 'pass') {
          const mate = team.find((m) => m.id === choice.to)
          if (mate) pass = { from: o.id, to: mate.pos }
          think = tuning.settle
        } else {
          wobble = choice.wobble
          think = rng.range(tuning.thinkMin, tuning.thinkMax)
        }
      }
      const pace = tuning.speed > 0 ? Math.min(1, tuning.dribbleSpeed / tuning.speed) : 0
      const way = dribbleWay({ ...o, wobble }, player, pitch.bounds, tuning)
      return run(scale(way, pace), think, wobble)
    }

    let target: Vec | null = null
    if (pressing.includes(o.id)) target = pressTarget(o, ball, player, tuning)
    else if (going === o.id) {
      const gap = length(sub(ball.pos, o.pos))
      target = ballAhead(ball, tuning.speed > 0 ? gap / tuning.speed : 0, ballTuning)
    }
    const move = target !== null ? normalize(sub(target, o.pos)) : homeward(o, tuning)
    return run(move, tuning.settle, o.wobble)
  })

  return { team: next, pass }
}

/**
 * A pass: the passer kicks the ball toward `to` at the speed that rolls it there in `passTime`
 * (it arrives still rolling). Like any kick, the ball is free and the passer can't claim it for
 * `claimBlock`. Nothing happens if he doesn't have the ball or `to` is where the ball is.
 */
export function passBall(
  control: BallControl,
  passer: Opponent,
  to: Vec,
  dribbleTuning: DribbleTuning,
  ballTuning: BallTuning,
  tuning: OpponentTuning = OPPONENT_TUNING,
): BallControl {
  const way = sub(to, control.ball.pos)
  if (length(way) === 0) return control
  const speed = launchSpeed(length(way), Math.max(0, tuning.passTime) / 1000, ballTuning)
  const facing = normalize(way)
  return kickBall(control.possession, control.ball, passer.id, { ...passer, facing }, speed, dribbleTuning)
}

/**
 * The team on the ball for one sub-step, after the player's claim and dribble: each opponent in
 * turn may claim a free ball by touching it or steal the player's ball by touching it (never a
 * teammate's), then the carrier dribbles. `dribbleTuning.bodyRadius` should be the opponents'.
 */
export function playBall(
  team: readonly Opponent[],
  control: BallControl,
  dribbleTuning: DribbleTuning,
  ballTuning: BallTuning,
): BallControl {
  let { possession, ball } = control
  for (const o of team) {
    ;({ possession, ball } = claimBall(possession, ball, o.id, o, dribbleTuning, ballTuning))
    if (possession.owner === 'player') {
      ;({ possession, ball } = stealBall(possession, ball, o.id, o, dribbleTuning, ballTuning))
    }
  }
  const carrier = team.find((o) => o.id === possession.owner)
  if (carrier) ({ possession, ball } = dribble(possession, ball, carrier.id, carrier, dribbleTuning, ballTuning))
  return { possession, ball }
}

/** Toward his spot, slowing down within `arrive` of it. */
function homeward(o: Opponent, tuning: OpponentTuning): Vec {
  const way = sub(o.home, o.pos)
  if (length(way) === 0) return ZERO
  return clampLength(tuning.arrive > 0 ? scale(way, 1 / tuning.arrive) : normalize(way), 1)
}

/** Distance from `p` to the segment from `a` to `b`. */
function distanceToSegment(p: Vec, a: Vec, b: Vec): number {
  const ab = sub(b, a)
  const len2 = ab.x * ab.x + ab.y * ab.y
  const t = len2 > 0 ? Math.min(1, Math.max(0, ((p.x - a.x) * ab.x + (p.y - a.y) * ab.y) / len2)) : 0
  return length(sub(p, add(a, scale(ab, t))))
}

/** `p` kept `r` inside `bounds`. */
function inside(p: Vec, bounds: Rect, r: number): Vec {
  return {
    x: Math.min(bounds.maxX - r, Math.max(bounds.minX + r, p.x)),
    y: Math.min(bounds.maxY - r, Math.max(bounds.minY + r, p.y)),
  }
}

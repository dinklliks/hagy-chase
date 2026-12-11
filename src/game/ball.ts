// The ball: rolling with friction and drag, bouncing off the lines, the posts and the net, and
// scoring when it is wholly over the goal line between the posts. Pure; run once per sub-step.
//
// The lines are walls (no throw-ins or goal kicks). Inside the goal mouth there is no line: the
// ball goes on into the net, which holds it (side nets and the back net). Within a sub-step the
// ball moves in pieces shorter than half its radius, so even a shot far harder than the hardest
// one cannot step through a post between two checks.

import type { Pitch } from './pitch.ts'
import type { Ms, Vec } from './types.ts'
import {
  BALL_DRAG,
  BALL_FRICTION,
  BALL_LINE_BOUNCE,
  BALL_MAX_SPEED,
  BALL_NET_BOUNCE,
  BALL_POST_BOUNCE,
  BALL_RADIUS,
} from './tuning.ts'
import { ZERO, add, clampLength, length, normalize, scale, sub } from './vec.ts'

export interface Ball {
  /** Centre of the ball on the ground, in metres. */
  readonly pos: Vec
  /** In m/s. */
  readonly vel: Vec
}

/** Ball numbers, so upgrades (shot power) can pass changed copies without touching `tuning.ts`. */
export interface BallTuning {
  /** In metres. */
  readonly radius: number
  /** m/s; a faster ball is slowed to this at once. */
  readonly maxSpeed: number
  /** Rolling friction, m/s². */
  readonly friction: number
  /** Fraction of the speed lost per second, on top of friction. */
  readonly drag: number
  /** Speed kept across a touchline or goal line after a bounce (0..1). */
  readonly lineBounce: number
  /** Speed kept along a post's normal after a bounce (0..1). */
  readonly postBounce: number
  /** Speed kept after hitting the side or back net (0..1). */
  readonly netBounce: number
}

export const BALL_TUNING: BallTuning = {
  radius: BALL_RADIUS,
  maxSpeed: BALL_MAX_SPEED,
  friction: BALL_FRICTION,
  drag: BALL_DRAG,
  lineBounce: BALL_LINE_BOUNCE,
  postBounce: BALL_POST_BOUNCE,
  netBounce: BALL_NET_BOUNCE,
}

export interface BallStep {
  readonly ball: Ball
  /** The ball went wholly over the goal line between the posts during this step. */
  readonly goal: boolean
}

/** Smallest piece of movement checked for collisions, so a zero radius can't loop forever. */
const MIN_PIECE = 0.01

export function createBall(pos: Vec, vel: Vec = ZERO): Ball {
  return { pos, vel }
}

/**
 * The ball after `dt` ms. It slows by friction and drag, bounces off the lines, posts and net,
 * and reports `goal` on the step its centre goes past `radius` beyond the goal line inside the
 * mouth (the whole ball over the line). A ball that stays over the line does not score again.
 */
export function stepBall(
  ball: Ball,
  dt: Ms,
  pitch: Pitch,
  tuning: BallTuning = BALL_TUNING,
): BallStep {
  const seconds = Math.max(0, dt) / 1000
  let vel = clampLength(ball.vel, tuning.maxSpeed)
  let pos = ball.pos

  // Speed only falls, so the starting speed bounds the distance and the number of pieces.
  const maxPiece = Math.max(MIN_PIECE, tuning.radius / 2)
  const pieces = Math.max(1, Math.ceil((length(vel) * seconds) / maxPiece))
  const h = seconds / pieces

  let goal = false
  for (let i = 0; i < pieces; i++) {
    const speed = length(vel)
    if (speed === 0) break
    const next = slowDown(speed, h, tuning)
    const dir = normalize(vel)
    const before = pos
    pos = add(pos, scale(dir, ((speed + next) / 2) * h))
    vel = scale(dir, next)
    ;({ pos, vel } = collide(pos, vel, pitch, tuning))
    if (crossedGoalLine(pitch, before, pos, tuning.radius)) goal = true
  }
  if (length(vel) === 0) vel = ZERO
  return { ball: { pos, vel }, goal }
}

/**
 * Whether moving the ball's centre from `from` to `to` takes the whole ball over the goal line
 * inside the mouth: the centre passes `radius` beyond the line, between the posts.
 */
export function crossedGoalLine(pitch: Pitch, from: Vec, to: Vec, radius: number): boolean {
  const g = pitch.goal
  const line = g.lineX + radius
  return from.x <= line && to.x > line && to.y >= g.mouthMinY && to.y <= g.mouthMaxY
}

/**
 * How far a free ball launched at `speed` m/s rolls in `seconds` (it may stop sooner), with the
 * same friction and drag as `stepBall` and no bounces. `Infinity` seconds gives where it stops.
 */
export function rollDistance(speed: number, seconds: number, t: BallTuning = BALL_TUNING): number {
  const v = Math.max(0, speed)
  const s = Math.max(0, seconds)
  const f = t.friction
  const k = t.drag
  if (v === 0 || s === 0) return 0
  if (k > 0) {
    // dv/dt = -f - k·v: it stops at ln(1 + k·v/f) / k (never, without friction).
    if (f <= 0) return (v * (1 - Math.exp(-k * s))) / k
    const time = Math.min(s, Math.log(1 + (k * v) / f) / k)
    return ((v + f / k) * (1 - Math.exp(-k * time))) / k - (f / k) * time
  }
  if (f > 0) {
    const time = Math.min(s, v / f)
    return v * time - (f * time * time) / 2
  }
  return v * s
}

/** Speed after `seconds` of friction and drag (dv/dt = -friction - drag·v), never below 0. */
function slowDown(speed: number, seconds: number, t: BallTuning): number {
  const after =
    t.drag > 0
      ? (speed + t.friction / t.drag) * Math.exp(-t.drag * seconds) - t.friction / t.drag
      : speed - t.friction * seconds
  return Math.max(0, after)
}

/** Pushes the ball out of the lines, net and posts, bouncing its velocity off each. */
function collide(pos: Vec, vel: Vec, pitch: Pitch, t: BallTuning): { pos: Vec; vel: Vec } {
  const b = pitch.bounds
  const g = pitch.goal
  const r = t.radius
  let { x, y } = pos
  let { x: vx, y: vy } = vel

  // Across: the side nets once over the goal line, the touchlines everywhere else.
  const inGoal = x > g.lineX
  const minY = inGoal ? g.mouthMinY + r : b.minY + r
  const maxY = inGoal ? g.mouthMaxY - r : b.maxY - r
  const yBounce = inGoal ? t.netBounce : t.lineBounce
  if (y < minY) {
    y = minY
    if (vy < 0) vy = -vy * yBounce
  } else if (y > maxY) {
    y = maxY
    if (vy > 0) vy = -vy * yBounce
  }

  // Along: our own goal line, and at the far end the back net between the posts, the line elsewhere.
  if (x < b.minX + r) {
    x = b.minX + r
    if (vx < 0) vx = -vx * t.lineBounce
  }
  const betweenPosts = y > g.posts[0].y && y < g.posts[1].y
  const maxX = betweenPosts ? g.lineX + g.depth - r : b.maxX - r
  if (x > maxX) {
    x = maxX
    if (vx > 0) vx = -vx * (betweenPosts ? t.netBounce : t.lineBounce)
  }

  let p: Vec = { x, y }
  let v: Vec = { x: vx, y: vy }
  const reach = r + g.postRadius
  for (const post of g.posts) {
    const away = sub(p, post)
    const dist = length(away)
    if (dist >= reach) continue
    // Straight on the post's centre: push back the way the ball came (or away from the goal).
    const n = dist > 0 ? scale(away, 1 / dist) : fallbackNormal(v)
    p = add(post, scale(n, reach))
    const into = v.x * n.x + v.y * n.y
    if (into < 0) v = sub(v, scale(n, (1 + t.postBounce) * into))
  }
  return { pos: p, vel: v }
}

function fallbackNormal(vel: Vec): Vec {
  const back = normalize(scale(vel, -1))
  return length(back) > 0 ? back : { x: -1, y: 0 }
}

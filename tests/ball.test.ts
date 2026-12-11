import { describe, expect, it } from 'vitest'
import {
  BALL_TUNING,
  createBall,
  crossedGoalLine,
  stepBall,
  type Ball,
  type BallTuning,
} from '../src/game/ball.ts'
import { PITCH } from '../src/game/pitch.ts'
import { fixedSteps } from '../src/game/substeps.ts'
import { MAX_FRAME_STEP, SUBSTEP } from '../src/game/tuning.ts'
import { length, sub, vec } from '../src/game/vec.ts'

const B = PITCH.bounds
const G = PITCH.goal
const T: BallTuning = {
  radius: 0.2,
  maxSpeed: 30,
  friction: 4,
  drag: 1,
  lineBounce: 0.5,
  postBounce: 0.5,
  netBounce: 0.1,
}
const REACH = T.radius + G.postRadius

interface Run {
  ball: Ball
  goals: number
  /** The ball after every sub-step. */
  trail: Ball[]
}

/** Runs `ms` of sub-steps, counting goals and keeping every position. */
function run(ball: Ball, ms: number, tuning = T): Run {
  let goals = 0
  const trail: Ball[] = []
  for (let t = 0; t < ms - 1e-9; t += SUBSTEP) {
    const r = stepBall(ball, SUBSTEP, PITCH, tuning)
    ball = r.ball
    if (r.goal) goals++
    trail.push(ball)
  }
  return { ball, goals, trail }
}

/** One 50 ms frame (the frame clamp), as the sim will run it: its fixed sub-steps. */
function frame(ball: Ball, tuning = T): Run {
  const { steps } = fixedSteps(0, MAX_FRAME_STEP, SUBSTEP)
  return run(ball, steps * SUBSTEP, tuning)
}

describe('createBall', () => {
  it('is still unless given a velocity', () => {
    expect(createBall(vec(1, 2))).toEqual({ pos: { x: 1, y: 2 }, vel: { x: 0, y: 0 } })
    expect(createBall(vec(0, 0), vec(3, 0)).vel).toEqual({ x: 3, y: 0 })
  })
})

describe('stepBall: rolling', () => {
  it('a still ball stays put', () => {
    const r = stepBall(createBall(vec(2, 3)), SUBSTEP, PITCH, T)
    expect(r.ball).toEqual(createBall(vec(2, 3)))
    expect(r.goal).toBe(false)
  })

  it('slows by friction and drag together', () => {
    const r = stepBall(createBall(vec(0, 0), vec(10, 0)), 100, PITCH, T)
    // dv/dt = -4 - v: after 0.1 s, (10 + 4)·e^-0.1 - 4.
    expect(r.ball.vel.x).toBeCloseTo(14 * Math.exp(-0.1) - 4, 9)
    expect(r.ball.vel.y).toBe(0)
    expect(r.ball.pos.x).toBeGreaterThan(0.9)
    expect(r.ball.pos.x).toBeLessThan(1)
  })

  it('a hard shot loses pace faster than a soft one', () => {
    const hard = stepBall(createBall(vec(-15, 0), vec(30, 0)), 100, PITCH, T).ball.vel.x
    const soft = stepBall(createBall(vec(-15, 0), vec(5, 0)), 100, PITCH, T).ball.vel.x
    expect(30 - hard).toBeGreaterThan(5 - soft)
  })

  it('comes to a full stop and stays there', () => {
    const stopped = run(createBall(vec(-15, 0), vec(8, 0)), 5000).ball
    expect(stopped.vel).toEqual({ x: 0, y: 0 })
    expect(run(stopped, 500).ball).toEqual(stopped)
  })

  it('rolls about as far whatever the step size', () => {
    const fine = run(createBall(vec(-15, 0), vec(12, 0)), 5000).ball
    let coarse = createBall(vec(-15, 0), vec(12, 0))
    for (let i = 0; i < 10; i++) coarse = stepBall(coarse, 500, PITCH, T).ball
    expect(coarse.pos.x).toBeCloseTo(fine.pos.x, 2)
  })

  it('without drag it slows only by friction', () => {
    const r = stepBall(createBall(vec(0, 0), vec(10, 0)), 500, PITCH, { ...T, drag: 0 })
    expect(r.ball.vel.x).toBeCloseTo(8, 9)
  })

  it('a ball faster than the cap is slowed to it at once', () => {
    const r = stepBall(createBall(vec(-15, 0), vec(100, 0)), SUBSTEP, PITCH, T)
    expect(length(r.ball.vel)).toBeLessThanOrEqual(T.maxSpeed)
  })

  it('a zero or negative dt changes nothing', () => {
    const b = createBall(vec(1, 1), vec(5, 5))
    expect(stepBall(b, 0, PITCH, T).ball).toEqual(b)
    expect(stepBall(b, -10, PITCH, T).ball).toEqual(b)
  })

  it('does not mutate the ball it is given', () => {
    const b = createBall(vec(0, 0), vec(5, 2))
    const copy = structuredClone(b)
    stepBall(b, 100, PITCH, T)
    expect(b).toEqual(copy)
  })

  it('uses the tuning file by default', () => {
    const a = stepBall(createBall(vec(0, 0), vec(10, 0)), 100, PITCH)
    const b = stepBall(createBall(vec(0, 0), vec(10, 0)), 100, PITCH, BALL_TUNING)
    expect(a).toEqual(b)
  })
})

describe('stepBall: lines', () => {
  it('bounces off each touchline, keeping the motion along it', () => {
    for (const dir of [1, -1]) {
      const start = createBall(vec(0, dir * (B.maxY - 1)), vec(4, dir * 10))
      const { ball, trail } = run(start, 400)
      expect(Math.sign(ball.vel.y)).toBe(-dir)
      expect(ball.vel.x).toBeGreaterThan(0)
      for (const b of trail) expect(Math.abs(b.pos.y)).toBeLessThanOrEqual(B.maxY - T.radius + 1e-9)
    }
  })

  it('loses speed across the line by the bounce factor', () => {
    const atLine = createBall(vec(0, B.maxY - T.radius - 0.01), vec(0, 10))
    const r = stepBall(atLine, SUBSTEP, PITCH, T).ball
    expect(r.vel.y).toBeLessThan(0)
    expect(-r.vel.y).toBeLessThan(10 * T.lineBounce)
    expect(-r.vel.y).toBeGreaterThan(9 * T.lineBounce)
  })

  it('bounces off our own goal line', () => {
    const { ball, trail } = run(createBall(vec(B.minX + 2, 0), vec(-15, 0)), 500)
    expect(ball.vel.x).toBeGreaterThan(0)
    for (const b of trail) expect(b.pos.x).toBeGreaterThanOrEqual(B.minX + T.radius - 1e-9)
  })

  it('bounces off the far goal line outside the posts, with no goal', () => {
    for (const y of [G.mouthMinY - 3, G.mouthMaxY + 3, B.minY + 1, B.maxY - 1]) {
      const { ball, goals, trail } = run(createBall(vec(G.lineX - 2, y), vec(20, 0)), 500)
      expect(goals).toBe(0)
      expect(ball.vel.x).toBeLessThan(0)
      for (const b of trail) expect(b.pos.x).toBeLessThanOrEqual(B.maxX - T.radius + 1e-9)
    }
  })

  it('stays on the pitch from any direction at full speed', () => {
    for (let a = 0; a < 360; a += 15) {
      const rad = (a * Math.PI) / 180
      const start = createBall(vec(5, 3), vec(30 * Math.cos(rad), 30 * Math.sin(rad)))
      for (const b of run(start, 3000).trail) {
        expect(b.pos.x).toBeGreaterThanOrEqual(B.minX + T.radius - 1e-9)
        expect(Math.abs(b.pos.y)).toBeLessThanOrEqual(B.maxY - T.radius + 1e-9)
        const maxX = b.pos.y > G.posts[0].y && b.pos.y < G.posts[1].y ? G.lineX + G.depth : B.maxX
        expect(b.pos.x).toBeLessThanOrEqual(maxX - T.radius + 1e-9)
      }
    }
  })
})

describe('stepBall: goals', () => {
  it('a shot through the middle of the mouth scores once and stays in the net', () => {
    const { ball, goals, trail } = run(createBall(vec(G.lineX - 5, 0), vec(20, 0)), 3000)
    expect(goals).toBe(1)
    expect(ball.pos.x).toBeGreaterThan(G.lineX + T.radius)
    for (const b of trail) expect(b.pos.x).toBeLessThanOrEqual(G.lineX + G.depth - T.radius + 1e-9)
  })

  it('counts only when the whole ball is over the line', () => {
    // Slow enough to stop with the ball on the line: no goal.
    // From 4 m/s it rolls 4 - 4·ln 2 ≈ 1.23 m, stopping about 0.13 m past the line.
    const onLine = createBall(vec(G.lineX - 1.1, 0), vec(4, 0))
    const stopped = run(onLine, 3000)
    expect(stopped.ball.vel).toEqual({ x: 0, y: 0 })
    expect(stopped.ball.pos.x).toBeLessThanOrEqual(G.lineX + T.radius)
    expect(stopped.goals).toBe(0)
  })

  it('the net swallows the ball: it barely comes back off the back net', () => {
    const { ball } = run(createBall(vec(G.lineX - 1, 0), vec(25, 0)), 3000)
    expect(ball.pos.x).toBeGreaterThan(G.lineX)
  })

  it('the side nets keep the ball inside the goal', () => {
    const angled = createBall(vec(G.lineX - 2, -1), vec(15, 10))
    const { goals, trail } = run(angled, 3000)
    expect(goals).toBe(1)
    for (const b of trail) {
      if (b.pos.x > G.lineX) {
        expect(b.pos.y).toBeGreaterThanOrEqual(G.mouthMinY + T.radius - 1e-9)
        expect(b.pos.y).toBeLessThanOrEqual(G.mouthMaxY - T.radius + 1e-9)
      }
    }
  })

  it('a ball off the inside of the post can still go in', () => {
    // Clips the inner side of the near post, heading slightly outward.
    const start = createBall(vec(G.lineX - 3, G.mouthMaxY - 0.5), vec(25, 2))
    const { goals, trail } = run(start, 2000)
    expect(goals).toBe(1)
    const hit = trail.some((b) => b.vel.y < 0)
    expect(hit).toBe(true)
  })

  it('crossedGoalLine needs the centre past the line by a radius, inside the mouth', () => {
    const r = 0.2
    const line = G.lineX + r
    expect(crossedGoalLine(PITCH, vec(line - 0.1, 0), vec(line + 0.01, 0), r)).toBe(true)
    expect(crossedGoalLine(PITCH, vec(line - 0.1, 0), vec(line, 0), r)).toBe(false)
    expect(crossedGoalLine(PITCH, vec(line + 0.1, 0), vec(line + 0.2, 0), r)).toBe(false)
    expect(crossedGoalLine(PITCH, vec(line - 0.1, G.mouthMaxY + 0.1), vec(line + 0.1, G.mouthMaxY + 0.1), r)).toBe(false)
  })
})

describe('stepBall: posts', () => {
  for (const [name, post] of [
    ['far', G.posts[0]],
    ['near', G.posts[1]],
  ] as const) {
    it(`the max charged shot in a 50 ms frame can't pass through the ${name} post`, () => {
      // Straight at the post from just out of reach, at full power: the frame's sub-steps hit it.
      const start = createBall(vec(post.x - REACH - 0.01, post.y), vec(T.maxSpeed, 0))
      const { ball, goals } = frame(start)
      expect(goals).toBe(0)
      expect(ball.vel.x).toBeLessThan(0)
      expect(ball.pos.x).toBeLessThan(post.x)
      expect(length(sub(ball.pos, post))).toBeGreaterThanOrEqual(REACH - 1e-9)
    })

    it(`the max charged shot never ends up inside or behind the ${name} post`, () => {
      const real = BALL_TUNING
      const reach = real.radius + G.postRadius
      // Every offset across the post and a spread of angles, 50 ms frames, the game's own tuning.
      for (let dy = -0.6; dy <= 0.6; dy += 0.02) {
        for (const slope of [-0.3, -0.1, 0, 0.1, 0.3]) {
          const dir = vec(1, slope)
          const k = real.maxSpeed / length(dir)
          const aim = vec(post.x - 0.5, post.y + dy)
          let ball = createBall(vec(aim.x - 0.5, aim.y - 0.5 * slope), vec(dir.x * k, dir.y * k))
          for (let f = 0; f < 10; f++) {
            const r = frame(ball, real)
            for (const b of r.trail) {
              for (const p of G.posts) expect(length(sub(b.pos, p))).toBeGreaterThanOrEqual(reach - 1e-9)
              // Over the goal line only ever inside the goal, never behind it.
              if (b.pos.x > G.lineX) {
                expect(b.pos.y).toBeGreaterThan(G.posts[0].y)
                expect(b.pos.y).toBeLessThan(G.posts[1].y)
              }
            }
            ball = r.ball
          }
        }
      }
    })
  }

  it('bounces back off a head-on hit, losing speed by the post bounce', () => {
    const post = G.posts[1]
    const start = createBall(vec(post.x - REACH - 0.005, post.y), vec(10, 0))
    const r = stepBall(start, SUBSTEP, PITCH, T).ball
    expect(r.vel.x).toBeLessThan(0)
    expect(-r.vel.x).toBeLessThanOrEqual(10 * T.postBounce)
  })

  it('a far harder shot than the cap allows still cannot tunnel through a post', () => {
    const fast: BallTuning = { ...T, maxSpeed: 500 }
    const post = G.posts[0]
    const start = createBall(vec(post.x - 3, post.y), vec(500, 0))
    const r = stepBall(start, MAX_FRAME_STEP, PITCH, fast).ball
    expect(r.pos.x).toBeLessThan(post.x)
    expect(r.vel.x).toBeLessThan(0)
  })
})

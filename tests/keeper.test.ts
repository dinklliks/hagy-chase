import { describe, expect, it } from 'vitest'
import { BALL_TUNING, createBall, stepBall, type Ball } from '../src/game/ball.ts'
import { HAGY_TUNING } from '../src/game/hagy.ts'
import {
  KEEPER_TUNING,
  catchBall,
  cornerShare,
  goalCrossing,
  handSpot,
  holdOrThrow,
  keeperArea,
  keeperStart,
  keeperX,
  mouthMiddle,
  saveChance,
  stepKeeper,
  throwTarget,
  trackY,
  type Keeper,
  type KeeperTuning,
} from '../src/game/keeper.ts'
import { OPPONENT_TUNING } from '../src/game/opponents.ts'
import { PITCH } from '../src/game/pitch.ts'
import { createPlayer, type Player } from '../src/game/player.ts'
import { DRIBBLE_TUNING, FREE_BALL, type OwnerId, type Possession } from '../src/game/possession.ts'
import { createRng, type Rng } from '../src/game/rng.ts'
import { DEFAULT_RUN_CONFIG, createRun, step, type GameState, type RunConfig } from '../src/game/sim.ts'
import { KICK_MAX_SPEED, KICK_MIN_SPEED, SUBSTEP } from '../src/game/tuning.ts'
import type { Vec } from '../src/game/types.ts'
import { length, normalize, scale, sub, vec } from '../src/game/vec.ts'

const K = KEEPER_TUNING
const B = BALL_TUNING
const D = DRIBBLE_TUNING
const GOAL = PITCH.goal
const X = keeperX(PITCH)
/** He always saves, whatever the power or corner. */
const SURE: KeeperTuning = { ...K, powerLoss: 0, cornerLoss: 0 }
/** He never saves. */
const NEVER: KeeperTuning = { ...K, saveMax: 0 }

/** The keeper standing at y on his line. */
function at(y: number): Keeper {
  return { ...keeperStart(PITCH), pos: vec(X, y), aim: y }
}

/** A free ball the player just kicked from `from` toward `to` at `speed` m/s. */
function shotFrom(from: Vec, to: Vec, speed: number): Ball {
  return createBall(from, scale(normalize(sub(to, from)), speed))
}

const KICKED: Possession = { ...FREE_BALL, kicker: 'player', claimBlock: D.claimBlock }

function owned(owner: OwnerId, held = 0): Possession {
  return { ...FREE_BALL, owner, held }
}

/** A generator that counts how many numbers were drawn from it. */
function counting(seed: number): { rng: Rng; draws: () => number } {
  const base = createRng(seed)
  let n = 0
  const rng: Rng = {
    next: () => (n++, base.next()),
    range: (min, max) => (n++, base.range(min, max)),
    int: (min, max) => (n++, base.int(min, max)),
    chance: (p) => (n++, base.chance(p)),
    pick: (list) => (n++, base.pick(list)),
  }
  return { rng, draws: () => n }
}

/** The keeper after `n` sub-steps watching a ball that stays as given. */
function watch(keeper: Keeper, ball: Ball, possession: Possession, n: number, rng: Rng, tuning: KeeperTuning = K): Keeper {
  for (let i = 0; i < n; i++) {
    keeper = stepKeeper(keeper, { ball, possession, pitch: PITCH, ballTuning: B }, SUBSTEP, rng, tuning)
  }
  return keeper
}

describe('where he stands', () => {
  it('starts in the middle of his line, in front of the goal, facing the field, with no shot', () => {
    const k = keeperStart(PITCH)
    expect(k.pos).toEqual({ x: GOAL.lineX - K.lineGap, y: mouthMiddle(PITCH) })
    expect(k.facing).toEqual({ x: -1, y: 0 })
    expect(k.shot).toBeNull()
  })

  it('his area keeps him on his line and between just past the posts', () => {
    const area = keeperArea(PITCH)
    expect(area.minX + K.radius).toBeCloseTo(X, 9)
    expect(area.maxX - K.radius).toBeCloseTo(X, 9)
    expect(area.minY).toBeLessThan(GOAL.mouthMinY)
    expect(area.maxY).toBeGreaterThan(GOAL.mouthMaxY)
  })

  it('follows the ball toward its side, his body never past a post', () => {
    expect(trackY(vec(10, 0), PITCH)).toBeCloseTo(mouthMiddle(PITCH), 9)
    const near = trackY(vec(10, 3), PITCH)
    const far = trackY(vec(10, 12), PITCH)
    expect(near).toBeGreaterThan(0)
    expect(far).toBeGreaterThan(near)
    expect(far + K.radius).toBeLessThanOrEqual(GOAL.mouthMaxY + 1e-9)
    expect(trackY(vec(10, -12), PITCH)).toBeCloseTo(-far, 9)
  })

  it('reacts late: one sub-step moves his aim only a little toward the ball side, then he gets there', () => {
    const ball = createBall(vec(10, 8))
    const rng = createRng(1)
    const target = trackY(ball.pos, PITCH)
    const one = watch(keeperStart(PITCH), ball, owned('player'), 1, rng)
    expect(one.aim).toBeGreaterThan(0)
    expect(one.aim).toBeLessThan(target / 4)
    const later = watch(keeperStart(PITCH), ball, owned('player'), 240, rng) // 2 s
    expect(later.pos.y).toBeCloseTo(target, 1)
    expect(later.pos.x).toBeCloseTo(X, 9)
  })

  it('holding the ball, he goes back to the middle of his line', () => {
    const k = watch(at(2), createBall(handSpot(at(2), B)), owned('keeper'), 240, createRng(1))
    expect(k.pos.y).toBeCloseTo(mouthMiddle(PITCH), 1)
  })
})

describe('shots', () => {
  it('a ball heading into the mouth with the pace to get there crosses where its line meets the goal', () => {
    const ball = shotFrom(vec(12, 0), vec(GOAL.lineX, 2), 20)
    expect(goalCrossing(ball, PITCH, B)).toBeCloseTo(2, 9)
  })

  it('a ball heading wide, rolling away, or too slow to get there is no shot', () => {
    expect(goalCrossing(shotFrom(vec(12, 0), vec(GOAL.lineX, 6), 20), PITCH, B)).toBeNull()
    expect(goalCrossing(shotFrom(vec(12, 0), vec(0, 0), 20), PITCH, B)).toBeNull()
    expect(goalCrossing(shotFrom(vec(0, 0), vec(GOAL.lineX, 0), 5), PITCH, B)).toBeNull()
    expect(goalCrossing(createBall(vec(12, 0)), PITCH, B)).toBeNull()
  })

  it('the corner share grows with the distance from him, up to 1 at half the goal away', () => {
    expect(cornerShare(at(0), 0, PITCH)).toBe(0)
    expect(cornerShare(at(0), 1.5, PITCH)).toBeCloseTo(0.5, 9)
    expect(cornerShare(at(0), -3, PITCH)).toBe(1)
    expect(cornerShare(at(-2), 3, PITCH)).toBe(1)
  })

  it('the save chance is highest for an easy shot at him and falls with power and corner', () => {
    expect(saveChance(KICK_MIN_SPEED, 0)).toBe(K.saveMax)
    expect(saveChance(20, 0)).toBeLessThan(saveChance(KICK_MIN_SPEED, 0))
    expect(saveChance(KICK_MAX_SPEED, 0)).toBeLessThan(saveChance(20, 0))
    expect(saveChance(KICK_MIN_SPEED, 0.5)).toBeLessThan(saveChance(KICK_MIN_SPEED, 0))
    expect(saveChance(KICK_MIN_SPEED, 1)).toBeLessThan(saveChance(KICK_MIN_SPEED, 0.5))
    const hardest = saveChance(KICK_MAX_SPEED, 1)
    expect(hardest).toBeCloseTo(K.saveMax * (1 - K.powerLoss) * (1 - K.cornerLoss), 9)
    expect(hardest).toBeGreaterThan(0)
    expect(hardest).toBeLessThan(saveChance(KICK_MAX_SPEED, 0.5))
  })

  it('a shot gets one roll, however long it is on its way', () => {
    const { rng, draws } = counting(1)
    const k = watch(keeperStart(PITCH), shotFrom(vec(12, 0), vec(GOAL.lineX, 1), 20), KICKED, 30, rng)
    expect(draws()).toBe(1)
    expect(k.shot).not.toBeNull()
    expect(k.shot!.wait).toBe(0)
  })

  it('a ball someone has, or one that misses, draws nothing and is no shot', () => {
    const { rng, draws } = counting(1)
    const ball = shotFrom(vec(12, 0), vec(GOAL.lineX, 1), 20)
    expect(watch(keeperStart(PITCH), ball, owned('player'), 10, rng).shot).toBeNull()
    expect(watch(keeperStart(PITCH), shotFrom(vec(12, 0), vec(GOAL.lineX, 8), 20), KICKED, 10, rng).shot).toBeNull()
    expect(draws()).toBe(0)
  })

  it('he waits his reaction time, then dives to where a shot he saves crosses his line', () => {
    const ball = shotFrom(vec(12, 0), vec(GOAL.lineX, 2.5), 20)
    const rng = createRng(1)
    const waiting = watch(keeperStart(PITCH), ball, KICKED, Math.floor(K.reaction / SUBSTEP) - 1, rng, SURE)
    expect(waiting.shot!.wait).toBeGreaterThan(0)
    expect(Math.abs(waiting.pos.y)).toBeLessThan(0.05)
    const dived = watch(waiting, ball, KICKED, 24, rng, SURE) // 0.2 s more
    expect(dived.shot!.saves).toBe(true)
    expect(dived.pos.y).toBeGreaterThan(0.5)
    expect(dived.pos.x).toBeCloseTo(X, 9)
  })

  it('beaten, he dives the wrong way', () => {
    const ball = shotFrom(vec(12, 0), vec(GOAL.lineX, 2.5), 20)
    const k = watch(keeperStart(PITCH), ball, KICKED, 40, createRng(1), NEVER)
    expect(k.shot!.saves).toBe(false)
    expect(k.pos.y).toBeLessThan(-0.5)
  })
})

describe('catching', () => {
  const caught = (c: { possession: Possession }) => c.possession.owner === 'keeper'

  it('a free ball whose path passes through him in one jump is caught: nothing tunnels', () => {
    const k = at(0)
    const ball = createBall(vec(X + 0.5, 0), vec(30, 0))
    const c = catchBall(k, { possession: KICKED, ball }, vec(X - 5, 0), PITCH, D, B)
    expect(caught(c)).toBe(true)
    expect(c.possession).toEqual({ owner: 'keeper', sinceTouch: 0, held: 0, kicker: null, claimBlock: 0 })
    expect(c.ball).toEqual({ pos: handSpot(k, B), vel: { x: 0, y: 0 } })
  })

  it('a path just out of his reach is not caught, but diving for a save he reaches it', () => {
    const reach = K.radius + B.radius + K.catchMargin
    const ball = createBall(vec(X + 0.1, reach + 0.3), vec(30, 0))
    const from = vec(X - 0.2, reach + 0.3)
    expect(caught(catchBall(at(0), { possession: KICKED, ball }, from, PITCH, D, B))).toBe(false)
    const diving: Keeper = { ...at(0), shot: { saves: true, wait: 0, at: 1 } }
    expect(caught(catchBall(diving, { possession: KICKED, ball }, from, PITCH, D, B))).toBe(true)
  })

  it('beaten on the shot, the ball goes past him even straight through him', () => {
    const k: Keeper = { ...at(0), shot: { saves: false, wait: 0, at: 0 } }
    const ball = createBall(vec(X + 0.1, 0), vec(30, 0))
    expect(caught(catchBall(k, { possession: KICKED, ball }, vec(X - 0.15, 0), PITCH, D, B))).toBe(false)
  })

  it('he cannot reach into the net: a path wholly over the goal line is not caught', () => {
    const k: Keeper = { ...at(0), shot: { saves: true, wait: 0, at: 0 } }
    const ball = createBall(vec(GOAL.lineX + 0.4, 0), vec(10, 0))
    expect(caught(catchBall(k, { possession: KICKED, ball }, vec(GOAL.lineX + 0.1, 0), PITCH, D, B))).toBe(false)
  })

  it('not his own throw while it leaves his hands, nor an opponent’s ball', () => {
    const ball = createBall(vec(X - 0.4, 0))
    const thrown: Possession = { ...FREE_BALL, kicker: 'keeper', claimBlock: D.claimBlock }
    expect(caught(catchBall(at(0), { possession: thrown, ball }, ball.pos, PITCH, D, B))).toBe(false)
    const theirs = owned('opponent-0', 5000)
    expect(caught(catchBall(at(0), { possession: theirs, ball }, ball.pos, PITCH, D, B))).toBe(false)
  })

  it('the player’s ball, once he has had it a moment', () => {
    const ball = createBall(vec(X - 0.5, 0))
    expect(caught(catchBall(at(0), { possession: owned('player', 0), ball }, ball.pos, PITCH, D, B))).toBe(false)
    const settled = owned('player', D.stealGrace)
    expect(caught(catchBall(at(0), { possession: settled, ball }, ball.pos, PITCH, D, B))).toBe(true)
  })
})

describe('holding and throwing out', () => {
  const player = createPlayer(vec(-10, 8))
  const mates: Player[] = [createPlayer(vec(8, -6)), createPlayer(vec(10, 6)), createPlayer(vec(12, -1))]

  it('he holds the ball in his hands until the hold time is up', () => {
    const k = at(1)
    const c = holdOrThrow(k, { possession: owned('keeper', K.hold - 10), ball: createBall(vec(0, 0)) }, { player, opponents: mates }, D, B)
    expect(c.possession.owner).toBe('keeper')
    expect(c.ball).toEqual({ pos: handSpot(k, B), vel: { x: 0, y: 0 } })
  })

  it('then throws it to the opponent furthest from the player, a free ball he cannot catch back at once', () => {
    const k = at(0)
    const to = throwTarget(k, player, mates)
    expect(to).toEqual(mates[2].pos)
    const c = holdOrThrow(k, { possession: owned('keeper', K.hold), ball: createBall(vec(0, 0)) }, { player, opponents: mates }, D, B)
    expect(c.possession).toMatchObject({ owner: null, kicker: 'keeper', claimBlock: D.claimBlock })
    const way = normalize(sub(to, handSpot(k, B)))
    expect(normalize(c.ball.vel).x).toBeCloseTo(way.x, 9)
    expect(normalize(c.ball.vel).y).toBeCloseTo(way.y, 9)
    // It rolls to about where the opponent stands in the throw time.
    let ball = c.ball
    for (let t = 0; t < K.throwTime - 1e-9; t += SUBSTEP) ball = stepBall(ball, SUBSTEP, PITCH, B).ball
    expect(length(sub(ball.pos, to))).toBeLessThan(0.5)
  })

  it('with nobody to throw to, he throws it out in front of him', () => {
    const k = at(0)
    expect(throwTarget(k, player, [])).toEqual(vec(X - K.throwDistance, 0))
    const c = holdOrThrow(k, { possession: owned('keeper', K.hold), ball: createBall(vec(0, 0)) }, { player, opponents: [] }, D, B)
    expect(c.ball.vel.x).toBeLessThan(0)
    expect(c.ball.vel.y).toBeCloseTo(0, 9)
  })

  it('without the ball, nothing happens', () => {
    const control = { possession: KICKED, ball: createBall(vec(5, 5), vec(3, 0)) }
    expect(holdOrThrow(at(0), control, { player, opponents: mates }, D, B)).toBe(control)
  })
})

// ---------- In the run ----------

/** The keeper alone against the player: no opponents, and a Hagy who never moves. */
const KEEPER_ONLY: RunConfig = {
  ...DEFAULT_RUN_CONFIG,
  opponents: { ...OPPONENT_TUNING, spots: [] },
  hagy: { ...HAGY_TUNING, speed: 0 },
}

/** A run with a shot just kicked from `from` toward `to` at `speed`, the player standing off to the side. */
function shooting(seed: number, from: Vec, to: Vec, speed: number, config: RunConfig = KEEPER_ONLY): GameState {
  return {
    ...createRun(seed, config),
    player: createPlayer(vec(from.x - 2, 8)),
    ball: shotFrom(from, to, speed),
    possession: KICKED,
  }
}

/** 50 ms frames until a goal or a catch, for at most 2 s. */
function outcome(state: GameState): 'goal' | 'caught' | 'neither' {
  for (let i = 0; i < 40; i++) {
    const r = step(state, 50, [])
    state = r.state
    if (r.events.some((e) => e.type === 'goal')) return 'goal'
    if (state.possession.owner === 'keeper') return 'caught'
  }
  return 'neither'
}

describe('the keeper in the run', () => {
  it('a run starts with him in the middle of his line; with no keeper tuning there is none', () => {
    expect(createRun(1).keeper).toEqual(keeperStart(PITCH))
    expect(createRun(1, { ...DEFAULT_RUN_CONFIG, keeper: null }).keeper).toBeNull()
  })

  it('an easy shot is saved', () => {
    for (let seed = 1; seed <= 5; seed++) {
      expect(outcome(shooting(seed, vec(14, 0), vec(GOAL.lineX, 0), KICK_MIN_SPEED))).toBe('caught')
    }
  })

  it('a full-power corner shot sometimes scores, and sometimes he saves it', () => {
    const results = []
    for (let seed = 1; seed <= 40; seed++) {
      results.push(outcome(shooting(seed, vec(8, 0), vec(GOAL.lineX, GOAL.mouthMaxY - 0.5), KICK_MAX_SPEED)))
    }
    expect(results.filter((r) => r === 'goal').length).toBeGreaterThan(0)
    expect(results.filter((r) => r === 'caught').length).toBeGreaterThan(0)
  })

  it('nothing tunnels: a keeper who saves everything stops the hardest shot at 50 ms frames, even from right in front of him', () => {
    const sure: RunConfig = { ...KEEPER_ONLY, keeper: SURE }
    const hardest = B.maxSpeed
    expect(outcome(shooting(1, vec(10, 0), vec(GOAL.lineX, 0), hardest, sure))).toBe('caught')
    expect(outcome(shooting(1, vec(X - 0.7, 0), vec(GOAL.lineX, 0), hardest, sure))).toBe('caught')
    expect(outcome(shooting(1, vec(10, -2), vec(GOAL.lineX, 0.5), hardest, sure))).toBe('caught')
  })

  it('a beaten keeper lets even a shot straight at him in', () => {
    const never: RunConfig = { ...KEEPER_ONLY, keeper: NEVER }
    expect(outcome(shooting(1, vec(12, 0), vec(GOAL.lineX, 0), KICK_MAX_SPEED, never))).toBe('goal')
  })

  it('after a catch he throws out, and an opponent gets the ball', () => {
    const config: RunConfig = { ...DEFAULT_RUN_CONFIG, hagy: { ...HAGY_TUNING, speed: 0 } }
    const start = createRun(1, config)
    let s: GameState = {
      ...start,
      player: createPlayer(vec(-15, 10)),
      ball: createBall(handSpot(start.keeper!, B)),
      possession: owned('keeper'),
    }
    let theirs = false
    for (let i = 0; i < 60 && !theirs; i++) {
      s = step(s, 50, []).state // 3 s at most
      theirs = s.possession.owner?.startsWith('opponent') ?? false
    }
    expect(theirs).toBe(true)
  })

  it('a goal puts him back in the middle of his line', () => {
    const s: GameState = {
      ...createRun(1, KEEPER_ONLY),
      player: createPlayer(vec(10, 5)),
      ball: createBall(vec(GOAL.lineX + 0.1, 0), vec(20, 0)),
      possession: FREE_BALL,
      keeper: { ...at(2), shot: { saves: false, wait: 0, at: 0 } },
    }
    const { state, events } = step(s, 10, [])
    expect(events).toEqual([{ type: 'goal', points: expect.any(Number) }])
    expect(state.keeper).toEqual(keeperStart(PITCH))
  })
})

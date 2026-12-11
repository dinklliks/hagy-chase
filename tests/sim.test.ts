import { describe, expect, it } from 'vitest'
import { createBall } from '../src/game/ball.ts'
import { createPlayer } from '../src/game/player.ts'
import { FREE_BALL, dribbleSpot, kickSpeed } from '../src/game/possession.ts'
import { NO_CARDS } from '../src/game/cards.ts'
import { HAGY_TUNING, createHagy, hagyStart, type Hagy } from '../src/game/hagy.ts'
import { NO_POWER, type Power } from '../src/game/hagy-power.ts'
import { OPPONENT_TUNING, createOpponents } from '../src/game/opponents.ts'
import { createRng } from '../src/game/rng.ts'
import { DEFAULT_RUN_CONFIG, createRun, kickOff, step, type GameState, type RunConfig } from '../src/game/sim.ts'
import { speedFactor } from '../src/game/stall.ts'
import {
  GOAL_POINTS,
  KICK_TAP_SPEED,
  POWER_BOOST,
  POWER_BOOST_MAX,
  RAMP_MAX,
  STALL_BOOST,
  STALL_LIMIT,
  STALL_LOST_BALL,
  SUBSTEP,
} from '../src/game/tuning.ts'
import type { GameEvent, InputAction, Ms } from '../src/game/types.ts'
import { length, sub, vec } from '../src/game/vec.ts'

const CENTRE = DEFAULT_RUN_CONFIG.pitch.centre
/** A run with no opponents and no keeper, for the tests about the ball, goals and Hagy. */
const CONFIG: RunConfig = { ...DEFAULT_RUN_CONFIG, opponents: { ...OPPONENT_TUNING, spots: [] }, keeper: null }

/** A run where Hagy never moves from his spot, for tests about the ball and goals. */
const STILL_HAGY: RunConfig = { ...CONFIG, hagy: { ...HAGY_TUNING, speed: 0 } }

/** Steps `frames` frames of `dt`, the first with `input`; returns the state and every event. */
function play(state: GameState, frames: number, dt: Ms, input: InputAction[] = []) {
  const events: GameEvent[] = []
  for (let i = 0; i < frames; i++) {
    const result = step(state, dt, i === 0 ? input : [])
    state = result.state
    events.push(...result.events)
  }
  return { state, events }
}

/** A run with the player owning the ball at (x, y), facing the goal. */
function owningAt(x: number, y: number): GameState {
  const player = createPlayer(vec(x, y))
  return {
    ...createRun(1, STILL_HAGY),
    player,
    ball: createBall(dribbleSpot(player)),
    possession: { ...FREE_BALL, owner: 'player' },
  }
}

describe('createRun', () => {
  it('starts at kick-off: ball on the centre spot at the feet of the player, facing the goal', () => {
    const s = createRun(7, CONFIG)
    expect(s.ball.pos).toEqual(CENTRE)
    expect(length(s.ball.vel)).toBe(0)
    expect(s.possession.owner).toBe('player')
    expect(s.player.facing).toEqual({ x: 1, y: 0 })
    expect(s.player.pos.x).toBeLessThan(CENTRE.x)
    expect(length(sub(dribbleSpot(s.player), s.ball.pos))).toBeCloseTo(0, 9)
  })

  it('starts with no score, no goals and the clock at zero', () => {
    const s = createRun(7, CONFIG)
    expect(s).toMatchObject({ score: 0, goals: 0, elapsed: 0, carry: 0 })
    expect(s.controls).toEqual({ move: { x: 0, y: 0 }, charge: null })
  })

  it('the same seed gives the same random numbers', () => {
    const a = createRun(42).rng
    const b = createRun(42).rng
    const c = createRun(43).rng
    const seqA = [a.next(), a.next(), a.next()]
    expect([b.next(), b.next(), b.next()]).toEqual(seqA)
    expect([c.next(), c.next(), c.next()]).not.toEqual(seqA)
  })
})

describe('step: clock and sub-steps', () => {
  it('the run clock advances by each frame', () => {
    const { state } = play(createRun(1, CONFIG), 10, 16)
    expect(state.elapsed).toBe(160)
  })

  it('a negative frame is no time at all', () => {
    const before = createRun(1, CONFIG)
    const { state } = step(before, -20, [])
    expect(state.elapsed).toBe(0)
    expect(state.carry).toBe(0)
  })

  it('moves only in whole sub-steps, carrying the rest to the next frame', () => {
    const run = [{ type: 'move', vector: vec(1, 0) }] as InputAction[]
    const first = step(createRun(1, CONFIG), 5, run).state
    expect(first.player.pos).toEqual(createRun(1, CONFIG).player.pos)
    expect(first.carry).toBe(5)
    const second = step(first, 5, []).state
    expect(second.player.pos.x).toBeGreaterThan(first.player.pos.x)
    expect(second.carry).toBeCloseTo(10 - SUBSTEP, 9)
  })

  it('the same time played gives the same run whatever the frame rate', () => {
    const input: InputAction[] = [{ type: 'move', vector: vec(0.6, 0.8) }]
    const fast = play(createRun(1, CONFIG), 125, 8, input).state
    const slow = play(createRun(1, CONFIG), 20, 50, input).state
    expect(fast.player.pos.x).toBeCloseTo(slow.player.pos.x, 9)
    expect(fast.player.pos.y).toBeCloseTo(slow.player.pos.y, 9)
    expect(fast.ball.pos.x).toBeCloseTo(slow.ball.pos.x, 9)
    expect(fast.ball.pos.y).toBeCloseTo(slow.ball.pos.y, 9)
  })

  it('does not change the state it was given', () => {
    const before = createRun(1, CONFIG)
    const copy = structuredClone({ ...before, rng: null })
    step(before, 50, [{ type: 'move', vector: vec(1, 0) }, { type: 'kickStart' }])
    expect({ ...before, rng: null }).toEqual(copy)
  })
})

describe('step: input and kicks', () => {
  it('a held kick charges by the sub-steps run', () => {
    const { state } = step(createRun(1, CONFIG), 50, [{ type: 'kickStart' }])
    expect(state.controls.charge).toBeCloseTo(6 * SUBSTEP, 9)
  })

  it('a tap kicks the ball ahead at the tap speed and frees it', () => {
    const { state } = step(createRun(1, CONFIG), 0, [{ type: 'kickStart' }, { type: 'kickEnd' }])
    expect(state.possession.owner).toBeNull()
    expect(state.possession.kicker).toBe('player')
    expect(state.ball.vel).toEqual({ x: KICK_TAP_SPEED, y: 0 })
  })

  it('a charged kick uses the time held', () => {
    let s = step(createRun(1, CONFIG), 0, [{ type: 'kickStart' }]).state
    s = play(s, 10, 50).state
    const held = s.controls.charge!
    s = step(s, 0, [{ type: 'kickEnd' }]).state
    expect(s.ball.vel.x).toBeCloseTo(kickSpeed(held), 9)
  })

  it('releaseAll drops the stick and the charge, kicks nothing, and the ball stays his', () => {
    let s = step(createRun(1, CONFIG), 50, [{ type: 'move', vector: vec(1, 0) }, { type: 'kickStart' }]).state
    s = step(s, 0, [{ type: 'releaseAll' }]).state
    expect(s.controls).toEqual({ move: { x: 0, y: 0 }, charge: null })
    s = step(s, 0, [{ type: 'kickEnd' }]).state
    expect(s.possession.owner).toBe('player')
  })

  it('running dribbles the ball along', () => {
    const { state } = play(createRun(1, CONFIG), 20, 50, [{ type: 'move', vector: vec(1, 0) }])
    expect(state.possession.owner).toBe('player')
    expect(state.ball.pos.x).toBeGreaterThan(4)
  })
})

describe('step: goals', () => {
  it('a ball going in scores, sends a goal event and restarts from kick-off', () => {
    const s: GameState = {
      ...createRun(1, CONFIG),
      player: createPlayer(vec(10, 5)),
      ball: createBall(vec(19.5, 0), vec(20, 0)),
      possession: FREE_BALL,
    }
    const { state, events } = step(s, 50, [])
    expect(events).toEqual([{ type: 'goal', points: GOAL_POINTS }])
    expect(state.score).toBe(GOAL_POINTS)
    expect(state.goals).toBe(1)
    const start = kickOff(DEFAULT_RUN_CONFIG)
    expect(state.possession.owner).toBe('player')
    // The rest of the frame plays on from kick-off: nobody is moving, so nothing moves.
    expect(state.player.pos).toEqual(start.player.pos)
    expect(state.ball.pos).toEqual(start.ball.pos)
  })

  it('a shot that misses scores nothing', () => {
    const s: GameState = {
      ...createRun(1, STILL_HAGY),
      ball: createBall(vec(15, 8), vec(20, 0)),
      possession: FREE_BALL,
    }
    const { state, events } = play(s, 40, 50)
    expect(events).toEqual([])
    expect(state.score).toBe(0)
  })

  it('a charged shot from the edge of the box goes in, once', () => {
    let s = step(owningAt(10, 0), 0, [{ type: 'kickStart' }]).state
    s = play(s, 20, 50).state
    const { state, events } = play(s, 60, 50, [{ type: 'kickEnd' }])
    expect(events).toEqual([{ type: 'kick' }, { type: 'goal', points: GOAL_POINTS }])
    expect(state.score).toBe(GOAL_POINTS)
    expect(state.goals).toBe(1)
  })

  it('a kick of his own ball sends a kick event, a tap or a charged shot', () => {
    expect(step(owningAt(-10, 0), 0, [{ type: 'kickStart' }, { type: 'kickEnd' }]).events).toEqual([{ type: 'kick' }])
    const charging = play(step(owningAt(-10, 0), 0, [{ type: 'kickStart' }]).state, 10, 50)
    expect(charging.events).toEqual([])
    expect(step(charging.state, 0, [{ type: 'kickEnd' }]).events).toEqual([{ type: 'kick' }])
  })

  it('a kick without the ball sends no kick event', () => {
    const s: GameState = { ...owningAt(-10, 0), possession: FREE_BALL }
    expect(step(s, 0, [{ type: 'kickStart' }, { type: 'kickEnd' }]).events).toEqual([])
  })

  it('goals add up over a run', () => {
    let s = createRun(1, STILL_HAGY)
    const events: GameEvent[] = []
    for (let i = 0; i < 3; i++) {
      // Put the ball at his feet near the goal again, keeping the run's score.
      const near = owningAt(16, 0)
      s = { ...s, player: near.player, ball: near.ball, possession: near.possession }
      s = step(s, 0, [{ type: 'kickStart' }]).state
      s = play(s, 20, 50).state
      const r = play(s, 40, 50, [{ type: 'kickEnd' }])
      s = r.state
      events.push(...r.events)
    }
    expect(events.filter((e) => e.type === 'goal')).toHaveLength(3)
    expect(events.filter((e) => e.type === 'kick')).toHaveLength(3)
    expect(s.score).toBe(3 * GOAL_POINTS)
    expect(s.goals).toBe(3)
  })
})

/** A run with the player standing at (x, y) and Hagy at `hagy`. */
function facing(x: number, y: number, hagy: Hagy, config: RunConfig = CONFIG): GameState {
  return { ...createRun(1, config), player: createPlayer(vec(x, y)), possession: FREE_BALL, hagy }
}

/** Steps 50 ms frames until a `card` event or `maxFrames`; returns the state and every event. */
function untilCard(state: GameState, maxFrames: number) {
  const events: GameEvent[] = []
  for (let i = 0; i < maxFrames; i++) {
    const r = step(state, 50, [])
    state = r.state
    events.push(...r.events)
    if (r.events.some((e) => e.type === 'card')) break
  }
  return { state, events }
}

describe('Hagy in the run', () => {
  it('a run starts with Hagy on the centre circle, no cards and no protection', () => {
    const s = createRun(1, CONFIG)
    expect(s.hagy).toEqual(hagyStart(CONFIG.pitch))
    expect(s.cards).toEqual(NO_CARDS)
    expect(s.protection).toBe(0)
  })

  it('he runs at a standing player and cards him: a yellow, he stops, the player is protected', () => {
    const { state, events } = untilCard(facing(-10, 0, createHagy(vec(-16, 0))), 40)
    expect(events).toEqual([{ type: 'card', card: 'yellow', reason: 'caught', yellows: 1 }])
    expect(state.cards).toEqual({ yellows: 1, red: false })
    expect(state.hagy.mode).toBe('carding')
    expect(state.protection).toBeGreaterThan(CONFIG.cards.protection - 50)
  })

  it('while protected the player is not carded again, even with Hagy on top of him', () => {
    const s: GameState = { ...facing(-10, 0, createHagy(vec(-10, 0))), protection: CONFIG.cards.protection }
    const { state, events } = play(s, 30, 50) // 1.5 s, inside the 2 s
    expect(events).toEqual([])
    expect(state.cards.yellows).toBe(0)
  })

  it('a carding Hagy stands for the card pause, then chases again', () => {
    const s = facing(-10, 8, { ...createHagy(vec(-10, 0)), mode: 'carding', wait: CONFIG.hagy.cardPause })
    const standing = play(s, 20, 50).state // 1 s
    expect(standing.hagy.pos).toEqual({ x: -10, y: 0 })
    expect(standing.hagy.mode).toBe('carding')
    const after = play(standing, 10, 50).state
    expect(after.hagy.mode).toBe('chasing')
    expect(after.hagy.pos.y).toBeGreaterThan(0)
  })

  it('the yellow that makes the red ends the run: the clock stops and later steps change nothing', () => {
    const s: GameState = { ...facing(-10, 0, createHagy(vec(-12, 0))), cards: { yellows: 1, red: false } }
    const { state, events } = untilCard(s, 40)
    expect(events).toEqual([
      { type: 'card', card: 'red', reason: 'caught', yellows: 2 },
      { type: 'runOver', result: { score: 0, goals: 0, elapsed: state.elapsed } },
    ])
    expect(state.cards).toEqual({ yellows: 2, red: true })
    expect(state.carry).toBe(0)
    const frames = Math.ceil(state.elapsed / 50)
    expect(state.elapsed).toBeLessThan(frames * 50)
    const later = step(state, 50, [{ type: 'move', vector: vec(1, 0) }])
    expect(later.state).toBe(state)
    expect(later.events).toEqual([])
  })

  it('the red comes at the configured number of yellows', () => {
    const three: RunConfig = { ...CONFIG, cards: { ...CONFIG.cards, yellowsForRed: 3 } }
    const s: GameState = { ...facing(-10, 0, createHagy(vec(-12, 0)), three), cards: { yellows: 1, red: false } }
    const { state, events } = untilCard(s, 40)
    expect(events).toEqual([{ type: 'card', card: 'yellow', reason: 'caught', yellows: 2 }])
    expect(state.cards.red).toBe(false)
  })

  it('a running player at full speed gets away from him', () => {
    const s = facing(-15, 0, createHagy(vec(-17, 0)))
    const { state, events } = play(s, 30, 50, [{ type: 'move', vector: vec(1, 0) }]) // 1.5 s
    expect(events).toEqual([])
    expect(state.player.pos.x - state.hagy.pos.x).toBeGreaterThan(3)
  })

  it('after a goal he walks back to the centre circle, cards nobody on the way, then chases', () => {
    const s: GameState = {
      ...createRun(1, CONFIG),
      player: createPlayer(vec(12, 5)),
      ball: createBall(vec(19.5, 0), vec(20, 0)),
      possession: FREE_BALL,
      hagy: createHagy(vec(15, 3)),
    }
    const goal = step(s, 50, [])
    expect(goal.events[0]).toEqual({ type: 'goal', points: GOAL_POINTS })
    expect(goal.state.hagy.mode).toBe('returning')
    // 2 s in, he is still walking (no faster than walking speed), outside the circle.
    const walked = play(goal.state, 40, 50)
    expect(walked.events).toEqual([])
    expect(walked.state.hagy.mode).toBe('returning')
    expect(length(walked.state.hagy.vel)).toBeLessThanOrEqual(CONFIG.hagy.walkSpeed + 1e-9)
    expect(length(sub(walked.state.hagy.pos, CENTRE))).toBeGreaterThan(CONFIG.pitch.centreCircleRadius)
    // Then he reaches the circle and chases the player standing at kick-off: one yellow.
    const r = untilCard(walked.state, 120)
    expect(r.events).toEqual([{ type: 'card', card: 'yellow', reason: 'caught', yellows: 1 }])
  })
})

/** A kick tapped and released in one input. */
const TAP: InputAction[] = [{ type: 'kickStart' }, { type: 'kickEnd' }]

/** The player at the origin facing +x without the ball, an opponent's ball `gap` m ahead of his centre, and Hagy at `hagy`. */
function tackling(gap: number, hagy: Hagy): GameState {
  return {
    ...createRun(1, STILL_HAGY),
    player: createPlayer(vec(0, 0)),
    ball: createBall(vec(gap, 0)),
    possession: { ...FREE_BALL, owner: 'opponent-0' },
    hagy,
  }
}

/** Hagy 5 m behind the player, looking at him. */
const WATCHING = createHagy(vec(-5, 0), vec(1, 0))
/** Hagy 5 m behind the player, looking the other way. */
const LOOKING_AWAY = createHagy(vec(-5, 0), vec(-1, 0))

describe('tackles and the vision cone', () => {
  it("a kick without the ball near an opponent's ball is a tackle: the player wins it and keeps it", () => {
    const s = tackling(1, LOOKING_AWAY)
    const { state, events } = step(s, 0, TAP)
    expect(state.possession.owner).toBe('player')
    expect(events).toEqual([])
    expect(state.cards).toEqual(NO_CARDS)
    expect(state.hagy.mode).toBe('chasing')
    expect(state.protection).toBe(0)
    expect(play(state, 4, 50).state.possession.owner).toBe('player')
  })

  it("a tackle inside Hagy's cone is a yellow for a foul: he stops to pull it, the player is protected", () => {
    const { state, events } = step(tackling(1, WATCHING), 0, TAP)
    expect(state.possession.owner).toBe('player')
    expect(events).toEqual([{ type: 'card', card: 'yellow', reason: 'foul', yellows: 1 }])
    expect(state.cards).toEqual({ yellows: 1, red: false })
    expect(state.hagy.mode).toBe('carding')
    expect(state.protection).toBe(CONFIG.cards.protection)
  })

  it('beyond the depth of his cone, he misses it', () => {
    const far = createHagy(vec(-CONFIG.cone.depth - 1, 0), vec(1, 0))
    const { state, events } = step(tackling(1, far), 0, TAP)
    expect(state.possession.owner).toBe('player')
    expect(events).toEqual([])
  })

  it('out of tackle reach the kick does nothing, and there is no foul', () => {
    const s = tackling(2, WATCHING)
    const { state, events } = step(s, 0, TAP)
    expect(state.possession).toEqual(s.possession)
    expect(state.ball).toEqual(s.ball)
    expect(events).toEqual([])
  })

  it("no tackle on a free ball or on the keeper's ball", () => {
    const free = { ...tackling(1, WATCHING), possession: FREE_BALL }
    expect(step(free, 0, TAP)).toMatchObject({ state: { possession: FREE_BALL }, events: [] })
    const keepers = { ...tackling(1, WATCHING), possession: { ...FREE_BALL, owner: 'keeper' as const } }
    const r = step(keepers, 0, TAP)
    expect(r.state.possession.owner).toBe('keeper')
    expect(r.events).toEqual([])
  })

  it('a foul is carded even while the player is protected', () => {
    const s: GameState = { ...tackling(1, WATCHING), protection: 1000 }
    const { events } = step(s, 0, TAP)
    expect(events).toEqual([{ type: 'card', card: 'yellow', reason: 'foul', yellows: 1 }])
  })

  it('the foul that makes the red ends the run at the tackle', () => {
    const s: GameState = { ...tackling(1, WATCHING), cards: { yellows: 1, red: false } }
    const { state, events } = step(s, 50, TAP)
    expect(events).toEqual([
      { type: 'card', card: 'red', reason: 'foul', yellows: 2 },
      { type: 'runOver', result: { score: 0, goals: 0, elapsed: s.elapsed - s.carry } },
    ])
    expect(state.cards).toEqual({ yellows: 2, red: true })
    expect(state.elapsed).toBe(s.elapsed - s.carry)
    expect(state.carry).toBe(0)
    expect(state.player).toEqual(s.player)
    const later = step(state, 50, TAP)
    expect(later.state).toBe(state)
    expect(later.events).toEqual([])
  })
})

describe('run over', () => {
  it('a yellow that is not the red sends no runOver', () => {
    const { events } = untilCard(facing(-10, 0, createHagy(vec(-16, 0))), 40)
    expect(events.some((e) => e.type === 'runOver')).toBe(false)
  })

  it('the red ends the run with its result: score, goals and the time played up to the red', () => {
    const s: GameState = {
      ...facing(-10, 0, createHagy(vec(-12, 0))),
      score: 3 * GOAL_POINTS,
      goals: 3,
      elapsed: 95_000,
      cards: { yellows: 1, red: false },
    }
    const { state, events } = untilCard(s, 40)
    expect(events.map((e) => e.type)).toEqual(['card', 'runOver'])
    expect(events[1]).toEqual({ type: 'runOver', result: { score: 3 * GOAL_POINTS, goals: 3, elapsed: state.elapsed } })
    expect(state.elapsed).toBeGreaterThan(95_000)
    expect(state.score).toBe(3 * GOAL_POINTS)
    expect(state.goals).toBe(3)
  })

  it('runOver is sent once: a finished run sends nothing more, whatever the input', () => {
    const s: GameState = { ...tackling(1, WATCHING), cards: { yellows: 1, red: false } }
    const over = step(s, 50, TAP)
    expect(over.events.filter((e) => e.type === 'runOver')).toHaveLength(1)
    const { state, events } = play(over.state, 20, 50, [...TAP, { type: 'move', vector: vec(1, 0) }])
    expect(events).toEqual([])
    expect(state).toBe(over.state)
  })

  it('goals scored in the run count in its result', () => {
    // The ball goes in; then, back at kick-off, a chasing Hagy is put on top of the player.
    const s: GameState = {
      ...createRun(1, CONFIG),
      player: createPlayer(vec(12, 5)),
      ball: createBall(vec(19.5, 0), vec(20, 0)),
      possession: FREE_BALL,
      cards: { yellows: 1, red: false },
    }
    const goal = step(s, 50, [])
    expect(goal.events[0]).toEqual({ type: 'goal', points: GOAL_POINTS })
    const atKickOff: GameState = { ...goal.state, hagy: createHagy(goal.state.player.pos) }
    const { events } = step(atKickOff, 50, [])
    expect(events).toEqual([
      { type: 'card', card: 'red', reason: 'caught', yellows: 2 },
      { type: 'runOver', result: { score: GOAL_POINTS, goals: 1, elapsed: expect.any(Number) } },
    ])
  })
})

/** The real team, with a Hagy who never moves. */
const STILL_HAGY_TEAM: RunConfig = { ...DEFAULT_RUN_CONFIG, hagy: { ...HAGY_TUNING, speed: 0 } }

describe('opponents in the run', () => {
  it('a run starts with one opponent per spot, placed from the run seed', () => {
    const s = createRun(9)
    expect(s.opponents).toHaveLength(OPPONENT_TUNING.spots.length)
    expect(s.opponents).toEqual(createOpponents(DEFAULT_RUN_CONFIG.pitch, createRng(9)))
    expect(createRun(10).opponents.map((o) => o.home)).not.toEqual(s.opponents.map((o) => o.home))
  })

  it('they press a player standing on the ball at kick-off and take it from him', () => {
    let s = createRun(1, STILL_HAGY_TEAM)
    let stolen = false
    for (let i = 0; i < 60 && !stolen; i++) {
      s = step(s, 50, []).state // 3 s at most
      stolen = s.possession.owner !== null && s.possession.owner !== 'player'
    }
    expect(stolen).toBe(true)
  })

  it('the same seed and time played give the same run whatever the frame rate', () => {
    const input: InputAction[] = [{ type: 'move', vector: vec(0.6, 0.8) }]
    const fast = play(createRun(4, STILL_HAGY_TEAM), 125, 8, input).state
    const slow = play(createRun(4, STILL_HAGY_TEAM), 20, 50, input).state
    fast.opponents.forEach((o, i) => {
      expect(o.pos.x).toBeCloseTo(slow.opponents[i].pos.x, 6)
      expect(o.pos.y).toBeCloseTo(slow.opponents[i].pos.y, 6)
    })
    expect(fast.possession.owner).toBe(slow.possession.owner)
  })

  it('after a goal they are back on their spots', () => {
    const start = createRun(1, STILL_HAGY_TEAM)
    const s: GameState = {
      ...start,
      player: createPlayer(vec(10, 5)),
      ball: createBall(vec(20.1, 0), vec(20, 0)),
      possession: FREE_BALL,
      opponents: start.opponents.map((o) => ({ ...o, pos: vec(o.pos.x - 3, o.pos.y), vel: vec(-4, 0) })),
    }
    const { state, events } = step(s, 10, []) // one sub-step: the ball goes in on it
    expect(events).toEqual([{ type: 'goal', points: GOAL_POINTS }])
    state.opponents.forEach((o) => {
      expect(o.pos).toEqual(o.home)
      expect(o.vel).toEqual({ x: 0, y: 0 })
    })
  })
})

describe('stalling and the speed ramp', () => {
  /** Hagy 30 m from a standing player, chasing him; `extra` sets the clocks. */
  const chase = (extra: Partial<GameState>): GameState => ({ ...facing(15, 0, createHagy(vec(-15, 0))), ...extra })
  /** His speed after a second of chasing, against what his tuning times `speedFactor` says. */
  const runSecond = (s: GameState) => {
    const { state } = play(s, 20, 50)
    const expected = CONFIG.hagy.speed * speedFactor(state.elapsed, state.stall, CONFIG.stall, CONFIG.ramp)
    return { state, speed: length(state.hagy.vel), expected }
  }

  it('a run starts with the stall clock at zero', () => {
    expect(createRun(1, CONFIG).stall).toBe(0)
  })

  it('the stall clock runs with the sub-steps played', () => {
    const { state } = play(createRun(1, STILL_HAGY), 13, 37)
    expect(state.stall).toBeCloseTo(state.elapsed - state.carry, 9)
  })

  it('30 s without a goal makes Hagy 15% faster, 60 s 30%', () => {
    const fresh = runSecond(chase({}))
    const one = runSecond(chase({ stall: STALL_LIMIT }))
    const two = runSecond(chase({ stall: 2 * STALL_LIMIT }))
    expect(fresh.speed).toBeCloseTo(fresh.expected, 3)
    expect(one.speed).toBeCloseTo(one.expected, 3)
    expect(two.speed).toBeCloseTo(two.expected, 3)
    expect(one.speed / fresh.speed).toBeCloseTo((1 + STALL_BOOST + 0.001) / 1.001, 2)
    expect(two.speed / fresh.speed).toBeCloseTo((1 + 2 * STALL_BOOST + 0.001) / 1.001, 2)
  })

  it('his speed ramps up with run time, up to the cap', () => {
    const early = runSecond(chase({}))
    const later = runSecond(chase({ elapsed: 120_000 }))
    const late = runSecond(chase({ elapsed: 20 * 60_000 }))
    expect(later.speed).toBeCloseTo(later.expected, 3)
    expect(later.speed).toBeGreaterThan(early.speed)
    expect(late.speed).toBeCloseTo(CONFIG.hagy.speed * (1 + RAMP_MAX), 3)
  })

  it('the speed-ups change a copy of his tuning, never the run config', () => {
    const s = chase({ stall: STALL_LIMIT, elapsed: 120_000 })
    const { state } = play(s, 20, 50)
    expect(state.config).toBe(s.config)
    expect(state.config.hagy.speed).toBe(HAGY_TUNING.speed)
  })

  it('a goal resets the stall clock', () => {
    const s: GameState = {
      ...createRun(1, STILL_HAGY),
      player: createPlayer(vec(12, 5)),
      ball: createBall(vec(19.5, 0), vec(20, 0)),
      possession: FREE_BALL,
      stall: 3 * STALL_LIMIT,
    }
    const { state, events } = step(s, 50, [])
    expect(events).toEqual([{ type: 'goal', points: GOAL_POINTS }])
    expect(state.stall).toBeLessThan(50)
  })

  it('losing the ball to an opponent puts time on the stall clock', () => {
    let s = createRun(1, STILL_HAGY_TEAM)
    for (let i = 0; i < 60 && s.possession.owner === 'player'; i++) s = step(s, 50, []).state
    expect(s.possession.owner).toMatch(/^opponent-/)
    expect(s.stall - (s.elapsed - s.carry)).toBeCloseTo(STALL_LOST_BALL, 6)
  })

  it('each new speed-up sends a stall event with the stacks so far', () => {
    expect(play(chase({ stall: STALL_LIMIT - 100 }), 4, 50).events).toEqual([{ type: 'stall', stacks: 1 }])
    expect(play(chase({ stall: 2 * STALL_LIMIT - 100 }), 4, 50).events).toEqual([{ type: 'stall', stacks: 2 }])
    expect(play(chase({ stall: STALL_LIMIT + 100 }), 4, 50).events).toEqual([])
  })

  it('a speed-up starting mid-frame gives the same run whatever the frame rate', () => {
    const s = chase({ stall: STALL_LIMIT - 305 })
    const fast = play(s, 125, 8).state
    const slow = play(s, 20, 50).state
    expect(fast.hagy.pos.x).toBeCloseTo(slow.hagy.pos.x, 9)
    expect(fast.hagy.pos.y).toBeCloseTo(slow.hagy.pos.y, 9)
    expect(fast.stall).toBeCloseTo(slow.stall, 9)
  })
})

describe('the "חאגאי" power in the run', () => {
  const PRESS: InputAction[] = [{ type: 'hagy' }]
  const FULL: Power = { ...NO_POWER, meter: 1 }

  it('a run starts with the meter empty and unused', () => {
    expect(createRun(1, CONFIG).power).toEqual(NO_POWER)
  })

  it('a press with the meter not full does nothing', () => {
    const s: GameState = { ...facing(-10, 0, createHagy(vec(-16, 0))), power: { ...NO_POWER, meter: 0.9 } }
    const { state, events } = step(s, 50, PRESS)
    expect(events).toEqual([])
    expect(state.hagy.mode).toBe('chasing')
    expect(state.power).toEqual({ meter: 0.9, uses: 0, close: false })
  })

  it('full, a press empties it and freezes Hagy on the spot for 3 s, then he chases again', () => {
    const s: GameState = { ...facing(-10, 0, createHagy(vec(-14, 0))), power: FULL }
    const used = step(s, 50, PRESS)
    expect(used.events).toEqual([{ type: 'hagy', uses: 1 }])
    const first = used.state
    expect(first.hagy.mode).toBe('frozen')
    expect(first.power).toEqual({ meter: 0, uses: 1, close: false })
    const held = play(first, 58, 50).state // 2.95 s in all
    expect(held.hagy.mode).toBe('frozen')
    expect(held.hagy.pos).toEqual({ x: -14, y: 0 })
    expect(held.cards.yellows).toBe(0)
    const after = play(held, 2, 50).state
    expect(after.hagy.mode).toBe('chasing')
    expect(after.hagy.vel.x).toBeGreaterThan(0)
  })

  it('a frozen Hagy catches nobody, even right next to the player', () => {
    const s: GameState = { ...facing(-10, 0, createHagy(vec(-10, 0.66))), power: FULL }
    const { state, events } = play(s, 40, 50, PRESS) // 2 s
    expect(events).toEqual([{ type: 'hagy', uses: 1 }])
    expect(state.cards.yellows).toBe(0)
    expect(state.hagy.mode).toBe('frozen')
  })

  it('a press while he is frozen already does nothing, even with the meter full again', () => {
    const first = step({ ...facing(-10, 0, createHagy(vec(-14, 0))), power: FULL }, 50, PRESS).state
    const refilled: GameState = { ...first, power: { ...first.power, meter: 1 } }
    const again = step(refilled, 50, PRESS).state
    expect(again.power).toEqual({ meter: 1, uses: 1, close: false })
    expect(again.hagy.wait).toBeLessThan(refilled.hagy.wait)
  })

  it('each use makes him faster after the freeze, stacking up to the cap', () => {
    /** His speed after a second of chasing a standing player 30 m away, after `uses` uses. */
    const speedAfter = (uses: number) => {
      const s: GameState = { ...facing(15, 0, createHagy(vec(-15, 0))), power: { ...NO_POWER, uses } }
      return length(play(s, 20, 50).state.hagy.vel)
    }
    const base = speedAfter(0)
    // The ramp adds 0.001 after 1 s.
    expect(speedAfter(1) / base).toBeCloseTo((1 + POWER_BOOST + 0.001) / 1.001, 2)
    expect(speedAfter(2) / base).toBeCloseTo((1 + 2 * POWER_BOOST + 0.001) / 1.001, 2)
    expect(speedAfter(10) / base).toBeCloseTo((1 + POWER_BOOST_MAX + 0.001) / 1.001, 2)
    expect(speedAfter(10)).toBeCloseTo(speedAfter(20), 9)
  })

  it('having the ball fills the meter by the time played', () => {
    const { state } = play(owningAt(-10, 0), 40, 50)
    expect(state.possession.owner).toBe('player')
    expect(state.power.meter).toBeCloseTo((CONFIG.power.dribble * (state.elapsed - state.carry)) / 1000, 9)
  })

  it('without the ball it does not fill', () => {
    const { state } = play(facing(-10, 8, createHagy(vec(-16, 0)), STILL_HAGY), 40, 50)
    expect(state.possession.owner).toBeNull()
    expect(state.power.meter).toBe(0)
  })

  it('a goal fills it', () => {
    const s: GameState = {
      ...createRun(1, STILL_HAGY),
      player: createPlayer(vec(12, 5)),
      ball: createBall(vec(19.5, 0), vec(20, 0)),
      possession: FREE_BALL,
    }
    const { state, events } = step(s, 50, [])
    expect(events).toEqual([{ type: 'goal', points: GOAL_POINTS }])
    // Plus what dribbling from kick-off adds over the rest of the frame.
    expect(state.power.meter).toBeGreaterThanOrEqual(CONFIG.power.goal)
    expect(state.power.meter).toBeLessThan(CONFIG.power.goal + 0.01)
  })

  it('Hagy within 1 m and the player getting away is a near-miss: the meter fills', () => {
    // 1.3 m apart is 0.65 m between the bodies. Hagy doesn't move; the player runs off.
    const s = facing(-10, 5, createHagy(vec(-11.3, 5)), STILL_HAGY)
    const { state, events } = play(s, 20, 50, [{ type: 'move', vector: vec(1, 0) }])
    expect(events).toEqual([])
    expect(state.power.meter).toBeCloseTo(CONFIG.power.nearMiss, 9)
    expect(state.power.close).toBe(false)
  })

  it('a catch is no near-miss', () => {
    const caught = untilCard(facing(-10, 0, createHagy(vec(-16, 0))), 40)
    expect(caught.events.map((e) => e.type)).toEqual(['card'])
    expect(caught.state.power).toEqual(NO_POWER)
    expect(play(caught.state, 10, 50).state.power.meter).toBe(0)
  })
})

import { describe, expect, it } from 'vitest'
import { BALL_TUNING, createBall, stepBall, type Ball } from '../src/game/ball.ts'
import {
  OPPONENT_TUNING,
  backToSpots,
  ballAhead,
  chaser,
  choosePass,
  createOpponents,
  decide,
  dribbleWay,
  opponentId,
  passBall,
  playBall,
  pressTarget,
  pressers,
  stepOpponents,
  type Opponent,
  type OpponentTuning,
} from '../src/game/opponents.ts'
import { PITCH } from '../src/game/pitch.ts'
import { createPlayer, type Player } from '../src/game/player.ts'
import {
  DRIBBLE_TUNING,
  FREE_BALL,
  dribbleSpot,
  tickPossession,
  type DribbleTuning,
  type Possession,
} from '../src/game/possession.ts'
import { createRng, type Rng } from '../src/game/rng.ts'
import { SUBSTEP } from '../src/game/tuning.ts'
import { length, sub, vec } from '../src/game/vec.ts'

const T = OPPONENT_TUNING
const B = BALL_TUNING
const D: DribbleTuning = { ...DRIBBLE_TUNING, bodyRadius: T.radius }
/** Always pass to an open teammate, pressed or not. */
const PASSING: OpponentTuning = { ...T, passChance: 1, freePassChance: 1 }
/** Never pass. */
const KEEPING: OpponentTuning = { ...T, passChance: 0, freePassChance: 0 }

/** Opponent `i` standing at (x, y), his spot there too unless given. */
function opp(i: number, x: number, y: number, home = vec(x, y)): Opponent {
  return { ...createPlayer(vec(x, y), vec(-1, 0)), id: opponentId(i), home, think: T.settle, wobble: 0 }
}

/** The player standing at (x, y), facing the goal. */
function standing(x: number, y: number): Player {
  return createPlayer(vec(x, y))
}

/** The ball at the feet of `owner` (resting at his spot), owned for `held` ms. */
function atFeet(owner: Player, id: Possession['owner'], held = 1000): { ball: Ball; possession: Possession } {
  return { ball: createBall(dribbleSpot(owner, D)), possession: { ...FREE_BALL, owner: id, held } }
}

interface World {
  team: Opponent[]
  player: Player
  ball: Ball
  possession: Possession
  passes: number
  goals: number
}

/**
 * What the sim does with the team, the player standing still: per sub-step the team moves and
 * chooses, the clocks tick, a chosen pass is kicked, the team plays the ball, the ball rolls.
 */
function run(w: World, ms: number, tuning: OpponentTuning = T, rng: Rng = createRng(1)): World {
  let { team, ball, possession, passes, goals } = w
  for (let t = 0; t < ms - 1e-9; t += SUBSTEP) {
    const r = stepOpponents(team, { player: w.player, ball, possession, pitch: PITCH, ballTuning: B }, SUBSTEP, rng, tuning)
    team = r.team
    possession = tickPossession(possession, SUBSTEP)
    const pass = r.pass
    const passer = pass === null ? undefined : team.find((o) => o.id === pass.from)
    if (pass !== null && passer !== undefined) {
      ;({ possession, ball } = passBall({ possession, ball }, passer, pass.to, D, B, tuning))
      passes++
    }
    ;({ possession, ball } = playBall(team, { possession, ball }, D, B))
    const moved = stepBall(ball, SUBSTEP, PITCH, B)
    ball = moved.ball
    if (moved.goal) goals++
  }
  return { team, player: w.player, ball, possession, passes, goals }
}

function world(team: Opponent[], player: Player, ball: Ball, possession: Possession): World {
  return { team, player, ball, possession, passes: 0, goals: 0 }
}

const byId = (w: World, i: number) => w.team.find((o) => o.id === opponentId(i))!

describe('createOpponents', () => {
  it('one opponent per spot, numbered, each within the jitter of his spot, facing the player', () => {
    const team = createOpponents(PITCH, createRng(3))
    expect(team.map((o) => o.id)).toEqual(T.spots.map((_, i) => opponentId(i)))
    team.forEach((o, i) => {
      const base = vec((T.spots[i].x * PITCH.length) / 2, (T.spots[i].y * PITCH.width) / 2)
      expect(Math.abs(o.home.x - base.x)).toBeLessThanOrEqual(T.spotJitter)
      expect(Math.abs(o.home.y - base.y)).toBeLessThanOrEqual(T.spotJitter)
      expect(o.pos).toEqual(o.home)
      expect(o.vel).toEqual({ x: 0, y: 0 })
      expect(o.facing).toEqual({ x: -1, y: 0 })
    })
  })

  it('stand in the half they defend, away from the kick-off spot', () => {
    for (const o of createOpponents(PITCH, createRng(11))) {
      expect(o.home.x).toBeGreaterThan(PITCH.centre.x)
      expect(length(sub(o.home, PITCH.centre))).toBeGreaterThan(PITCH.centreCircleRadius)
    }
  })

  it('are seeded: the same seed gives the same spots, another seed others', () => {
    const a = createOpponents(PITCH, createRng(5)).map((o) => o.home)
    const b = createOpponents(PITCH, createRng(5)).map((o) => o.home)
    const c = createOpponents(PITCH, createRng(6)).map((o) => o.home)
    expect(b).toEqual(a)
    expect(c).not.toEqual(a)
  })

  it('a spot off the pitch is brought inside it', () => {
    const wide: OpponentTuning = { ...T, spots: [vec(1.2, -1.2)], spotJitter: 0 }
    const [o] = createOpponents(PITCH, createRng(1), wide)
    expect(o.home).toEqual({ x: PITCH.bounds.maxX - T.radius, y: PITCH.bounds.minY + T.radius })
  })

  it('no spots, no team', () => {
    expect(createOpponents(PITCH, createRng(1), { ...T, spots: [] })).toEqual([])
  })
})

describe('backToSpots', () => {
  it('puts everyone back on his spot, standing, facing the player', () => {
    const moved: Opponent = { ...opp(0, 3, 4, vec(8, -2)), vel: vec(4, 1), facing: vec(0, 1), think: 10, wobble: 0.4 }
    const [o] = backToSpots([moved])
    expect(o).toEqual(opp(0, 8, -2))
  })
})

describe('press decisions', () => {
  it('the nearest to the ball press, nearest first', () => {
    const team = [opp(0, 10, 0), opp(1, 2, 1), opp(2, -4, 0), opp(3, 0, 9)]
    expect(pressers(team, vec(0, 0), 2)).toEqual([opponentId(1), opponentId(2)])
    expect(pressers(team, vec(0, 0), 0)).toEqual([])
    expect(pressers(team, vec(0, 0), 9)).toHaveLength(4)
  })

  it('a presser aims ahead of the ball by the carrier running, capped at leadMax', () => {
    const carrier = { ...standing(0, 0), vel: vec(6, 0) }
    const ball = createBall(vec(0.6, 0))
    const near = pressTarget(opp(0, 0.6 + T.speed * 0.1, 3), ball, carrier)
    expect(near.y).toBeCloseTo(0, 9)
    expect(near.x).toBeGreaterThan(0.6)
    const far = pressTarget(opp(0, 0.6, 15), ball, carrier)
    expect(far.x).toBeCloseTo(0.6 + 6 * (T.leadMax / 1000), 9)
  })

  it('with the player on the ball, the pressers run at it and the rest hold their spots', () => {
    const player = standing(0, 0)
    const team = [opp(0, 5, 0), opp(1, 0, 6), opp(2, 12, 0)]
    const { ball, possession } = atFeet(player, 'player', 0)
    const w = run(world(team, player, ball, possession), 200)
    expect(length(sub(byId(w, 0).pos, ball.pos))).toBeLessThan(length(sub(team[0].pos, ball.pos)) - 0.3)
    expect(length(sub(byId(w, 1).pos, ball.pos))).toBeLessThan(length(sub(team[1].pos, ball.pos)) - 0.3)
    expect(byId(w, 2).pos).toEqual(team[2].pos)
  })

  it('a free ball is gone for by the one nearest where it stops, not the one nearest it now', () => {
    const ball = createBall(vec(0, 0), vec(12, 0))
    const rest = ballAhead(ball, Infinity, B)
    expect(rest.x).toBeGreaterThan(5)
    expect(rest.y).toBeCloseTo(0, 9)
    const team = [opp(0, -1, 1), opp(1, rest.x, 3)]
    expect(chaser(team, ball, B)).toBe(opponentId(1))
    expect(chaser([], ball, B)).toBeNull()
  })

  it('while a teammate has the ball, the others go back to their spots', () => {
    const away = opp(0, 4, 4, vec(8, 4))
    const carrier = opp(1, -15, -10)
    const { ball, possession } = atFeet(carrier, carrier.id)
    const w = run(world([away, carrier], standing(-18, 10), ball, possession), 3000, KEEPING)
    expect(w.possession.owner).toBe(carrier.id)
    expect(length(sub(byId(w, 0).pos, vec(8, 4)))).toBeLessThan(0.3)
  })
})

describe('stealing by contact', () => {
  it('a presser reaches the player and takes the ball by touching it, then dribbles away', () => {
    const player = standing(0, 0)
    const { ball, possession } = atFeet(player, 'player')
    const w = run(world([opp(0, 4, 0)], player, ball, possession), 1500)
    expect(w.possession.owner).toBe(opponentId(0))
    expect(length(sub(w.ball.pos, byId(w, 0).pos))).toBeLessThan(D.loseRange)
  })

  it('not before the owner has had it for stealGrace', () => {
    const player = standing(0, 0)
    const { ball } = atFeet(player, 'player')
    const touching = opp(0, ball.pos.x + 0.5, 0)
    const fresh = playBall([touching], { ball, possession: { ...FREE_BALL, owner: 'player', held: D.stealGrace - 1 } }, D, B)
    expect(fresh.possession.owner).toBe('player')
    const settled = playBall([touching], { ball, possession: { ...FREE_BALL, owner: 'player', held: D.stealGrace } }, D, B)
    expect(settled.possession.owner).toBe(opponentId(0))
    expect(settled.possession.held).toBe(0)
  })

  it('a ball out of reach is not stolen', () => {
    const player = standing(0, 0)
    const { ball, possession } = atFeet(player, 'player')
    const reach = D.bodyRadius + B.radius + D.claimMargin
    const r = playBall([opp(0, ball.pos.x + reach + 0.05, 0)], { ball, possession }, D, B)
    expect(r.possession).toBe(possession)
  })

  it('teammates never take the ball from each other', () => {
    const carrier = opp(0, 0, 0)
    const { ball, possession } = atFeet(carrier, carrier.id)
    const mate = opp(1, ball.pos.x - 0.4, 0.2)
    const r = playBall([mate, carrier], { ball, possession }, D, B)
    expect(r.possession.owner).toBe(carrier.id)
  })

  it('a free ball touching one of them is claimed', () => {
    const r = playBall([opp(0, 0, 0)], { ball: createBall(vec(0, 0.5)), possession: FREE_BALL }, D, B)
    expect(r.possession.owner).toBe(opponentId(0))
  })
})

describe('pass decisions', () => {
  it('passes to the open teammate furthest from the player', () => {
    const carrier = opp(0, 0, 0)
    const team = [carrier, opp(1, 0, 8), opp(2, 0, -6)]
    expect(choosePass(carrier, team, standing(-5, 5))?.id).toBe(opponentId(2))
  })

  it('never through the player: a blocked lane is skipped', () => {
    const carrier = opp(0, 0, 0)
    const team = [carrier, opp(1, 8, 0), opp(2, 0, 8)]
    expect(choosePass(carrier, team, standing(4, 0.5))?.id).toBe(opponentId(2))
    expect(choosePass(carrier, [carrier, opp(1, 8, 0)], standing(4, 0.5))).toBeNull()
  })

  it('only to a teammate between passMin and passMax away', () => {
    const carrier = opp(0, 0, 0)
    const player = standing(-8, -8)
    expect(choosePass(carrier, [carrier, opp(1, T.passMax + 1, 0)], player)).toBeNull()
    expect(choosePass(carrier, [carrier, opp(1, T.passMin - 0.5, 0)], player)).toBeNull()
    expect(choosePass(carrier, [carrier], player)).toBeNull()
  })

  it('pressed with an open teammate, he passes at passChance', () => {
    const carrier = opp(0, 0, 0)
    const team = [carrier, opp(1, 0, 8)]
    const pressing = standing(-2, -2)
    expect(decide(carrier, team, pressing, createRng(1), PASSING)).toEqual({ kind: 'pass', to: opponentId(1) })
    expect(decide(carrier, team, pressing, createRng(1), KEEPING).kind).toBe('dribble')
  })

  it('unpressed, he passes at freePassChance', () => {
    const carrier = opp(0, 0, 0)
    const team = [carrier, opp(1, 0, 8)]
    const far = standing(-12, 0)
    expect(decide(carrier, team, far, createRng(1), { ...T, passChance: 1, freePassChance: 0 }).kind).toBe('dribble')
    expect(decide(carrier, team, far, createRng(1), { ...T, passChance: 0, freePassChance: 1 }).kind).toBe('pass')
  })

  it('with nobody open he dribbles on, turning a seeded wobble within the limit', () => {
    const carrier = opp(0, 0, 0)
    const a = decide(carrier, [carrier], standing(-2, 0), createRng(4), PASSING)
    const b = decide(carrier, [carrier], standing(-2, 0), createRng(4), PASSING)
    expect(a.kind).toBe('dribble')
    expect(b).toEqual(a)
    if (a.kind === 'dribble') expect(Math.abs(a.wobble)).toBeLessThanOrEqual(T.wobble)
  })

  it('the first choice comes settle after getting the ball', () => {
    const carrier = opp(0, 0, 0)
    const { ball, possession } = atFeet(carrier, carrier.id)
    let view = { player: standing(-10, 0), ball, possession, pitch: PITCH, ballTuning: B }
    let team = [carrier, opp(1, 0, 8)]
    const rng = createRng(1)
    let t = 0
    for (; t < 1000; t += SUBSTEP) {
      const r = stepOpponents(team, view, SUBSTEP, rng, PASSING)
      team = r.team
      if (r.pass !== null) {
        expect(r.pass).toEqual({ from: carrier.id, to: vec(0, 8) })
        break
      }
      view = { ...view, possession: tickPossession(view.possession, SUBSTEP) }
    }
    expect(t).toBeGreaterThanOrEqual(T.settle - SUBSTEP - 1e-9)
    expect(t).toBeLessThanOrEqual(T.settle + SUBSTEP)
  })
})

describe('passing', () => {
  it('a pass frees the ball toward the teammate, and the passer cannot claim it straight back', () => {
    const passer = opp(0, 0, 0)
    const { ball, possession } = atFeet(passer, passer.id)
    const r = passBall({ ball, possession }, passer, vec(0, 8), D, B)
    expect(r.possession.owner).toBeNull()
    expect(r.possession.kicker).toBe(passer.id)
    const way = sub(vec(0, 8), ball.pos)
    const along = (r.ball.vel.x * way.x + r.ball.vel.y * way.y) / (length(r.ball.vel) * length(way))
    expect(along).toBeCloseTo(1, 9)
  })

  it('the pass reaches the teammate in about passTime, still rolling', () => {
    const passer = opp(0, 0, 0)
    const { ball, possession } = atFeet(passer, passer.id)
    const kicked = passBall({ ball, possession }, passer, vec(0, 8), D, B)
    let b = kicked.ball
    for (let t = 0; t < T.passTime - 1e-9; t += SUBSTEP) b = stepBall(b, SUBSTEP, PITCH, B).ball
    expect(length(sub(b.pos, vec(0, 8)))).toBeLessThan(0.3)
    expect(length(b.vel)).toBeGreaterThan(0)
  })

  it('a pass with no ball does nothing', () => {
    const passer = opp(0, 0, 0)
    const control = { ball: createBall(vec(5, 5)), possession: FREE_BALL }
    expect(passBall(control, passer, vec(0, 8), D, B)).toEqual(control)
  })

  it('an open teammate gets the pass and has the ball', () => {
    const carrier = opp(0, 0, 0)
    const { ball, possession } = atFeet(carrier, carrier.id)
    let w = world([carrier, opp(1, 0, 8)], standing(-12, -8), ball, possession)
    const rng = createRng(1)
    const owners: (string | null)[] = []
    for (let i = 0; i < 30; i++) {
      w = run(w, 50, PASSING, rng) // 1.5 s in all
      owners.push(w.possession.owner)
    }
    expect(w.passes).toBeGreaterThanOrEqual(1)
    expect(owners).toContain(opponentId(1))
    expect(w.goals).toBe(0)
  })

  it('they pass it about among themselves', () => {
    const carrier = opp(0, 0, 0)
    const { ball, possession } = atFeet(carrier, carrier.id)
    let w = world([carrier, opp(1, 0, 8), opp(2, 8, 4)], standing(-12, -8), ball, possession)
    const rng = createRng(2)
    const owners = new Set<string>()
    for (let i = 0; i < 40; i++) {
      w = run(w, 100, PASSING, rng) // 4 s in all
      if (w.possession.owner !== null) owners.add(w.possession.owner)
    }
    expect(w.passes).toBeGreaterThanOrEqual(2)
    expect(owners.size).toBeGreaterThanOrEqual(2)
  })
})

describe('dribbling with the ball', () => {
  it('the carrier dribbles away from the player and keeps the ball', () => {
    const carrier = opp(0, 0, 0)
    const { ball, possession } = atFeet(carrier, carrier.id)
    const player = standing(-2, 1)
    const w = run(world([carrier], player, ball, possession), 1500, KEEPING)
    expect(w.possession.owner).toBe(carrier.id)
    expect(length(sub(byId(w, 0).pos, player.pos))).toBeGreaterThan(5)
    // Slower than running: no faster than dribbleSpeed.
    expect(length(byId(w, 0).vel)).toBeLessThanOrEqual(T.dribbleSpeed + 1e-9)
  })

  it('his way is straight away from the player, turned by his wobble', () => {
    const carrier = opp(0, 0, 0)
    const way = dribbleWay(carrier, standing(-3, 0), PITCH.bounds)
    expect(way.x).toBeCloseTo(1, 9)
    expect(way.y).toBeCloseTo(0, 9)
    const turned = dribbleWay({ ...carrier, wobble: 0.5 }, standing(-3, 0), PITCH.bounds)
    expect(Math.atan2(turned.y, turned.x)).toBeCloseTo(0.5, 9)
  })

  it('near a line he turns off it, so he never carries the ball into the goal', () => {
    const lineX = PITCH.bounds.maxX
    const carrier = opp(0, lineX - 1, 0)
    const way = dribbleWay(carrier, standing(lineX - 4, 0), PITCH.bounds)
    expect(way.x).toBeLessThan(0)
    const corner = opp(0, lineX - 1, PITCH.bounds.maxY - 1)
    const out = dribbleWay(corner, standing(lineX - 4, PITCH.bounds.maxY - 4), PITCH.bounds)
    expect(out.x).toBeLessThan(0)
    expect(out.y).toBeLessThan(0)
  })
})

describe('seeding', () => {
  it('the same seed plays the same way', () => {
    const play = (seed: number) => {
      const carrier = opp(0, 0, 0)
      const { ball, possession } = atFeet(carrier, carrier.id)
      return run(world([carrier, opp(1, 0, 8), opp(2, 8, 4)], standing(-6, -2), ball, possession), 3000, T, createRng(seed))
    }
    const a = play(8)
    const b = play(8)
    expect(b.team).toEqual(a.team)
    expect(b.ball).toEqual(a.ball)
    expect(b.possession).toEqual(a.possession)
  })
})

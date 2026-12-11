import { describe, expect, it } from 'vitest'
import { BALL_TUNING, createBall, rollDistance, stepBall, type Ball } from '../src/game/ball.ts'
import { PITCH } from '../src/game/pitch.ts'
import { createPlayer, stepPlayer, type Player } from '../src/game/player.ts'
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
  kickBall,
  kickSpeed,
  stealBall,
  tackleBall,
  tickPossession,
  type KickTuning,
  type PlayerControls,
  type Possession,
} from '../src/game/possession.ts'
import { BALL_MAX_SPEED, SUBSTEP } from '../src/game/tuning.ts'
import type { InputAction, Vec } from '../src/game/types.ts'
import { ZERO, length, sub, vec } from '../src/game/vec.ts'

const K: KickTuning = { tapTime: 200, maxCharge: 1000, tapSpeed: 9, minSpeed: 14, maxSpeed: 30, tackleReach: 0.8 }
const D = DRIBBLE_TUNING
const B = BALL_TUNING

interface World {
  player: Player
  ball: Ball
  possession: Possession
  controls: PlayerControls
  /** Touches made while dribbling (claims not counted). */
  touches: number
  /** Each sub-step: distance from the player's centre to the ball while he owns it. */
  ownedDistances: number[]
  /** Each sub-step: how far ahead of the player (along his facing) the ball is while owned. */
  ownedAhead: number[]
}

function world(player: Player, ball: Ball, possession: Possession = FREE_BALL): World {
  return {
    player,
    ball,
    possession,
    controls: IDLE_CONTROLS,
    touches: 0,
    ownedDistances: [],
    ownedAhead: [],
  }
}

/** What the sim (task 9) will do: input, then per sub-step player, possession and ball. */
function run(w: World, ms: number, input: InputAction[] = []): World {
  const applied = applyInput(w.controls, input)
  let { controls } = applied
  let { player, ball, possession, touches } = w
  for (const held of applied.kicks) {
    ;({ possession, ball } = kickBall(possession, ball, 'player', player, kickSpeed(held, K)))
  }
  const ownedDistances = [...w.ownedDistances]
  const ownedAhead = [...w.ownedAhead]
  for (let t = 0; t < ms - 1e-9; t += SUBSTEP) {
    controls = chargeKick(controls, SUBSTEP, K)
    player = stepPlayer(player, controls.move, SUBSTEP, PITCH.bounds)
    possession = tickPossession(possession, SUBSTEP)
    ;({ possession, ball } = claimBall(possession, ball, 'player', player))
    const before = possession.sinceTouch
    ;({ possession, ball } = dribble(possession, ball, 'player', player))
    if (possession.owner === 'player' && before > 0 && possession.sinceTouch === 0) touches++
    ball = stepBall(ball, SUBSTEP, PITCH).ball
    if (possession.owner === 'player') {
      const rel = sub(ball.pos, player.pos)
      ownedDistances.push(length(rel))
      ownedAhead.push(rel.x * player.facing.x + rel.y * player.facing.y)
    }
  }
  return { player, ball, possession, controls, touches, ownedDistances, ownedAhead }
}

const move = (v: Vec): InputAction => ({ type: 'move', vector: v })
const KICK_START: InputAction = { type: 'kickStart' }
const KICK_END: InputAction = { type: 'kickEnd' }
const RELEASE_ALL: InputAction = { type: 'releaseAll' }

/** The player at (x, y) owning a ball resting at his spot. */
function owning(x = 0, y = 0): World {
  const player = createPlayer(vec(x, y))
  return world(player, createBall(dribbleSpot(player)), { ...FREE_BALL, owner: 'player' })
}

describe('applyInput', () => {
  it('keeps the stick, shortened to length 1', () => {
    const { controls } = applyInput(IDLE_CONTROLS, [move(vec(3, 4))])
    expect(controls.move.x).toBeCloseTo(0.6, 10)
    expect(controls.move.y).toBeCloseTo(0.8, 10)
    expect(applyInput(controls, [move(vec(0.5, 0))]).controls.move).toEqual({ x: 0.5, y: 0 })
  })

  it('kickStart begins a charge and kickEnd releases it as a kick', () => {
    const start = applyInput(IDLE_CONTROLS, [KICK_START])
    expect(start.controls.charge).toBe(0)
    expect(start.kicks).toEqual([])
    const end = applyInput({ ...start.controls, charge: 450 }, [KICK_END])
    expect(end.kicks).toEqual([450])
    expect(end.controls.charge).toBeNull()
  })

  it('a repeated kickStart does not restart the charge', () => {
    expect(applyInput({ move: ZERO, charge: 300 }, [KICK_START]).controls.charge).toBe(300)
  })

  it('a kickEnd with nothing held is no kick', () => {
    expect(applyInput(IDLE_CONTROLS, [KICK_END]).kicks).toEqual([])
  })

  it('down and up in the same frame is a kick held 0 ms (a tap)', () => {
    expect(applyInput(IDLE_CONTROLS, [KICK_START, KICK_END]).kicks).toEqual([0])
  })

  it('releaseAll lets go of the stick and drops the charge without kicking', () => {
    const r = applyInput({ move: vec(1, 0), charge: 800 }, [RELEASE_ALL])
    expect(r.controls).toEqual({ move: ZERO, charge: null })
    expect(r.kicks).toEqual([])
    // The kick button coming up after the pause is no kick either.
    expect(applyInput(r.controls, [KICK_END]).kicks).toEqual([])
  })

  it('leaves the controls alone on the "חאגאי" button, only counting the presses', () => {
    const c = { move: vec(1, 0), charge: 100 }
    expect(applyInput(c, [{ type: 'hagy' }])).toEqual({ controls: c, kicks: [], hagy: 1 })
    expect(applyInput(c, [{ type: 'hagy' }, move(vec(0, 1)), { type: 'hagy' }]).hagy).toBe(2)
    expect(applyInput(c, []).hagy).toBe(0)
  })
})

describe('chargeKick', () => {
  it('charges only while held, up to maxCharge', () => {
    expect(chargeKick(IDLE_CONTROLS, 100, K)).toBe(IDLE_CONTROLS)
    expect(chargeKick({ move: ZERO, charge: 0 }, 100, K).charge).toBe(100)
    expect(chargeKick({ move: ZERO, charge: 950 }, 100, K).charge).toBe(K.maxCharge)
  })
})

describe('kickSpeed', () => {
  it('a release under the tap time is a tap', () => {
    expect(kickSpeed(0, K)).toBe(K.tapSpeed)
    expect(kickSpeed(199, K)).toBe(K.tapSpeed)
  })

  it('a hold grows from minSpeed to maxSpeed with time held, then stops growing', () => {
    expect(kickSpeed(200, K)).toBe(K.minSpeed)
    expect(kickSpeed(600, K)).toBeCloseTo((K.minSpeed + K.maxSpeed) / 2, 10)
    expect(kickSpeed(1000, K)).toBe(K.maxSpeed)
    expect(kickSpeed(5000, K)).toBe(K.maxSpeed)
  })

  it("the full charge is the ball's top speed by default", () => {
    expect(kickSpeed(KICK_TUNING.maxCharge)).toBe(BALL_MAX_SPEED)
  })
})

describe('claiming a free ball', () => {
  it('a ball touching the body is claimed, with a touch toward the spot', () => {
    const player = createPlayer(vec(0, 0))
    const r = claimBall(FREE_BALL, createBall(vec(0, 0.5)), 'player', player)
    expect(r.possession.owner).toBe('player')
    expect(length(r.ball.vel)).toBeGreaterThan(0)
  })

  it('a ball out of reach stays free', () => {
    const player = createPlayer(vec(0, 0))
    const far = D.bodyRadius + B.radius + D.claimMargin + 0.01
    const r = claimBall(FREE_BALL, createBall(vec(far, 0)), 'player', player)
    expect(r.possession).toBe(FREE_BALL)
  })

  it('running onto a ball claims it and keeps it in front', () => {
    const w = run(world(createPlayer(vec(-5, 0)), createBall(vec(0, 0))), 1500, [move(vec(1, 0))])
    expect(w.possession.owner).toBe('player')
    expect(length(sub(w.ball.pos, w.player.pos))).toBeLessThan(1.5)
    expect(w.ball.pos.x).toBeGreaterThan(w.player.pos.x)
  })
})

describe('stealing', () => {
  const owned = (held: number): Possession => ({ ...FREE_BALL, owner: 'player', held })

  it("touching someone else's ball takes it once he has had it stealGrace, with a first touch", () => {
    const thief = createPlayer(vec(0, 0))
    const ball = createBall(vec(0.5, 0))
    const r = stealBall(owned(D.stealGrace), ball, 'opponent-0', thief)
    expect(r.possession).toEqual({ owner: 'opponent-0', sinceTouch: 0, held: 0, kicker: null, claimBlock: 0 })
    expect(length(r.ball.vel)).toBeGreaterThan(0)
  })

  it('not sooner than stealGrace, not out of reach, not a free ball, not his own', () => {
    const thief = createPlayer(vec(0, 0))
    const ball = createBall(vec(0.5, 0))
    const far = createBall(vec(D.bodyRadius + B.radius + D.claimMargin + 0.01, 0))
    const fresh = owned(D.stealGrace - 1)
    expect(stealBall(fresh, ball, 'opponent-0', thief)).toEqual({ possession: fresh, ball })
    expect(stealBall(owned(1000), far, 'opponent-0', thief).possession.owner).toBe('player')
    expect(stealBall(FREE_BALL, ball, 'opponent-0', thief).possession).toBe(FREE_BALL)
    expect(stealBall(owned(1000), ball, 'player', thief).possession.owner).toBe('player')
  })

  it("a tackle takes an opponent's ball within tackleReach, without contact and however fresh his hold", () => {
    const tackler = createPlayer(vec(0, 0))
    const reach = D.bodyRadius + B.radius + K.tackleReach
    const ball = createBall(vec(reach - 0.01, 0))
    const fresh: Possession = { ...FREE_BALL, owner: 'opponent-1', held: 0 }
    const r = tackleBall(fresh, ball, 'player', tackler, K)
    expect(r.possession).toEqual({ owner: 'player', sinceTouch: 0, held: 0, kicker: null, claimBlock: 0 })
    expect(length(r.ball.vel)).toBeGreaterThan(0)
    // Further than stealing reaches, so a touch alone wouldn't take it.
    expect(stealBall({ ...fresh, held: 1000 }, ball, 'player', tackler).possession.owner).toBe('opponent-1')
  })

  it('a tackle misses a ball out of reach, a free ball and his own', () => {
    const tackler = createPlayer(vec(0, 0))
    const far = createBall(vec(D.bodyRadius + B.radius + K.tackleReach + 0.01, 0))
    const near = createBall(vec(0.5, 0))
    const theirs: Possession = { ...FREE_BALL, owner: 'opponent-0', held: 1000 }
    expect(tackleBall(theirs, far, 'player', tackler, K)).toEqual({ possession: theirs, ball: far })
    expect(tackleBall(FREE_BALL, near, 'player', tackler, K).possession).toBe(FREE_BALL)
    const mine: Possession = { ...FREE_BALL, owner: 'player', held: 1000 }
    expect(tackleBall(mine, near, 'player', tackler, K).possession).toBe(mine)
  })

  it('held counts while the ball is owned, restarts when it changes hands, and is 0 for a free ball', () => {
    expect(tickPossession(owned(100), 50).held).toBe(150)
    expect(tickPossession(FREE_BALL, 50).held).toBe(0)
    const player = createPlayer(vec(0, 0))
    const claimed = claimBall(FREE_BALL, createBall(vec(0, 0.5)), 'player', player)
    expect(claimed.possession.held).toBe(0)
    const kicked = kickBall(owned(900), createBall(dribbleSpot(player)), 'player', player, 10)
    expect(kicked.possession.held).toBe(0)
  })
})

describe('dribbling', () => {
  it('a standing player keeps the ball still at his spot', () => {
    const w = run(owning(), 2000)
    expect(length(sub(w.ball.pos, dribbleSpot(w.player)))).toBeLessThanOrEqual(D.touchSlack)
    expect(w.ball.vel).toEqual(ZERO)
  })

  it('running keeps the ball in front with repeated small touches', () => {
    const w = run(owning(-15, 0), 3000, [move(vec(1, 0))])
    expect(w.possession.owner).toBe('player')
    expect(w.player.pos.x).toBeGreaterThan(0) // he really ran
    expect(w.touches).toBeGreaterThanOrEqual(3) // touches, not glue
    // Never far away, and after the first half second never behind him.
    expect(Math.max(...w.ownedDistances)).toBeLessThan(1.5)
    expect(Math.min(...w.ownedAhead.slice(60))).toBeGreaterThan(0)
  })

  it('turning brings the ball round to the new facing', () => {
    let w = run(owning(), 1000, [move(vec(1, 0))])
    w = run(w, 1500, [move(vec(0, 1))])
    expect(w.possession.owner).toBe('player')
    const rel = sub(w.ball.pos, w.player.pos)
    expect(rel.y).toBeGreaterThan(0.3)
    expect(Math.abs(rel.x)).toBeLessThan(0.4)
  })

  it('an owned ball too far away is lost', () => {
    const player = createPlayer(vec(0, 0))
    const owned: Possession = { ...FREE_BALL, owner: 'player', sinceTouch: 1000 }
    const r = dribble(owned, createBall(vec(D.loseRange + 0.1, 0)), 'player', player)
    expect(r.possession.owner).toBeNull()
  })

  it('touches no more often than touchInterval', () => {
    const player = createPlayer(vec(0, 0))
    const ball = createBall(vec(1, 1)) // well off the spot
    const owned: Possession = { ...FREE_BALL, owner: 'player', sinceTouch: D.touchInterval - 1 }
    expect(dribble(owned, ball, 'player', player)).toEqual({ possession: owned, ball })
    const later = tickPossession(owned, 1)
    expect(dribble(later, ball, 'player', player).possession.sinceTouch).toBe(0)
  })
})

describe('kicking', () => {
  it('a tap kicks the ball ahead at the tap speed and frees it', () => {
    const w = owning()
    const r = kickBall(w.possession, w.ball, 'player', w.player, kickSpeed(50, K))
    expect(r.ball.vel).toEqual({ x: K.tapSpeed, y: 0 })
    expect(r.possession.owner).toBeNull()
    expect(r.possession.kicker).toBe('player')
  })

  it('kicks the way the player faces', () => {
    const player = createPlayer(vec(0, 0), vec(0, -1))
    const ball = createBall(dribbleSpot(player))
    const r = kickBall({ ...FREE_BALL, owner: 'player' }, ball, 'player', player, 10)
    expect(r.ball.vel.x).toBeCloseTo(0, 10)
    expect(r.ball.vel.y).toBeCloseTo(-10, 10)
  })

  it('without the ball, a kick does nothing', () => {
    const player = createPlayer(vec(0, 0))
    const ball = createBall(vec(5, 5))
    expect(kickBall(FREE_BALL, ball, 'player', player, 20)).toEqual({ possession: FREE_BALL, ball })
  })

  it('a tap pushes the ball ahead to chase and win back', () => {
    let w = run(owning(-10, 0), 600, [move(vec(1, 0))])
    w = run(w, SUBSTEP, [KICK_START, KICK_END])
    expect(w.possession.owner).toBeNull()
    const kickedFrom = w.player.pos.x
    w = run(w, 1500)
    expect(w.possession.owner).toBe('player')
    expect(w.player.pos.x - kickedFrom).toBeGreaterThan(2)
  })

  it('the kicker cannot claim the ball right back', () => {
    const w = owning()
    const touching = createBall(vec(D.bodyRadius + B.radius, 0))
    const k = kickBall(w.possession, touching, 'player', w.player, 0.1)
    // Still touching him, but blocked.
    expect(claimBall(k.possession, k.ball, 'player', w.player).possession.owner).toBeNull()
    const after = tickPossession(k.possession, D.claimBlock)
    expect(after.kicker).toBeNull()
    expect(claimBall(after, k.ball, 'player', w.player).possession.owner).toBe('player')
  })

  it('holding charges a harder shot than a tap; a full hold is the hardest', () => {
    const shot = (holdMs: number): number => {
      let w = run(owning(), SUBSTEP, [KICK_START])
      w = run(w, holdMs)
      w = run(w, 0, [KICK_END])
      return length(w.ball.vel)
    }
    expect(shot(100)).toBe(K.tapSpeed)
    expect(shot(500)).toBeGreaterThan(K.minSpeed)
    expect(shot(500)).toBeLessThan(K.maxSpeed)
    expect(shot(1500)).toBe(K.maxSpeed)
  })

  it('releaseAll while charging drops the shot: no kick, the ball is still his', () => {
    let w = run(owning(), SUBSTEP, [KICK_START])
    w = run(w, 500)
    w = run(w, SUBSTEP, [RELEASE_ALL])
    expect(w.controls.charge).toBeNull()
    w = run(w, 100, [KICK_END])
    expect(w.possession.owner).toBe('player')
    expect(length(w.ball.vel)).toBeLessThan(1)
  })
})

describe('rollDistance', () => {
  it('matches how far stepBall rolls a free ball', () => {
    for (const speed of [2, 9, 20]) {
      let ball = createBall(vec(-15, 0), vec(speed, 0))
      for (let t = 0; t < 250 - 1e-9; t += SUBSTEP) ball = stepBall(ball, SUBSTEP, PITCH).ball
      expect(ball.pos.x + 15).toBeCloseTo(rollDistance(speed, 0.25), 2)
    }
  })

  it('stops where friction stops the ball', () => {
    const far = rollDistance(9, Infinity)
    expect(far).toBeCloseTo(9 - B.friction * Math.log(1 + 9 / B.friction), 10)
    expect(rollDistance(9, 100)).toBeCloseTo(far, 10)
    expect(rollDistance(0, 1)).toBe(0)
  })
})

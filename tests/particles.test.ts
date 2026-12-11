import { describe, expect, it } from 'vitest'
import { PITCH } from '../src/game/pitch.ts'
import type { GameEvent } from '../src/game/types.ts'
import {
  PARTICLE_POOL,
  burstSize,
  burstsFor,
  clearParticles,
  createParticles,
  emit,
  liveCount,
  stepParticles,
  type Burst,
} from '../src/render/particles.ts'
import { effectsFor } from '../src/render/quality.ts'

const FULL = effectsFor('high', false)
const PLACES = { player: { pos: { x: -3, y: 2 } }, hagy: { pos: { x: 4, y: -1 } } }
const GOAL: Burst = { kind: 'goal', at: { x: 20, y: 0 }, height: 1.2 }
const DUST: Burst = { kind: 'dust', at: { x: 0, y: 0 }, height: 0 }

/** A fixed spread, so tests don't depend on Math.random. */
const half = () => 0.5

describe('burstsFor', () => {
  it('turns each event into its burst, in order', () => {
    const events: GameEvent[] = [
      { type: 'hagy', uses: 1 },
      { type: 'kick' },
      { type: 'goal', points: 100 },
      { type: 'stall', stacks: 1 },
    ]
    expect(burstsFor(events, PLACES, PITCH).map((b) => b.kind)).toEqual(['steam', 'dust', 'goal', 'steam'])
  })

  it('bursts a goal in the goal mouth, a kick at the player, steam over Hagy', () => {
    const [goal, dust, steam] = burstsFor(
      [{ type: 'goal', points: 100 }, { type: 'kick' }, { type: 'stall', stacks: 2 }],
      PLACES,
      PITCH,
    )
    expect(goal.at).toEqual({ x: PITCH.goal.lineX, y: (PITCH.goal.mouthMinY + PITCH.goal.mouthMaxY) / 2 })
    expect(dust.at).toEqual(PLACES.player.pos)
    expect(dust.height).toBe(0)
    expect(steam.at).toEqual(PLACES.hagy.pos)
    expect(steam.height).toBeGreaterThan(1)
  })

  it('bursts cards over the player in the card\'s colour, and nothing more for the run ending', () => {
    const yellow = burstsFor([{ type: 'card', card: 'yellow', reason: 'caught', yellows: 1 }], PLACES, PITCH)
    const red = burstsFor(
      [
        { type: 'card', card: 'red', reason: 'foul', yellows: 2 },
        { type: 'runOver', result: { score: 0, goals: 0, elapsed: 1000 } },
      ],
      PLACES,
      PITCH,
    )
    expect(yellow).toHaveLength(1)
    expect(red).toHaveLength(1)
    expect(yellow[0].kind).toBe('card')
    expect(yellow[0].at).toEqual(PLACES.player.pos)
    expect(yellow[0].color).not.toBe(red[0].color)
  })

  it('gives nothing for no events', () => {
    expect(burstsFor([], PLACES, PITCH)).toEqual([])
  })
})

describe('the pool', () => {
  it('starts empty, with a fixed size', () => {
    const system = createParticles()
    expect(system.pool).toHaveLength(PARTICLE_POOL)
    expect(liveCount(system)).toBe(0)
  })

  it('emits a burst\'s count, scaled by the particle share', () => {
    for (const level of ['high', 'medium', 'low', 'off'] as const) {
      const system = createParticles()
      emit(system, GOAL, effectsFor(level, false), half)
      expect(liveCount(system)).toBe(burstSize('goal', effectsFor(level, false)))
    }
    expect(burstSize('goal', effectsFor('medium', false))).toBe(Math.round(burstSize('goal', FULL) / 2))
    expect(burstSize('goal', effectsFor('off', false))).toBe(0)
  })

  it('emits fewer under reduced motion', () => {
    expect(burstSize('goal', effectsFor('high', true))).toBeLessThan(burstSize('goal', FULL))
  })

  it('never grows: a full pool drops what doesn\'t fit', () => {
    const system = createParticles(30)
    emit(system, GOAL, FULL, half)
    emit(system, GOAL, FULL, half)
    expect(system.pool).toHaveLength(30)
    expect(liveCount(system)).toBe(30)
  })

  it('frees particles at the end of their life and reuses the slots', () => {
    const system = createParticles(20)
    emit(system, DUST, FULL, half)
    const count = liveCount(system)
    expect(count).toBeGreaterThan(0)
    stepParticles(system, 100)
    expect(liveCount(system)).toBe(count)
    for (let i = 0; i < 20; i++) stepParticles(system, 50)
    expect(liveCount(system)).toBe(0)
    emit(system, DUST, FULL, half)
    expect(liveCount(system)).toBe(count)
  })

  it('stands still for a step of 0 (paused)', () => {
    const system = createParticles(20)
    emit(system, GOAL, FULL, half)
    const before = JSON.stringify(system)
    stepParticles(system, 0)
    expect(JSON.stringify(system)).toBe(before)
  })

  it('flashes for a card when the effects have a flash, and the flash fades away', () => {
    const system = createParticles(40)
    emit(system, { kind: 'card', at: { x: 0, y: 0 }, height: 1.7, color: '#e5332a' }, FULL, half)
    expect(system.flash?.color).toBe('#e5332a')
    expect(system.flash?.peak).toBe(FULL.flash)
    for (let i = 0; i < 20; i++) stepParticles(system, 50)
    expect(system.flash).toBeNull()

    const calm = effectsFor('high', true)
    emit(system, { kind: 'card', at: { x: 0, y: 0 }, height: 1.7, color: '#ffd23f' }, calm, half)
    expect(system.flash?.peak).toBe(calm.flash)
  })

  it('doesn\'t flash for other bursts', () => {
    const system = createParticles(80)
    emit(system, GOAL, FULL, half)
    emit(system, DUST, FULL, half)
    expect(system.flash).toBeNull()
  })

  it('lays a falling particle on the ground, never under it', () => {
    const system = createParticles(80)
    emit(system, GOAL, FULL, half)
    for (let i = 0; i < 25; i++) stepParticles(system, 50)
    for (const p of system.pool) if (p.live) expect(p.z).toBeGreaterThanOrEqual(0)
  })

  it('is cleared for a new run', () => {
    const system = createParticles(80)
    emit(system, { kind: 'card', at: { x: 0, y: 0 }, height: 1.7, color: '#ffd23f' }, FULL, half)
    clearParticles(system)
    expect(liveCount(system)).toBe(0)
    expect(system.flash).toBeNull()
  })
})

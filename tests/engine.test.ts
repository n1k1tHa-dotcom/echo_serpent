import { describe, expect, test } from 'bun:test'
import { FREEZE_MS, Game, LEVEL_STEP, RULES_FOR_MUTATION, tickMs } from '../src/game/engine'
import type { Ghost } from '../src/game/engine'
import type { Food, PowerKind } from '../src/game/engine'

const rng = () => 0.5
const orb = (x: number, y: number): Food => ({
  x,
  y,
  kind: 'orb',
  life: null,
  ttl: null,
  id: 99,
})

describe('neon snake engine', () => {
  test('eating grows the snake and scores', () => {
    const game = new Game('classic', rng)
    const head = game.snake[0]
    game.foods = [orb(head.x + 1, head.y)]
    const events = game.step(140)
    expect(events.some((e) => e.type === 'eat')).toBe(true)
    expect(game.growth).toBe(1)
    expect(game.score).toBe(10)
    expect(game.stats.eaten).toBe(1)
    for (let i = 0; i < 3; i++) game.step(140)
    expect(game.snake.length).toBe(6)
  })

  test('endless mode wraps around the edge', () => {
    const game = new Game('endless', rng)
    game.snake = [
      { x: 23, y: 11 },
      { x: 22, y: 11 },
      { x: 21, y: 11 },
      { x: 20, y: 11 },
    ]
    game.step(140)
    expect(game.alive).toBe(true)
    expect(game.snake[0]).toEqual({ x: 0, y: 11 })
  })

  test('classic mode dies on the wall', () => {
    const game = new Game('classic', rng)
    game.snake = [
      { x: 23, y: 11 },
      { x: 22, y: 11 },
      { x: 21, y: 11 },
      { x: 20, y: 11 },
    ]
    const events = game.step(140)
    expect(game.alive).toBe(false)
    expect(game.reason).toBe('wall')
    expect(events.some((e) => e.type === 'die' && e.reason === 'wall')).toBe(true)
  })

  test('running into itself ends the run', () => {
    const game = new Game('endless', rng)
    game.snake = [
      { x: 5, y: 5 },
      { x: 6, y: 5 },
      { x: 6, y: 6 },
      { x: 5, y: 6 },
      { x: 4, y: 6 },
    ]
    game.step(140)
    expect(game.alive).toBe(false)
    expect(game.reason).toBe('self')
  })

  test('shield lets the head pass through its own body', () => {
    const game = new Game('endless', rng)
    game.snake = [
      { x: 5, y: 5 },
      { x: 6, y: 5 },
      { x: 6, y: 6 },
      { x: 5, y: 6 },
      { x: 4, y: 6 },
    ]
    game.effects.shield = 5_000
    game.step(140)
    expect(game.alive).toBe(true)
    expect(game.snake[0]).toEqual({ x: 6, y: 5 })
  })

  test('poison shrinks the snake and breaks the combo', () => {
    const game = new Game('classic', rng)
    game.snake = [
      { x: 5, y: 5 },
      { x: 4, y: 5 },
      { x: 3, y: 5 },
      { x: 2, y: 5 },
      { x: 1, y: 5 },
      { x: 0, y: 5 },
    ]
    game.combo = 3
    game.comboTimer = 1_000
    game.foods = [{ x: 6, y: 5, kind: 'poison', life: 4_000, ttl: 9_000, id: 3 }]
    game.step(140)
    expect(game.snake.length).toBe(4)
    expect(game.combo).toBe(0)
  })

  test('golden food with double points scores four times the base', () => {
    const game = new Game('classic', rng)
    const head = game.snake[0]
    game.effects.double = 5_000
    game.foods = [{ x: head.x + 1, y: head.y, kind: 'golden', life: 5_000, ttl: 7_000, id: 4 }]
    game.step(140)
    expect(game.score).toBe(140)
    for (let i = 0; i < 3; i++) game.step(140)
    expect(game.snake.length).toBe(8)
  })

  test('quick consecutive food raises the combo and awards a bonus', () => {
    const game = new Game('classic', rng)
    let head = game.snake[0]
    game.foods = [orb(head.x + 1, head.y)]
    game.step(140)
    head = game.snake[0]
    game.foods = [orb(head.x + 1, head.y)]
    game.step(140)
    expect(game.combo).toBe(2)
    expect(game.score).toBe(22)
  })

  test('crossing a score threshold levels up', () => {
    const game = new Game('classic', rng)
    const head = game.snake[0]
    game.score = LEVEL_STEP - 5
    game.foods = [orb(head.x + 1, head.y)]
    const events = game.step(140)
    expect(game.level).toBe(2)
    expect(events.some((e) => e.type === 'level' && e.level === 2)).toBe(true)
  })

  test('timed mode ends when the clock runs out', () => {
    const game = new Game('timed', rng)
    game.timeLeft = 100
    const events = game.step(150)
    expect(game.alive).toBe(false)
    expect(game.reason).toBe('time')
    expect(events.some((e) => e.type === 'die' && e.reason === 'time')).toBe(true)
  })

  test('maze mode starts with pillars', () => {
    const game = new Game('maze', rng)
    expect(game.obstacles.length).toBeGreaterThan(10)
  })

  test('surge and slow-mo modify the tick length', () => {
    const effects: Record<PowerKind, number> = { surge: 0, slow: 0, shield: 0, double: 0 }
    const base = tickMs(1, effects)
    expect(tickMs(1, { ...effects, surge: 1_000 })).toBeLessThan(base)
    expect(tickMs(1, { ...effects, slow: 1_000 })).toBeGreaterThan(base)
    expect(tickMs(12, effects)).toBeLessThan(base)
  })

  test('touching the tail closes a loop and claims the enclosed cells', () => {
    const game = new Game('endless', rng)
    game.foods = []
    game.dir = { x: 0, y: 1 }
    game.snake = [
      { x: 5, y: 5 },
      { x: 6, y: 5 },
      { x: 7, y: 5 },
      { x: 8, y: 5 },
      { x: 8, y: 6 },
      { x: 8, y: 7 },
      { x: 8, y: 8 },
      { x: 7, y: 8 },
      { x: 6, y: 8 },
      { x: 5, y: 8 },
      { x: 5, y: 7 },
      { x: 5, y: 6 },
    ]
    const events = game.step(140)
    expect(game.alive).toBe(true)
    expect(game.stats.loops).toBe(1)
    expect(game.claimed.size).toBe(4)
    expect(game.score).toBeGreaterThan(0)
    expect(events.some((e) => e.type === 'loop' && e.cells === 4)).toBe(true)
  })

  test('dash spends body and travels four cells', () => {
    const game = new Game('classic', rng)
    game.foods = []
    game.snake = Array.from({ length: 10 }, (_, i) => ({ x: 12 - i, y: 12 }))
    const events = game.dash()
    expect(game.snake.length).toBe(7)
    expect(game.snake[0]).toEqual({ x: 16, y: 12 })
    expect(events[0]).toEqual({ type: 'ability', kind: 'dash' })
  })

  test('abilities need enough length to spend', () => {
    const game = new Game('classic', rng)
    expect(game.canUse('dash')).toBe(false)
    expect(game.dash()).toEqual([])
    expect(game.freeze).toBe(0)
    expect(game.snake.length).toBe(5)
  })

  test('freezing stops the clock and the ghosts but not the snake', () => {
    const ghosts: Ghost[] = [{ path: [{ x: 2, y: 2 }], length: 1, tint: 0 }]
    const game = new Game('timed', rng, ghosts)
    const clock = game.timeLeft
    const head = { ...game.snake[0] }
    game.freeze = 1_000
    game.step(300)
    expect(game.timeLeft).toBe(clock)
    expect(game.ghostTime).toBe(0)
    expect(game.snake[0]).not.toEqual(head)
  })

  test('freeze ability costs segments and sets the freeze timer', () => {
    const game = new Game('classic', rng)
    game.snake = Array.from({ length: 10 }, (_, i) => ({ x: 12 - i, y: 12 }))
    const events = game.freezeTime()
    expect(game.snake.length).toBe(6)
    expect(game.freeze).toBe(FREEZE_MS)
    expect(events[0]).toEqual({ type: 'ability', kind: 'freeze' })
  })

  test('a dropped wall cuts through a ghost', () => {
    const game = new Game('classic', rng)
    game.foods = []
    game.snake = Array.from({ length: 8 }, (_, i) => ({ x: 12 - i, y: 12 }))
    game.ghosts = [{ path: [{ x: 5, y: 12 }], length: 1, tint: 0 }]
    const events = game.dropWall()
    expect(game.barriers).toEqual([{ x: 5, y: 12 }])
    expect(game.snake.length).toBe(6)
    const after = game.step(140)
    expect(after.some((e) => e.type === 'ghost')).toBe(true)
    expect(game.ghosts.length).toBe(0)
    expect(events[0]).toEqual({ type: 'ability', kind: 'wall' })
  })

  test('a ghost snake is deadly to touch', () => {
    const path = Array.from({ length: 8 }, () => ({ x: 13, y: 12 }))
    const game = new Game('classic', rng, [{ path, length: 2, tint: 0 }])
    game.foods = []
    const events = game.step(140)
    expect(game.alive).toBe(false)
    expect(game.reason).toBe('ghost')
    expect(events.some((e) => e.type === 'die' && e.reason === 'ghost')).toBe(true)
  })

  test('claimed territory is a safe zone from ghosts', () => {
    const path = Array.from({ length: 8 }, () => ({ x: 13, y: 12 }))
    const game = new Game('classic', rng, [{ path, length: 2, tint: 0 }])
    game.foods = []
    game.claimed.add('13,12')
    game.step(140)
    expect(game.alive).toBe(true)
    expect(game.snake[0]).toEqual({ x: 13, y: 12 })
  })

  test('rule roulette mutates a rule every five foods', () => {
    const game = new Game('classic', rng)
    let head = game.snake[0]
    game.foods = [orb(head.x + 1, head.y)]
    game.foodsUntilRule = 1
    const events = game.step(140)
    expect(game.rule).not.toBeNull()
    expect(events.some((e) => e.type === 'rule')).toBe(true)
    expect(game.foodsUntilRule).toBe(RULES_FOR_MUTATION)
    head = game.snake[0]
    game.foods = [orb(head.x + 1, head.y)]
    game.step(140)
    expect(game.foodsUntilRule).toBe(RULES_FOR_MUTATION - 1)
  })

  test('mirror rule flips the controls', () => {
    const game = new Game('classic', rng)
    game.foods = []
    game.rule = 'mirror'
    game.dir = { x: 0, y: -1 }
    game.turn(1, 0)
    game.step(140)
    expect(game.dir).toEqual({ x: -1, y: 0 })
  })

  test('wrap rule lets a classic run pass through the wall', () => {
    const game = new Game('classic', rng)
    game.foods = []
    game.rule = 'wrap'
    game.snake = [
      { x: 23, y: 11 },
      { x: 22, y: 11 },
      { x: 21, y: 11 },
      { x: 20, y: 11 },
    ]
    game.step(140)
    expect(game.alive).toBe(true)
    expect(game.snake[0]).toEqual({ x: 0, y: 11 })
  })
})

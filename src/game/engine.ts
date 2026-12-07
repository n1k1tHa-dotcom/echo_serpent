export type Mode = 'endless' | 'classic' | 'maze' | 'timed'
export type FoodKind = 'orb' | 'golden' | 'poison'
export type PowerKind = 'surge' | 'slow' | 'shield' | 'double'
export type DeathReason = 'wall' | 'self' | 'obstacle' | 'time' | 'ghost'
export type Rule = 'mirror' | 'wrap' | 'flee' | 'gravity' | 'shrink'
export type AbilityKind = 'dash' | 'freeze' | 'wall'

export interface Point {
  x: number
  y: number
}
export interface Food extends Point {
  kind: FoodKind
  life: number | null
  ttl: number | null
  id: number
}
export interface Power extends Point {
  kind: PowerKind
  life: number
  ttl: number
  id: number
}
export interface Ghost {
  /** Head positions recorded once per tick during an earlier run. */
  path: Point[]
  /** How many cells of the recorded path trail behind the ghost head. */
  length: number
  tint: number
}
export interface RunStats {
  eaten: number
  golden: number
  powers: number
  longestCombo: number
  loops: number
  ghostsCleared: number
}
export type GameEvent =
  | { type: 'eat'; kind: FoodKind }
  | { type: 'power'; kind: PowerKind }
  | { type: 'level'; level: number }
  | { type: 'die'; reason: DeathReason }
  | { type: 'rule'; rule: Rule }
  | { type: 'loop'; cells: number }
  | { type: 'ghost'; cleared: number }
  | { type: 'ability'; kind: AbilityKind }

export const SIZE = 24
export const START_TIME = 60_000
export const LEVEL_STEP = 55
export const MAX_LEVEL = 12
export const POWER_KINDS: PowerKind[] = ['surge', 'slow', 'shield', 'double']
export const EFFECT_MS: Record<PowerKind, number> = {
  surge: 5_500,
  slow: 7_000,
  shield: 7_000,
  double: 9_000,
}
export const RULES: Rule[] = ['mirror', 'wrap', 'flee', 'gravity', 'shrink']
export const RULE_NAMES: Record<Rule, string> = {
  mirror: 'Mirror controls',
  wrap: 'Walls wrap',
  flee: 'Food flees',
  gravity: 'Gravity pulls',
  shrink: 'Board collapses',
}
export const ABILITY_COST: Record<AbilityKind, number> = { dash: 3, freeze: 4, wall: 2 }
export const ABILITY_NAMES: Record<AbilityKind, string> = {
  dash: 'Dash',
  freeze: 'Freeze time',
  wall: 'Wall drop',
}
export const MIN_LENGTH = 4
export const RULES_FOR_MUTATION = 5
export const FREEZE_MS = 2_000

/** Time between moves for a level, adjusted by active speed power-ups. */
export function tickMs(level: number, effects: Record<PowerKind, number>): number {
  let ms = Math.max(74, 148 - (level - 1) * 6)
  if (effects.surge > 0) ms *= 0.62
  if (effects.slow > 0) ms *= 1.52
  return Math.round(ms)
}

const key = (x: number, y: number) => `${x},${y}`
const DIRS: Array<[number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
]
const MAZE_BARS: Array<[number, number, number, boolean]> = [
  [4, 4, 6, true],
  [19, 4, 6, true],
  [4, 14, 6, true],
  [19, 14, 6, true],
  [9, 4, 6, false],
  [9, 19, 6, false],
]

export class Game {
  readonly width = SIZE
  readonly height = SIZE
  snake: Point[] = []
  prev: Point[] = []
  dir: Point = { x: 1, y: 0 }
  queue: Point[] = []
  foods: Food[] = []
  powers: Power[] = []
  obstacles: Point[] = []
  barriers: Point[] = []
  claimed = new Set<string>()
  ghosts: Ghost[] = []
  ghostTime = 0
  rule: Rule | null = null
  foodsUntilRule = RULES_FOR_MUTATION
  freeze = 0
  trail: Point[] = []
  tickCount = 0
  effects: Record<PowerKind, number> = { surge: 0, slow: 0, shield: 0, double: 0 }
  score = 0
  level = 1
  growth = 0
  alive = true
  reason: DeathReason | null = null
  combo = 0
  comboTimer = 0
  elapsed = 0
  timeLeft = START_TIME
  stats: RunStats = { eaten: 0, golden: 0, powers: 0, longestCombo: 0, loops: 0, ghostsCleared: 0 }
  private powerTimer = 0
  private foodId = 0
  private shrinkRing = 0

  constructor(
    readonly mode: Mode,
    private rng: () => number = Math.random,
    ghosts: Ghost[] = [],
  ) {
    const cx = Math.floor(this.width / 2)
    const cy = Math.floor(this.height / 2)
    this.snake = [0, 1, 2, 3, 4].map((i) => ({ x: cx - i, y: cy }))
    this.prev = this.snake.map((p) => ({ ...p }))
    this.ghosts = ghosts.map((ghost, i) => ({
      path: ghost.path.map((p) => ({ ...p })),
      length: Math.max(1, Math.round(ghost.length)),
      tint: ghost.tint ?? i,
    }))
    if (mode === 'maze') this.buildMaze()
    this.spawnFood('orb')
    this.powerTimer = 4_000 + this.rng() * 3_000
  }

  get wrapping(): boolean {
    return this.mode === 'endless' || this.mode === 'timed' || this.rule === 'wrap'
  }

  turn(dx: number, dy: number): void {
    if (!this.alive) return
    if (dx === 0 && dy === 0) return
    if (this.rule === 'mirror') {
      dx = -dx || 0
      dy = -dy || 0
    }
    const last = this.queue.length ? this.queue[this.queue.length - 1] : this.dir
    if (dx === last.x && dy === last.y) return
    if (dx === -last.x && dy === -last.y) return
    if (this.queue.length < 2) this.queue.push({ x: dx, y: dy })
  }

  step(dt: number): GameEvent[] {
    const events: GameEvent[] = []
    if (!this.alive) return events
    const frozen = this.freeze > 0
    this.elapsed += dt

    if (frozen) {
      this.freeze = Math.max(0, this.freeze - dt)
    } else {
      for (const kind of POWER_KINDS) {
        if (this.effects[kind] > 0) this.effects[kind] = Math.max(0, this.effects[kind] - dt)
      }
      if (this.comboTimer > 0) {
        this.comboTimer -= dt
        if (this.comboTimer <= 0) {
          this.comboTimer = 0
          this.combo = 0
        }
      }
      this.foods = this.foods.filter((f) => {
        if (f.life == null) return true
        f.life -= dt
        return f.life > 0
      })
      this.powers = this.powers.filter((p) => {
        p.life -= dt
        return p.life > 0
      })

      if (this.mode === 'timed') {
        this.timeLeft -= dt
        if (this.timeLeft <= 0) {
          this.timeLeft = 0
          this.die('time', events)
          return events
        }
      }

      this.powerTimer -= dt
      if (this.powerTimer <= 0) {
        if (this.powers.length < 2) this.spawnPower()
        this.powerTimer = 9_000 + this.rng() * 6_000
      }
    }

    if (this.queue.length) {
      const next = this.queue.shift()!
      if (!(next.x === -this.dir.x && next.y === -this.dir.y)) this.dir = next
    }

    this.prev = this.snake.map((p) => ({ ...p }))
    this.tickCount++
    if (!this.move(this.dir.x, this.dir.y, events, true)) return events
    if (this.rule === 'flee' && !frozen) this.fleeFood()
    if (this.rule === 'gravity' && !frozen) this.pull(events)
    if (this.rule === 'shrink' && !frozen && this.tickCount % 5 === 0) this.collapse()
    if (!frozen) {
      this.ghostTime++
      this.updateGhosts(events)
    }
    return events
  }

  /** Cells the given ghost currently occupies, from its recorded head path. */
  ghostCells(ghost: Ghost): Point[] {
    if (!ghost.path.length) return []
    const end = Math.min(ghost.path.length - 1, this.ghostTime)
    const start = Math.max(0, end - ghost.length + 1)
    return ghost.path.slice(start, end + 1)
  }

  canUse(kind: AbilityKind): boolean {
    if (!this.alive) return false
    return this.snake.length - ABILITY_COST[kind] >= MIN_LENGTH
  }

  /** Spend body to jump several cells forward; stops before anything lethal. */
  dash(): GameEvent[] {
    const events: GameEvent[] = []
    if (!this.canUse('dash')) return events
    this.spend(ABILITY_COST.dash)
    events.push({ type: 'ability', kind: 'dash' })
    for (let i = 0; i < 4; i++) {
      const head = this.snake[0]
      let nx = head.x + this.dir.x
      let ny = head.y + this.dir.y
      if (this.wrapping) {
        nx = (nx + this.width) % this.width
        ny = (ny + this.height) % this.height
      } else if (nx < 0 || ny < 0 || nx >= this.width || ny >= this.height) {
        break
      }
      if (this.snake.some((p) => p.x === nx && p.y === ny)) break
      if (this.obstacles.some((o) => o.x === nx && o.y === ny)) break
      this.snake.unshift({ x: nx, y: ny })
      this.snake.pop()
      this.trail.push({ x: nx, y: ny })
      this.collect(nx, ny, events)
      if (!this.alive) break
    }
    if (this.trail.length > 4000) this.trail.splice(0, this.trail.length - 4000)
    this.prev = this.snake.map((p) => ({ ...p }))
    return events
  }

  /** Spend body to stop the world for two seconds. */
  freezeTime(): GameEvent[] {
    if (!this.canUse('freeze')) return []
    this.spend(ABILITY_COST.freeze)
    this.freeze = Math.max(this.freeze, FREEZE_MS)
    return [{ type: 'ability', kind: 'freeze' }]
  }

  /** Spend body to leave a barrier where the tail was; barriers destroy ghosts. */
  dropWall(): GameEvent[] {
    if (!this.canUse('wall')) return []
    const tail = { ...this.snake[this.snake.length - 1] }
    this.spend(ABILITY_COST.wall)
    if (!this.barriers.some((b) => b.x === tail.x && b.y === tail.y)) {
      this.barriers.push(tail)
    }
    return [{ type: 'ability', kind: 'wall' }]
  }

  private spend(cost: number): void {
    for (let i = 0; i < cost; i++) this.snake.pop()
    this.prev = this.snake.map((p) => ({ ...p }))
  }

  private move(dx: number, dy: number, events: GameEvent[], lethal: boolean): boolean {
    const head = this.snake[0]
    let nx = head.x + dx
    let ny = head.y + dy
    if (this.wrapping) {
      nx = (nx + this.width) % this.width
      ny = (ny + this.height) % this.height
    } else if (nx < 0 || ny < 0 || nx >= this.width || ny >= this.height) {
      if (lethal) this.die('wall', events)
      return false
    }

    const growing = this.growth > 0
    const shielded = this.effects.shield > 0
    const tailIndex = this.snake.length - 1
    const hitIndex = this.snake.findIndex((p) => p.x === nx && p.y === ny)
    // Sliding into your own tail closes a loop instead of ending the run.
    const closing = hitIndex >= 0 && hitIndex === tailIndex && !growing && !shielded
    if (hitIndex >= 0 && !closing && !shielded) {
      if (lethal) this.die('self', events)
      return false
    }
    if (!shielded && this.obstacles.some((o) => o.x === nx && o.y === ny)) {
      if (lethal) this.die('obstacle', events)
      return false
    }

    this.snake.unshift({ x: nx, y: ny })
    if (growing) this.growth--
    else this.snake.pop()

    this.collect(nx, ny, events)
    if (closing) this.closeLoop(events)
    if (!this.alive) return false

    this.trail.push({ x: nx, y: ny })
    if (this.trail.length > 4000) this.trail.shift()
    return true
  }

  private collect(x: number, y: number, events: GameEvent[]): void {
    for (const food of [...this.foods]) {
      if (food.x === x && food.y === y) {
        this.foods.splice(this.foods.indexOf(food), 1)
        this.eat(food, events)
      }
    }
    for (const power of [...this.powers]) {
      if (power.x === x && power.y === y) {
        this.powers.splice(this.powers.indexOf(power), 1)
        this.activate(power.kind, events)
      }
    }
  }

  /** Flood fill from the border: anything unreachable is enclosed by the loop. */
  private closeLoop(events: GameEvent[]): void {
    const blocked = new Set<string>()
    for (const p of this.snake) blocked.add(key(p.x, p.y))
    for (const o of this.obstacles) blocked.add(key(o.x, o.y))
    for (const b of this.barriers) blocked.add(key(b.x, b.y))

    const outside = new Set<string>()
    const stack: Point[] = []
    const visit = (x: number, y: number) => {
      if (x < 0 || y < 0 || x >= this.width || y >= this.height) return
      const k = key(x, y)
      if (blocked.has(k) || outside.has(k)) return
      outside.add(k)
      stack.push({ x, y })
    }
    for (let x = 0; x < this.width; x++) {
      visit(x, 0)
      visit(x, this.height - 1)
    }
    for (let y = 0; y < this.height; y++) {
      visit(0, y)
      visit(this.width - 1, y)
    }
    while (stack.length) {
      const cell = stack.pop()!
      visit(cell.x + 1, cell.y)
      visit(cell.x - 1, cell.y)
      visit(cell.x, cell.y + 1)
      visit(cell.x, cell.y - 1)
    }

    const fresh: Point[] = []
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        const k = key(x, y)
        if (blocked.has(k) || outside.has(k) || this.claimed.has(k)) continue
        fresh.push({ x, y })
      }
    }
    if (!fresh.length) return

    for (const cell of fresh) this.claimed.add(key(cell.x, cell.y))
    this.stats.loops++
    this.score += Math.min(fresh.length, 80) * 2
    this.growth += Math.min(3, Math.floor(fresh.length / 8))
    events.push({ type: 'loop', cells: fresh.length })

    for (const food of [...this.foods]) {
      if (this.claimed.has(key(food.x, food.y))) {
        this.foods.splice(this.foods.indexOf(food), 1)
        this.eat(food, events)
      }
    }
    if (fresh.length >= 4 && this.rng() < 0.45) this.spawnPowerIn(fresh)
  }

  private fleeFood(): void {
    const head = this.snake[0]
    for (const food of this.foods) {
      let best: Point | null = null
      let bestDistance = Math.abs(food.x - head.x) + Math.abs(food.y - head.y)
      for (const [dx, dy] of DIRS) {
        const x = food.x + dx
        const y = food.y + dy
        if (x < 0 || y < 0 || x >= this.width || y >= this.height) continue
        if (this.occupied(x, y)) continue
        const distance = Math.abs(x - head.x) + Math.abs(y - head.y)
        if (distance > bestDistance) {
          bestDistance = distance
          best = { x, y }
        }
      }
      if (best) {
        food.x = best.x
        food.y = best.y
      }
    }
  }

  private pull(events: GameEvent[]): void {
    const head = this.snake[0]
    let ny = head.y + 1
    if (ny >= this.height) {
      if (!this.wrapping) return
      ny = 0
    }
    if (this.occupied(head.x, ny)) return
    this.snake.unshift({ x: head.x, y: ny })
    this.snake.pop()
    this.collect(head.x, ny, events)
  }

  private collapse(): void {
    if (this.obstacles.length >= 90) return
    const ring = this.shrinkRing
    const cells: Point[] = []
    for (let x = ring; x < this.width - ring; x++) {
      cells.push({ x, y: ring }, { x, y: this.height - 1 - ring })
    }
    for (let y = ring + 1; y < this.height - ring - 1; y++) {
      cells.push({ x: ring, y }, { x: this.width - 1 - ring, y })
    }
    const free = cells.filter((cell) => !this.occupied(cell.x, cell.y))
    if (!free.length) {
      this.shrinkRing = Math.min(Math.floor((this.width - 6) / 2), ring + 1)
      return
    }
    const pick = free[Math.floor(this.rng() * free.length) % free.length]
    this.obstacles.push(pick)
  }

  private updateGhosts(events: GameEvent[]): void {
    if (!this.ghosts.length) return
    const survivors: Ghost[] = []
    for (const ghost of this.ghosts) {
      const body = this.ghostCells(ghost)
      const blocked = body.some((p) => this.barriers.some((b) => b.x === p.x && b.y === p.y))
      if (blocked) {
        this.stats.ghostsCleared++
        events.push({ type: 'ghost', cleared: this.stats.ghostsCleared })
        continue
      }
      survivors.push(ghost)
    }
    this.ghosts = survivors

    const head = this.snake[0]
    // Territory you have claimed is a safe zone: the past cannot touch you there.
    if (this.claimed.has(key(head.x, head.y))) return
    for (const ghost of this.ghosts) {
      if (this.ghostCells(ghost).some((p) => p.x === head.x && p.y === head.y)) {
        this.die('ghost', events)
        return
      }
    }
  }

  private occupied(x: number, y: number): boolean {
    if (this.snake.some((p) => p.x === x && p.y === y)) return true
    if (this.obstacles.some((o) => o.x === x && o.y === y)) return true
    if (this.barriers.some((b) => b.x === x && b.y === y)) return true
    if (this.foods.some((f) => f.x === x && f.y === y)) return true
    if (this.powers.some((p) => p.x === x && p.y === y)) return true
    return false
  }

  private eat(food: Food, events: GameEvent[]): void {
    events.push({ type: 'eat', kind: food.kind })
    this.combo = this.comboTimer > 0 ? this.combo + 1 : 1
    this.comboTimer = 2_200
    this.stats.longestCombo = Math.max(this.stats.longestCombo, this.combo)

    if (food.kind === 'orb') {
      this.growth += 1
      this.score += this.bonus(10)
      this.stats.eaten++
      if (this.mode === 'timed') this.timeLeft = Math.min(90_000, this.timeLeft + 700)
      if (!this.foods.some((f) => f.kind === 'orb')) this.spawnFood('orb')
      if (!this.foods.some((f) => f.kind === 'golden') && this.score >= 25 && this.rng() < 0.2)
        this.spawnFood('golden')
      if (!this.foods.some((f) => f.kind === 'poison') && this.score >= 50 && this.rng() < 0.22)
        this.spawnFood('poison')
    } else if (food.kind === 'golden') {
      this.growth += 3
      this.score += this.bonus(70)
      this.stats.eaten++
      this.stats.golden++
      if (this.mode === 'timed') this.timeLeft = Math.min(90_000, this.timeLeft + 1_500)
      if (!this.foods.some((f) => f.kind === 'orb')) this.spawnFood('orb')
    } else {
      const removable = Math.min(2, Math.max(0, this.snake.length - 4))
      if (removable) this.snake.splice(this.snake.length - removable)
      this.growth = 0
      this.combo = 0
      this.comboTimer = 0
    }

    if (food.kind !== 'poison') {
      this.foodsUntilRule--
      if (this.foodsUntilRule <= 0) this.rollRule(events)
    }
    this.checkLevel(events)
  }

  private rollRule(events: GameEvent[]): void {
    const pool = RULES.filter((rule) => rule !== this.rule)
    const rule = pool[Math.floor(this.rng() * pool.length) % pool.length]
    this.rule = rule
    this.foodsUntilRule = RULES_FOR_MUTATION
    events.push({ type: 'rule', rule })
  }

  private activate(kind: PowerKind, events: GameEvent[]): void {
    this.effects[kind] = EFFECT_MS[kind]
    this.stats.powers++
    events.push({ type: 'power', kind })
  }

  private bonus(base: number): number {
    const combo = Math.min(Math.max(0, this.combo - 1) * 2, 16)
    const amount = base + combo
    return Math.round(this.effects.double > 0 ? amount * 2 : amount)
  }

  private checkLevel(events: GameEvent[]): void {
    const next = Math.min(MAX_LEVEL, 1 + Math.floor(this.score / LEVEL_STEP))
    if (next <= this.level) return
    this.level = next
    events.push({ type: 'level', level: next })
    if (this.mode === 'classic' || this.mode === 'maze') this.addObstacles(2)
  }

  private addObstacles(count: number): void {
    if (this.obstacles.length >= 40) return
    const head = this.snake[0]
    for (let i = 0; i < count; i++) {
      let spot = this.freeCell()
      for (let retry = 0; spot && retry < 6; retry++) {
        const inline =
          (spot.x === head.x && Math.abs(spot.y - head.y) < 6) ||
          (spot.y === head.y && Math.abs(spot.x - head.x) < 6)
        if (!inline) break
        spot = this.freeCell()
      }
      if (!spot) return
      this.obstacles.push(spot)
    }
  }

  private buildMaze(): void {
    for (const [x, y, len, vertical] of MAZE_BARS) {
      for (let i = 0; i < len; i++) {
        this.obstacles.push(vertical ? { x, y: y + i } : { x: x + i, y })
      }
    }
  }

  private spawnFood(kind: FoodKind): void {
    const spot = this.freeCell()
    if (!spot) return
    const ttl = kind === 'golden' ? 7_000 : kind === 'poison' ? 9_000 : null
    this.foods.push({ ...spot, kind, life: ttl, ttl, id: ++this.foodId })
  }

  private spawnPower(): void {
    const kind = POWER_KINDS[Math.floor(this.rng() * POWER_KINDS.length) % POWER_KINDS.length]
    const spot = this.freeCell()
    if (!spot) return
    this.powers.push({ ...spot, kind, life: 9_000, ttl: 9_000, id: ++this.foodId })
  }

  private spawnPowerIn(cells: Point[]): void {
    if (this.powers.length >= 2) return
    const kind = POWER_KINDS[Math.floor(this.rng() * POWER_KINDS.length) % POWER_KINDS.length]
    const spot = cells[Math.floor(this.rng() * cells.length) % cells.length]
    if (this.occupied(spot.x, spot.y)) return
    this.powers.push({ ...spot, kind, life: 9_000, ttl: 9_000, id: ++this.foodId })
  }

  private freeCell(): Point | null {
    const blocked = new Set<string>()
    for (const p of this.snake) blocked.add(key(p.x, p.y))
    for (const o of this.obstacles) blocked.add(key(o.x, o.y))
    for (const b of this.barriers) blocked.add(key(b.x, b.y))
    for (const f of this.foods) blocked.add(key(f.x, f.y))
    for (const p of this.powers) blocked.add(key(p.x, p.y))
    const head = this.snake[0]
    for (let attempt = 0; attempt < 300; attempt++) {
      const x = Math.floor(this.rng() * this.width) % this.width
      const y = Math.floor(this.rng() * this.height) % this.height
      if (blocked.has(key(x, y))) continue
      if (Math.abs(x - head.x) + Math.abs(y - head.y) < 4) continue
      return { x, y }
    }
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        if (blocked.has(key(x, y))) continue
        if (Math.abs(x - head.x) + Math.abs(y - head.y) < 2) continue
        return { x, y }
      }
    }
    return null
  }

  private die(reason: DeathReason, events: GameEvent[]): void {
    if (!this.alive) return
    this.alive = false
    this.reason = reason
    events.push({ type: 'die', reason })
  }
}

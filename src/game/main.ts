import '@fontsource-variable/dm-sans'
import '@fontsource-variable/space-grotesk'
import './style.css'
import { ABILITY_COST, EFFECT_MS, Game, POWER_KINDS, RULE_NAMES, START_TIME, tickMs } from './engine'
import type {
  AbilityKind,
  DeathReason,
  GameEvent,
  Ghost,
  Mode,
  PowerKind,
  Rule,
} from './engine'
import { Renderer } from './renderer'
import { Sfx } from './audio'

const MODES: { id: Mode; name: string; blurb: string; glyph: string }[] = [
  { id: 'endless', name: 'Endless', blurb: 'Walls wrap around. Speed keeps climbing.', glyph: '∞' },
  { id: 'classic', name: 'Classic', blurb: 'Hard walls, and hazards join each level.', glyph: '▣' },
  { id: 'maze', name: 'Maze', blurb: 'Pillars everywhere. Pick your line early.', glyph: '▦' },
  { id: 'timed', name: 'Timed', blurb: '60 seconds. Every bite buys you time.', glyph: '◷' },
]

const REASONS: Record<DeathReason, [string, string]> = {
  wall: ['Snake down', 'Bonk.'],
  self: ['Snake down', 'Ouroboros gone wrong.'],
  obstacle: ['Snake down', 'Crash.'],
  time: ["Time's up", 'Good sprint.'],
  ghost: ['Snake down', 'Your past self got you.'],
}

const POWER_NAME: Record<PowerKind, string> = {
  surge: 'Surge',
  slow: 'Slow-mo',
  shield: 'Shield',
  double: 'Double points',
}

const ABILITY_KEYS: AbilityKind[] = ['dash', 'freeze', 'wall']
const GHOST_LIMIT = 2
const GHOST_PATH_CAP = 1400

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw == null ? fallback : (JSON.parse(raw) as T)
  } catch {
    return fallback
  }
}

function save(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* Storage can be unavailable in private modes. */
  }
}

const bestKey = (target: Mode) => `echo.best.${target}`
const bestOf = (target: Mode) => read<number>(bestKey(target), 0)
const ghostKey = (target: Mode) => `echo.ghosts.${target}`

function loadGhosts(target: Mode): Ghost[] {
  return read<Ghost[]>(ghostKey(target), [])
    .filter((ghost) => Array.isArray(ghost.path) && ghost.path.length > 8)
    .slice(0, GHOST_LIMIT)
    .map((ghost, index) => ({ path: ghost.path, length: ghost.length, tint: index }))
}

function saveGhost(target: Mode, game: Game): void {
  if (game.trail.length < 40) return
  const stored = read<Ghost[]>(ghostKey(target), [])
  stored.unshift({
    path: game.trail.slice(-GHOST_PATH_CAP),
    length: Math.min(12, game.snake.length),
    tint: 0,
  })
  save(ghostKey(target), stored.slice(0, GHOST_LIMIT))
}

const SPEAKER = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m11 5-6 4H2v6h3l6 4V5Zm4 3a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/></svg>'
const MUTED = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m11 5-6 4H2v6h3l6 4V5Zm5 4 6 6m0-6-6 6"/></svg>'

const canvas = $<HTMLCanvasElement>('#board')
const renderer = new Renderer(canvas)
const sfx = new Sfx()

const startEl = $('#start')
const pauseEl = $('#pause')
const overEl = $('#over')
const modesEl = $('#modes')
const scoreEl = $('#score')
const bestEl = $('#best')
const levelEl = $('#level')
const lengthEl = $('#length')
const comboEl = $('#combo')
const ruleEl = $('#rule')
const frozenEl = $('#frozen')
const timerEl = $('#timer')
const timeEl = $('#time')
const timeFillEl = $('#time-fill')
const toastEl = $('#toast')
const soundEl = $<HTMLButtonElement>('#sound')
const abilityButtons = new Map<AbilityKind, HTMLButtonElement>()
for (const kind of ABILITY_KEYS) abilityButtons.set(kind, $<HTMLButtonElement>(`#${kind}`))
const effectChips = new Map<PowerKind, HTMLElement>()
for (const kind of POWER_KINDS) {
  effectChips.set(kind, document.querySelector<HTMLElement>(`.chip.effect[data-kind="${kind}"]`)!)
}

let game: Game | null = null
let mode: Mode = read<Mode>('echo.mode', 'endless')
if (!MODES.some((m) => m.id === mode)) mode = 'endless'
let sound = read<boolean>('echo.sound', true)
let running = false
let paused = false
let over = false
let acc = 0
let progress = 0
let tickLen = tickMs(1, { surge: 0, slow: 0, shield: 0, double: 0 })
let lastFrame = performance.now()
let overTimer: ReturnType<typeof setTimeout> | null = null
let toastTimer: ReturnType<typeof setTimeout> | null = null
const hud = { score: -1, best: -1, level: -1, length: -1, combo: -1, time: '', rule: '' as string | null }

function formatTime(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000))
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

function renderModes(): void {
  modesEl.replaceChildren(
    ...MODES.map((entry) => {
      const best = bestOf(entry.id)
      const ghosts = loadGhosts(entry.id).length
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'mode'
      button.innerHTML = `<span class="mode-glyph">${entry.glyph}</span><span class="mode-name">${entry.name}</span><span class="mode-blurb">${entry.blurb}</span><span class="mode-best">${best ? `Best ${best.toLocaleString()}` : 'No run yet'}${ghosts ? ` · ${ghosts} ghost${ghosts > 1 ? 's' : ''}` : ''}</span>`
      button.addEventListener('click', () => {
        sfx.unlock()
        sfx.click()
        start(entry.id)
      })
      return button
    }),
  )
}

function syncSoundIcon(): void {
  soundEl.innerHTML = sound ? SPEAKER : MUTED
  soundEl.setAttribute('aria-pressed', String(sound))
  soundEl.setAttribute('aria-label', sound ? 'Mute sound' : 'Enable sound')
  soundEl.classList.toggle('off', !sound)
}

function toast(text: string, kind: 'level' | 'power'): void {
  toastEl.textContent = text
  toastEl.className = `show ${kind}`
  if (toastTimer) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    toastEl.className = kind
  }, 1000)
}

function syncAbilities(): void {
  const live = Boolean(game && running && !paused && !over)
  for (const kind of ABILITY_KEYS) {
    const button = abilityButtons.get(kind)!
    button.disabled = !live || !game!.canUse(kind)
  }
}

function syncHud(): void {
  if (!game) return
  const g = game
  if (hud.score !== g.score) {
    scoreEl.textContent = g.score.toLocaleString()
    hud.score = g.score
  }
  const best = Math.max(bestOf(g.mode), g.score)
  if (hud.best !== best) {
    bestEl.textContent = best.toLocaleString()
    hud.best = best
  }
  if (hud.level !== g.level) {
    levelEl.textContent = String(g.level)
    hud.level = g.level
  }
  if (hud.length !== g.snake.length) {
    lengthEl.textContent = String(g.snake.length)
    hud.length = g.snake.length
  }
  if (hud.combo !== g.combo) {
    comboEl.hidden = g.combo < 2
    comboEl.textContent = g.combo >= 2 ? `Combo ×${g.combo}` : ''
    hud.combo = g.combo
  }
  if (hud.rule !== g.rule) {
    ruleEl.hidden = !g.rule
    ruleEl.textContent = g.rule ? RULE_NAMES[g.rule] : ''
    hud.rule = g.rule
  }
  frozenEl.hidden = g.freeze <= 0

  if (g.mode === 'timed') {
    timerEl.hidden = false
    const text = formatTime(g.timeLeft)
    if (hud.time !== text) {
      timeEl.textContent = text
      hud.time = text
    }
    timeFillEl.style.width = `${Math.min(100, (g.timeLeft / START_TIME) * 100)}%`
    timerEl.classList.toggle('low', g.timeLeft < 10_000)
  } else {
    timerEl.hidden = true
  }

  for (const kind of POWER_KINDS) {
    const chip = effectChips.get(kind)!
    const left = g.effects[kind]
    chip.hidden = left <= 0
    if (left > 0) {
      const fill = chip.querySelector<HTMLElement>('b')
      if (fill) fill.style.width = `${Math.min(100, (left / EFFECT_MS[kind]) * 100)}%`
    }
  }
  syncAbilities()
}

function resetHud(): void {
  hud.score = -1
  hud.best = -1
  hud.level = -1
  hud.length = -1
  hud.combo = -1
  hud.time = ''
  hud.rule = null
  scoreEl.textContent = '0'
  bestEl.textContent = bestOf(mode).toLocaleString()
  levelEl.textContent = '1'
  lengthEl.textContent = '5'
  comboEl.hidden = true
  ruleEl.hidden = true
  frozenEl.hidden = true
  timerEl.hidden = true
  for (const chip of effectChips.values()) chip.hidden = true
}

function statGrid(target: HTMLElement, rows: [string, string][]): void {
  target.replaceChildren(
    ...rows.map(([label, value]) => {
      const cell = document.createElement('div')
      const strong = document.createElement('strong')
      const span = document.createElement('span')
      strong.textContent = value
      span.textContent = label
      cell.append(strong, span)
      return cell
    }),
  )
}

function renderPauseStats(): void {
  if (!game) return
  const g = game
  statGrid($('#pause-stats'), [
    ['Score', g.score.toLocaleString()],
    ['Length', String(g.snake.length)],
    ['Level', String(g.level)],
    ['Time', formatTime(g.elapsed)],
  ])
}

function start(next: Mode): void {
  mode = next
  save('echo.mode', next)
  if (overTimer) {
    clearTimeout(overTimer)
    overTimer = null
  }
  game = new Game(next, Math.random, loadGhosts(next))
  renderer.setGame(game)
  running = true
  paused = false
  over = false
  acc = 0
  progress = 0
  tickLen = tickMs(game.level, game.effects)
  startEl.hidden = true
  pauseEl.hidden = true
  overEl.hidden = true
  resetHud()
  syncHud()
  sfx.unlock()
  sfx.setEnabled(sound)
  sfx.setMusic(sound)
}

function endRun(reason: DeathReason): void {
  if (!game || over) return
  over = true
  running = false
  paused = false
  sfx.setMusic(false)
  const g = game
  const previous = bestOf(g.mode)
  const record = g.score > previous
  if (record) save(bestKey(g.mode), g.score)
  saveGhost(g.mode, g)

  $('#over-reason').textContent = REASONS[reason][0]
  $('#over-title').textContent = REASONS[reason][1]
  $('#final-score').textContent = g.score.toLocaleString()
  $('#record').hidden = !record

  const rows: [string, string][] = [
    ['Length', String(g.snake.length)],
    ['Level', String(g.level)],
    ['Food', String(g.stats.eaten)],
    ['Best combo', `×${Math.max(1, g.stats.longestCombo)}`],
    ['Loops', String(g.stats.loops)],
    ['Territory', String(g.claimed.size)],
    ['Ghosts cut', String(g.stats.ghostsCleared)],
    ['Time', formatTime(g.elapsed)],
  ]
  statGrid($('#final-stats'), rows)
  overEl.hidden = false
  renderModes()
  requestAnimationFrame(() => $<HTMLButtonElement>('#again').focus())
}

function showStart(): void {
  if (overTimer) {
    clearTimeout(overTimer)
    overTimer = null
  }
  running = false
  paused = false
  over = false
  game = null
  renderer.setGame(null)
  startEl.hidden = false
  pauseEl.hidden = true
  overEl.hidden = true
  sfx.setMusic(false)
  resetHud()
  renderModes()
}

function setPaused(next: boolean): void {
  if (!game || !running || over) return
  paused = next
  pauseEl.hidden = !next
  sfx.setMusic(!next && sound)
  if (next) {
    sfx.click()
    renderPauseStats()
  }
}

function handle(events: GameEvent[]): void {
  if (!game) return
  const head = game.snake[0]
  for (const event of events) {
    if (event.type === 'eat') {
      if (event.kind === 'orb') {
        renderer.burst(head, '#4dffd2', 14)
        renderer.shake(2)
        sfx.eat(game.combo)
      } else if (event.kind === 'golden') {
        renderer.burst(head, '#ffd35c', 26)
        renderer.shake(6)
        sfx.golden()
      } else {
        renderer.burst(head, '#ff4d9d', 18)
        renderer.shake(7)
        sfx.poison()
      }
    } else if (event.type === 'power') {
      renderer.burst(head, '#8de8ff', 20)
      sfx.power()
      toast(POWER_NAME[event.kind], 'power')
    } else if (event.type === 'level') {
      renderer.burst(head, '#b79cff', 22)
      renderer.shake(5)
      sfx.level()
      toast(`Level ${event.level}`, 'level')
    } else if (event.type === 'rule') {
      renderer.burst(head, '#b79cff', 18)
      renderer.shake(4)
      sfx.level()
      toast(RULE_NAMES[event.rule as Rule], 'level')
    } else if (event.type === 'loop') {
      renderer.burst(head, '#7dffb8', 30)
      renderer.shake(8)
      sfx.level()
      toast(`Loop +${event.cells}`, 'power')
    } else if (event.type === 'ghost') {
      renderer.burst(head, '#ffb457', 26)
      renderer.shake(9)
      sfx.golden()
      toast('Ghost cut', 'power')
    } else if (event.type === 'ability') {
      renderer.burst(head, '#8de8ff', 16)
      renderer.shake(4)
      sfx.power()
      toast(event.kind === 'dash' ? 'Dash' : event.kind === 'freeze' ? 'Time frozen' : 'Wall dropped', 'power')
    } else if (event.type === 'die') {
      renderer.burst(head, '#ff5e7a', 44)
      renderer.shake(20)
      sfx.die()
      sfx.setMusic(false)
      const dying = game
      if (overTimer) clearTimeout(overTimer)
      overTimer = setTimeout(() => {
        if (game === dying) endRun(event.reason)
      }, 620)
    }
  }
}

function useAbility(kind: AbilityKind): void {
  if (!game || !running || paused || over || !game.alive) return
  sfx.unlock()
  const events =
    kind === 'dash' ? game.dash() : kind === 'freeze' ? game.freezeTime() : game.dropWall()
  handle(events)
  syncAbilities()
}

function frame(now: number): void {
  requestAnimationFrame(frame)
  const dt = Math.min(90, now - lastFrame)
  lastFrame = now
  if (game && running && !paused && !over && game.alive) {
    acc += dt
    let guard = 0
    while (game && acc >= tickLen && game.alive && guard < 3) {
      acc -= tickLen
      const events = game.step(tickLen)
      handle(events)
      if (!game) break
      tickLen = tickMs(game.level, game.effects)
      guard++
    }
    progress = Math.min(1, acc / tickLen)
  }
  renderer.draw(now, game?.alive ? progress : 1)
  syncHud()
}

function turn(dx: number, dy: number): void {
  if (game && running && !paused && !over) game.turn(dx, dy)
}

const KEY_DIRS: Record<string, [number, number]> = {
  arrowup: [0, -1],
  w: [0, -1],
  arrowdown: [0, 1],
  s: [0, 1],
  arrowleft: [-1, 0],
  a: [-1, 0],
  arrowright: [1, 0],
  d: [1, 0],
}

const KEY_ABILITIES: Record<string, AbilityKind> = { x: 'dash', c: 'freeze', v: 'wall' }

window.addEventListener('keydown', (event) => {
  const key = event.key.toLowerCase()
  if (key === ' ' || key.startsWith('arrow')) event.preventDefault()
  const dir = KEY_DIRS[key]
  if (dir) {
    turn(dir[0], dir[1])
    return
  }
  const ability = KEY_ABILITIES[key]
  if (ability) {
    useAbility(ability)
    return
  }
  if (key === 'escape' || key === 'p') {
    if (game && running) setPaused(!paused)
    return
  }
  if (key === 'r' && over) {
    start(mode)
    return
  }
  if (key === 'enter' && !(document.activeElement instanceof HTMLButtonElement)) {
    if (!startEl.hidden || over) start(mode)
  }
})

let touch: { x: number; y: number; id: number } | null = null
canvas.addEventListener('pointerdown', (event) => {
  if (event.pointerType === 'mouse') return
  touch = { x: event.clientX, y: event.clientY, id: event.pointerId }
})
canvas.addEventListener('pointermove', (event) => {
  if (!touch || event.pointerId !== touch.id) return
  const dx = event.clientX - touch.x
  const dy = event.clientY - touch.y
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return
  if (Math.abs(dx) > Math.abs(dy)) turn(Math.sign(dx), 0)
  else turn(0, Math.sign(dy))
  touch = { x: event.clientX, y: event.clientY, id: event.pointerId }
})
const endTouch = () => {
  touch = null
}
canvas.addEventListener('pointerup', endTouch)
canvas.addEventListener('pointercancel', endTouch)

const DPAD: Record<string, [number, number]> = {
  up: [0, -1],
  down: [0, 1],
  left: [-1, 0],
  right: [1, 0],
}
document.querySelectorAll<HTMLButtonElement>('.dpad button').forEach((button) => {
  button.addEventListener('pointerdown', (event) => {
    event.preventDefault()
    const dir = DPAD[button.dataset.dir ?? '']
    if (dir) turn(dir[0], dir[1])
  })
})

for (const kind of ABILITY_KEYS) {
  const button = abilityButtons.get(kind)!
  button.addEventListener('pointerdown', (event) => {
    event.preventDefault()
    useAbility(kind)
  })
  button.dataset.cost = String(ABILITY_COST[kind])
}

$('#pause').addEventListener('click', () => setPaused(!paused))
$('#resume').addEventListener('click', () => setPaused(false))
$('#restart-pause').addEventListener('click', () => start(mode))
$('#quit-pause').addEventListener('click', showStart)
$('#again').addEventListener('click', () => start(mode))
$('#modes-btn').addEventListener('click', showStart)
$('#sound').addEventListener('click', () => {
  sound = !sound
  save('echo.sound', sound)
  syncSoundIcon()
  sfx.setEnabled(sound)
  if (sound) {
    sfx.unlock()
    sfx.click()
    if (running && !paused && !over) sfx.setMusic(true)
  }
})

document.addEventListener('visibilitychange', () => {
  if (document.hidden && game && running && !paused && !over) setPaused(true)
})

renderModes()
syncSoundIcon()
resetHud()
renderer.setGame(null)
requestAnimationFrame(frame)

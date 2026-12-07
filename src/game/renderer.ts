import { EFFECT_MS } from './engine'
import type { Food, Game, Point, PowerKind } from './engine'

interface Particle {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  max: number
  size: number
  color: string
}
interface Star {
  x: number
  y: number
  r: number
  a: number
  drift: number
}

const FOOD_COLOR: Record<Food['kind'], string> = {
  orb: '#4dffd2',
  golden: '#ffd35c',
  poison: '#ff4d9d',
}
const POWER_COLOR: Record<PowerKind, string> = {
  surge: '#ffd35c',
  slow: '#6ec6ff',
  shield: '#8dffb0',
  double: '#ff8ae2',
}
const POWER_LABEL: Record<PowerKind, string> = {
  surge: '»',
  slow: '≈',
  shield: '◇',
  double: '×2',
}

function rounded(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const radius = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.arcTo(x + w, y, x + w, y + h, radius)
  ctx.arcTo(x + w, y + h, x, y + h, radius)
  ctx.arcTo(x, y + h, x, y, radius)
  ctx.arcTo(x, y, x + w, y, radius)
  ctx.closePath()
}

function starPath(ctx: CanvasRenderingContext2D, outer: number, inner: number, points = 5) {
  ctx.beginPath()
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outer : inner
    const a = (i * Math.PI) / points - Math.PI / 2
    const x = Math.cos(a) * r
    const y = Math.sin(a) * r
    if (i === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  }
  ctx.closePath()
}

export class Renderer {
  private ctx: CanvasRenderingContext2D
  private game: Game | null = null
  private dpr = 1
  private cell = 20
  private ox = 0
  private oy = 0
  private board = 480
  private shakeAmount = 0
  private last = 0
  private particles: Particle[] = []
  private stars: Star[] = []

  constructor(private canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas 2D is unavailable')
    this.ctx = ctx
    for (let i = 0; i < 70; i++) {
      this.stars.push({
        x: Math.random(),
        y: Math.random(),
        r: 0.6 + Math.random() * 1.4,
        a: 0.15 + Math.random() * 0.55,
        drift: 0.1 + Math.random() * 0.5,
      })
    }
    this.layout()
  }

  setGame(game: Game | null): void {
    this.game = game
    this.particles = []
    this.shakeAmount = 0
    this.layout()
  }

  shake(amount: number): void {
    this.shakeAmount = Math.min(26, this.shakeAmount + amount)
  }

  burst(point: Point, color: string, count = 16): void {
    this.layout()
    const center = this.center(point.x, point.y)
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2
      const speed = (0.6 + Math.random() * 2.6) * this.cell * 2.4
      const life = 0.4 + Math.random() * 0.6
      this.particles.push({
        x: center.x,
        y: center.y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life,
        max: life,
        size: 1.2 + Math.random() * (this.cell * 0.12),
        color,
      })
    }
  }

  private layout(): void {
    const rect = this.canvas.getBoundingClientRect()
    const w = Math.max(1, rect.width)
    const h = Math.max(1, rect.height)
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const pixelW = Math.round(w * dpr)
    const pixelH = Math.round(h * dpr)
    if (this.canvas.width !== pixelW || this.canvas.height !== pixelH) {
      this.canvas.width = pixelW
      this.canvas.height = pixelH
    }
    this.dpr = dpr
    this.board = Math.min(w, h)
    const pad = Math.max(6, this.board * 0.022)
    this.cell = (this.board - pad * 2) / 24
    this.ox = (w - this.board) / 2 + pad
    this.oy = (h - this.board) / 2 + pad
  }

  private center(x: number, y: number): Point {
    return { x: this.ox + (x + 0.5) * this.cell, y: this.oy + (y + 0.5) * this.cell }
  }

  private hue(): number {
    const level = this.game?.level ?? 1
    return 252 + level * 5
  }

  draw(now: number, progress: number): void {
    if (!this.canvas.clientWidth) return
    this.layout()
    const ctx = this.ctx
    const dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 0.016
    this.last = now
    const w = this.canvas.clientWidth
    const h = this.canvas.clientHeight
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    ctx.clearRect(0, 0, w, h)
    this.drawBackdrop(now, w, h)

    ctx.save()
    if (this.shakeAmount > 0.2) {
      ctx.translate(
        (Math.random() - 0.5) * this.shakeAmount,
        (Math.random() - 0.5) * this.shakeAmount,
      )
      this.shakeAmount *= Math.pow(0.86, dt * 60)
      if (this.shakeAmount < 0.2) this.shakeAmount = 0
    }

    this.drawStars(now)
    this.drawGrid(now)

    const game = this.game
    if (game) {
      this.drawClaim()
      this.drawObstacles(now)
      this.drawBarriers(now)
      this.drawFoods(now)
      this.drawPowers(now)
      this.drawGhosts(now)
      this.drawSnake(now, game.alive ? progress : 1)
    }
    this.drawBorder(now)
    if (game && game.freeze > 0) this.drawFreeze(now)
    ctx.restore()

    this.updateParticles(dt)
    this.drawParticles()
  }

  private drawBackdrop(now: number, w: number, h: number): void {
    const ctx = this.ctx
    const hue = this.hue()
    ctx.save()
    const bg = ctx.createLinearGradient(0, 0, w, h)
    bg.addColorStop(0, `hsl(${hue} 45% 7%)`)
    bg.addColorStop(0.55, '#05060f')
    bg.addColorStop(1, `hsl(${hue + 40} 55% 8%)`)
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, w, h)
    const glow = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, this.board * 0.7)
    glow.addColorStop(0, `hsla(${hue + 20} 90% 60% / 0.07)`)
    glow.addColorStop(1, 'transparent')
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, w, h)
    ctx.restore()
  }

  private drawStars(now: number): void {
    const ctx = this.ctx
    const span = this.cell * 24
    ctx.save()
    for (const star of this.stars) {
      const y = (star.y + (now / 90000) * star.drift) % 1
      const x = (star.x + (now / 240000) * star.drift) % 1
      const twinkle = 0.6 + 0.4 * Math.sin(now / 700 + star.x * 40)
      ctx.fillStyle = `rgba(190, 220, 255, ${star.a * twinkle * 0.5})`
      ctx.beginPath()
      ctx.arc(this.ox + x * span, this.oy + y * span, star.r, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.restore()
  }

  private drawGrid(now: number): void {
    const ctx = this.ctx
    const span = this.cell * 24
    const hue = this.hue()
    const pulse = 0.055 + 0.02 * Math.sin(now / 900)
    ctx.save()
    ctx.strokeStyle = `hsla(${hue + 20}, 95%, 72%, ${pulse})`
    ctx.lineWidth = 1
    ctx.beginPath()
    for (let i = 1; i < 24; i++) {
      const x = this.ox + i * this.cell
      ctx.moveTo(x, this.oy)
      ctx.lineTo(x, this.oy + span)
      const y = this.oy + i * this.cell
      ctx.moveTo(this.ox, y)
      ctx.lineTo(this.ox + span, y)
    }
    ctx.stroke()

    const sweepY = this.oy + ((now / 9000) % 1) * span
    const sweep = ctx.createLinearGradient(0, sweepY - this.cell * 1.6, 0, sweepY + this.cell * 1.6)
    sweep.addColorStop(0, 'transparent')
    sweep.addColorStop(0.5, `hsla(${hue + 40}, 100%, 72%, 0.05)`)
    sweep.addColorStop(1, 'transparent')
    ctx.fillStyle = sweep
    ctx.fillRect(this.ox, sweepY - this.cell * 1.6, span, this.cell * 3.2)
    ctx.restore()
  }

  private drawBorder(now: number): void {
    const ctx = this.ctx
    const span = this.cell * 24
    const hue = this.hue()
    ctx.save()
    rounded(ctx, this.ox - 2, this.oy - 2, span + 4, span + 4, this.cell * 0.7)
    ctx.strokeStyle = `hsla(${hue + 60}, 100%, 72%, ${0.18 + 0.06 * Math.sin(now / 1200)})`
    ctx.lineWidth = 1.5
    ctx.shadowColor = `hsla(${hue + 60}, 100%, 70%, 0.5)`
    ctx.shadowBlur = 12
    ctx.stroke()
    ctx.restore()
  }

  private drawClaim(): void {
    const game = this.game!
    if (!game.claimed.size) return
    const ctx = this.ctx
    ctx.save()
    ctx.fillStyle = 'rgba(94, 255, 190, 0.085)'
    ctx.strokeStyle = 'rgba(94, 255, 190, 0.16)'
    ctx.lineWidth = 1
    for (const cell of game.claimed) {
      const [cx, cy] = cell.split(',')
      const x = this.ox + Number(cx) * this.cell
      const y = this.oy + Number(cy) * this.cell
      ctx.fillRect(x, y, this.cell, this.cell)
      ctx.strokeRect(x + 0.5, y + 0.5, this.cell - 1, this.cell - 1)
    }
    ctx.restore()
  }

  private drawBarriers(now: number): void {
    const game = this.game!
    if (!game.barriers.length) return
    const ctx = this.ctx
    ctx.save()
    for (const barrier of game.barriers) {
      const x = this.ox + barrier.x * this.cell
      const y = this.oy + barrier.y * this.cell
      const pad = this.cell * 0.12
      ctx.shadowColor = '#ffb457'
      ctx.shadowBlur = this.cell * 0.7
      ctx.strokeStyle = `rgba(255, 190, 100, ${0.75 + 0.15 * Math.sin(now / 300 + barrier.x)})`
      ctx.lineWidth = Math.max(2, this.cell * 0.14)
      ctx.beginPath()
      ctx.moveTo(x + pad, y + pad)
      ctx.lineTo(x + this.cell - pad, y + this.cell - pad)
      ctx.moveTo(x + this.cell - pad, y + pad)
      ctx.lineTo(x + pad, y + this.cell - pad)
      ctx.stroke()
    }
    ctx.restore()
  }

  private drawGhosts(now: number): void {
    const game = this.game!
    if (!game.ghosts.length) return
    const ctx = this.ctx
    for (const ghost of game.ghosts) {
      const cells = game.ghostCells(ghost)
      if (!cells.length) continue
      const points = cells.map((p) => this.center(p.x, p.y))
      const color = ghost.tint % 2 === 0 ? '#ff5e7a' : '#ff9de0'
      ctx.save()
      ctx.globalAlpha = 0.72
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.strokeStyle = color
      ctx.shadowColor = color
      ctx.shadowBlur = this.cell * 0.9
      ctx.lineWidth = this.cell * 0.42
      ctx.setLineDash([this.cell * 0.5, this.cell * 0.28])
      ctx.lineDashOffset = -now / 90
      ctx.beginPath()
      ctx.moveTo(points[0].x, points[0].y)
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1]
        const b = points[i]
        if (Math.hypot(a.x - b.x, a.y - b.y) > this.cell * 2.2) ctx.moveTo(b.x, b.y)
        else ctx.lineTo(b.x, b.y)
      }
      ctx.stroke()
      ctx.setLineDash([])
      const head = points[points.length - 1]
      ctx.fillStyle = color
      ctx.beginPath()
      ctx.arc(head.x, head.y, this.cell * 0.2, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
    }
  }

  private drawFreeze(now: number): void {
    const ctx = this.ctx
    const span = this.cell * 24
    ctx.save()
    ctx.fillStyle = 'rgba(110, 198, 255, 0.07)'
    rounded(ctx, this.ox, this.oy, span, span, this.cell * 0.7)
    ctx.fill()
    ctx.strokeStyle = `rgba(150, 220, 255, ${0.3 + 0.18 * Math.sin(now / 160)})`
    ctx.lineWidth = 2
    ctx.stroke()
    ctx.restore()
  }

  private drawObstacles(now: number): void {
    const ctx = this.ctx
    const hue = this.hue()
    ctx.save()
    for (const obstacle of this.game!.obstacles) {
      const x = this.ox + obstacle.x * this.cell
      const y = this.oy + obstacle.y * this.cell
      const pad = this.cell * 0.09
      const size = this.cell - pad * 2
      const fill = ctx.createLinearGradient(x, y, x + size, y + size)
      fill.addColorStop(0, `hsla(${hue + 10}, 45%, 22%, 0.95)`)
      fill.addColorStop(1, `hsla(${hue + 40}, 55%, 12%, 0.95)`)
      rounded(ctx, x + pad, y + pad, size, size, this.cell * 0.18)
      ctx.fillStyle = fill
      ctx.fill()
      ctx.strokeStyle = `hsla(${hue + 50}, 100%, 72%, ${0.28 + 0.08 * Math.sin(now / 800 + obstacle.x)})`
      ctx.lineWidth = 1
      ctx.stroke()
      ctx.strokeStyle = `hsla(${hue + 50}, 100%, 80%, 0.14)`
      ctx.beginPath()
      ctx.moveTo(x + pad * 2, y + size * 0.35)
      ctx.lineTo(x + size - pad * 2, y + size * 0.35)
      ctx.stroke()
    }
    ctx.restore()
  }

  private drawFoods(now: number): void {
    const ctx = this.ctx
    for (const food of this.game!.foods) {
      const { x, y } = this.center(food.x, food.y)
      if (food.kind === 'orb') {
        const pulse = 1 + Math.sin(now / 240 + food.id) * 0.09
        const r = this.cell * 0.28 * pulse
        ctx.save()
        ctx.shadowColor = FOOD_COLOR.orb
        ctx.shadowBlur = this.cell * 0.9
        const glow = ctx.createRadialGradient(x, y, 0, x, y, r * 1.9)
        glow.addColorStop(0, 'rgba(220, 255, 248, 1)')
        glow.addColorStop(0.35, FOOD_COLOR.orb)
        glow.addColorStop(1, 'rgba(77, 255, 210, 0)')
        ctx.fillStyle = glow
        ctx.beginPath()
        ctx.arc(x, y, r * 1.9, 0, Math.PI * 2)
        ctx.fill()
        ctx.fillStyle = '#eafff8'
        ctx.beginPath()
        ctx.arc(x, y, r * 0.62, 0, Math.PI * 2)
        ctx.fill()
        ctx.restore()
        ctx.save()
        ctx.strokeStyle = 'rgba(77, 255, 210, 0.28)'
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.arc(x, y, this.cell * 0.4 * pulse, 0, Math.PI * 2)
        ctx.stroke()
        ctx.restore()
      } else if (food.kind === 'golden') {
        const spin = now / 900 + food.id
        const pulse = 1 + Math.sin(now / 180) * 0.08
        ctx.save()
        ctx.translate(x, y)
        ctx.rotate(spin)
        ctx.shadowColor = FOOD_COLOR.golden
        ctx.shadowBlur = this.cell * 1.1
        const gold = ctx.createLinearGradient(0, -this.cell, 0, this.cell)
        gold.addColorStop(0, '#fff3c4')
        gold.addColorStop(0.5, FOOD_COLOR.golden)
        gold.addColorStop(1, '#ff9a3c')
        ctx.fillStyle = gold
        starPath(ctx, this.cell * 0.42 * pulse, this.cell * 0.18 * pulse)
        ctx.fill()
        ctx.restore()
        this.lifeRing(x, y, food.life, food.ttl, FOOD_COLOR.golden)
      } else {
        ctx.save()
        ctx.translate(x, y)
        ctx.rotate(-now / 700)
        ctx.shadowColor = FOOD_COLOR.poison
        ctx.shadowBlur = this.cell * 0.8
        ctx.fillStyle = 'rgba(60, 8, 36, 0.95)'
        ctx.strokeStyle = FOOD_COLOR.poison
        ctx.lineWidth = 1.6
        const r = this.cell * 0.34
        ctx.beginPath()
        ctx.moveTo(0, -r)
        ctx.lineTo(r, 0)
        ctx.lineTo(0, r)
        ctx.lineTo(-r, 0)
        ctx.closePath()
        ctx.fill()
        ctx.stroke()
        ctx.strokeStyle = 'rgba(255, 190, 220, 0.85)'
        ctx.lineWidth = 1.4
        ctx.beginPath()
        ctx.moveTo(-r * 0.36, 0)
        ctx.lineTo(r * 0.36, 0)
        ctx.moveTo(0, -r * 0.36)
        ctx.lineTo(0, r * 0.36)
        ctx.stroke()
        ctx.restore()
        this.lifeRing(x, y, food.life, food.ttl, FOOD_COLOR.poison)
      }
    }
  }

  private drawPowers(now: number): void {
    const ctx = this.ctx
    for (const power of this.game!.powers) {
      const { x, y } = this.center(power.x, power.y)
      const bob = Math.sin(now / 320 + power.id) * this.cell * 0.06
      const color = POWER_COLOR[power.kind]
      ctx.save()
      ctx.translate(x, y + bob)
      ctx.shadowColor = color
      ctx.shadowBlur = this.cell * 0.9
      rounded(ctx, -this.cell * 0.34, -this.cell * 0.34, this.cell * 0.68, this.cell * 0.68, this.cell * 0.2)
      ctx.fillStyle = 'rgba(8, 12, 24, 0.9)'
      ctx.fill()
      ctx.strokeStyle = color
      ctx.lineWidth = 1.4
      ctx.stroke()
      ctx.shadowBlur = 0
      ctx.fillStyle = color
      ctx.font = `600 ${this.cell * 0.4}px "Space Grotesk Variable", system-ui, sans-serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(POWER_LABEL[power.kind], 0, this.cell * 0.02)
      ctx.restore()
      this.lifeRing(x, y + bob, power.life, power.ttl, color)
    }
  }

  private lifeRing(x: number, y: number, life: number | null, ttl: number | null, color: string): void {
    if (life == null || ttl == null) return
    const frac = Math.max(0, Math.min(1, life / ttl))
    const ctx = this.ctx
    ctx.save()
    ctx.strokeStyle = color
    ctx.globalAlpha = 0.3
    ctx.lineWidth = 1.4
    ctx.beginPath()
    ctx.arc(x, y, this.cell * 0.46, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2)
    ctx.stroke()
    ctx.restore()
  }

  private interpolated(progress: number): Point[] {
    const game = this.game!
    const current = game.snake
    const previous = game.prev
    return current.map((point, index) => {
      const from = previous[Math.min(index, previous.length - 1)] ?? point
      let dx = point.x - from.x
      let dy = point.y - from.y
      if (dx > 1) dx -= game.width
      else if (dx < -1) dx += game.width
      if (dy > 1) dy -= game.height
      else if (dy < -1) dy += game.height
      let x = from.x + dx * progress
      let y = from.y + dy * progress
      if (x < -0.5) x += game.width
      if (x > game.width - 0.5) x -= game.width
      if (y < -0.5) y += game.height
      if (y > game.height - 0.5) y -= game.height
      return this.center(x, y)
    })
  }

  private drawSnake(now: number, progress: number): void {
    const ctx = this.ctx
    const game = this.game!
    const points = this.interpolated(progress)
    if (points.length === 0) return
    const head = points[0]
    const shielded = game.effects.shield > 0
    const span = this.cell * 24

    ctx.save()
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'

    // soft aura underneath the body
    ctx.beginPath()
    ctx.moveTo(points[0].x, points[0].y)
    for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y)
    ctx.strokeStyle = shielded ? 'rgba(141, 255, 176, 0.16)' : 'rgba(94, 242, 255, 0.13)'
    ctx.lineWidth = this.cell * 1.15
    ctx.shadowColor = shielded ? '#8dffb0' : '#5ef2ff'
    ctx.shadowBlur = this.cell * 1.5
    ctx.stroke()
    ctx.shadowBlur = 0

    // tapered segments from head to tail
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i]
      const b = points[i + 1]
      if (Math.hypot(a.x - b.x, a.y - b.y) > this.cell * 2.2) continue
      const t = points.length === 1 ? 0 : i / (points.length - 1)
      const hue = shielded ? 145 : 183 + 112 * t
      const light = 70 - 20 * t
      ctx.strokeStyle = `hsl(${hue} 100% ${light}%)`
      ctx.lineWidth = this.cell * (0.86 - 0.3 * t)
      ctx.beginPath()
      ctx.moveTo(a.x, a.y)
      ctx.lineTo(b.x, b.y)
      ctx.stroke()
    }

    // shine along the top of the body
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)'
    ctx.lineWidth = Math.max(1.5, this.cell * 0.14)
    ctx.beginPath()
    ctx.moveTo(points[0].x, points[0].y - this.cell * 0.16)
    for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y - this.cell * 0.16)
    ctx.stroke()

    // head glow
    const headGlow = ctx.createRadialGradient(head.x, head.y, 0, head.x, head.y, this.cell * 0.95)
    headGlow.addColorStop(0, shielded ? 'rgba(220, 255, 230, 0.85)' : 'rgba(220, 253, 255, 0.85)')
    headGlow.addColorStop(0.4, shielded ? 'rgba(141, 255, 176, 0.35)' : 'rgba(94, 242, 255, 0.35)')
    headGlow.addColorStop(1, 'transparent')
    ctx.fillStyle = headGlow
    ctx.beginPath()
    ctx.arc(head.x, head.y, this.cell * 0.95, 0, Math.PI * 2)
    ctx.fill()

    // eyes
    const dir = game.dir
    const eyeOffset = this.cell * 0.2
    const forward = this.cell * 0.14
    const eyeRadius = this.cell * 0.15
    for (const side of [-1, 1]) {
      const ex = head.x + dir.x * forward - dir.y * eyeOffset * side
      const ey = head.y + dir.y * forward + dir.x * eyeOffset * side
      ctx.fillStyle = '#f4fdff'
      ctx.beginPath()
      ctx.arc(ex, ey, eyeRadius, 0, Math.PI * 2)
      ctx.fill()
      if (game.alive) {
        ctx.fillStyle = '#0a1220'
        ctx.beginPath()
        ctx.arc(ex + dir.x * eyeRadius * 0.4, ey + dir.y * eyeRadius * 0.4, eyeRadius * 0.52, 0, Math.PI * 2)
        ctx.fill()
      } else {
        ctx.strokeStyle = '#0a1220'
        ctx.lineWidth = 1.5
        ctx.beginPath()
        ctx.moveTo(ex - eyeRadius * 0.4, ey - eyeRadius * 0.4)
        ctx.lineTo(ex + eyeRadius * 0.4, ey + eyeRadius * 0.4)
        ctx.moveTo(ex + eyeRadius * 0.4, ey - eyeRadius * 0.4)
        ctx.lineTo(ex - eyeRadius * 0.4, ey + eyeRadius * 0.4)
        ctx.stroke()
      }
    }

    if (shielded) {
      ctx.strokeStyle = `hsla(145, 100%, 72%, ${0.55 + 0.2 * Math.sin(now / 200)})`
      ctx.lineWidth = 1.6
      ctx.setLineDash([this.cell * 0.22, this.cell * 0.16])
      ctx.lineDashOffset = -now / 40
      ctx.beginPath()
      ctx.arc(head.x, head.y, this.cell * 0.72, 0, Math.PI * 2)
      ctx.stroke()
    }
    ctx.restore()

    if (!game.alive) {
      const ctx2 = this.ctx
      ctx2.save()
      const flash = 0.08 + 0.05 * Math.sin(now / 120)
      ctx2.fillStyle = `rgba(255, 60, 90, ${flash})`
      rounded(ctx2, this.ox, this.oy, span, span, this.cell * 0.7)
      ctx2.fill()
      ctx2.restore()
    }
  }

  private updateParticles(dt: number): void {
    for (const particle of this.particles) {
      particle.x += particle.vx * dt
      particle.y += particle.vy * dt
      particle.vx *= 0.97
      particle.vy = particle.vy * 0.97 + this.cell * 2.4 * dt
      particle.life -= dt
    }
    this.particles = this.particles.filter((p) => p.life > 0)
  }

  private drawParticles(): void {
    const ctx = this.ctx
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    for (const particle of this.particles) {
      const alpha = Math.max(0, particle.life / particle.max)
      ctx.globalAlpha = alpha
      ctx.fillStyle = particle.color
      ctx.beginPath()
      ctx.arc(particle.x, particle.y, particle.size * alpha, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.restore()
  }
}

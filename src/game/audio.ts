/** Tiny WebAudio synth: chiptune blips plus a soft arpeggio loop. */
export class Sfx {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private musicBus: GainNode | null = null
  private loop: number | null = null
  private step = 0
  private musicOn = false
  enabled = true

  /** Must be called from a user gesture before any sound will play. */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume()
      return
    }
    try {
      const AudioCtor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!AudioCtor) return
      this.ctx = new AudioCtor()
      this.master = this.ctx.createGain()
      this.master.gain.value = 0.9
      this.master.connect(this.ctx.destination)
      this.musicBus = this.ctx.createGain()
      this.musicBus.gain.value = 0.5
      this.musicBus.connect(this.master)
    } catch {
      this.ctx = null
    }
  }

  setEnabled(on: boolean): void {
    this.enabled = on
    if (on) this.unlock()
    if (!on) this.setMusic(false)
  }

  private blip(
    freq: number,
    duration: number,
    type: OscillatorType = 'sine',
    volume = 0.07,
    to?: number,
  ): void {
    if (!this.enabled) return
    this.unlock()
    const ctx = this.ctx
    if (!ctx || !this.master) return
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = type
    osc.frequency.setValueAtTime(freq, now)
    if (to) osc.frequency.exponentialRampToValueAtTime(to, now + duration)
    gain.gain.setValueAtTime(volume, now)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration)
    osc.connect(gain).connect(this.master)
    osc.start(now)
    osc.stop(now + duration + 0.03)
  }

  eat(combo: number): void {
    this.blip(400 + Math.min(combo, 10) * 42, 0.09, 'triangle', 0.09)
  }

  golden(): void {
    this.blip(880, 0.1, 'square', 0.05)
    window.setTimeout(() => this.blip(1_320, 0.16, 'square', 0.04), 90)
  }

  poison(): void {
    this.blip(180, 0.24, 'sawtooth', 0.06, 70)
  }

  power(): void {
    this.blip(330, 0.16, 'triangle', 0.08, 720)
  }

  level(): void {
    this.blip(523.25, 0.09, 'triangle', 0.06)
    window.setTimeout(() => this.blip(659.25, 0.09, 'triangle', 0.06), 90)
    window.setTimeout(() => this.blip(783.99, 0.2, 'triangle', 0.06), 180)
  }

  die(): void {
    this.blip(240, 0.5, 'sawtooth', 0.07, 60)
  }

  click(): void {
    this.blip(320, 0.05, 'triangle', 0.04)
  }

  setMusic(on: boolean): void {
    if (on === this.musicOn) return
    this.musicOn = on
    if (on && this.enabled) this.startLoop()
    else this.stopLoop()
  }

  private startLoop(): void {
    if (this.loop !== null || !this.enabled) return
    this.unlock()
    this.step = 0
    this.loop = window.setInterval(() => this.tick(), 260)
    this.tick()
  }

  private stopLoop(): void {
    if (this.loop !== null) {
      window.clearInterval(this.loop)
      this.loop = null
    }
  }

  private tick(): void {
    if (!this.enabled || !this.musicOn) return
    const notes = [0, 3, 7, 10, 12, 15, 19, 15, 12, 10, 7, 3]
    const basses = [55, 55, 43.65, 43.65, 65.41, 49]
    const note = notes[this.step % notes.length]
    this.blip(220 * 2 ** (note / 12), 0.2, 'triangle', 0.025)
    if (this.step % 8 === 0) {
      const bass = basses[Math.floor(this.step / 8) % basses.length]
      this.blip(bass, 0.5, 'sine', 0.045)
    }
    this.step++
  }
}

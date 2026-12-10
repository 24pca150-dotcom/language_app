import { Directive, Input, Output, EventEmitter, OnInit, OnDestroy, ViewChild, ElementRef, HostListener, signal } from '@angular/core';

/**
 * Shared engine for the "question → pick the right answer" arcade games
 * (Fish Catcher, Frog Jump, Whack-a-Word).
 *
 * Every game uses the same data shape (same as Car Racer):
 *   { speed: 'gentle' | 'normal' | 'fast', rounds: [{ question, options: [{ text, isCorrect }] }] }
 *
 * The base class owns the loop, lives, score, sounds, particles, pointer mapping and the
 * result event; each game only implements setupRound / updateGame / drawGame / input.
 */

export interface GameOption {
  text: string;
  isCorrect: boolean;
}

export interface GameRound {
  question: string;
  options: GameOption[];
}

export interface RoundsGameData {
  id?: number;
  type?: string;
  title?: string;
  question?: string;
  speed?: 'gentle' | 'normal' | 'fast' | string;
  rounds?: GameRound[];
  options?: any[];
  explanation?: string;
}

export interface RoundsGameConfig {
  title: string;          // "Fish Catcher"
  emoji: string;          // "🎣"
  icon: string;           // bootstrap icon for the start card
  intro: string;          // how to play
  roundLabel: string;     // HUD label, e.g. "Catch"
  promptLabel: string;    // banner label, e.g. "Catch the right fish"
  actionLabel?: string;   // optional big bottom button (e.g. "CAST HOOK")
  actionIcon?: string;
  hint?: string;          // shown in the bottom bar when there is no action button
  winTitle: string;
  winText: string;
  loseTitle: string;
  loseText: string;
  accent: string;         // main theme colour
  bgFrom: string;         // container gradient
  bgTo: string;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  radius: number;
  life: number;
  maxLife: number;
  gravity?: number;
}

export type GameSound = 'action' | 'correct' | 'wrong' | 'win' | 'splash';

@Directive()
export abstract class RoundsGameBase implements OnInit, OnDestroy {
  @Input() activity: RoundsGameData | null = null;
  @Input() showFeedback: boolean = true;

  @Output() answered = new EventEmitter<{
    isCorrect: boolean;
    score: number;
    total: number;
    accuracy: number;
  }>();

  @ViewChild('gameCanvas', { static: true }) canvasRef!: ElementRef<HTMLCanvasElement>;

  abstract readonly config: RoundsGameConfig;

  // Logical canvas size (CSS scales it)
  readonly W = 440;
  readonly H = 580;
  readonly hearts = [1, 2, 3, 4, 5];
  readonly Math = Math;

  gameState = signal<'start' | 'playing' | 'gameover' | 'victory'>('start');
  score = signal<number>(0);
  lives = signal<number>(5);
  roundIndex = signal<number>(0);
  totalRounds = signal<number>(1);
  currentPrompt = signal<string>('');
  soundEnabled = signal<boolean>(true);

  correctHits = 0;
  rounds: GameRound[] = [];

  /** 0.75 gentle · 1 normal · 1.35 fast */
  protected speedFactor = 1;
  /** true while a round has been answered and we wait for the next one */
  protected locked = false;
  /** true when the last answer was wrong (games use it to reveal the right option) */
  protected lastWrong = false;
  /** running clock in seconds, handy for bobbing / wave animations */
  protected time = 0;
  protected particles: Particle[] = [];

  private animFrameId: number | null = null;
  private lastTime = 0;
  private audioCtx: AudioContext | null = null;
  private pendingTimeout: ReturnType<typeof setTimeout> | null = null;

  get themeStyle(): string {
    return `--rg-accent: ${this.config.accent}; --rg-bg-from: ${this.config.bgFrom}; --rg-bg-to: ${this.config.bgTo};`;
  }

  get currentRound(): GameRound | null {
    return this.rounds[this.roundIndex()] ?? null;
  }

  // ---------- hooks for the concrete games ----------
  protected abstract defaultRounds(): GameRound[];
  protected abstract setupRound(round: GameRound): void;
  protected abstract updateGame(dt: number): void;
  protected abstract drawGame(ctx: CanvasRenderingContext2D): void;
  /** pointer in canvas coordinates */
  protected onPointer(_x: number, _y: number): void {}
  /** return true when the key was used (prevents page scroll) */
  protected onKey(_key: string): boolean { return false; }
  /** big bottom button */
  onAction(): void {}

  // ---------- lifecycle ----------
  ngOnInit(): void {
    this.parseData();
    const canvas = this.canvasRef.nativeElement;
    canvas.width = this.W;
    canvas.height = this.H;
    // Draw the first round behind the start overlay
    if (this.rounds.length) this.setupRound(this.rounds[0]);
    this.currentPrompt.set(this.cleanText(this.rounds[0]?.question || this.config.promptLabel));
    this.renderFrame();
  }

  ngOnDestroy(): void {
    this.stopLoop();
    this.clearPending();
    if (this.audioCtx) {
      try { this.audioCtx.close(); } catch (e) {}
    }
  }

  // ---------- data ----------
  private parseData(): void {
    const act = this.activity;
    let rounds: GameRound[] = [];

    if (act?.rounds && Array.isArray(act.rounds) && act.rounds.length > 0) {
      rounds = act.rounds.map(r => ({
        question: r?.question || '',
        options: (r?.options || [])
          .map((o: any) => ({ text: (o?.text ?? o?.option_text ?? '').toString().trim(), isCorrect: !!(o?.isCorrect ?? o?.is_correct) }))
          .filter((o: GameOption) => o.text.length > 0)
          .slice(0, 4)
      }));
    } else if (act?.options && act.options.length >= 2) {
      rounds = [{
        question: act.question || act.title || '',
        options: act.options.slice(0, 4).map((o: any) => ({ text: (o?.text ?? o?.option_text ?? '').toString(), isCorrect: !!(o?.isCorrect ?? o?.is_correct) }))
      }];
    }

    // Keep only playable rounds: 2+ options and exactly one marked correct (first wins)
    rounds = rounds.filter(r => r.options.length >= 2);
    rounds.forEach(r => {
      let found = false;
      r.options.forEach(o => {
        if (o.isCorrect && !found) found = true;
        else o.isCorrect = false;
      });
      if (!found) r.options[0].isCorrect = true;
    });

    this.rounds = rounds.length ? rounds : this.defaultRounds();
    this.totalRounds.set(this.rounds.length);

    const speed = (act?.speed || 'normal').toString();
    this.speedFactor = speed === 'gentle' ? 0.75 : speed === 'fast' ? 1.35 : 1;
  }

  protected cleanText(html: string): string {
    if (!html) return '';
    if (!/[<&]/.test(html)) return html;
    try {
      return new DOMParser().parseFromString(html, 'text/html').body.textContent?.trim() || '';
    } catch {
      return html.replace(/<[^>]*>/g, '');
    }
  }

  protected shuffle<T>(arr: T[]): T[] {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  // ---------- game flow ----------
  startGame(): void {
    this.initAudio();
    this.clearPending();
    this.score.set(0);
    this.lives.set(5);
    this.correctHits = 0;
    this.particles = [];
    this.time = 0;
    this.gameState.set('playing');
    this.startRound(0);
    this.startLoop();
  }

  restartGame(): void {
    this.startGame();
  }

  toggleSound(): void {
    this.soundEnabled.update(s => !s);
  }

  private startRound(idx: number): void {
    if (idx >= this.rounds.length) {
      this.finish(true);
      return;
    }
    this.roundIndex.set(idx);
    this.currentPrompt.set(this.cleanText(this.rounds[idx].question) || this.config.promptLabel);
    this.locked = false;
    this.lastWrong = false;
    this.setupRound(this.rounds[idx]);
  }

  /** call when the player picked the right answer */
  protected answerCorrect(x: number, y: number): void {
    if (this.locked) return;
    this.locked = true;
    this.lastWrong = false;
    this.correctHits++;
    this.score.update(s => s + 100);
    this.playSound('correct');
    this.burst(x, y, '#22c55e', 26);
    this.burst(x, y, '#facc15', 12);
    this.schedule(() => this.startRound(this.roundIndex() + 1), 1000);
  }

  /** call when the player picked a wrong answer (or ran out of time) */
  protected answerWrong(x: number, y: number): void {
    if (this.locked) return;
    this.locked = true;
    this.lastWrong = true;
    this.lives.update(l => Math.max(0, l - 1));
    this.playSound('wrong');
    this.burst(x, y, '#ef4444', 24);

    if (this.lives() <= 0) {
      this.schedule(() => this.finish(false), 900);
    } else {
      // Give the learner a moment to see the correct answer
      this.schedule(() => this.startRound(this.roundIndex() + 1), 1500);
    }
  }

  private finish(won: boolean): void {
    this.clearPending();
    this.gameState.set(won ? 'victory' : 'gameover');
    this.stopLoop();
    this.renderFrame();
    if (won) this.playSound('win');

    const total = this.rounds.length;
    const accuracy = total > 0 ? Math.round((this.correctHits / total) * 100) : 0;
    this.answered.emit({
      isCorrect: won && this.correctHits >= Math.ceil(total * 0.6),
      score: this.score(),
      total,
      accuracy
    });
  }

  private schedule(fn: () => void, ms: number): void {
    this.clearPending();
    this.pendingTimeout = setTimeout(() => {
      this.pendingTimeout = null;
      if (this.gameState() === 'playing') fn();
    }, ms);
  }

  private clearPending(): void {
    if (this.pendingTimeout !== null) {
      clearTimeout(this.pendingTimeout);
      this.pendingTimeout = null;
    }
  }

  // ---------- loop ----------
  private startLoop(): void {
    this.stopLoop();
    this.lastTime = performance.now();
    const loop = (ts: number) => {
      const dt = Math.min((ts - this.lastTime) / 1000, 0.1);
      this.lastTime = ts;
      // Book the next frame first, so an error in one frame can never freeze the game
      this.animFrameId = requestAnimationFrame(loop);
      this.time += dt;
      this.updateParticles(dt);
      this.updateGame(dt);
      this.renderFrame();
    };
    this.animFrameId = requestAnimationFrame(loop);
  }

  private stopLoop(): void {
    if (this.animFrameId !== null) {
      cancelAnimationFrame(this.animFrameId);
      this.animFrameId = null;
    }
  }

  private renderFrame(): void {
    const ctx = this.canvasRef?.nativeElement.getContext('2d');
    if (!ctx) return;
    ctx.save();
    this.drawGame(ctx);
    ctx.restore();
    this.drawParticles(ctx);
  }

  // ---------- input ----------
  onCanvasPointer(e: PointerEvent): void {
    if (this.gameState() !== 'playing') return;
    const canvas = this.canvasRef.nativeElement;
    const rect = canvas.getBoundingClientRect();
    // The canvas keeps its aspect ratio inside the box (object-fit: contain)
    const scale = Math.min(rect.width / this.W, rect.height / this.H);
    const offX = (rect.width - this.W * scale) / 2;
    const offY = (rect.height - this.H * scale) / 2;
    const x = (e.clientX - rect.left - offX) / scale;
    const y = (e.clientY - rect.top - offY) / scale;
    if (x < 0 || y < 0 || x > this.W || y > this.H) return;
    this.onPointer(x, y);
  }

  @HostListener('window:keydown', ['$event'])
  handleKeyDown(e: KeyboardEvent): void {
    if (this.gameState() !== 'playing') return;
    const target = e.target as HTMLElement | null;
    if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
    if (this.onKey(e.key)) e.preventDefault();
  }

  // ---------- particles ----------
  protected burst(x: number, y: number, color: string, count: number, gravity = 0): void {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 40 + Math.random() * 170;
      this.particles.push({
        x, y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        color,
        radius: 2.5 + Math.random() * 3,
        life: 0.6,
        maxLife: 0.6,
        gravity
      });
    }
  }

  private updateParticles(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.vy += (p.gravity || 0) * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      if (p.life <= 0) this.particles.splice(i, 1);
    }
  }

  private drawParticles(ctx: CanvasRenderingContext2D): void {
    for (const p of this.particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  // ---------- drawing helpers ----------
  /** Sets a bold font that fits `text` into maxWidth (shrinks down to minSize). */
  protected fitFont(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, size = 17, minSize = 10): number {
    let s = size;
    ctx.font = `bold ${s}px "Times New Roman", Times, serif`;
    while (s > minSize && ctx.measureText(text).width > maxWidth) {
      s -= 1;
      ctx.font = `bold ${s}px "Times New Roman", Times, serif`;
    }
    return s;
  }

  /** Draws a rounded word label centred on (x, y). Returns its width. */
  protected drawLabel(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, opts: {
    maxWidth?: number; fill?: string; stroke?: string; color?: string; size?: number; padX?: number; height?: number;
  } = {}): number {
    const maxWidth = opts.maxWidth ?? 130;
    const size = this.fitFont(ctx, text, maxWidth - (opts.padX ?? 12) * 2, opts.size ?? 16);
    const tw = Math.min(ctx.measureText(text).width, maxWidth);
    const w = Math.max(54, tw + (opts.padX ?? 12) * 2);
    const h = opts.height ?? size + 14;
    ctx.save();
    ctx.fillStyle = opts.fill ?? 'rgba(255,255,255,0.96)';
    ctx.strokeStyle = opts.stroke ?? 'rgba(15,23,42,0.25)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x - w / 2, y - h / 2, w, h, h / 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = opts.color ?? '#0f172a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y + 1, maxWidth);
    ctx.restore();
    return w;
  }

  // ---------- sound (WebAudio synth, no files needed) ----------
  private initAudio(): void {
    if (!this.audioCtx) {
      const AudioClass = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioClass) this.audioCtx = new AudioClass();
    }
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      this.audioCtx.resume();
    }
  }

  protected playSound(type: GameSound): void {
    if (!this.soundEnabled()) return;
    this.initAudio();
    const ctx = this.audioCtx;
    if (!ctx) return;
    const now = ctx.currentTime;

    const tone = (freq: number, start: number, dur: number, wave: OscillatorType, vol: number, endFreq?: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = wave;
      osc.frequency.setValueAtTime(freq, now + start);
      if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, now + start + dur);
      gain.gain.setValueAtTime(vol, now + start);
      gain.gain.exponentialRampToValueAtTime(0.001, now + start + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + start);
      osc.stop(now + start + dur);
    };

    try {
      switch (type) {
        case 'action':
          tone(420, 0, 0.12, 'triangle', 0.18, 260);
          break;
        case 'correct':
          [587.33, 739.99, 880].forEach((f, i) => tone(f, i * 0.08, 0.25, 'sine', 0.16));
          break;
        case 'wrong':
          tone(180, 0, 0.32, 'sawtooth', 0.2, 60);
          break;
        case 'splash':
          tone(900, 0, 0.18, 'sine', 0.12, 180);
          break;
        case 'win':
          [523, 659, 784, 1046].forEach((f, i) => tone(f, i * 0.09, 0.3, 'triangle', 0.2));
          break;
      }
    } catch (e) {}
  }
}

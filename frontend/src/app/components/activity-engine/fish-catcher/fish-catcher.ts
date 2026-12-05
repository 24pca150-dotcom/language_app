import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RoundsGameBase, RoundsGameConfig, GameRound, GameOption } from '../shared/rounds-game-base';

export type { RoundsGameData as FishCatcherData } from '../shared/rounds-game-base';

interface Fish {
  opt: GameOption;
  x: number;
  y: number;
  dir: 1 | -1;
  speed: number;
  w: number;
  color: string;
  caught: boolean;
  gone: boolean;
}

interface Bubble { x: number; y: number; r: number; speed: number; }

const FISH_COLORS = ['#f97316', '#ec4899', '#8b5cf6', '#14b8a6'];

/**
 * 🎣 Fish Catcher — fish swim across the sea carrying answer words.
 * Move the boat (tap / arrow keys) and cast the hook to catch the fish with the correct answer.
 */
@Component({
  selector: 'app-activity-fish-catcher',
  standalone: true,
  imports: [CommonModule],
  templateUrl: '../shared/rounds-game.html',
  styleUrls: ['../shared/rounds-game.css']
})
export class FishCatcherComponent extends RoundsGameBase {
  readonly config: RoundsGameConfig = {
    title: 'Fish Catcher',
    emoji: '🎣',
    icon: 'bi-water',
    intro: 'Tap where you want to fish (or use ← → and Space). The hook drops straight down — catch the fish carrying the correct answer!',
    roundLabel: 'Catch',
    promptLabel: 'Catch the right fish',
    actionLabel: 'CAST HOOK',
    actionIcon: 'bi-arrow-down-circle-fill',
    winTitle: '🐟 Great Catch!',
    winText: 'You caught every right answer from the sea!',
    loseTitle: 'The Fish Got Away!',
    loseText: 'You ran out of lives. Try again!',
    accent: '#0891b2',
    bgFrom: '#0e7490',
    bgTo: '#082f49'
  };

  private readonly SURFACE_Y = 112;
  private readonly HOOK_TOP = 122;
  private readonly SEABED_Y = 552;

  private fishes: Fish[] = [];
  private bubbles: Bubble[] = [];
  private boatX = 220;
  private targetX = 220;
  private castQueued = false;
  private hook: 'idle' | 'down' | 'up' = 'idle';
  private hookY = this.HOOK_TOP;
  private caughtFish: Fish | null = null;

  protected defaultRounds(): GameRound[] {
    return [
      {
        question: "Catch the Past Tense of 'Swim':",
        options: [
          { text: 'Swam', isCorrect: true },
          { text: 'Swimmed', isCorrect: false },
          { text: 'Swimming', isCorrect: false }
        ]
      },
      {
        question: "Catch the Synonym of 'Happy':",
        options: [
          { text: 'Angry', isCorrect: false },
          { text: 'Joyful', isCorrect: true },
          { text: 'Sleepy', isCorrect: false }
        ]
      },
      {
        question: "Catch the Plural of 'Mouse':",
        options: [
          { text: 'Mouses', isCorrect: false },
          { text: 'Mice', isCorrect: true }
        ]
      },
      {
        question: 'Which word is a Noun?',
        options: [
          { text: 'Ocean', isCorrect: true },
          { text: 'Swim', isCorrect: false },
          { text: 'Blue', isCorrect: false },
          { text: 'Quickly', isCorrect: false }
        ]
      }
    ];
  }

  protected setupRound(round: GameRound): void {
    this.hook = 'idle';
    this.hookY = this.HOOK_TOP;
    this.caughtFish = null;
    this.castQueued = false;
    this.targetX = this.boatX;

    if (!this.bubbles.length) {
      for (let i = 0; i < 14; i++) {
        this.bubbles.push({
          x: Math.random() * this.W,
          y: this.SURFACE_Y + Math.random() * (this.H - this.SURFACE_Y),
          r: 1.5 + Math.random() * 3.5,
          speed: 18 + Math.random() * 30
        });
      }
    }

    const ctx = this.canvasRef.nativeElement.getContext('2d');
    const opts = this.shuffle(round.options);
    const n = opts.length;
    const gap = n > 1 ? Math.min(112, 330 / (n - 1)) : 0;

    this.fishes = opts.map((opt, i) => {
      let w = 110;
      if (ctx) {
        ctx.font = 'bold 16px "Times New Roman", Times, serif';
        w = Math.max(100, Math.min(176, ctx.measureText(opt.text).width + 60));
      }
      const dir: 1 | -1 = i % 2 === 0 ? 1 : -1;
      return {
        opt,
        x: w / 2 + Math.random() * (this.W - w),
        y: 200 + i * gap,
        dir,
        speed: (52 + Math.random() * 38) * this.speedFactor,
        w,
        color: FISH_COLORS[i % FISH_COLORS.length],
        caught: false,
        gone: false
      };
    });
  }

  // ---------- input ----------
  protected override onPointer(x: number): void {
    if (this.hook !== 'idle' || this.locked) return;
    this.targetX = Math.max(40, Math.min(this.W - 40, x));
    this.castQueued = true;
  }

  protected override onKey(key: string): boolean {
    const k = key.toLowerCase();
    if (k === 'arrowleft' || k === 'a') {
      if (this.hook === 'idle') { this.targetX = Math.max(40, this.targetX - 45); this.castQueued = false; }
      return true;
    }
    if (k === 'arrowright' || k === 'd') {
      if (this.hook === 'idle') { this.targetX = Math.min(this.W - 40, this.targetX + 45); this.castQueued = false; }
      return true;
    }
    if (k === ' ' || k === 'arrowdown' || k === 'enter' || k === 's') {
      this.cast();
      return true;
    }
    return false;
  }

  override onAction(): void {
    this.cast();
  }

  private cast(): void {
    if (this.gameState() !== 'playing' || this.hook !== 'idle' || this.locked) return;
    this.targetX = this.boatX;
    this.castQueued = false;
    this.hook = 'down';
    this.playSound('action');
  }

  // ---------- update ----------
  protected updateGame(dt: number): void {
    // Bubbles
    for (const b of this.bubbles) {
      b.y -= b.speed * dt;
      b.x += Math.sin(this.time * 2 + b.r) * 6 * dt;
      if (b.y < this.SURFACE_Y + 4) {
        b.y = this.H - 30;
        b.x = Math.random() * this.W;
      }
    }

    // Fish swim & wrap around
    for (const f of this.fishes) {
      if (f.caught) continue;
      f.x += f.dir * f.speed * dt;
      if (f.dir > 0 && f.x - f.w / 2 > this.W + 10) f.x = -f.w / 2 - 20;
      if (f.dir < 0 && f.x + f.w / 2 < -10) f.x = this.W + f.w / 2 + 20;
    }

    // Boat follows the target while the hook is up
    if (this.hook === 'idle') {
      const diff = this.targetX - this.boatX;
      const step = 380 * dt;
      this.boatX = Math.abs(diff) <= step ? this.targetX : this.boatX + Math.sign(diff) * step;
      if (this.castQueued && Math.abs(this.targetX - this.boatX) < 1) this.cast();
    }

    // Hook
    if (this.hook === 'down') {
      this.hookY += 440 * dt;
      for (const f of this.fishes) {
        if (f.caught || f.gone) continue;
        if (Math.abs(this.boatX - f.x) < f.w / 2 - 6 && Math.abs(this.hookY - f.y) < 20) {
          f.caught = true;
          this.caughtFish = f;
          this.hook = 'up';
          this.playSound('splash');
          if (f.opt.isCorrect) this.answerCorrect(f.x, f.y);
          else this.answerWrong(f.x, f.y);
          break;
        }
      }
      if (this.hook === 'down' && this.hookY >= this.SEABED_Y) {
        this.hookY = this.SEABED_Y;
        this.hook = 'up';
      }
    } else if (this.hook === 'up') {
      this.hookY -= 500 * dt;
      if (this.caughtFish) {
        this.caughtFish.x = this.boatX;
        this.caughtFish.y = this.hookY + 26;
      }
      if (this.hookY <= this.HOOK_TOP) {
        this.hookY = this.HOOK_TOP;
        this.hook = 'idle';
        if (this.caughtFish) {
          this.caughtFish.gone = true;
          this.caughtFish = null;
        }
      }
    }
  }

  // ---------- draw ----------
  protected drawGame(ctx: CanvasRenderingContext2D): void {
    const { W, H } = this;

    // Sky
    const sky = ctx.createLinearGradient(0, 0, 0, this.SURFACE_Y);
    sky.addColorStop(0, '#7dd3fc');
    sky.addColorStop(1, '#e0f2fe');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, this.SURFACE_Y);

    // Sun
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.arc(384, 40, 22, 0, Math.PI * 2);
    ctx.fill();

    // Water
    const sea = ctx.createLinearGradient(0, this.SURFACE_Y, 0, H);
    sea.addColorStop(0, '#0ea5e9');
    sea.addColorStop(0.5, '#0369a1');
    sea.addColorStop(1, '#0c4a6e');
    ctx.fillStyle = sea;
    ctx.beginPath();
    ctx.moveTo(0, this.SURFACE_Y);
    for (let x = 0; x <= W; x += 10) {
      ctx.lineTo(x, this.SURFACE_Y + Math.sin(x / 28 + this.time * 2.2) * 3);
    }
    ctx.lineTo(W, H);
    ctx.lineTo(0, H);
    ctx.closePath();
    ctx.fill();

    // Light rays
    ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
    for (let i = 0; i < 4; i++) {
      const x = 40 + i * 120 + Math.sin(this.time * 0.6 + i) * 12;
      ctx.beginPath();
      ctx.moveTo(x, this.SURFACE_Y);
      ctx.lineTo(x + 40, this.SURFACE_Y);
      ctx.lineTo(x + 110, H);
      ctx.lineTo(x + 30, H);
      ctx.closePath();
      ctx.fill();
    }

    // Bubbles
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.lineWidth = 1.2;
    for (const b of this.bubbles) {
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Seabed + seaweed
    ctx.fillStyle = '#d6b36a';
    ctx.beginPath();
    ctx.moveTo(0, H);
    ctx.lineTo(0, H - 22);
    for (let x = 0; x <= W; x += 20) ctx.lineTo(x, H - 22 - Math.sin(x / 40) * 5);
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#16a34a';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    [30, 95, 300, 352, 410].forEach((sx, i) => {
      ctx.beginPath();
      ctx.moveTo(sx, H - 20);
      const sway = Math.sin(this.time * 1.6 + i) * 8;
      ctx.quadraticCurveTo(sx + sway, H - 50, sx - sway * 0.6, H - 70 - (i % 2) * 18);
      ctx.stroke();
    });

    // Drop guide (where the hook will fall)
    if (this.hook === 'idle' && !this.locked) {
      ctx.save();
      ctx.setLineDash([6, 8]);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(this.boatX, this.HOOK_TOP + 8);
      ctx.lineTo(this.boatX, this.SEABED_Y);
      ctx.stroke();
      ctx.restore();
    }

    // Fish
    for (const f of this.fishes) {
      if (f.gone) continue;
      const reveal = this.locked && this.lastWrong && f.opt.isCorrect;
      this.drawFish(ctx, f, reveal);
    }

    // Fishing line + hook
    const bob = Math.sin(this.time * 2.2) * 2;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(this.boatX, this.SURFACE_Y - 30 + bob);
    ctx.lineTo(this.boatX, this.hookY);
    ctx.stroke();
    this.drawHook(ctx, this.boatX, this.hookY);

    // Boat
    this.drawBoat(ctx, this.boatX, this.SURFACE_Y - 6 + bob);
  }

  private drawFish(ctx: CanvasRenderingContext2D, f: Fish, reveal: boolean): void {
    const rx = f.w / 2;
    const ry = 24;
    const dir = f.caught ? 1 : f.dir;
    ctx.save();
    ctx.translate(f.x, f.y);
    if (f.caught) ctx.rotate(-Math.PI / 2 * 0.25);

    if (reveal) {
      ctx.shadowColor = '#facc15';
      ctx.shadowBlur = 24;
    }

    // Tail
    const wag = Math.sin(this.time * 10 + f.y) * 4;
    ctx.fillStyle = f.color;
    ctx.beginPath();
    ctx.moveTo(-dir * (rx - 6), 0);
    ctx.lineTo(-dir * (rx + 22), -18 + wag);
    ctx.lineTo(-dir * (rx + 22), 18 + wag);
    ctx.closePath();
    ctx.fill();

    // Body
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    if (reveal) {
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 4;
      ctx.stroke();
    }

    // Belly shine
    ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.beginPath();
    ctx.ellipse(0, 8, rx * 0.75, ry * 0.4, 0, 0, Math.PI * 2);
    ctx.fill();

    // Eye
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(dir * (rx - 15), -7, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(dir * (rx - 14), -7, 2.5, 0, Math.PI * 2);
    ctx.fill();

    // Word
    this.fitFont(ctx, f.opt.text, f.w - 46, 17, 10);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.55)';
    ctx.strokeText(f.opt.text, -dir * 6, 2);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(f.opt.text, -dir * 6, 2);
    ctx.restore();
  }

  private drawHook(ctx: CanvasRenderingContext2D, x: number, y: number): void {
    ctx.save();
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y - 4);
    ctx.lineTo(x, y + 10);
    ctx.arc(x - 6, y + 10, 6, 0, Math.PI, false);
    ctx.lineTo(x - 12, y + 5);
    ctx.stroke();
    ctx.restore();
  }

  private drawBoat(ctx: CanvasRenderingContext2D, x: number, y: number): void {
    ctx.save();
    ctx.translate(x, y);

    // Mast & sail
    ctx.fillStyle = '#78350f';
    ctx.fillRect(-26, -62, 4, 56);
    ctx.fillStyle = '#fef3c7';
    ctx.beginPath();
    ctx.moveTo(-22, -60);
    ctx.lineTo(10, -16);
    ctx.lineTo(-22, -16);
    ctx.closePath();
    ctx.fill();

    // Fishing rod
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(14, -6);
    ctx.lineTo(0, -24);
    ctx.stroke();

    // Hull
    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    ctx.moveTo(-46, -10);
    ctx.lineTo(46, -10);
    ctx.lineTo(32, 10);
    ctx.lineTo(-32, 10);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.fillRect(-40, -8, 80, 4);
    ctx.restore();
  }
}

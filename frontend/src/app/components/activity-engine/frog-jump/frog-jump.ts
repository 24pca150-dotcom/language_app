import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RoundsGameBase, RoundsGameConfig, GameRound, GameOption } from '../shared/rounds-game-base';

export type { RoundsGameData as FrogJumpData } from '../shared/rounds-game-base';

interface Pad {
  opt: GameOption;
  baseX: number;
  y: number;
  phase: number;
  state: 'idle' | 'good' | 'sinking';
  sink: number; // 0..1
}

/**
 * 🐸 Frog Jump — lily pads float on the river, each carrying an answer.
 * Tap a pad (or press 1–4 / arrows + Space) to jump onto the correct one before the timer runs out.
 */
@Component({
  selector: 'app-activity-frog-jump',
  standalone: true,
  imports: [CommonModule],
  templateUrl: '../shared/rounds-game.html',
  styleUrls: ['../shared/rounds-game.css']
})
export class FrogJumpComponent extends RoundsGameBase {
  readonly config: RoundsGameConfig = {
    title: 'Frog Jump',
    emoji: '🐸',
    icon: 'bi-flower1',
    intro: 'Tap the lily pad with the correct answer (or press 1–4, or ← → then Space). Jump before the timer runs out — wrong pads sink!',
    roundLabel: 'Pad',
    promptLabel: 'Jump to the right lily pad',
    hint: 'Tap a lily pad · Keys 1–4 · ← → + Space',
    winTitle: '🏆 River Crossed!',
    winText: 'Your frog hopped across every correct pad!',
    loseTitle: 'Splash! Out of Lives',
    loseText: 'Your frog fell in the river too many times.',
    accent: '#16a34a',
    bgFrom: '#15803d',
    bgTo: '#052e16'
  };

  private readonly BANK_Y = 452;
  private readonly HOME_X = 220;
  private readonly HOME_Y = 510;
  private readonly PAD_RX = 66;
  private readonly PAD_RY = 34;

  private pads: Pad[] = [];
  private selected = 0;
  private frog = { x: 220, y: 510, state: 'home' as 'home' | 'jumping' | 'onPad' | 'sunk' };
  private jumpFrom = { x: 0, y: 0 };
  private jumpT = 0;
  private jumpPad: Pad | null = null;
  private roundTime = 12;
  private timeLeft = 12;

  protected defaultRounds(): GameRound[] {
    return [
      {
        question: "Jump to the Opposite of 'Hot':",
        options: [
          { text: 'Warm', isCorrect: false },
          { text: 'Cold', isCorrect: true },
          { text: 'Sunny', isCorrect: false }
        ]
      },
      {
        question: 'Which word is a Verb?',
        options: [
          { text: 'Jump', isCorrect: true },
          { text: 'Green', isCorrect: false },
          { text: 'Pond', isCorrect: false },
          { text: 'Softly', isCorrect: false }
        ]
      },
      {
        question: "Past Tense of 'Eat':",
        options: [
          { text: 'Eated', isCorrect: false },
          { text: 'Ate', isCorrect: true }
        ]
      },
      {
        question: 'Choose the correct spelling:',
        options: [
          { text: 'Beautiful', isCorrect: true },
          { text: 'Beutiful', isCorrect: false },
          { text: 'Beautifull', isCorrect: false }
        ]
      }
    ];
  }

  protected setupRound(round: GameRound): void {
    const opts = this.shuffle(round.options);
    const n = opts.length;
    let spots: { x: number; y: number }[];
    if (n === 2) spots = [{ x: 120, y: 250 }, { x: 320, y: 250 }];
    else if (n === 3) spots = [{ x: 78, y: 250 }, { x: 220, y: 250 }, { x: 362, y: 250 }];
    else spots = [{ x: 120, y: 175 }, { x: 320, y: 175 }, { x: 120, y: 325 }, { x: 320, y: 325 }];

    this.pads = opts.map((opt, i) => ({
      opt,
      baseX: spots[i].x,
      y: spots[i].y,
      phase: Math.random() * Math.PI * 2,
      state: 'idle',
      sink: 0
    }));

    this.selected = 0;
    this.frog = { x: this.HOME_X, y: this.HOME_Y, state: 'home' };
    this.jumpPad = null;
    this.jumpT = 0;
    this.roundTime = 12 / this.speedFactor;
    this.timeLeft = this.roundTime;
  }

  private padX(p: Pad): number {
    return p.baseX + Math.sin(this.time * 0.9 + p.phase) * 10;
  }

  // ---------- input ----------
  protected override onPointer(x: number, y: number): void {
    for (let i = 0; i < this.pads.length; i++) {
      const p = this.pads[i];
      const dx = (x - this.padX(p)) / this.PAD_RX;
      const dy = (y - p.y) / this.PAD_RY;
      if (dx * dx + dy * dy <= 1.25) {
        this.selected = i;
        this.jump(i);
        return;
      }
    }
  }

  protected override onKey(key: string): boolean {
    const k = key.toLowerCase();
    const num = parseInt(k, 10);
    if (num >= 1 && num <= this.pads.length) {
      this.selected = num - 1;
      this.jump(num - 1);
      return true;
    }
    if (k === 'arrowleft' || k === 'a') {
      this.selected = (this.selected - 1 + this.pads.length) % this.pads.length;
      return true;
    }
    if (k === 'arrowright' || k === 'd') {
      this.selected = (this.selected + 1) % this.pads.length;
      return true;
    }
    if (k === ' ' || k === 'enter' || k === 'arrowup' || k === 'w') {
      this.jump(this.selected);
      return true;
    }
    return false;
  }

  private jump(i: number): void {
    if (this.locked || this.frog.state !== 'home') return;
    const pad = this.pads[i];
    if (!pad) return;
    this.jumpPad = pad;
    this.jumpFrom = { x: this.frog.x, y: this.frog.y };
    this.jumpT = 0;
    this.frog.state = 'jumping';
    this.playSound('action');
  }

  // ---------- update ----------
  protected updateGame(dt: number): void {
    // Timer only runs while the frog waits on the bank
    if (!this.locked && this.frog.state === 'home') {
      this.timeLeft -= dt;
      if (this.timeLeft <= 0) {
        this.timeLeft = 0;
        this.answerWrong(this.frog.x, this.frog.y - 10);
      }
    }

    if (this.frog.state === 'jumping' && this.jumpPad) {
      this.jumpT = Math.min(1, this.jumpT + dt / 0.55);
      const tx = this.padX(this.jumpPad);
      const ty = this.jumpPad.y - 6;
      const t = this.jumpT;
      this.frog.x = this.jumpFrom.x + (tx - this.jumpFrom.x) * t;
      this.frog.y = this.jumpFrom.y + (ty - this.jumpFrom.y) * t - Math.sin(t * Math.PI) * 80;

      if (this.jumpT >= 1) {
        if (this.jumpPad.opt.isCorrect) {
          this.frog.state = 'onPad';
          this.jumpPad.state = 'good';
          this.answerCorrect(tx, ty);
        } else {
          this.frog.state = 'sunk';
          this.jumpPad.state = 'sinking';
          this.playSound('splash');
          this.burst(tx, ty, '#7dd3fc', 22, 260);
          this.answerWrong(tx, ty);
        }
      }
    }

    if (this.frog.state === 'onPad' && this.jumpPad) {
      this.frog.x = this.padX(this.jumpPad);
      this.frog.y = this.jumpPad.y - 6;
    }

    for (const p of this.pads) {
      if (p.state === 'sinking') p.sink = Math.min(1, p.sink + dt * 1.6);
    }
  }

  // ---------- draw ----------
  protected drawGame(ctx: CanvasRenderingContext2D): void {
    const { W, H } = this;

    // Far bank
    ctx.fillStyle = '#4ade80';
    ctx.fillRect(0, 0, W, 44);
    ctx.fillStyle = '#22c55e';
    for (let x = 10; x < W; x += 34) {
      ctx.beginPath();
      ctx.arc(x, 44, 14, Math.PI, 0);
      ctx.fill();
    }

    // River
    const river = ctx.createLinearGradient(0, 44, 0, this.BANK_Y);
    river.addColorStop(0, '#0e7490');
    river.addColorStop(0.5, '#0891b2');
    river.addColorStop(1, '#0e7490');
    ctx.fillStyle = river;
    ctx.fillRect(0, 44, W, this.BANK_Y - 44);

    // Flowing ripples
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    for (let row = 0; row < 8; row++) {
      const y = 70 + row * 48;
      const shift = ((this.time * 30 + row * 57) % (W + 80)) - 40;
      for (let k = 0; k < 3; k++) {
        const x = (shift + k * 170) % (W + 80) - 40;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo(x + 14, y - 5, x + 28, y);
        ctx.stroke();
      }
    }

    // Timer bar
    if (this.gameState() === 'playing') {
      const frac = this.roundTime > 0 ? this.timeLeft / this.roundTime : 0;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.45)';
      ctx.beginPath();
      ctx.roundRect(20, 12, W - 40, 12, 6);
      ctx.fill();
      ctx.fillStyle = frac > 0.5 ? '#22c55e' : frac > 0.25 ? '#facc15' : '#ef4444';
      ctx.beginPath();
      ctx.roundRect(20, 12, Math.max(0, (W - 40) * frac), 12, 6);
      ctx.fill();
    }

    // Lily pads
    this.pads.forEach((p, i) => {
      const reveal = this.locked && this.lastWrong && p.opt.isCorrect;
      const sel = !this.locked && this.frog.state === 'home' && i === this.selected;
      this.drawPad(ctx, p, this.padX(p), i, reveal, sel);
    });

    // Near bank
    ctx.fillStyle = '#65a30d';
    ctx.fillRect(0, this.BANK_Y, W, H - this.BANK_Y);
    ctx.fillStyle = '#84cc16';
    ctx.beginPath();
    ctx.moveTo(0, this.BANK_Y + 6);
    for (let x = 0; x <= W; x += 22) ctx.lineTo(x, this.BANK_Y + (x % 44 === 0 ? -4 : 6));
    ctx.lineTo(W, H);
    ctx.lineTo(0, H);
    ctx.closePath();
    ctx.fill();
    // Flowers
    [[40, 540], [96, 562], [350, 548], [404, 566]].forEach(([fx, fy]) => {
      ctx.fillStyle = '#fef08a';
      for (let a = 0; a < 5; a++) {
        ctx.beginPath();
        ctx.arc(fx + Math.cos(a * 1.256) * 5, fy + Math.sin(a * 1.256) * 5, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#f97316';
      ctx.beginPath();
      ctx.arc(fx, fy, 3, 0, Math.PI * 2);
      ctx.fill();
    });

    // Frog
    if (this.frog.state === 'sunk') {
      // ripples where the frog fell in
      const t = (this.time * 1.5) % 1;
      ctx.strokeStyle = `rgba(255, 255, 255, ${0.6 * (1 - t)})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(this.frog.x, this.frog.y + 10, 20 + t * 30, 8 + t * 10, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      const air = this.frog.state === 'jumping' ? Math.sin(this.jumpT * Math.PI) : 0;
      this.drawFrog(ctx, this.frog.x, this.frog.y, 1 + air * 0.25, air > 0.05);
    }
  }

  private drawPad(ctx: CanvasRenderingContext2D, p: Pad, x: number, idx: number, reveal: boolean, selected: boolean): void {
    const s = 1 - p.sink * 0.6;
    ctx.save();
    ctx.translate(x, p.y + p.sink * 14);
    ctx.scale(s, s);
    ctx.globalAlpha = 1 - p.sink * 0.85;

    // Shadow
    ctx.fillStyle = 'rgba(8, 47, 73, 0.35)';
    ctx.beginPath();
    ctx.ellipse(4, 6, this.PAD_RX, this.PAD_RY, 0, 0, Math.PI * 2);
    ctx.fill();

    if (reveal || p.state === 'good') {
      ctx.shadowColor = '#facc15';
      ctx.shadowBlur = 26;
    }

    // Pad with a notch
    ctx.fillStyle = p.state === 'good' ? '#4ade80' : '#22c55e';
    ctx.beginPath();
    ctx.ellipse(0, 0, this.PAD_RX, this.PAD_RY, 0, 0.35, Math.PI * 2 - 0.15);
    ctx.lineTo(0, 0);
    ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;

    ctx.strokeStyle = reveal ? '#facc15' : selected ? '#ffffff' : '#15803d';
    ctx.lineWidth = reveal || selected ? 4 : 2;
    ctx.stroke();

    // Veins
    ctx.strokeStyle = 'rgba(21, 128, 61, 0.45)';
    ctx.lineWidth = 1.5;
    for (let a = 0.9; a < Math.PI * 2 - 0.4; a += 0.9) {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * this.PAD_RX * 0.8, Math.sin(a) * this.PAD_RY * 0.8);
      ctx.stroke();
    }

    // Number badge
    ctx.fillStyle = 'rgba(15, 23, 42, 0.7)';
    ctx.beginPath();
    ctx.arc(-this.PAD_RX + 12, -this.PAD_RY + 8, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 12px "Times New Roman", Times, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(idx + 1), -this.PAD_RX + 12, -this.PAD_RY + 9);

    ctx.restore();

    // Word label (kept upright and readable)
    if (p.sink < 0.6) {
      ctx.save();
      ctx.globalAlpha = 1 - p.sink;
      this.drawLabel(ctx, p.opt.text, x, p.y + 4 + p.sink * 14, { maxWidth: 118, size: 17 });
      ctx.restore();
    }
  }

  private drawFrog(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number, airborne: boolean): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);

    // Back legs
    ctx.fillStyle = '#15803d';
    if (airborne) {
      ctx.beginPath();
      ctx.ellipse(-16, 18, 7, 16, 0.5, 0, Math.PI * 2);
      ctx.ellipse(16, 18, 7, 16, -0.5, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.ellipse(-18, 10, 10, 8, 0, 0, Math.PI * 2);
      ctx.ellipse(18, 10, 10, 8, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Body
    ctx.fillStyle = '#22c55e';
    ctx.beginPath();
    ctx.ellipse(0, 0, 22, 18, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#bbf7d0';
    ctx.beginPath();
    ctx.ellipse(0, 6, 13, 9, 0, 0, Math.PI * 2);
    ctx.fill();

    // Eyes
    [-10, 10].forEach(ex => {
      ctx.fillStyle = '#22c55e';
      ctx.beginPath();
      ctx.arc(ex, -15, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(ex, -15, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(ex, -15, 2.8, 0, Math.PI * 2);
      ctx.fill();
    });

    // Smile
    ctx.strokeStyle = '#14532d';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, -3, 9, 0.2, Math.PI - 0.2);
    ctx.stroke();

    ctx.restore();
  }
}

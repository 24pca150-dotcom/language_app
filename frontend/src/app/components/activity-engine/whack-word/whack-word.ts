import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RoundsGameBase, RoundsGameConfig, GameRound, GameOption } from '../shared/rounds-game-base';

export type { RoundsGameData as WhackWordData } from '../shared/rounds-game-base';

interface Mole {
  x: number;
  y: number;
  opt: GameOption | null;
  state: 'hidden' | 'rising' | 'up' | 'falling' | 'hit';
  p: number;        // 0 = in the hole, 1 = fully up
  stay: number;     // seconds left while up
  good: boolean;    // was hit and correct
  reveal: boolean;  // highlighted as the right answer after a mistake
}

/**
 * 🔨 Whack-a-Word — moles pop out of holes holding answer signs.
 * Whack the mole with the correct answer; whacking a wrong one costs a life.
 */
@Component({
  selector: 'app-activity-whack-word',
  standalone: true,
  imports: [CommonModule],
  templateUrl: '../shared/rounds-game.html',
  styleUrls: ['../shared/rounds-game.css']
})
export class WhackWordComponent extends RoundsGameBase {
  readonly config: RoundsGameConfig = {
    title: 'Whack-a-Word',
    emoji: '🔨',
    icon: 'bi-hammer',
    intro: 'Moles pop up holding words. Tap (or press 1–6) to whack the mole with the correct answer — but don’t hit the wrong ones!',
    roundLabel: 'Round',
    promptLabel: 'Whack the right mole',
    hint: 'Tap a mole · Keys 1–6',
    winTitle: '🏆 Whack Master!',
    winText: 'You whacked every correct word!',
    loseTitle: 'Oops! Out of Lives',
    loseText: 'Too many wrong moles were whacked.',
    accent: '#d97706',
    bgFrom: '#b45309',
    bgTo: '#1c1917'
  };

  private readonly HOLES = [
    { x: 80, y: 262 }, { x: 220, y: 262 }, { x: 360, y: 262 },
    { x: 80, y: 448 }, { x: 220, y: 448 }, { x: 360, y: 448 }
  ];

  private moles: Mole[] = [];
  private options: GameOption[] = [];
  private spawnTimer = 0;
  private sinceCorrect = 0;
  private hammer: { x: number; y: number; t: number } | null = null;

  protected defaultRounds(): GameRound[] {
    return [
      {
        question: 'Whack the Adjective!',
        options: [
          { text: 'Happy', isCorrect: true },
          { text: 'Run', isCorrect: false },
          { text: 'Table', isCorrect: false }
        ]
      },
      {
        question: "Whack the Past Tense of 'Go':",
        options: [
          { text: 'Goed', isCorrect: false },
          { text: 'Went', isCorrect: true },
          { text: 'Gone', isCorrect: false },
          { text: 'Going', isCorrect: false }
        ]
      },
      {
        question: "Whack the Opposite of 'Big':",
        options: [
          { text: 'Small', isCorrect: true },
          { text: 'Large', isCorrect: false },
          { text: 'Huge', isCorrect: false }
        ]
      },
      {
        question: 'Whack the correct spelling:',
        options: [
          { text: 'Friend', isCorrect: true },
          { text: 'Freind', isCorrect: false }
        ]
      }
    ];
  }

  protected setupRound(round: GameRound): void {
    this.options = round.options;
    this.moles = this.HOLES.map(h => ({
      x: h.x, y: h.y, opt: null, state: 'hidden', p: 0, stay: 0, good: false, reveal: false
    }));
    this.spawnTimer = 0.4;
    this.sinceCorrect = 0;
    this.hammer = null;
  }

  private get maxUp(): number {
    return Math.min(3, this.options.length);
  }

  private spawn(): void {
    const visible = this.moles.filter(m => m.state !== 'hidden');
    if (visible.length >= this.maxUp) return;
    const free = this.moles.filter(m => m.state === 'hidden');
    if (!free.length) return;

    const shown = new Set(visible.map(m => m.opt));
    const candidates = this.options.filter(o => !shown.has(o));
    if (!candidates.length) return;

    const correct = candidates.find(o => o.isCorrect);
    let pick: GameOption;
    if (correct && (this.sinceCorrect >= 2 || Math.random() < 0.4)) {
      pick = correct;
    } else {
      const wrong = candidates.filter(o => !o.isCorrect);
      pick = wrong.length ? wrong[Math.floor(Math.random() * wrong.length)] : candidates[0];
    }
    this.sinceCorrect = pick.isCorrect ? 0 : this.sinceCorrect + 1;

    const mole = free[Math.floor(Math.random() * free.length)];
    mole.opt = pick;
    mole.state = 'rising';
    mole.p = 0;
    mole.stay = 2.3 / this.speedFactor;
    mole.good = false;
    mole.reveal = false;
  }

  // ---------- input ----------
  protected override onPointer(x: number, y: number): void {
    this.hammer = { x, y, t: 0.22 };
    for (let i = 0; i < this.moles.length; i++) {
      const m = this.moles[i];
      if (Math.abs(x - m.x) <= 62 && y >= m.y - 130 && y <= m.y + 22) {
        this.whack(i);
        return;
      }
    }
  }

  protected override onKey(key: string): boolean {
    const n = parseInt(key, 10);
    if (n >= 1 && n <= 6) {
      const m = this.moles[n - 1];
      this.hammer = { x: m.x, y: m.y - 40, t: 0.22 };
      this.whack(n - 1);
      return true;
    }
    return false;
  }

  private whack(i: number): void {
    const m = this.moles[i];
    if (this.locked || !m || !m.opt) return;
    if (!(m.state === 'rising' || m.state === 'up') || m.p < 0.35) return;

    m.state = 'hit';
    m.stay = 0.6;
    this.playSound('action');

    if (m.opt.isCorrect) {
      m.good = true;
      this.answerCorrect(m.x, m.y - 50);
    } else {
      this.answerWrong(m.x, m.y - 50);
      this.revealCorrect();
    }

    // Everyone else ducks back down
    this.moles.forEach(o => {
      if (o !== m && !o.reveal && (o.state === 'rising' || o.state === 'up')) {
        o.state = 'falling';
      }
    });
  }

  /** After a mistake, pop up the right answer (glowing) so the learner sees it. */
  private revealCorrect(): void {
    const correct = this.options.find(o => o.isCorrect);
    if (!correct) return;
    let mole = this.moles.find(m => m.opt === correct && m.state !== 'hidden' && m.state !== 'hit');
    if (!mole) {
      mole = this.moles.find(m => m.state === 'hidden');
      if (!mole) return;
      mole.opt = correct;
      mole.state = 'rising';
      mole.p = 0;
    }
    mole.reveal = true;
    mole.stay = 99;
  }

  // ---------- update ----------
  protected updateGame(dt: number): void {
    if (this.hammer) {
      this.hammer.t -= dt;
      if (this.hammer.t <= 0) this.hammer = null;
    }

    if (!this.locked) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        this.spawn();
        this.spawnTimer = (0.75 + Math.random() * 0.6) / this.speedFactor;
      }
    }

    for (const m of this.moles) {
      switch (m.state) {
        case 'rising':
          m.p = Math.min(1, m.p + dt * 4.5);
          if (m.p >= 1) m.state = 'up';
          break;
        case 'up':
          m.stay -= dt;
          if (m.stay <= 0) m.state = 'falling';
          break;
        case 'hit':
          m.stay -= dt;
          if (m.stay <= 0) m.state = 'falling';
          break;
        case 'falling':
          m.p = Math.max(0, m.p - dt * 4);
          if (m.p <= 0) {
            m.state = 'hidden';
            m.opt = null;
            m.reveal = false;
          }
          break;
      }
    }
  }

  // ---------- draw ----------
  protected drawGame(ctx: CanvasRenderingContext2D): void {
    const { W, H } = this;

    // Sky
    const sky = ctx.createLinearGradient(0, 0, 0, 140);
    sky.addColorStop(0, '#38bdf8');
    sky.addColorStop(1, '#bae6fd');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, 140);

    // Clouds
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    [[70, 46], [300, 32]].forEach(([cx, cy], i) => {
      const x = (cx + this.time * (8 + i * 4)) % (W + 120) - 60;
      ctx.beginPath();
      ctx.arc(x, cy, 18, 0, Math.PI * 2);
      ctx.arc(x + 20, cy - 8, 20, 0, Math.PI * 2);
      ctx.arc(x + 42, cy, 16, 0, Math.PI * 2);
      ctx.fill();
    });

    // Hills + fence
    ctx.fillStyle = '#86efac';
    ctx.beginPath();
    ctx.ellipse(110, 150, 180, 60, 0, Math.PI, 0);
    ctx.ellipse(360, 150, 160, 48, 0, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = '#a16207';
    for (let x = 8; x < W; x += 36) ctx.fillRect(x, 112, 8, 40);
    ctx.fillRect(0, 122, W, 6);
    ctx.fillRect(0, 138, W, 6);

    // Grass field
    const grass = ctx.createLinearGradient(0, 140, 0, H);
    grass.addColorStop(0, '#4ade80');
    grass.addColorStop(1, '#15803d');
    ctx.fillStyle = grass;
    ctx.fillRect(0, 150, W, H - 150);

    // Holes + moles (back row first)
    this.moles.forEach((m, i) => this.drawHoleAndMole(ctx, m, i));

    // Hammer swing
    if (this.hammer) this.drawHammer(ctx, this.hammer.x, this.hammer.y, this.hammer.t / 0.22);
  }

  private drawHoleAndMole(ctx: CanvasRenderingContext2D, m: Mole, idx: number): void {
    const { x, y } = m;

    // Dirt mound + hole
    ctx.fillStyle = '#92400e';
    ctx.beginPath();
    ctx.ellipse(x, y + 4, 64, 22, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1c1917';
    ctx.beginPath();
    ctx.ellipse(x, y, 52, 15, 0, 0, Math.PI * 2);
    ctx.fill();

    // Key number
    ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
    ctx.font = 'bold 12px "Times New Roman", Times, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(idx + 1), x, y + 34);

    if (m.state === 'hidden' || !m.opt) return;

    const p = this.easeOut(m.p);
    const top = y + 8 - 76 * p;

    // Mole (clipped by the hole)
    ctx.save();
    ctx.beginPath();
    ctx.rect(x - 70, y - 220, 140, 220);
    ctx.ellipse(x, y, 52, 15, 0, 0, Math.PI);
    ctx.clip();

    if (m.reveal || m.good) {
      ctx.shadowColor = '#facc15';
      ctx.shadowBlur = 24;
    }
    ctx.fillStyle = m.state === 'hit' && !m.good ? '#a16207' : '#8b5a2b';
    ctx.beginPath();
    ctx.roundRect(x - 34, top, 68, 90, [34, 34, 10, 10]);
    ctx.fill();
    ctx.shadowBlur = 0;

    // Belly
    ctx.fillStyle = '#d6a77a';
    ctx.beginPath();
    ctx.ellipse(x, top + 58, 22, 24, 0, 0, Math.PI * 2);
    ctx.fill();

    // Face
    const dizzy = m.state === 'hit' && !m.good;
    if (dizzy) {
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2.5;
      [-12, 12].forEach(ex => {
        ctx.beginPath();
        ctx.moveTo(x + ex - 5, top + 20);
        ctx.lineTo(x + ex + 5, top + 30);
        ctx.moveTo(x + ex + 5, top + 20);
        ctx.lineTo(x + ex - 5, top + 30);
        ctx.stroke();
      });
    } else {
      [-12, 12].forEach(ex => {
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.arc(x + ex, top + 25, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#0f172a';
        ctx.beginPath();
        ctx.arc(x + ex, top + 26, 3, 0, Math.PI * 2);
        ctx.fill();
      });
    }
    ctx.fillStyle = '#f472b6';
    ctx.beginPath();
    ctx.ellipse(x, top + 37, 7, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Dizzy stars
    if (dizzy) {
      ctx.fillStyle = '#facc15';
      for (let s = 0; s < 3; s++) {
        const a = this.time * 6 + s * 2.1;
        ctx.beginPath();
        ctx.arc(x + Math.cos(a) * 26, top - 4 + Math.sin(a) * 6, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Word sign above the head
    ctx.save();
    ctx.globalAlpha = Math.min(1, m.p * 1.4);
    const highlight = m.reveal || m.good;
    this.drawLabel(ctx, m.opt.text, x, top - 22, {
      maxWidth: 134,
      size: 17,
      fill: highlight ? '#fef9c3' : dizzy ? '#fee2e2' : '#ffffff',
      stroke: highlight ? '#facc15' : dizzy ? '#ef4444' : '#78350f'
    });
    ctx.restore();
  }

  private drawHammer(ctx: CanvasRenderingContext2D, x: number, y: number, t: number): void {
    // t goes 1 → 0: swing from raised to down
    const angle = -0.9 * t;
    ctx.save();
    ctx.translate(x + 26, y + 10);
    ctx.rotate(angle);
    ctx.fillStyle = '#a16207';
    ctx.fillRect(-4, -4, 8, 54);
    ctx.fillStyle = '#475569';
    ctx.beginPath();
    ctx.roundRect(-26, -22, 34, 22, 5);
    ctx.fill();
    ctx.restore();
  }

  private easeOut(t: number): number {
    return 1 - Math.pow(1 - t, 3);
  }
}

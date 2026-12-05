/**
 * Shared builder form for the "question → pick the right answer" arcade games:
 * Fish Catcher, Frog Jump and Whack-a-Word.
 *
 * Data shape: { speed: 'gentle' | 'normal' | 'fast', rounds: [{ question, options: [{ text, isCorrect }] }] }
 */

export interface RoundsGameFormConfig {
  key: string;          // unique prefix for radio names, e.g. 'fish'
  emoji: string;
  title: string;
  description: string;
  color: string;        // banner accent
  roundLabel: string;   // "Catch", "Pad", "Round"
  optionLabel: string;  // "Fish", "Lily Pad", "Mole"
  sample: { question: string; options: { text: string; isCorrect: boolean }[] };
}

export const ROUNDS_GAME_FORMS: Record<string, RoundsGameFormConfig> = {
  fish_catcher: {
    key: 'fish',
    emoji: '🎣',
    title: 'Fish Catcher',
    description: 'Fish swim across the sea carrying answer words. The player moves the boat and casts the hook to catch the fish with the correct answer.',
    color: '#0891b2',
    roundLabel: 'Catch',
    optionLabel: 'Fish',
    sample: {
      question: "Catch the Past Tense of 'Swim':",
      options: [
        { text: 'Swam', isCorrect: true },
        { text: 'Swimmed', isCorrect: false },
        { text: 'Swimming', isCorrect: false }
      ]
    }
  },
  frog_jump: {
    key: 'frog',
    emoji: '🐸',
    title: 'Frog Jump',
    description: 'Lily pads float on the river, each with an answer. The player jumps the frog onto the correct pad before the timer ends — wrong pads sink.',
    color: '#16a34a',
    roundLabel: 'Pad Jump',
    optionLabel: 'Lily Pad',
    sample: {
      question: "Jump to the Opposite of 'Hot':",
      options: [
        { text: 'Cold', isCorrect: true },
        { text: 'Warm', isCorrect: false },
        { text: 'Sunny', isCorrect: false }
      ]
    }
  },
  whack_word: {
    key: 'whack',
    emoji: '🔨',
    title: 'Whack-a-Word',
    description: 'Moles pop out of holes holding answer signs. The player whacks the mole with the correct answer and avoids the wrong ones.',
    color: '#d97706',
    roundLabel: 'Round',
    optionLabel: 'Mole',
    sample: {
      question: 'Whack the Adjective!',
      options: [
        { text: 'Happy', isCorrect: true },
        { text: 'Run', isCorrect: false },
        { text: 'Table', isCorrect: false }
      ]
    }
  }
};

export const ROUNDS_GAME_TYPES = Object.keys(ROUNDS_GAME_FORMS);

/** Fills in default rounds/speed for a rounds game if missing. */
export function ensureRoundsGameData(type: string, data: any): void {
  const cfg = ROUNDS_GAME_FORMS[type];
  if (!cfg) return;
  if (!Array.isArray(data.rounds) || data.rounds.length === 0) {
    data.rounds = [JSON.parse(JSON.stringify(cfg.sample))];
  }
  if (!['gentle', 'normal', 'fast'].includes(data.speed)) {
    data.speed = 'normal';
  }
}

const esc = (v: any) => String(v ?? '')
  .replace(/&/g, '&amp;')
  .replace(/"/g, '&quot;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;');

export function renderRoundsGameForm(
  type: string,
  parent: HTMLDivElement,
  data: any,
  renderExplanationInput: (parent: HTMLDivElement, data: any) => void
): void {
  const cfg = ROUNDS_GAME_FORMS[type];
  if (!cfg) return;
  ensureRoundsGameData(type, data);
  // Unique radio group names so two forms on one page never clash
  const uid = `${cfg.key}-${Math.random().toString(36).slice(2, 8)}`;

  // 1. Info banner
  const info = document.createElement('div');
  info.style.marginBottom = '1.25rem';
  info.innerHTML = `
    <div style="background: ${cfg.color}1a; border-left: 4px solid ${cfg.color}; padding: 0.85rem 1rem; border-radius: 0.5rem; color: #1e293b; font-size: 0.9rem;">
      <strong>${cfg.emoji} ${cfg.title}:</strong> ${cfg.description}
    </div>
  `;
  parent.appendChild(info);

  // 2. Speed
  const speedGroup = document.createElement('div');
  speedGroup.classList.add('activity-form-group');
  speedGroup.style.marginBottom = '1.25rem';
  speedGroup.innerHTML = `
    <label class="activity-editor-label" style="display: block; font-weight: 600; margin-bottom: 0.4rem; color: #334155;">Game Pace</label>
    <div style="display: flex; gap: 1rem; flex-wrap: wrap;">
      ${[['gentle', 'Gentle (Beginner)'], ['normal', 'Normal (Balanced)'], ['fast', 'Fast (Challenging)']].map(([v, l]) => `
        <label style="display: flex; align-items: center; gap: 0.4rem; font-size: 0.9rem; cursor: pointer;">
          <input type="radio" name="${uid}-speed" value="${v}" ${data.speed === v ? 'checked' : ''}> ${l}
        </label>`).join('')}
    </div>
  `;
  speedGroup.querySelectorAll(`input[name="${uid}-speed"]`).forEach(radio => {
    radio.addEventListener('change', (e: any) => { data.speed = e.target.value; });
  });
  parent.appendChild(speedGroup);

  // 3. Rounds
  const roundsGroup = document.createElement('div');
  roundsGroup.classList.add('activity-form-group');
  roundsGroup.style.marginBottom = '1rem';

  const roundsLabel = document.createElement('label');
  roundsLabel.classList.add('activity-editor-label');
  roundsLabel.style.fontWeight = '600';
  roundsLabel.style.display = 'block';
  roundsLabel.style.marginBottom = '0.5rem';
  roundsLabel.textContent = 'Questions (2–4 answers each, mark one correct)';
  roundsGroup.appendChild(roundsLabel);

  const list = document.createElement('div');
  roundsGroup.appendChild(list);

  const inputStyle = 'width: 100%; border: 1px solid #cbd5e1; border-radius: 0.375rem; padding: 0.4rem 0.6rem; font-size: 0.88rem;';

  const renderRounds = () => {
    list.innerHTML = '';

    data.rounds.forEach((round: any, rIdx: number) => {
      if (!Array.isArray(round.options) || round.options.length < 2) {
        round.options = [
          { text: round.options?.[0]?.text || '', isCorrect: true },
          { text: round.options?.[1]?.text || '', isCorrect: false }
        ];
      }
      if (round.options.length > 4) round.options = round.options.slice(0, 4);
      if (!round.options.some((o: any) => o.isCorrect)) round.options[0].isCorrect = true;

      const card = document.createElement('div');
      card.style.cssText = 'background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 0.75rem; padding: 1rem; margin-bottom: 1rem; box-shadow: 0 1px 3px rgba(0,0,0,0.05);';

      const optionsHtml = round.options.map((opt: any, oIdx: number) => `
        <div style="background: #fff; border: 1px solid #cbd5e1; border-radius: 0.5rem; padding: 0.55rem;">
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.3rem;">
            <span style="font-size: 0.72rem; font-weight: 700; color: ${cfg.color}; text-transform: uppercase;">${cfg.optionLabel} ${oIdx + 1}</span>
            <span style="display: flex; align-items: center; gap: 0.6rem;">
              <label style="font-size: 0.75rem; display: flex; align-items: center; gap: 0.25rem; cursor: pointer; color: #16a34a; font-weight: 600;">
                <input type="radio" name="${uid}-correct-${rIdx}" value="${oIdx}" ${opt.isCorrect ? 'checked' : ''}> Correct
              </label>
              ${round.options.length > 2 ? `<button type="button" class="del-opt-btn" data-idx="${oIdx}" title="Remove answer" style="background: none; border: none; color: #ef4444; font-weight: 700; cursor: pointer; padding: 0 0.2rem;">&times;</button>` : ''}
            </span>
          </div>
          <input type="text" class="opt-input" data-idx="${oIdx}" style="${inputStyle}" placeholder="Answer text" value="${esc(opt.text)}">
        </div>
      `).join('');

      card.innerHTML = `
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.75rem;">
          <span style="font-weight: 700; color: #1e293b; font-size: 0.95rem;">${cfg.emoji} ${cfg.roundLabel} #${rIdx + 1}</span>
          <button type="button" class="del-round-btn" style="background: none; border: none; color: #ef4444; font-size: 0.85rem; font-weight: 600; cursor: pointer; display: ${data.rounds.length > 1 ? 'inline-block' : 'none'};">
            &times; Remove
          </button>
        </div>
        <div style="margin-bottom: 0.75rem;">
          <label style="font-size: 0.8rem; font-weight: 600; color: #64748b; display: block; margin-bottom: 0.25rem;">Question / Clue</label>
          <input type="text" class="round-question-input" style="${inputStyle}" placeholder="e.g. ${esc(cfg.sample.question)}" value="${esc(round.question)}">
        </div>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.6rem;">${optionsHtml}</div>
        ${round.options.length < 4 ? `
          <button type="button" class="add-opt-btn" style="margin-top: 0.6rem; background: none; border: 1px dashed ${cfg.color}; color: ${cfg.color}; border-radius: 0.4rem; padding: 0.3rem 0.8rem; font-size: 0.8rem; font-weight: 600; cursor: pointer;">
            + Add Answer
          </button>` : ''}
      `;

      (card.querySelector('.round-question-input') as HTMLInputElement)
        .addEventListener('input', (e: any) => { round.question = e.target.value; });

      card.querySelectorAll('.opt-input').forEach((inp: any) => {
        inp.addEventListener('input', (e: any) => {
          round.options[Number(inp.dataset.idx)].text = e.target.value;
        });
      });

      card.querySelectorAll(`input[name="${uid}-correct-${rIdx}"]`).forEach((r: any) => {
        r.addEventListener('change', (e: any) => {
          const chosen = Number(e.target.value);
          round.options.forEach((o: any, i: number) => { o.isCorrect = i === chosen; });
        });
      });

      card.querySelectorAll('.del-opt-btn').forEach((btn: any) => {
        btn.addEventListener('click', () => {
          const idx = Number(btn.dataset.idx);
          const wasCorrect = round.options[idx]?.isCorrect;
          round.options.splice(idx, 1);
          if (wasCorrect && round.options.length) round.options[0].isCorrect = true;
          renderRounds();
        });
      });

      card.querySelector('.add-opt-btn')?.addEventListener('click', () => {
        round.options.push({ text: '', isCorrect: false });
        renderRounds();
      });

      card.querySelector('.del-round-btn')?.addEventListener('click', () => {
        if (data.rounds.length > 1) {
          data.rounds.splice(rIdx, 1);
          renderRounds();
        }
      });

      list.appendChild(card);
    });
  };

  renderRounds();

  const addBtn = document.createElement('button');
  addBtn.type = 'button';
  addBtn.style.cssText = 'padding: 0.5rem 1rem; background: #f1f5f9; border: 1px dashed #94a3b8; border-radius: 0.5rem; color: #334155; font-weight: 600; cursor: pointer; width: 100%; margin-bottom: 1.25rem;';
  addBtn.textContent = `+ Add Another Question`;
  addBtn.addEventListener('click', () => {
    data.rounds.push({
      question: '',
      options: [
        { text: '', isCorrect: true },
        { text: '', isCorrect: false },
        { text: '', isCorrect: false }
      ]
    });
    renderRounds();
  });
  roundsGroup.appendChild(addBtn);
  parent.appendChild(roundsGroup);

  // 4. Explanation
  renderExplanationInput(parent, data);
}

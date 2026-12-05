/**
 * EditorJS Activity Block Builder Plugin
 * 
 * Provides interactive form builders directly inside the lesson editor to configure low-stakes practices.
 */
import { CrosswordGenerator } from '../services/crossword-generator.service';
import { ACTIVITY_BLOCK_STYLES } from './activity-block/styles';
import { environment } from '../../environments/environment';

// Import modular sub-forms
import { renderMCQForm } from './activity-block/forms/mcq';
import { renderBlanksForm } from './activity-block/forms/fill-blanks';
import { renderFlashcardForm } from './activity-block/forms/flashcard';
import { renderMatchForm } from './activity-block/forms/match';
import { renderCrosswordForm } from './activity-block/forms/crossword';
import { renderWordArrangeForm } from './activity-block/forms/word-arrange';
import { renderSpeakingForm } from './activity-block/forms/speaking';
import { renderRolePlayForm } from './activity-block/forms/role-play';
import { renderSequencingForm } from './activity-block/forms/sequencing';
import { renderPartsOfSpeechForm } from './activity-block/forms/parts-of-speech';
import { renderMindMapForm } from './activity-block/forms/mind-map';
import { renderWritingForm } from './activity-block/forms/writing';
import { renderCarRacerForm } from './activity-block/forms/car-racer';
import { renderWordNinjaForm } from './activity-block/forms/word-ninja';
import { renderFlappyWordForm } from './activity-block/forms/flappy-word';
import { renderSpaceDefenderForm } from './activity-block/forms/space-defender';
import { renderBalloonPopForm } from './activity-block/forms/balloon-pop';
import { renderRoundsGameForm, ROUNDS_GAME_FORMS, ROUNDS_GAME_TYPES } from './activity-block/forms/rounds-game';

export class ActivityBlock {
  private data: any;
  private api: any;
  private readOnly: boolean;
  private container: HTMLDivElement | null = null;
  private inlineEdit: boolean;

  static get toolbox() {
    return {
      title: 'Interactive Activity',
      icon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><line x1="9" y1="9" x2="15" y2="15"></line><line x1="15" y1="9" x2="9" y2="15"></line></svg>`
    };
  }

  constructor({ data, api, readOnly, inlineEdit }: any) {
    let type = data?.type || 'mcq';
    if (type === 'cloud_match') {
      type = 'match';
    }

    this.data = {
      type,
      activityReferenceId: data?.activityReferenceId || null,
      activityReferenceTitle: data?.activityReferenceTitle || '',
      activityReferenceType: data?.activityReferenceType || '',
      question: data?.question || '',
      // Accept both isCorrect and is_correct so existing activities keep their correct answer when edited
      options: Array.isArray(data?.options)
        ? data.options.map((opt: any) => ({ ...opt, isCorrect: !!(opt.isCorrect ?? opt.is_correct) }))
        : [
          { text: '', isCorrect: true },
          { text: '', isCorrect: false }
        ],
      audioText: data?.audioText || '',
      text: data?.text || '',
      front: data?.front || '',
      back: data?.back || '',
      audioUrl: data?.audioUrl || '',
      pairs: data?.pairs || [
        { left: '', leftImage: '', leftAudio: '', right: '', rightImage: '', rightAudio: '', result: '' }
      ],
      gridSize: data?.gridSize || 10,
      words: data?.words || [
        { word: '', clue: '', row: 1, col: 1, direction: 'across' }
      ],
      theme: data?.theme || (data?.isCloud ? 'cloud' : 'standard'),
      allowDragDrop: !!(data?.allowDragDrop ?? (data?.matchMode !== 'click_match')),
      allowClickMatch: !!(data?.allowClickMatch ?? (data?.matchMode !== 'drag_drop')),
      enableAudio: !!(data?.enableAudio ?? false),
      explanation: data?.explanation || '',

      // New properties for LSRW activity types
      imageUrl: data?.imageUrl || data?.media_url || '',
      targetText: data?.targetText || '',
      dialogue: data?.dialogue || [
        { role: 'system', name: 'Interviewer', text: '' },
        { role: 'student', name: 'Student', text: '' }
      ],
      events: data?.events || ['', '', ''],
      parts: data?.parts || [
        { word: '', tag: 'Noun' }
      ],
      nodes: data?.nodes || [
        { id: 'root', label: 'Main Idea', isPlaceholder: false, parentId: '' },
        { id: 'branch1', label: '', isPlaceholder: true, parentId: 'root' },
        { id: 'leaf1', label: '', isPlaceholder: true, parentId: 'branch1' }
      ],
      starterText: data?.starterText || '',
      modelAnswer: data?.modelAnswer || '',
      minWords: data?.minWords || 1,
      maxWords: data?.maxWords || 1000
    };
    this.api = api;
    this.readOnly = readOnly;
    this.inlineEdit = !!inlineEdit;
  }

  render(): HTMLElement {
    // Add CSS styles inline to keep it self-contained
    const styleId = 'editorjs-activity-block-styles';
    if (!document.getElementById(styleId)) {
      const style = document.createElement('style');
      style.id = styleId;
      style.textContent = ACTIVITY_BLOCK_STYLES;
      document.head.appendChild(style);
    }

    const wrapper = document.createElement('div');
    wrapper.classList.add('editorjs-activity-block');

    this.container = wrapper as HTMLDivElement;
    if (this.inlineEdit) {
      this.renderInlineForm();
    } else {
      this.updatePreview();
    }

    return wrapper;
  }

  private renderInlineForm(): void {
    if (!this.container) return;
    this.container.innerHTML = '';

    const formWrapper = document.createElement('div');
    formWrapper.classList.add('activity-inline-form');

    const type = this.data.type;
    if (type === 'mcq') {
      renderMCQForm(formWrapper, this.data, this.api, this.renderExplanationInput.bind(this));
    } else if (type === 'fill_blanks') {
      renderBlanksForm(formWrapper, this.data, this.renderExplanationInput.bind(this));
    } else if (type === 'flashcard') {
      renderFlashcardForm(formWrapper, this.data);
    } else if (type === 'match') {
      renderMatchForm(formWrapper, this.data, this.renderExplanationInput.bind(this));
    } else if (type === 'crossword') {
      renderCrosswordForm(formWrapper, this.data, this.renderExplanationInput.bind(this));
    } else if (type === 'word_arrange') {
      renderWordArrangeForm(formWrapper, this.data, this.renderExplanationInput.bind(this));
    } else if (type === 'speaking') {
      renderSpeakingForm(formWrapper, this.data, this.renderExplanationInput.bind(this));
    } else if (type === 'role_play') {
      renderRolePlayForm(formWrapper, this.data, this.renderExplanationInput.bind(this));
    } else if (type === 'sequencing') {
      renderSequencingForm(formWrapper, this.data, this.renderExplanationInput.bind(this));
    } else if (type === 'parts_of_speech') {
      renderPartsOfSpeechForm(formWrapper, this.data, this.renderExplanationInput.bind(this));
    } else if (type === 'mind_map') {
      renderMindMapForm(formWrapper, this.data, this.renderExplanationInput.bind(this));
    } else if (type === 'writing') {
      renderWritingForm(formWrapper, this.data, this.renderExplanationInput.bind(this));
    } else if (type === 'car_racer') {
      renderCarRacerForm(formWrapper, this.data, this.renderExplanationInput.bind(this));
    } else if (type === 'word_ninja') {
      renderWordNinjaForm(formWrapper, this.data, this.renderExplanationInput.bind(this));
    } else if (type === 'flappy_word') {
      renderFlappyWordForm(formWrapper, this.data, this.renderExplanationInput.bind(this));
    } else if (type === 'space_defender') {
      renderSpaceDefenderForm(formWrapper, this.data, this.renderExplanationInput.bind(this));
    } else if (type === 'balloon_pop') {
      renderBalloonPopForm(formWrapper, this.data, this.renderExplanationInput.bind(this));
    } else if (ROUNDS_GAME_TYPES.includes(type)) {
      renderRoundsGameForm(type, formWrapper, this.data, this.renderExplanationInput.bind(this));
    }

    this.container.appendChild(formWrapper);
  }

  private getPreviewDetails() {
    const type = this.data.type;
    let typeLabel = 'Activity';
    let icon = 'bi-controller';
    let details = '';

    if (type === 'activity_reference') {
      typeLabel = `Linked ${this.data.activityReferenceType ? this.data.activityReferenceType.toUpperCase() : 'Activity'}`;
      icon = 'bi-link-45deg';
      details = `Linked to Activity: "${this.data.activityReferenceTitle || ''}" (ID: ${this.data.activityReferenceId})`;
      return { typeLabel, icon, details };
    }

    switch (type) {
      case 'mcq':
        typeLabel = 'Multiple Choice';
        icon = 'bi-record-circle';
        details = `Question: "${this.data.question || '(No Question)'}" | Options: ${this.data.options?.length || 0}`;
        break;
      case 'fill_blanks':
        typeLabel = 'Fill in the Blanks';
        icon = 'bi-input-cursor-text';
        details = `Text: "${this.data.text || '(No Text)'}"`;
        break;
      case 'flashcard':
        typeLabel = '3D Flashcard';
        icon = 'bi-square-half';
        details = `Front: "${this.data.front || ''}" | Back: "${this.data.back || ''}"`;
        break;
      case 'match':
        typeLabel = 'Match It';
        icon = 'bi-puzzle';
        details = `Pairs: ${this.data.pairs?.length || 0} | Theme: ${this.data.theme || 'standard'}`;
        break;
      case 'crossword':
        typeLabel = 'Crossword Puzzle';
        icon = 'bi-grid-3x3';
        details = `Words: ${this.data.words?.length || 0} | Grid: ${this.data.gridSize}x${this.data.gridSize}`;
        break;
      case 'word_arrange':
        typeLabel = 'Word Arrangement';
        icon = 'bi-sort-alpha-down';
        details = `Sentence: "${this.data.text || ''}"`;
        break;
      case 'speaking':
        typeLabel = 'Speaking Practice';
        icon = 'bi-mic';
        details = `Target: "${this.data.targetText || ''}"`;
        break;
      case 'role_play':
        typeLabel = 'Role Play Conversation';
        icon = 'bi-chat-quote';
        details = `Dialogue: ${this.data.dialogue?.length || 0} lines`;
        break;
      case 'sequencing':
        typeLabel = 'Sequencing (Ordering)';
        icon = 'bi-list-ol';
        details = `Events: ${this.data.events?.length || 0}`;
        break;
      case 'parts_of_speech':
        typeLabel = 'Parts of Speech Tagger';
        icon = 'bi-tags';
        details = `Sentence: "${this.data.text || ''}" | Tagged: ${this.data.parts?.length || 0}`;
        break;
      case 'mind_map':
        typeLabel = 'Mind Mapping Diagram';
        icon = 'bi-diagram-3';
        details = `Nodes: ${this.data.nodes?.length || 0}`;
        break;
      case 'writing':
        typeLabel = 'Writing Practice';
        icon = 'bi-pencil-square';
        details = `Prompt: "${this.data.text || ''}"`;
        break;
      case 'car_racer':
        typeLabel = '3-Lane Highway Racer';
        icon = 'bi-speedometer2';
        details = `Waves: ${this.data.rounds?.length || 1} | Speed: ${this.data.speed || 'normal'}`;
        break;
      case 'word_ninja':
        typeLabel = 'Word Ninja Slicer';
        icon = 'bi-scissors';
        details = `Targets: ${this.data.correctWords?.length || 0} | Distractors: ${this.data.wrongWords?.length || 0}`;
        break;
      case 'flappy_word':
        typeLabel = 'Flappy Word Flight';
        icon = 'bi-feather';
        details = `Gates: ${this.data.waves?.length || 1} | Pace: ${this.data.speed || 'normal'}`;
        break;
      case 'space_defender':
        typeLabel = 'Space Word Defender';
        icon = 'bi-rocket-takeoff';
        details = `Sectors: ${this.data.challenges?.length || 1} | Pace: ${this.data.speed || 'normal'}`;
        break;
      case 'balloon_pop':
        typeLabel = 'Balloon Word Pop';
        icon = 'bi-balloon';
        details = `Targets: ${this.data.correctWords?.length || 0} | Distractors: ${this.data.wrongWords?.length || 0}`;
        break;
      case 'fish_catcher':
      case 'frog_jump':
      case 'whack_word':
        typeLabel = ROUNDS_GAME_FORMS[type].title;
        icon = type === 'fish_catcher' ? 'bi-water' : type === 'frog_jump' ? 'bi-flower1' : 'bi-hammer';
        details = `Questions: ${this.data.rounds?.length || 1} | Pace: ${this.data.speed || 'normal'}`;
        break;
    }
    return { typeLabel, icon, details };
  }

  private updatePreview(): void {
    if (!this.container) return;
    this.container.innerHTML = '';

    const { typeLabel, icon, details } = this.getPreviewDetails();

    const previewCard = document.createElement('div');
    previewCard.classList.add('activity-preview-card');
    previewCard.innerHTML = `
      <div class="activity-preview-header">
        <div class="activity-preview-badge">
          <span class="badge-icon"><i class="bi ${icon}"></i></span>
          <span class="badge-text">${typeLabel}</span>
        </div>
        <button class="activity-preview-edit-btn" type="button" title="Edit Activity">
          <i class="bi bi-pencil-square"></i>
        </button>
      </div>
      <div class="activity-preview-body">
        <h4 class="activity-preview-title">Configuration Summary</h4>
        <div class="activity-preview-desc" title="${details.replace(/"/g, '&quot;')}">${details}</div>
      </div>
    `;

    const editBtn = previewCard.querySelector('.activity-preview-edit-btn') as HTMLButtonElement;
    editBtn.addEventListener('click', () => {
      this.openModal();
    });

    this.container.appendChild(previewCard);
  }

  private openModal(): void {
    const tempData = JSON.parse(JSON.stringify(this.data));

    const modalOverlay = document.createElement('div');
    modalOverlay.classList.add('activity-modal-overlay');

    modalOverlay.innerHTML = `
      <div class="activity-modal-content">
        <div class="activity-modal-header">
          <h3 style="margin: 0; font-size: 1.2rem; font-weight: 700; color: #0f172a;">Configure Activity</h3>
          <button class="activity-modal-close-x" style="background: none; border: none; font-size: 1.5rem; color: #64748b; cursor: pointer; padding: 0.25rem;">&times;</button>
        </div>
        <div class="activity-modal-body">
          <div class="activity-form-group" style="margin-bottom: 1.25rem;">
            <label class="activity-editor-label">Import Saved Activity</label>
            <select class="activity-editor-select modal-import-activity-select" style="border: 1px solid #cbd5e1; border-radius: 6px; padding: 0.5rem 0.75rem; width: 100%; outline: none; background-color: #f8fafc;">
              <option value="">-- Choose a pre-made activity to import --</option>
            </select>
          </div>
          <div style="display: flex; align-items: center; justify-content: center; margin-bottom: 1.25rem; color: #94a3b8; font-weight: 600; font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.05em; position: relative;">
            <span style="background: white; padding: 0 10px; z-index: 1;">Or Configure from Scratch</span>
            <hr style="position: absolute; width: 100%; border: 0.5px solid #e2e8f0; margin: 0; z-index: 0;" />
          </div>

          <label class="activity-editor-label">Practice Activity Type</label>
          <select class="activity-editor-select modal-activity-select">
            <option value="mcq" ${tempData.type === 'mcq' ? 'selected' : ''}>Multiple Choice Question (MCQ)</option>
            <option value="fill_blanks" ${tempData.type === 'fill_blanks' ? 'selected' : ''}>Fill in the Blanks</option>
            <option value="flashcard" ${tempData.type === 'flashcard' ? 'selected' : ''}>3D Vocabulary Flashcard</option>
            <option value="match" ${tempData.type === 'match' ? 'selected' : ''}>Match It</option>
            <option value="crossword" ${tempData.type === 'crossword' ? 'selected' : ''}>Dynamic Crossword Puzzle</option>
            <option value="word_arrange" ${tempData.type === 'word_arrange' ? 'selected' : ''}>Word Arrangement</option>
            <option value="speaking" ${tempData.type === 'speaking' ? 'selected' : ''}>Speaking (Voice Record)</option>
            <option value="role_play" ${tempData.type === 'role_play' ? 'selected' : ''}>Role Play Conversation Dialogue</option>
            <option value="sequencing" ${tempData.type === 'sequencing' ? 'selected' : ''}>Sequencing (Event Ordering)</option>
            <option value="parts_of_speech" ${tempData.type === 'parts_of_speech' ? 'selected' : ''}>Parts of Speech Tagger</option>
            <option value="mind_map" ${tempData.type === 'mind_map' ? 'selected' : ''}>Mind Mapping Diagram</option>
            <option value="writing" ${tempData.type === 'writing' ? 'selected' : ''}>Paragraph / Story Writing</option>
            <option value="car_racer" ${tempData.type === 'car_racer' ? 'selected' : ''}>🏎️ 3-Lane Highway Racer (Car Game)</option>
            <option value="word_ninja" ${tempData.type === 'word_ninja' ? 'selected' : ''}>⚔️ Word Ninja (Word Slicer Game)</option>
            <option value="flappy_word" ${tempData.type === 'flappy_word' ? 'selected' : ''}>🕊️ Flappy Word (Sky Flight Game)</option>
            <option value="space_defender" ${tempData.type === 'space_defender' ? 'selected' : ''}>🚀 Space Word Defender (Galaxy Shooter)</option>
            <option value="balloon_pop" ${tempData.type === 'balloon_pop' ? 'selected' : ''}>🎈 Balloon Word Pop (Sky Tap Game)</option>
            <option value="fish_catcher" ${tempData.type === 'fish_catcher' ? 'selected' : ''}>🎣 Fish Catcher (Sea Fishing Game)</option>
            <option value="frog_jump" ${tempData.type === 'frog_jump' ? 'selected' : ''}>🐸 Frog Jump (Lily Pad Game)</option>
            <option value="whack_word" ${tempData.type === 'whack_word' ? 'selected' : ''}>🔨 Whack-a-Word (Mole Tap Game)</option>
          </select>
          <div class="modal-form-container"></div>
        </div>
        <div class="activity-modal-footer">
          <button class="activity-btn activity-modal-cancel" style="background: #e2e8f0; color: #334155;">Cancel</button>
          <button class="activity-btn activity-btn-primary activity-modal-save">Save Changes</button>
        </div>
      </div>
    `;

    document.body.appendChild(modalOverlay);

    // Fetch and populate pre-made activities from Activity Builder
    const token = localStorage.getItem('auth_token');
    const tenantCode = localStorage.getItem('tenant_code');
    const headers: any = {};
    if (token) headers['Authorization'] = `Bearer ${token}`;
    if (tenantCode) headers['X-Tenant-Code'] = tenantCode;

    fetch(`${environment.apiUrl}/activities`, { headers })
      .then(res => res.json())
      .then((activities: any[]) => {
        const importSelect = modalOverlay.querySelector('.modal-import-activity-select') as HTMLSelectElement;
        if (!importSelect || !Array.isArray(activities)) return;
        activities.forEach((act: any) => {
          const opt = document.createElement('option');
          opt.value = act.id.toString();
          opt.textContent = `${act.title} (${act.type.toUpperCase()})`;
          if (tempData.type === 'activity_reference' && tempData.activityReferenceId === act.id) {
            opt.selected = true;
          }
          importSelect.appendChild(opt);
        });

        // Listen for selections
        importSelect.addEventListener('change', (e: any) => {
          const selectedId = e.target.value;
          if (!selectedId) {
            // Unlink if they select the empty option
            tempData.type = 'mcq';
            tempData.activityReferenceId = null;
            tempData.activityReferenceTitle = '';
            tempData.activityReferenceType = '';
            renderForm();
            return;
          }
          const selectedAct = activities.find(a => a.id.toString() === selectedId);
          if (selectedAct) {
            tempData.type = 'activity_reference';
            tempData.activityReferenceId = selectedAct.id;
            tempData.activityReferenceTitle = selectedAct.title;
            tempData.activityReferenceType = selectedAct.type;
            
            renderForm();
          }
        });
      })
      .catch(err => console.error('Failed to load activities', err));

    const closeX = modalOverlay.querySelector('.activity-modal-close-x') as HTMLButtonElement;
    const cancelBtn = modalOverlay.querySelector('.activity-modal-cancel') as HTMLButtonElement;
    const saveBtn = modalOverlay.querySelector('.activity-modal-save') as HTMLButtonElement;
    const typeSelect = modalOverlay.querySelector('.modal-activity-select') as HTMLSelectElement;
    const formContainer = modalOverlay.querySelector('.modal-form-container') as HTMLDivElement;

    const renderForm = () => {
      formContainer.innerHTML = '';
      
      if (tempData.type === 'activity_reference') {
        const linkCard = document.createElement('div');
        linkCard.style.cssText = 'background: #f0fdf4; border: 1px solid #bbf7d0; color: #166534; padding: 1.25rem; border-radius: 8px; margin-top: 1rem; display: flex; flex-direction: column; gap: 0.5rem;';
        linkCard.innerHTML = `
          <div style="display: flex; align-items: center; font-weight: 700; font-size: 1rem; color: #15803d;">
            <i class="bi bi-link-45deg" style="font-size: 1.5rem; margin-right: 0.5rem;"></i>
            Linked to Saved Activity
          </div>
          <div style="margin-top: 0.5rem; font-size: 0.9rem;">
            <strong>Title:</strong> ${tempData.activityReferenceTitle || 'Untitled'}
          </div>
          <div style="font-size: 0.9rem;">
            <strong>Type:</strong> ${tempData.activityReferenceType ? tempData.activityReferenceType.toUpperCase() : 'N/A'}
          </div>
          <div style="font-size: 0.8rem; color: #166534; opacity: 0.85; margin-top: 0.25rem;">
            Updates made in the Activity Builder will automatically reflect in the course player!
          </div>
          <button type="button" class="activity-btn btn-unlink-activity" style="background: white; border: 1px solid #cbd5e1; border-radius: 6px; padding: 0.35rem 0.75rem; font-size: 0.8rem; color: #475569; cursor: pointer; align-self: flex-start; margin-top: 0.75rem; font-weight: 600; display: inline-flex; align-items: center; gap: 0.25rem;">
            <i class="bi bi-x-circle"></i> Unlink and Edit Manually
          </button>
        `;
        formContainer.appendChild(linkCard);
        
        typeSelect.style.display = 'none';
        const typeLabel = typeSelect.previousElementSibling as HTMLElement;
        if (typeLabel) typeLabel.style.display = 'none';
        
        const unlinkBtn = linkCard.querySelector('.btn-unlink-activity') as HTMLButtonElement;
        unlinkBtn.addEventListener('click', () => {
          tempData.type = tempData.activityReferenceType || 'mcq';
          tempData.activityReferenceId = null;
          tempData.activityReferenceTitle = '';
          tempData.activityReferenceType = '';
          
          typeSelect.value = tempData.type;
          typeSelect.style.display = '';
          if (typeLabel) typeLabel.style.display = '';
          const importSelect = modalOverlay.querySelector('.modal-import-activity-select') as HTMLSelectElement;
          if (importSelect) importSelect.value = '';
          
          renderForm();
        });
        return;
      }

      typeSelect.style.display = '';
      const normalTypeLabel = typeSelect.previousElementSibling as HTMLElement;
      if (normalTypeLabel) normalTypeLabel.style.display = '';

      const type = tempData.type;
      if (type === 'mcq') {
        renderMCQForm(formContainer, tempData, this.api, this.renderExplanationInput);
      } else if (type === 'fill_blanks') {
        renderBlanksForm(formContainer, tempData, this.renderExplanationInput);
      } else if (type === 'flashcard') {
        renderFlashcardForm(formContainer, tempData);
      } else if (type === 'match') {
        renderMatchForm(formContainer, tempData, this.renderExplanationInput);
      } else if (type === 'crossword') {
        renderCrosswordForm(formContainer, tempData, this.renderExplanationInput);
      } else if (type === 'word_arrange') {
        renderWordArrangeForm(formContainer, tempData, this.renderExplanationInput);
      } else if (type === 'speaking') {
        renderSpeakingForm(formContainer, tempData, this.renderExplanationInput);
      } else if (type === 'role_play') {
        renderRolePlayForm(formContainer, tempData, this.renderExplanationInput);
      } else if (type === 'sequencing') {
        renderSequencingForm(formContainer, tempData, this.renderExplanationInput);
      } else if (type === 'parts_of_speech') {
        renderPartsOfSpeechForm(formContainer, tempData, this.renderExplanationInput);
      } else if (type === 'mind_map') {
        renderMindMapForm(formContainer, tempData, this.renderExplanationInput);
      } else if (type === 'writing') {
        renderWritingForm(formContainer, tempData, this.renderExplanationInput);
      } else if (type === 'car_racer') {
        renderCarRacerForm(formContainer, tempData, this.renderExplanationInput);
      } else if (type === 'word_ninja') {
        renderWordNinjaForm(formContainer, tempData, this.renderExplanationInput);
      } else if (type === 'flappy_word') {
        renderFlappyWordForm(formContainer, tempData, this.renderExplanationInput);
      } else if (type === 'space_defender') {
        renderSpaceDefenderForm(formContainer, tempData, this.renderExplanationInput);
      } else if (type === 'balloon_pop') {
        renderBalloonPopForm(formContainer, tempData, this.renderExplanationInput);
      } else if (ROUNDS_GAME_TYPES.includes(type)) {
        renderRoundsGameForm(type, formContainer, tempData, this.renderExplanationInput);
      }
    };

    renderForm();

    typeSelect.addEventListener('change', (e: any) => {
      tempData.type = e.target.value;
      if (tempData.type === 'mcq' && !tempData.options) {
        tempData.options = [{ text: '', isCorrect: true }, { text: '', isCorrect: false }];
      }
      if (tempData.type === 'match' && !tempData.pairs) {
        tempData.pairs = [{ left: '', right: '', rightImage: '' }];
      }
      if (tempData.type === 'crossword' && !tempData.words) {
        tempData.words = [{ word: '', clue: '', row: 1, col: 1, direction: 'across' }];
      }
      if (tempData.type === 'role_play' && !tempData.dialogue) {
        tempData.dialogue = [{ role: 'system', name: 'Interviewer', text: '' }, { role: 'student', name: 'Student', text: '' }];
      }
      if (tempData.type === 'sequencing' && !tempData.events) {
        tempData.events = ['', '', ''];
      }
      if (tempData.type === 'parts_of_speech' && !tempData.parts) {
        tempData.parts = [{ word: '', tag: 'Noun' }];
      }
      if (tempData.type === 'mind_map' && !tempData.nodes) {
        tempData.nodes = [
          { id: 'root', label: 'Main Idea', isPlaceholder: false, parentId: '' },
          { id: 'branch1', label: '', isPlaceholder: true, parentId: 'root' },
          { id: 'leaf1', label: '', isPlaceholder: true, parentId: 'branch1' }
        ];
      }
      if (tempData.type === 'car_racer' && !tempData.rounds) {
        tempData.rounds = [{
          question: 'Choose the Past Tense of "Drive":',
          options: [
            { text: 'Drove', isCorrect: true },
            { text: 'Drived', isCorrect: false },
            { text: 'Driven', isCorrect: false }
          ]
        }];
        tempData.speed = 'normal';
      }
      if (tempData.type === 'word_ninja' && !tempData.correctWords) {
        tempData.question = 'Slice all Adjectives!';
        tempData.correctWords = ['Brave', 'Gentle', 'Bright', 'Honest', 'Swift', 'Happy'];
        tempData.wrongWords = ['Run', 'Eat', 'Quickly', 'Table', 'Sleep', 'Loudly'];
        tempData.speed = 'normal';
      }
      if (tempData.type === 'flappy_word' && !tempData.waves) {
        tempData.waves = [
          {
            question: "Fly to the Past Tense of 'Sing':",
            topOption: { text: 'Sang', isCorrect: true },
            bottomOption: { text: 'Singed', isCorrect: false }
          }
        ];
        tempData.speed = 'normal';
      }
      if (tempData.type === 'space_defender' && !tempData.challenges) {
        tempData.challenges = [
          {
            question: "Shoot the Antonym of 'Cowardly':",
            targetWord: "Brave",
            distractors: ["Timid", "Fearful"]
          }
        ];
        tempData.speed = 'normal';
      }
      if (tempData.type === 'balloon_pop' && !tempData.correctWords) {
        tempData.question = 'Pop all Nature Words!';
        tempData.correctWords = ['Sun', 'Moon', 'Sky', 'Star', 'Cloud', 'Rain'];
        tempData.wrongWords = ['Car', 'Table', 'Phone', 'Book', 'Shoe'];
        tempData.speed = 'normal';
      }
      renderForm();
    });

    const closeModal = () => {
      document.body.removeChild(modalOverlay);
    };

    closeX.addEventListener('click', closeModal);
    cancelBtn.addEventListener('click', closeModal);

    saveBtn.addEventListener('click', () => {
      if (tempData.type === 'crossword') {
        const needsGeneration = tempData.words.some((w: any) => !w.row || !w.direction);
        if (needsGeneration) {
          try {
            const result = CrosswordGenerator.generate(tempData.words);
            tempData.gridSize = result.gridSize;
            tempData.words = [...result.words, ...result.unplaced];
          } catch (err) {
            console.error("Autogen fail on save", err);
          }
        }
      }

      this.data = tempData;
      this.updatePreview();
      closeModal();
    });
  }

  private renderExplanationInput(parent: HTMLDivElement, data: any): void {
    const group = document.createElement('div');
    group.classList.add('activity-form-group');
    group.innerHTML = `
      <label class="activity-editor-label">Incorrect Explanation Feedback</label>
      <textarea class="activity-textarea activity-explanation" rows="2" placeholder="Explain the rationale behind the correct choice...">${data.explanation || ''}</textarea>
    `;
    parent.appendChild(group);

    const explanationTextarea = group.querySelector('.activity-explanation') as HTMLTextAreaElement;
    explanationTextarea.addEventListener('input', (e: any) => { data.explanation = e.target.value; });
  }

  save(blockContent: HTMLElement): any {
    const type = this.data.type;
    if (type === 'activity_reference') {
      return {
        type: 'activity_reference',
        activityReferenceId: this.data.activityReferenceId,
        activityReferenceTitle: this.data.activityReferenceTitle,
        activityReferenceType: this.data.activityReferenceType
      };
    }

    const savedData: any = {
      type,
      explanation: this.data.explanation || ''
    };

    if (type === 'mcq') {
      savedData.question = this.data.question || '';
      savedData.audioUrl = this.data.audioUrl || '';
      savedData.audioText = this.data.audioText || '';
      savedData.imageUrl = this.data.imageUrl || '';
      savedData.options = (this.data.options || []).map((opt: any, idx: number) => ({
        id: opt.id ?? idx + 1,
        text: opt.text || '',
        isCorrect: !!opt.isCorrect,
        imageUrl: opt.imageUrl || '',
        audioUrl: opt.audioUrl || ''
      }));
    } else if (type === 'fill_blanks') {
      savedData.text = this.data.text || '';
      savedData.imageUrl = this.data.imageUrl || '';
      savedData.audioUrl = this.data.audioUrl || '';
      savedData.audioText = this.data.audioText || '';
      savedData.additional_data = {
        imageUrl: this.data.imageUrl || ''
      };
    } else if (type === 'word_arrange') {
      savedData.question = this.data.question || '';
      savedData.text = this.data.text || '';
    } else if (type === 'flashcard') {
      savedData.front = this.data.front || '';
      savedData.back = this.data.back || '';
      savedData.audioUrl = this.data.audioUrl || '';
      // Exclude explanation for flashcard
      delete savedData.explanation;
    } else if (type === 'match') {
      savedData.theme = this.data.theme || 'standard';
      savedData.allowDragDrop = !!this.data.allowDragDrop;
      savedData.allowClickMatch = !!this.data.allowClickMatch;
      savedData.enableAudio = !!this.data.enableAudio;
      savedData.pairs = (this.data.pairs || []).map((p: any) => ({
        left: p.left || '',
        leftImage: p.leftImage || '',
        leftAudio: p.leftAudio || '',
        right: p.right || '',
        rightImage: p.rightImage || '',
        rightAudio: p.rightAudio || '',
        result: p.result || ''
      }));
    } else if (type === 'crossword') {
      let finalWords = this.data.words || [];
      let finalSize = this.data.gridSize;

      // Check if they forgot to generate
      const needsGeneration = finalWords.some((w: any) => !w.row || !w.direction);
      if (needsGeneration) {
        try {
          const result = CrosswordGenerator.generate(finalWords);
          finalWords = result.words;
          finalSize = result.gridSize;
        } catch (e) { }
      }

      // Filter out any unplaced words
      const successfullyPlaced = finalWords.filter((w: any) => w.row && w.col && w.direction);

      savedData.gridSize = finalSize || 10;
      savedData.words = successfullyPlaced.map((w: any) => ({
        word: w.word || '',
        clue: w.clue || '',
        row: w.row,
        col: w.col,
        direction: w.direction
      }));
    } else if (type === 'speaking') {
      savedData.question = this.data.question || '';
      savedData.text = this.data.text || this.data.targetText || '';
      savedData.media_url = this.data.imageUrl || '';
    } else if (type === 'role_play') {
      savedData.question = this.data.question || '';
      savedData.dialogue = (this.data.dialogue || []).map((line: any) => ({
        role: line.role || 'system',
        name: line.name || '',
        text: line.text || ''
      }));
    } else if (type === 'sequencing') {
      savedData.question = this.data.question || '';
      savedData.events = (this.data.events || []).filter((e: string) => e.trim().length > 0);
      savedData.audioText = this.data.audioText || '';
    } else if (type === 'parts_of_speech') {
      savedData.question = this.data.question || '';
      savedData.text = this.data.text || '';
      savedData.parts = (this.data.parts || []).map((p: any) => ({
        word: p.word || '',
        tag: p.tag || 'Noun'
      }));
    } else if (type === 'mind_map') {
      savedData.question = this.data.question || '';
      savedData.nodes = (this.data.nodes || []).map((n: any) => ({
        id: n.id || '',
        parentId: n.parentId || '',
        label: n.label || '',
        isPlaceholder: !!n.isPlaceholder,
        correctValue: n.correctValue || ''
      }));
    } else if (type === 'writing') {
      savedData.question = this.data.question || '';
      savedData.text = this.data.text || '';
      savedData.starterText = this.data.starterText || '';
      savedData.minWords = parseInt(this.data.minWords) || 1;
      savedData.maxWords = parseInt(this.data.maxWords) || 1000;
      savedData.modelAnswer = this.data.modelAnswer || '';
    }

    return savedData;
  }
}
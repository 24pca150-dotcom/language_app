import { Component, Input, Output, EventEmitter, OnChanges, SimpleChanges, signal, inject, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { AudioService } from '../../../services/audio.service';
import { MCQComponent, MCQData } from '../mcq/mcq';
import { FillBlanksComponent, FillBlanksData } from '../fill-blanks/fill-blanks';
import { FlashcardComponent, FlashcardData } from '../flashcard/flashcard';
import { MatchComponent, MatchData } from '../match/match';
import { CrosswordComponent, CrosswordData, CrosswordWord } from '../crossword/crossword';
import { WordArrangeComponent, WordArrangeData } from '../word-arrange/word-arrange';
import { SpeakingComponent, SpeakingData } from '../speaking/speaking';
import { RolePlayComponent, RolePlayData } from '../role-play/role-play';
import { SequencingComponent, SequencingData } from '../sequencing/sequencing';
import { PartsOfSpeechComponent, PartsOfSpeechData } from '../parts-of-speech/parts-of-speech';
import { MindMapComponent, MindMapData } from '../mind-map/mind-map';
import { WritingComponent, WritingData } from '../writing/writing';
import { CustomCanvasComponent, CustomCanvasData } from '../custom-canvas/custom-canvas';
import { CarRacerComponent, CarRacerData } from '../car-racer/car-racer';
import { WordNinjaComponent, WordNinjaData } from '../word-ninja/word-ninja';
import { FlappyWordComponent, FlappyWordData } from '../flappy-word/flappy-word';
import { SpaceDefenderComponent, SpaceDefenderData } from '../space-defender/space-defender';
import { BalloonPopComponent, BalloonPopData } from '../balloon-pop/balloon-pop';
import { FishCatcherComponent } from '../fish-catcher/fish-catcher';
import { FrogJumpComponent } from '../frog-jump/frog-jump';
import { WhackWordComponent } from '../whack-word/whack-word';
import { cleanGameData, GAME_FIELDS, isEmptyGame } from '../shared/game-data';
import { alignmentClass } from '../../../editor-plugins/format-tools';


export interface NormalizedActivity {
  type: 'mcq' | 'fill_blanks' | 'flashcard' | 'match' | 'crossword' | 'word_arrange' | 'speaking' | 'role_play' | 'sequencing' | 'parts_of_speech' | 'mind_map' | 'writing' | 'custom' | 'car_racer' | 'word_ninja' | 'flappy_word' | 'space_defender' | 'balloon_pop' | 'fish_catcher' | 'frog_jump' | 'whack_word';
  question?: string;
  text?: string;
  front?: string;
  back?: string;
  explanation?: string;
  options?: any[];
  pairs?: any[];
  gridSize?: number;
  words?: any[];
  matchMode?: 'drag_drop' | 'click_match';
  theme?: 'cloud' | 'standard';
  allowDragDrop?: boolean;
  allowClickMatch?: boolean;
  enableAudio?: boolean;

  // MCQ and Fill Blanks enhancements
  audioUrl?: string;
  audioText?: string; // Sentence read aloud (TTS) by the MCQ speaker instead of the blanked question
  imageUrl?: string;

  // Speaking properties
  targetText?: string;

  // Role Play properties
  dialogue?: any[];

  // Sequencing properties
  events?: string[];

  // Parts of Speech properties
  parts?: any[];

  // Mind Map properties
  nodes?: any[];

  // Writing properties
  starterText?: string;
  modelAnswer?: string;
  minWords?: number;
  maxWords?: number;
  mode?: 'essay' | 'image_fill';

  /** A game nobody has added questions to yet */
  emptyGame?: boolean;

  // Car Racer properties
  rounds?: any[];
  speed?: 'normal' | 'fast' | 'turbo' | 'ninja';

  // Word Ninja properties
  correctWords?: string[];
  wrongWords?: string[];

  // Flappy Word properties
  waves?: any[];

  // Space Defender properties
  challenges?: any[];
}

@Component({
  selector: 'app-activity-renderer',
  standalone: true,
  imports: [
    CommonModule,
    MCQComponent,
    FillBlanksComponent,
    FlashcardComponent,
    MatchComponent,
    CrosswordComponent,
    WordArrangeComponent,
    SpeakingComponent,
    RolePlayComponent,
    SequencingComponent,
    PartsOfSpeechComponent,
    MindMapComponent,
    WritingComponent,
    CustomCanvasComponent,
    CarRacerComponent,
    WordNinjaComponent,
    FlappyWordComponent,
    SpaceDefenderComponent,
    BalloonPopComponent,
    FishCatcherComponent,
    FrogJumpComponent,
    WhackWordComponent
  ],
  templateUrl: './activity-renderer.html',
  styleUrls: ['./activity-renderer.css']
})
export class ActivityRenderer implements OnChanges, OnDestroy {
  @Input() activity: any = null;
  @Input() showFeedback: boolean = true;

  @Output() answered = new EventEmitter<any>();

  normalizedActivity = signal<any | null>(null);

  private audioService = inject(AudioService);

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['activity']) {
      this.audioService.stopAll();
      this.normalizeInput();
    }
  }

  ngOnDestroy(): void {
    this.audioService.stopAll();
  }

  convertEditorJsToHtml(jsonStr: string | null | undefined): string {
    if (!jsonStr) return '';
    const trimmed = jsonStr.trim();
    if (!(trimmed.startsWith('{') && trimmed.endsWith('}'))) {
      return jsonStr;
    }
    try {
      const data = JSON.parse(jsonStr);
      if (!data.blocks || !Array.isArray(data.blocks)) {
        return jsonStr;
      }
      return data.blocks.map((block: any) => {
        if (block.type === 'paragraph') {
          const text = block.data.text || '';
          const trimmed = text.trim();
          const isCode = /^(class|public|private|protected|void|int|double|String|System\.out|\{|\}|\/\/|Animala|a\.)/.test(trimmed);
          if (isCode) {
            return `<pre class="code-line m-0 px-3 py-0.5 font-monospace bg-dark bg-opacity-50 text-light border-0 text-start d-block" style="font-family: 'Courier New', Courier, monospace; white-space: pre; font-size: 0.95rem; line-height: 1.5; letter-spacing: normal; text-shadow: none; min-height: 1.5rem;">${text}</pre>`;
          }
          return `<p class="mb-3 ${alignmentClass(block)}">${text}</p>`;
        } else if (block.type === 'header') {
          return `<h${block.data.level} class="fw-bold mb-3 ${alignmentClass(block)}">${block.data.text || ''}</h${block.data.level}>`;
        } else if (block.type === 'list') {
          const items = (block.data.items || []).map((item: string) => `<li>${item}</li>`).join('');
          return block.data.style === 'ordered' ? `<ol>${items}</ol>` : `<ul>${items}</ul>`;
        } else if (block.type === 'table') {
          const withHeadings = !!block.data.withHeadings;
          const rows = block.data.content || [];
          let tableHtml = '<div class="table-responsive mb-3"><table class="table table-bordered align-middle">';
          if (rows.length > 0) {
            if (withHeadings) {
              const headerCells = rows[0].map((cell: string) => `<th>${cell}</th>`).join('');
              tableHtml += `<thead><tr class="bg-light">${headerCells}</tr></thead>`;
              tableHtml += '<tbody>';
              for (let i = 1; i < rows.length; i++) {
                const bodyCells = rows[i].map((cell: string) => `<td>${cell}</td>`).join('');
                tableHtml += `<tr>${bodyCells}</tr>`;
              }
              tableHtml += '</tbody>';
            } else {
              tableHtml += '<tbody>';
              rows.forEach((row: any) => {
                const bodyCells = row.map((cell: string) => `<td>${cell}</td>`).join('');
                tableHtml += `<tr>${bodyCells}</tr>`;
              });
              tableHtml += '</tbody>';
            }
          }
          tableHtml += '</table></div>';
          return tableHtml;
        }
        return block.data.text || '';
      }).join('\n');
    } catch (e) {
      return jsonStr;
    }
  }

  private normalizeInput(): void {
    if (!this.activity) {
      this.normalizedActivity.set(null);
      return;
    }

    let raw = this.activity;
    if (raw && (raw.type === 'activity' || !raw.question) && raw.data && typeof raw.data === 'object') {
      raw = { ...raw.data, ...raw, type: raw.data.type || raw.type };
    }


    // 1. Determine type
    let typeInput = raw.type || raw.question_type || 'mcq';
    let type: NormalizedActivity['type'] = 'mcq';

    if (['multiple_choice', 'mcq', 'multiple-choice', 'multiplechoice'].includes(typeInput.toLowerCase())) {
      type = 'mcq';
    } else if (['fill_in_the_blanks', 'fill_blanks', 'fill-blanks', 'fillinblanks', 'blanks'].includes(typeInput.toLowerCase())) {
      type = 'fill_blanks';
    } else if (['flashcard', 'flashcards'].includes(typeInput.toLowerCase())) {
      type = 'flashcard';
    } else if (['match_following', 'match', 'match-following', 'matchfollowing', 'cloud_match', 'cloud-match', 'cloudmatch'].includes(typeInput.toLowerCase())) {
      type = 'match';
    } else if (['crossword', 'crossword_puzzle'].includes(typeInput.toLowerCase())) {
      type = 'crossword';
    } else if (['word_arrange', 'word-arrange', 'wordarrange', 'sentence_unscramble', 'sentence-unscramble'].includes(typeInput.toLowerCase())) {
      type = 'word_arrange';
    } else if (['speaking', 'voice-recorder', 'voice_recorder', 'pronunciation'].includes(typeInput.toLowerCase())) {
      type = 'speaking';
    } else if (['role_play', 'role-play', 'dialogue', 'conversation'].includes(typeInput.toLowerCase())) {
      type = 'role_play';
    } else if (['sequencing', 'ordering', 'sequence'].includes(typeInput.toLowerCase())) {
      type = 'sequencing';
    } else if (['parts_of_speech', 'parts-of-speech', 'tagging', 'sentence_tagging'].includes(typeInput.toLowerCase())) {
      type = 'parts_of_speech';
    } else if (['mind_map', 'mind-map', 'concept_map'].includes(typeInput.toLowerCase())) {
      type = 'mind_map';
    } else if (['writing', 'essay', 'paragraph_writing', 'story_writing'].includes(typeInput.toLowerCase())) {
      type = 'writing';
    } else if (['custom', 'custom_canvas', 'canvas'].includes(typeInput.toLowerCase())) {
      type = 'custom';
    } else if (['car_racer', 'car-racer', 'carracer', 'highway_racer', 'lane_runner'].includes(typeInput.toLowerCase())) {
      type = 'car_racer';
    } else if (['word_ninja', 'word-ninja', 'wordninja', 'ninja', 'fruit_slice', 'fruit-slice'].includes(typeInput.toLowerCase())) {
      type = 'word_ninja';
    } else if (['flappy_word', 'flappy-word', 'flappyword', 'flappy', 'sky_flight'].includes(typeInput.toLowerCase())) {
      type = 'flappy_word';
    } else if (['space_defender', 'space-defender', 'spacedefender', 'space', 'galaxy_shooter'].includes(typeInput.toLowerCase())) {
      type = 'space_defender';
    } else if (['balloon_pop', 'balloon-pop', 'balloonpop', 'balloon', 'sky_pop'].includes(typeInput.toLowerCase())) {
      type = 'balloon_pop';
    } else if (['fish_catcher', 'fish-catcher', 'fishcatcher', 'fishing'].includes(typeInput.toLowerCase())) {
      type = 'fish_catcher';
    } else if (['frog_jump', 'frog-jump', 'frogjump', 'lily_pad'].includes(typeInput.toLowerCase())) {
      type = 'frog_jump';
    } else if (['whack_word', 'whack-word', 'whackword', 'whack_a_word', 'whack_a_mole'].includes(typeInput.toLowerCase())) {
      type = 'whack_word';
    }

    // 2. Extract explanation & options
    const additional = raw.additional_data || {};
    if (GAME_FIELDS[type]) {
      raw = cleanGameData({ ...additional, ...raw });
    }
    const explanation = this.convertEditorJsToHtml(raw.explanation || additional.explanation || '');

    const normalized: NormalizedActivity = {
      type,
      explanation
    };

    if (type === 'mcq') {
      normalized.question = this.convertEditorJsToHtml(raw.question || raw.question_text || '');
      normalized.imageUrl = raw.image_url ?? additional.imageUrl ?? '';
      normalized.audioUrl = raw.media_url || additional.audioUrl || '';
      normalized.audioText = raw.audioText || additional.audioText || '';
      const rawOptions = raw.options || additional.options || [];
      normalized.options = rawOptions.map((opt: any, idx: number) => ({
        id: opt.id ?? idx,
        text: opt.option_text ?? opt.text ?? '',
        isCorrect: !!(opt.is_correct ?? opt.isCorrect ?? false),
        imageUrl: opt.image_url ?? opt.imageUrl ?? '',
        audioUrl: opt.audio_url ?? opt.audioUrl ?? ''
      }));
    } else if (type === 'fill_blanks') {
      normalized.text = this.convertEditorJsToHtml(raw.text || raw.question_text || '');
      normalized.audioUrl = raw.media_url || additional.audioUrl || '';
      normalized.audioText = raw.audioText || additional.audioText || '';
      normalized.imageUrl = additional.imageUrl || '';
    } else if (type === 'flashcard') {
      normalized.front = this.convertEditorJsToHtml(raw.front || additional.front || raw.question_text || '');
      normalized.back = this.convertEditorJsToHtml(raw.back || additional.back || '');
    } else if (type === 'match') {
      const rawPairs = raw.pairs || additional.pairs || [];
      normalized.pairs = rawPairs.map((pair: any) => ({
        left: pair.left ?? '',
        leftImage: pair.left_image ?? pair.leftImage ?? '',
        leftAudio: pair.left_audio ?? pair.leftAudio ?? '',
        right: pair.right ?? '',
        rightImage: pair.right_image ?? pair.rightImage ?? '',
        rightAudio: pair.right_audio ?? pair.rightAudio ?? '',
        result: pair.result ?? ''
      }));
      normalized.theme = raw.theme ?? additional.theme ?? (typeInput.toLowerCase().includes('cloud') ? 'cloud' : 'standard');

      const rawMode = raw.matchMode ?? additional.matchMode;
      normalized.allowDragDrop = !!(raw.allowDragDrop ?? additional.allowDragDrop ?? (rawMode !== 'click_match'));
      normalized.allowClickMatch = !!(raw.allowClickMatch ?? additional.allowClickMatch ?? (rawMode !== 'drag_drop'));

      normalized.enableAudio = !!(raw.enableAudio ?? additional.enableAudio ?? false);
    } else if (type === 'crossword') {
      normalized.gridSize = raw.gridSize || additional.gridSize || 10;
      normalized.words = raw.words || additional.words || [];
    } else if (type === 'word_arrange') {
      normalized.text = this.convertEditorJsToHtml(raw.text || additional.text || raw.question_text || '');
      normalized.question = this.convertEditorJsToHtml(raw.question || raw.question_text || '');
    } else if (type === 'speaking') {
      normalized.question = this.convertEditorJsToHtml(raw.question || raw.question_text || '');
      normalized.targetText = this.convertEditorJsToHtml(raw.text || additional.targetText || '');
      normalized.imageUrl = raw.media_url || additional.imageUrl || '';
    } else if (type === 'role_play') {
      normalized.question = this.convertEditorJsToHtml(raw.question || raw.question_text || '');
      const rawDialogue = raw.dialogue || additional.dialogue || [];
      normalized.dialogue = rawDialogue.map((line: any) => {
        const rawRole = (line.role || 'system').toString().toLowerCase();
        let mappedRole: 'system' | 'student' = 'system';
        if (rawRole.includes('student') || rawRole.includes('learner') || rawRole.includes('pupil') || rawRole === 'user') {
          mappedRole = 'student';
        }

        let name = line.name || line.role || '';
        if (name.toLowerCase() === 'system') name = 'Interviewer';
        if (name.toLowerCase() === 'student') name = 'Student';

        return {
          role: mappedRole,
          name: name,
          text: line.text || ''
        };
      });
    } else if (type === 'sequencing') {
      normalized.question = this.convertEditorJsToHtml(raw.question || raw.question_text || '');
      normalized.events = raw.events || additional.events || [];
      normalized.audioText = raw.audioText || additional.audioText || '';
    } else if (type === 'parts_of_speech') {
      normalized.question = this.convertEditorJsToHtml(raw.question || raw.question_text || '');
      normalized.text = this.convertEditorJsToHtml(raw.text || raw.question_text || '');
      normalized.parts = raw.parts || additional.parts || [];
    } else if (type === 'mind_map') {
      normalized.question = this.convertEditorJsToHtml(raw.question || raw.question_text || '');
      normalized.nodes = raw.nodes || additional.nodes || [];
    } else if (type === 'writing') {
      normalized.question = this.convertEditorJsToHtml(raw.question || raw.question_text || '');
      normalized.text = this.convertEditorJsToHtml(raw.text || additional.text || ''); // hints
      normalized.starterText = raw.starterText || additional.starterText || '';
      normalized.modelAnswer = raw.modelAnswer || additional.modelAnswer || '';
      normalized.minWords = raw.minWords || additional.minWords || 1;
      normalized.maxWords = raw.maxWords || additional.maxWords || 1000;
      normalized.mode = raw.mode ?? additional.mode ?? 'essay';
      const rawPairs = raw.pairs || additional.pairs || [];
      normalized.pairs = rawPairs.map((pair: any) => ({
        leftImage: pair.left_image ?? pair.leftImage ?? '',
        leftAnswer: pair.left_answer ?? pair.leftAnswer ?? '',
        rightImage: pair.right_image ?? pair.rightImage ?? '',
        rightAnswer: pair.right_answer ?? pair.rightAnswer ?? ''
      }));
    } else if (type === 'custom') {
      normalized.question = raw.question || '';
      (normalized as any).nodes = raw.nodes || [];
    } else if (type === 'car_racer') {
      normalized.question = this.convertEditorJsToHtml(raw.question || raw.question_text || raw.title || '');
      normalized.rounds = raw.rounds || additional.rounds || [];
      normalized.speed = raw.speed || additional.speed || 'normal';
      normalized.options = raw.options || additional.options || [];
    } else if (type === 'word_ninja') {
      normalized.question = this.convertEditorJsToHtml(raw.question || raw.question_text || raw.title || '');
      normalized.correctWords = raw.correctWords || additional.correctWords || [];
      normalized.wrongWords = raw.wrongWords || additional.wrongWords || [];
      normalized.speed = raw.speed || additional.speed || 'normal';
    } else if (type === 'flappy_word') {
      normalized.question = this.convertEditorJsToHtml(raw.question || raw.question_text || raw.title || '');
      normalized.waves = raw.waves || additional.waves || [];
      normalized.speed = raw.speed || additional.speed || 'normal';
    } else if (type === 'space_defender') {
      normalized.question = this.convertEditorJsToHtml(raw.question || raw.question_text || raw.title || '');
      normalized.challenges = raw.challenges || additional.challenges || [];
      normalized.speed = raw.speed || additional.speed || 'normal';
    } else if (type === 'balloon_pop') {
      normalized.question = this.convertEditorJsToHtml(raw.question || raw.question_text || raw.title || '');
      normalized.correctWords = raw.correctWords || additional.correctWords || [];
      normalized.wrongWords = raw.wrongWords || additional.wrongWords || [];
      normalized.speed = raw.speed || additional.speed || 'normal';
    } else if (type === 'fish_catcher' || type === 'frog_jump' || type === 'whack_word') {
      normalized.question = this.convertEditorJsToHtml(raw.question || raw.question_text || raw.title || '');
      normalized.rounds = raw.rounds || additional.rounds || [];
      normalized.speed = raw.speed || additional.speed || 'normal';
      normalized.options = raw.options || additional.options || [];
    }

    normalized.emptyGame = isEmptyGame(type, normalized);
    this.normalizedActivity.set(normalized);
  }

  // Event forwarders
  onMCQAnswered(event: any): void {
    this.answered.emit({
      questionId: this.activity?.id,
      type: 'mcq',
      ...event
    });
  }

  onBlanksAnswered(event: any): void {
    this.answered.emit({
      questionId: this.activity?.id,
      type: 'fill_blanks',
      ...event
    });
  }

  onFlashcardAnswered(event: any): void {
    this.answered.emit({
      questionId: this.activity?.id,
      type: 'flashcard',
      isCorrect: !!event?.correct,
      ...event
    });
  }

  onMatchAnswered(event: any): void {
    this.answered.emit({
      questionId: this.activity?.id,
      type: 'match',
      ...event
    });
  }

  onCrosswordAnswered(event: any): void {
    this.answered.emit({
      questionId: this.activity?.id,
      type: 'crossword',
      ...event
    });
  }

  onWordArrangeAnswered(event: any): void {
    this.answered.emit({
      questionId: this.activity?.id,
      type: 'word_arrange',
      ...event
    });
  }

  onSpeakingAnswered(event: any): void {
    this.answered.emit({
      questionId: this.activity?.id,
      type: 'speaking',
      ...event
    });
  }

  onRolePlayAnswered(event: any): void {
    this.answered.emit({
      questionId: this.activity?.id,
      type: 'role_play',
      ...event
    });
  }

  onSequencingAnswered(event: any): void {
    this.answered.emit({
      questionId: this.activity?.id,
      type: 'sequencing',
      ...event
    });
  }

  onPartsOfSpeechAnswered(event: any): void {
    this.answered.emit({
      questionId: this.activity?.id,
      type: 'parts_of_speech',
      ...event
    });
  }

  onMindMapAnswered(event: any): void {
    this.answered.emit({
      questionId: this.activity?.id,
      type: 'mind_map',
      ...event
    });
  }

  onWritingAnswered(event: any): void {
    this.answered.emit({
      questionId: this.activity?.id,
      type: 'writing',
      ...event
    });
  }

  onCustomCanvasAnswered(event: any): void {
    this.answered.emit({
      questionId: this.activity?.id,
      type: 'custom',
      isCorrect: event.isCorrect,
      ...event
    });
  }

  onCarRacerAnswered(event: any): void {
    this.answered.emit({
      questionId: this.activity?.id,
      type: 'car_racer',
      ...event
    });
  }

  onWordNinjaAnswered(event: any): void {
    this.answered.emit({
      questionId: this.activity?.id,
      type: 'word_ninja',
      ...event
    });
  }

  onFlappyWordAnswered(event: any): void {
    this.answered.emit({
      questionId: this.activity?.id,
      type: 'flappy_word',
      ...event
    });
  }

  onSpaceDefenderAnswered(event: any): void {
    this.answered.emit({
      questionId: this.activity?.id,
      type: 'space_defender',
      ...event
    });
  }

  /** Fish Catcher / Frog Jump / Whack-a-Word */
  onRoundsGameAnswered(type: 'fish_catcher' | 'frog_jump' | 'whack_word', event: any): void {
    this.answered.emit({
      questionId: this.activity?.id,
      type,
      ...event
    });
  }

  onBalloonPopAnswered(event: any): void {
    this.answered.emit({
      questionId: this.activity?.id,
      type: 'balloon_pop',
      ...event
    });
  }
}
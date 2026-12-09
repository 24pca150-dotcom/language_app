import { Component, input, Output, EventEmitter, OnInit, OnDestroy, signal, effect, computed, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { ActivityRenderer } from '../activity-engine/activity-renderer/activity-renderer';
import { AudioService, applyChildVoice } from '../../services/audio.service';
import { LearnerShellService } from '../../services/learner-shell.service';
import { alignmentClass } from '../../editor-plugins/format-tools';

export interface LessonStep {
  type: 'video' | 'pdf' | 'reading' | 'activity' | 'assessment';
  title: string;
  data: any;
}

@Component({
  selector: 'app-kids-lesson-player',
  standalone: true,
  imports: [CommonModule, ActivityRenderer],
  templateUrl: './kids-lesson-player.html',
  styleUrls: ['./kids-lesson-player.css']
})
export class KidsLessonPlayer implements OnInit, OnDestroy {
  lessonSequence = input<LessonStep[]>([]);
  isLoading = input<boolean>(true);
  currentStepIndex = input<number>(0);
  highestStepIndex = input<number>(0);
  isChapterCompleted = input<boolean>(false);
  lessonFinished = input<boolean>(false);
  showGameOver = input<boolean>(false);
  hearts = input<number>(5);
  xp = input<number>(0);
  coins = input<number>(0);
  activityFeedbackState = input<'correct' | 'incorrect' | null>(null);
  courseId = input<number | null>(null);
  activeChapterId = input<number | null>(null);

  @Output() quit = new EventEmitter<void>();
  @Output() retry = new EventEmitter<void>();
  @Output() finish = new EventEmitter<void>();
  @Output() stepCompleted = new EventEmitter<boolean>();
  @Output() nextStep = new EventEmitter<void>();
  @Output() prevStep = new EventEmitter<void>();
  @Output() activityAnswered = new EventEmitter<any>();
  @Output() continueFeedback = new EventEmitter<void>();
  @Output() jumpToStep = new EventEmitter<number>();

  // Adventure Steps drawer collapse state (Shown by default as requested: "nan circle pannirukurathu kamikanum")
  isStepsDrawerCollapsed = signal<boolean>(false);

  protected shell = inject(LearnerShellService);

  /** Opening the steps panel hides the main sidebar, and vice versa. */
  toggleStepsDrawer() {
    this.isStepsDrawerCollapsed.update(v => !v);
    if (!this.isStepsDrawerCollapsed()) {
      this.shell.collapse();
    }
  }

  showMainMenu() {
    this.shell.expand();
    this.isStepsDrawerCollapsed.set(true);
  }

  private audioService = inject(AudioService);
  private router = inject(Router);

  startAssessment(step: any) {
    let id = null;
    if (Array.isArray(step.data) && step.data.length > 0) {
      id = step.data[0].id;
    } else if (step.data && step.data.id) {
      id = step.data.id;
    }
    if (id) {
      // Store the return courseId so assessment player can navigate back
      const courseId = this.router.url.match(/\/learn(?:\/play)?\/([0-9]+)/)?.[1];
      if (courseId) localStorage.setItem('lang_app_assessment_return_course', courseId);
      this.router.navigate(['/assessments/play', id]);
    } else {
      this.onActivityAnswered({ isCorrect: true });
    }
  }

  /** PDF steps carry the content's attachments (or a plain URL). */
  documentUrl(step: LessonStep): string | null {
    const data = step?.data;
    if (!data) return null;
    if (typeof data === 'string') return data;
    const first = Array.isArray(data) ? data[0] : data;
    return first?.url || first?.file_url || null;
  }

  goToActivities() {
    const cId = this.courseId();
    const chId = this.activeChapterId();
    if (cId && chId) {
      this.router.navigate(['/learn/games', cId, chId]);
    } else if (cId) {
      this.router.navigate(['/learn/games', cId]);
    } else {
      this.router.navigate(['/learn/games']);
    }
  }

  currentContentPage = signal<number>(0);
  activityRenderKey = signal<number>(1);
  typedContent = signal<string>('');
  typingTimeout: any;
  speechDebounceTimeout: any;
  activeUtterances: SpeechSynthesisUtterance[] = [];
  speechStartTimeout: any;
  pageSize = 2;
  isFullscreen = signal(false);
  isSpeaking = signal(false);
  isSidebarOpen = signal(true);

  toggleSidebar() {
    this.isSidebarOpen.update(v => !v);
  }

  currentStep = computed(() => {
    if (this.lessonSequence().length > 0 && this.currentStepIndex() >= 0 && this.currentStepIndex() < this.lessonSequence().length) {
      return this.lessonSequence()[this.currentStepIndex()];
    }
    return null;
  });

  rawReadingHtml = computed(() => {
    const step = this.currentStep();
    if (step && step.type === 'reading') {
      if (step.data.isJson) {
        const pageData = step.data.blocks[this.currentContentPage()];
        if (!pageData) return '';

        const renderBlock = (block: any) => {
          if (block.type === 'paragraph') return `<div class="mb-3 kids-reading-paragraph ${alignmentClass(block)}">${block.data.text}</div>`;
          else if (block.type === 'header') return `<h4 class="fw-bold mb-3 kids-reading-heading ${alignmentClass(block)}">${block.data.text}</h4>`;
          else if (block.type === 'list') {
            return `<ul class="mb-3 ps-3 text-start d-inline-block kids-reading-list">` + block.data.items.map((i: any) => `<li class="mb-2">${typeof i === 'string' ? i : (i.content || '')}</li>`).join('') + `</ul>`;
          }
          else if (block.type === 'image') {
            const url = block.data.file?.url || block.data.url || '';
            const caption = block.data.caption || '';
            return `<div class="text-center mb-2"><img src="${url}" alt="${caption}" class="img-fluid rounded shadow-sm kids-reading-image" style="object-fit: contain;">${caption ? `<div class="text-muted small mt-1">${caption}</div>` : ''}</div>`;
          }
          else if (block.type === 'table') {
            const withHeadings = block.data.withHeadings;
            const rows = block.data.content || [];
            let html = `<div class="table-responsive w-100 mb-2 kids-reading-table-wrap"><table class="table table-bordered table-sm m-0">`;
            rows.forEach((row: string[], index: number) => {
              if (index === 0 && withHeadings) {
                html += `<thead><tr>` + row.map(cell => `<th class="py-2 px-3 fw-semibold">${cell}</th>`).join('') + `</tr></thead><tbody>`;
              } else {
                if (index === 0 && !withHeadings) html += `<tbody>`;
                html += `<tr>` + row.map(cell => `<td class="py-2 px-3">${cell}</td>`).join('') + `</tr>`;
              }
            });
            if (rows.length > 0) html += `</tbody>`;
            html += `</table></div>`;
            return html;
          }
          return '';
        };

        if (Array.isArray(pageData)) {
          return pageData.map((b: any) => renderBlock(b)).join('');
        } else {
          return renderBlock(pageData);
        }
      } else {
        return `<div class="kids-reading-paragraph">${step.data.text}</div>`;
      }
    }
    return '';
  });

  constructor() {
    effect(() => {
      this.currentStepIndex();
      this.currentContentPage.set(0);
      this.stopSpeech();
      this.activityRenderKey.set(Date.now());
    });

    effect(() => {
      const html = this.rawReadingHtml();
      clearTimeout(this.speechDebounceTimeout);
      this.stopSpeech();
      this.typedContent.set('');
      if (html) {
        // ⚡ Debounced speech so rapid page clicks turn pages INSTANTLY with 0ms lag
        this.speechDebounceTimeout = setTimeout(() => {
          this.speakText(html);
        }, 1000);
      }
    });

    if (typeof window !== 'undefined' && window.speechSynthesis) {
      window.speechSynthesis.getVoices();
      window.speechSynthesis.onvoiceschanged = () => {
        window.speechSynthesis.getVoices();
      };
    }
  }

  ngOnInit(): void {
    this.shell.enterFocusMode();
    this.currentContentPage.set(0);
  }

  ngOnDestroy() {
    this.shell.exitFocusMode();
    this.stopSpeech();
    clearTimeout(this.typingTimeout);
  }


  goToMap() {
    this.quit.emit();
  }

  onStepClick(index: number) {
    this.jumpToStep.emit(index);
  }

  retryActivity() {
    this.refreshCurrentActivity();
  }

  refreshCurrentActivity() {
    this.retry.emit();
    this.activityRenderKey.set(0);
    setTimeout(() => {
      this.activityRenderKey.set(Date.now());
    }, 50);
  }

  finishLesson() {
    this.finish.emit();
  }

  onVideoEnded() {
    this.stepCompleted.emit(true);
    this.nextStep.emit();
  }

  nextContentPage() {
    const step = this.currentStep();
    if (step && step.type === 'reading' && step.data.isJson && step.data.blocks) {
      if (this.currentContentPage() < step.data.blocks.length - 1) {
        this.currentContentPage.update(p => p + 1);
        const isComplete = this.currentContentPage() >= step.data.blocks.length - 1;
        this.stepCompleted.emit(isComplete);
      }
    }
  }

  prevContentPage() {
    this.currentContentPage.update(p => Math.max(0, p - 1));
    this.stepCompleted.emit(false); // Can't be complete if moving backwards
  }

  onActivityAnswered(event: any) {
    this.activityAnswered.emit(event);
  }

  continueFromFeedback() {
    this.continueFeedback.emit();
  }

  nextLessonStep() {
    const step = this.currentStep();
    if (step && step.type === 'reading' && step.data?.isJson && step.data.blocks && this.currentContentPage() < step.data.blocks.length - 1) {
      this.nextContentPage();
      return;
    }
    this.nextStep.emit();
    this.currentContentPage.set(0);
    this.stopSpeech();
  }

  prevLessonStep() {
    const step = this.currentStep();
    if (step && step.type === 'reading' && step.data?.isJson && step.data.blocks && this.currentContentPage() > 0) {
      this.prevContentPage();
      return;
    }
    this.prevStep.emit();
    this.currentContentPage.set(0);
    this.stopSpeech();
  }

  goToContentPage(index: number) {
    this.currentContentPage.set(index);
    const step = this.currentStep();
    if (step && step.type === 'reading' && step.data?.isJson && step.data.blocks) {
      this.stepCompleted.emit(index >= step.data.blocks.length - 1);
    }
  }

  toggleFullscreen() {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().then(() => {
        this.isFullscreen.set(true);
      }).catch(err => {
        console.error(`Error attempting to enable fullscreen: ${err.message}`);
      });
    } else {
      if (document.exitFullscreen) {
        document.exitFullscreen().then(() => {
          this.isFullscreen.set(false);
        });
      }
    }
  }


  stopSpeech() {
    clearTimeout(this.speechDebounceTimeout);
    this.audioService.stopAll(); // also stops ElevenLabs audio
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
    this.activeUtterances = [];
    clearTimeout(this.speechStartTimeout);
    this.isSpeaking.set(false);
  }

  toggleSpeech(text: string | null) {
    if (this.isSpeaking()) {
      this.stopSpeech();
    } else {
      this.speakText(text);
    }
  }

  speakText(text: string | null, deviceVoiceOnly = false) {
    if (!text) return;

    this.stopSpeech();

    let cleanText = '';
    try {
      const tempDiv = document.createElement('div');
      tempDiv.innerHTML = text;

      const parts: string[] = [];
      const traverse = (node: Node) => {
        if (node.nodeType === Node.TEXT_NODE) {
          const content = node.textContent?.trim();
          if (content) {
            parts.push(content);
          }
        } else if (node.nodeType === Node.ELEMENT_NODE) {
          const tagName = (node as Element).tagName.toLowerCase();

          if (tagName === 'li') {
            parts.push(', ');
          }

          for (let i = 0; i < node.childNodes.length; i++) {
            traverse(node.childNodes[i]);
          }

          if (['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'div', 'li', 'tr'].includes(tagName)) {
            parts.push('. ');
          }
        }
      };

      traverse(tempDiv);
      cleanText = parts.join(' ')
        .replace(/\s+/g, ' ')
        .replace(/\.\s*\./g, '.')
        .replace(/,\s*\./g, '.')
        .trim();
    } catch (e) {
      cleanText = text.replace(/<[^>]*>?/gm, '');
    }

    if (!cleanText) return;

    const isTamil = /[\u0B80-\u0BFF]/.test(cleanText);

    let typewriterStarted = false;
    const startTypewriterSafely = () => {
      if (typewriterStarted) return;
      typewriterStarted = true;
      this.startTypewriter(text, isTamil);
    };

    this.speechStartTimeout = setTimeout(startTypewriterSafely, 800);

    // ElevenLabs child voice first; if it is not available, read sentence by sentence with the device voice
    if (!deviceVoiceOnly && cleanText.length <= 2500) {
      this.isSpeaking.set(true);
      this.audioService.speak(cleanText, {
        lang: isTamil ? 'ta-IN' : 'en-US',
        noDeviceFallback: true,
        onStart: () => {
          clearTimeout(this.speechStartTimeout);
          startTypewriterSafely();
        },
        onEnd: () => this.isSpeaking.set(false),
        onError: () => this.speakText(text, true)
      });
      return;
    }

    const rawSentences = cleanText.split(/([.?!:;]+)/);
    const sentences: string[] = [];
    for (let i = 0; i < rawSentences.length; i += 2) {
      const textPart = rawSentences[i]?.trim();
      const delim = rawSentences[i + 1] || '';
      if (textPart) {
        sentences.push(textPart + (delim ? delim + ' ' : ''));
      }
    }

    if (sentences.length === 0) return;

    const getTamilVoiceScore = (name: string): number => {
      let score = 0;
      const lower = name.toLowerCase();
      if (lower.includes('kid') || lower.includes('child') || lower.includes('junior') || lower.includes('girl') || lower.includes('young')) score += 150;
      if (lower.includes('natural') || lower.includes('neural')) score += 100;
      if (lower.includes('online')) score += 50;
      if (lower.includes('google')) score += 40;
      if (lower.includes('lekha')) score += 30;
      if (lower.includes('heera')) score += 25;
      if (lower.includes('female') || lower.includes('girl') || lower.includes('woman') || lower.includes('pallavi') || lower.includes('kalpana') || lower.includes('siri')) score += 20;
      if (lower.includes('valluvar')) score += 15;
      if (lower.includes('microsoft')) score += 10;
      return score;
    };

    const getEnglishVoiceScore = (name: string): number => {
      let score = 0;
      const lower = name.toLowerCase();
      if (lower.includes('kid') || lower.includes('child') || lower.includes('junior') || lower.includes('girl') || lower.includes('young')) score += 150;
      if (lower.includes('natural') || lower.includes('neural')) score += 100;
      if (lower.includes('online')) score += 50;
      if (lower.includes('google')) score += 40;
      if (lower.includes('female') || lower.includes('girl') || lower.includes('woman') || lower.includes('zira') || lower.includes('samantha') || lower.includes('aria') || lower.includes('jenny') || lower.includes('siri')) score += 30;
      if (lower.includes('microsoft') || lower.includes('david')) score += 10;
      return score;
    };

    sentences.forEach((sentence, idx) => {
      const utterance = new SpeechSynthesisUtterance(sentence);

      if (isTamil) {
        utterance.lang = 'ta-IN';
        const voices = window.speechSynthesis.getVoices();
        const tamilVoices = voices.filter(v => v.lang.startsWith('ta') || v.name.toLowerCase().includes('tamil'));
        if (tamilVoices.length > 0) {
          const bestTamilVoice = tamilVoices.reduce((prev, curr) => {
            return getTamilVoiceScore(curr.name) > getTamilVoiceScore(prev.name) ? curr : prev;
          });
          utterance.voice = bestTamilVoice;
        }
      } else {
        utterance.lang = 'en-US';
        const voices = window.speechSynthesis.getVoices();
        const englishVoices = voices.filter(v => v.lang.startsWith('en'));
        if (englishVoices.length > 0) {
          const bestEnglishVoice = englishVoices.reduce((prev, curr) => {
            return getEnglishVoiceScore(curr.name) > getEnglishVoiceScore(prev.name) ? curr : prev;
          });
          utterance.voice = bestEnglishVoice;
        }
      }

      // Child voice: female voice pitched up, kept slow so learners can follow clearly
      applyChildVoice(utterance, isTamil ? 'ta-IN' : 'en-US', isTamil ? 0.55 : 0.57);

      this.activeUtterances.push(utterance);

      if (idx === 0) {
        utterance.onstart = () => {
          clearTimeout(this.speechStartTimeout);
          startTypewriterSafely();
          this.isSpeaking.set(true);
        };
      }

      utterance.onend = () => {
        this.activeUtterances = this.activeUtterances.filter(u => u !== utterance);
        if (this.activeUtterances.length === 0) {
          this.isSpeaking.set(false);
        }
      };
      utterance.onerror = () => {
        clearTimeout(this.speechStartTimeout);
        startTypewriterSafely();
        this.activeUtterances = this.activeUtterances.filter(u => u !== utterance);
        if (this.activeUtterances.length === 0) {
          this.isSpeaking.set(false);
        }
      };

      window.speechSynthesis.speak(utterance);
    });
  }

  startTypewriter(htmlContent: string, isTamil: boolean = false) {
    this.typedContent.set(htmlContent);
    clearTimeout(this.typingTimeout);
  }
}

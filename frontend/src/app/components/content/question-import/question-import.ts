import { Component, computed, inject, input, output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { DocSegment, DocumentImportService } from '../../../services/document-import.service';
import {
  KIND_LABELS,
  ParsedQuestion,
  QuestionKind,
  fromAiQuestions,
  parseDocumentSegments,
  parseSpreadsheetRows,
  toActivityData,
  validateQuestion,
} from '../../../services/question-parser';
import { Activity, ActivityService } from '../../../services/activity.service';
import { NotificationService } from '../../../services/notification.service';

type Mode = 'template' | 'smart';
type Step = 'upload' | 'reading' | 'preview' | 'saving';
type McqDisplay = 'mcq' | 'fish_catcher' | 'frog_jump' | 'whack_word';

const TEMPLATE_EXT = ['docx', 'pdf', 'xlsx', 'csv', 'txt'];
const SMART_EXT = ['docx', 'pdf', 'png', 'jpg', 'jpeg', 'webp', 'txt'];

/**
 * Import questions from Word / PDF / Excel / CSV / a photo, check them in a
 * preview, then save each one as an Activity linked into the lesson.
 */
@Component({
  selector: 'app-question-import',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './question-import.html',
  styleUrls: ['./question-import.css'],
})
export class QuestionImport {
  private http = inject(HttpClient);
  private docs = inject(DocumentImportService);
  private activityService = inject(ActivityService);
  private notificationService = inject(NotificationService);

  /** Used to name the created activities, e.g. "Lesson 1 · MCQ 3". */
  defaultTitle = input<string>('');
  closed = output<void>();
  imported = output<Activity[]>();

  readonly kindLabels = KIND_LABELS;
  readonly templateAccept = TEMPLATE_EXT.map((e) => '.' + e).join(',');
  readonly smartAccept = SMART_EXT.map((e) => '.' + e).join(',');

  mode = signal<Mode>('template');
  step = signal<Step>('upload');
  fileName = signal('');
  pastedText = signal('');
  errorMessage = signal('');
  aiNotes = signal('');
  questions = signal<ParsedQuestion[]>([]);

  titlePrefix = '';
  mcqDisplay: McqDisplay = 'mcq';
  matchTheme: 'standard' | 'cloud' = 'standard';
  gameSpeed: 'gentle' | 'normal' | 'fast' = 'normal';

  included = computed(() => this.questions().filter((q) => q.include));
  ready = computed(() => this.included().filter((q) => q.warnings.length === 0));
  needsAttention = computed(() => this.included().filter((q) => q.warnings.length > 0));
  hasChoiceQuestions = computed(() => this.ready().some((q) => q.kind === 'mcq' || q.kind === 'true_false'));

  ngOnInit(): void {
    this.titlePrefix = this.defaultTitle() || 'Imported';
  }

  setMode(mode: Mode): void {
    this.mode.set(mode);
    this.errorMessage.set('');
  }

  close(): void {
    if (this.step() === 'saving') return;
    this.closed.emit();
  }

  backToUpload(): void {
    this.step.set('upload');
    this.questions.set([]);
    this.errorMessage.set('');
    this.aiNotes.set('');
  }

  // ---------- reading ----------

  async onFileChosen(event: Event): Promise<void> {
    const inputEl = event.target as HTMLInputElement;
    const file = inputEl.files?.[0];
    inputEl.value = '';
    if (!file) return;
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    const allowed = this.mode() === 'template' ? TEMPLATE_EXT : SMART_EXT;
    if (!allowed.includes(ext)) {
      this.errorMessage.set(this.mode() === 'template'
        ? 'Template import reads .docx, .pdf, .xlsx, .csv and .txt files. For photos, use Smart import.'
        : 'Smart import reads .docx, .pdf, .txt and photos (.jpg, .png, .webp).');
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      this.errorMessage.set('The file is larger than 20 MB. Split it into smaller files.');
      return;
    }
    this.fileName.set(file.name);
    await this.read(() => this.mode() === 'template' ? this.readTemplate(file, ext) : this.readSmart(file, ext));
  }

  async readPasted(): Promise<void> {
    const text = this.pastedText().trim();
    if (!text) return;
    this.fileName.set('Pasted text');
    await this.read(() => this.mode() === 'template'
      ? Promise.resolve(parseDocumentSegments(this.textToSegments(text)))
      : this.callSmart({ text }));
  }

  private async read(job: () => Promise<ParsedQuestion[]>): Promise<void> {
    this.errorMessage.set('');
    this.aiNotes.set('');
    this.step.set('reading');
    try {
      const questions = await job();
      if (!questions.length) {
        this.step.set('upload');
        this.errorMessage.set(this.mode() === 'template'
          ? 'No questions were found. Check that the file follows the template, or try Smart import for other formats.'
          : 'No questions were found in this file.');
        return;
      }
      this.questions.set(questions);
      this.step.set('preview');
    } catch (err: any) {
      this.step.set('upload');
      const message = err?.error?.message
        || (err?.status === 0 ? 'Could not reach the server. Check your connection and try again.' : null)
        || (err?.status ? 'The server could not read this file.' : err?.message)
        || 'The file could not be read.';
      this.errorMessage.set(message);
    }
  }

  private async readTemplate(file: File, ext: string): Promise<ParsedQuestion[]> {
    switch (ext) {
      case 'docx':
        return parseDocumentSegments(await this.docs.docxToSegments(file));
      case 'pdf': {
        const segments = await this.docs.pdfToSegments(file);
        if (!segments.length) {
          throw new Error('This PDF has no text (it is probably a scanned page). Use Smart import to read it.');
        }
        return parseDocumentSegments(segments);
      }
      case 'xlsx':
        return parseSpreadsheetRows(await this.docs.xlsxToRows(file));
      case 'csv':
        return parseSpreadsheetRows(this.docs.csvToRows(await file.text()));
      default:
        return parseDocumentSegments(this.textToSegments(await file.text()));
    }
  }

  private async readSmart(file: File, ext: string): Promise<ParsedQuestion[]> {
    if (ext === 'docx') return this.callSmart({ text: await this.docs.docxToPlainText(file) });
    if (ext === 'txt') return this.callSmart({ text: await file.text() });
    return this.callSmart({ file });
  }

  private async callSmart(input: { file?: File; text?: string }): Promise<ParsedQuestion[]> {
    const form = new FormData();
    if (input.file) form.append('file', input.file);
    if (input.text) form.append('text', input.text);
    const res = await firstValueFrom(
      this.http.post<{ questions: any[]; notes: string }>(`${environment.apiUrl}/question-import/smart`, form)
    );
    this.aiNotes.set(res.notes || '');
    return fromAiQuestions(res.questions);
  }

  private textToSegments(text: string): DocSegment[] {
    const segments: DocSegment[] = [];
    let table: string[][] = [];
    const flush = () => { if (table.length) segments.push({ kind: 'table', rows: table }); table = []; };
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim();
      if (/^\|.*\|$/.test(line)) {
        table.push(line.slice(1, -1).split('|').map((c) => c.trim()));
        continue;
      }
      flush();
      if (line) segments.push({ kind: 'line', line: { text: line } });
    }
    flush();
    return segments;
  }

  // ---------- editing in the preview ----------

  /** Re-checks a question after the teacher edits it. */
  changed(q: ParsedQuestion): void {
    validateQuestion(q);
    this.questions.update((list) => [...list]);
  }

  setCorrect(q: ParsedQuestion, index: number): void {
    q.options.forEach((o, i) => (o.isCorrect = i === index));
    this.changed(q);
  }

  addOption(q: ParsedQuestion): void {
    q.options.push({ text: '', isCorrect: false });
    this.changed(q);
  }

  removeOption(q: ParsedQuestion, index: number): void {
    q.options.splice(index, 1);
    this.changed(q);
  }

  addPair(q: ParsedQuestion): void {
    q.pairs.push({ left: '', right: '' });
    this.changed(q);
  }

  removePair(q: ParsedQuestion, index: number): void {
    q.pairs.splice(index, 1);
    this.changed(q);
  }

  addItem(q: ParsedQuestion): void {
    q.items.push('');
    this.changed(q);
  }

  removeItem(q: ParsedQuestion, index: number): void {
    q.items.splice(index, 1);
    this.changed(q);
  }

  moveItem(q: ParsedQuestion, index: number, delta: number): void {
    const target = index + delta;
    if (target < 0 || target >= q.items.length) return;
    [q.items[index], q.items[target]] = [q.items[target], q.items[index]];
    this.changed(q);
  }

  remove(q: ParsedQuestion): void {
    this.questions.update((list) => list.filter((x) => x.uid !== q.uid));
  }

  setAllIncluded(value: boolean): void {
    this.questions().forEach((q) => (q.include = value));
    this.questions.update((list) => [...list]);
  }

  trackIndex(index: number): number {
    return index;
  }

  kindIcon(kind: QuestionKind): string {
    switch (kind) {
      case 'mcq': return 'bi-ui-radios';
      case 'true_false': return 'bi-check2-square';
      case 'fill_blanks': return 'bi-input-cursor-text';
      case 'match': return 'bi-puzzle';
      case 'sequencing': return 'bi-sort-numeric-down';
      case 'flashcard': return 'bi-card-text';
    }
  }

  // ---------- saving ----------

  async importQuestions(): Promise<void> {
    const ready = this.ready();
    if (!ready.length) return;
    this.step.set('saving');

    const prefix = this.titlePrefix.trim() || 'Imported';
    const counters: Record<string, number> = {};
    const nextTitle = (label: string) => {
      counters[label] = (counters[label] || 0) + 1;
      return `${prefix} · ${label} ${counters[label]}`;
    };

    const payloads: Partial<Activity>[] = [];
    const choice = ready.filter((q) => q.kind === 'mcq' || q.kind === 'true_false');

    if (this.mcqDisplay !== 'mcq' && choice.length) {
      // All choice questions become the rounds of one arcade game.
      const label = { fish_catcher: 'Fish Catcher', frog_jump: 'Frog Jump', whack_word: 'Whack-a-Word' }[this.mcqDisplay];
      payloads.push({
        title: nextTitle(label),
        type: this.mcqDisplay,
        data_json: {
          type: this.mcqDisplay,
          speed: this.gameSpeed,
          rounds: choice.map((q) => ({ question: q.question, options: q.options.map((o) => ({ text: o.text, isCorrect: o.isCorrect })) })),
        },
      });
    }

    for (const q of ready) {
      if (this.mcqDisplay !== 'mcq' && (q.kind === 'mcq' || q.kind === 'true_false')) continue;
      const { type, data } = toActivityData(q, this.matchTheme);
      payloads.push({ title: nextTitle(KIND_LABELS[q.kind]), type, data_json: data });
    }

    const created: Activity[] = [];
    let failed = 0;
    // One at a time so the activities keep the order of the document.
    for (const payload of payloads) {
      try {
        created.push(await firstValueFrom(this.activityService.createActivity(payload)));
      } catch {
        failed++;
      }
    }

    if (failed) {
      this.notificationService.show('error', `${failed} of ${payloads.length} activities could not be saved.`);
    }
    if (created.length) {
      this.notificationService.show('success', `${created.length} activit${created.length === 1 ? 'y' : 'ies'} added to the lesson. Remember to save the content.`);
      this.imported.emit(created);
    } else {
      this.step.set('preview');
    }
  }
}
